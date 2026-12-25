# frozen_string_literal: true

require 'digest'
require 'json'
require 'openssl'
require 'securerandom'

module CalmLens
  # Signs unified `clct_…` client tokens on your server for browser and native widgets (`read`,
  # `upload`, `author`). Reach it through {ServerClient#client_tokens}. Signing happens locally
  # with the API key; no request is made.
  class ClientTokens < Resource
    # The prefix of this resource's operations in Resource::LOCAL_OPTION_KEYS.
    OPERATIONS = 'clientTokens'

    TOKEN_PREFIX = 'clct_'
    SIGNING_CONTEXT = 'calmlens-client-token:v1:'
    DEFAULT_TTL_SECONDS = 600
    MAX_TTL_SECONDS = 3600
    MAX_ACCEPT_LENGTH = 500
    MAX_ACCEPT_TYPES = 20
    MIME_PATTERN = Internal::FileTypes::MIME_PATTERN
    MAX_AUTHOR_ID_LENGTH = 256
    MAX_EMAIL_LENGTH = 320

    # @api private
    def initialize(session, api_key)
      super(session)
      @api_key = api_key
      @clock = nil
    end

    # @api private
    def now_ms = @clock ? @clock.call : (Time.now.to_f * 1000).to_i
    private :now_ms

    # Signs a client token (`clct_…`) scoped to `read`, `upload`, and/or `author` for this project.
    # @option options [Boolean, Hash] :read grant read/browse access (`true`, or `{folder_id:, accept:}`,
    #   with `accept` comma-separated file types such as `image,video/mp4,.pdf`)
    # @option options [Hash] :upload grant upload access (`{uploader_id:, single_use:, external_id:, parent_id:}`)
    # @option options [Hash] :author attach signed-in user identity (`{id:, name:, avatar_url:, email:}`)
    # @option options [Integer] :expires_in lifetime in seconds, 1 to 3600 (default 600)
    # @return [SignedClientToken] `token` and `expires_at` (milliseconds since the Unix epoch)
    def sign(**options)
      call(options, __method__) do
        ClientTokens.sign_at(
          @api_key,
          options.merge(project_id: @session.project_id),
          now: now_ms,
          nonce: SecureRandom.uuid
        )
      end
    end

    # Signs like {#sign} at a fixed time with a fixed nonce. {MockServerClient.sign_client_token}
    # exposes it to tests that need exact tokens.
    # @api private
    def self.sign_at(api_key, options, now:, nonce:)
      raise Internal.invalid('now must be an Integer') unless now.is_a?(Integer)
      raise Internal.invalid('nonce must be a String') unless nonce.is_a?(String)
      raise Internal.invalid('options must be a Hash') unless options.is_a?(Hash)

      api, = Internal.options(options)
      project_id = api['projectId']
      raise Internal.invalid('projectId is required') unless project_id.is_a?(String) && !project_id.empty?

      ttl = resolve_ttl(api['expiresIn'])
      claims = build_token_claims(api_key, project_id, api, now, ttl, nonce)
      SignedClientToken.new({ 'token' => seal(api_key, TOKEN_PREFIX, SIGNING_CONTEXT, claims), 'expiresAt' => claims['e'] })
    end

    # @api private
    def self.resolve_ttl(value)
      ttl = value.nil? ? DEFAULT_TTL_SECONDS : value
      return ttl if ttl.is_a?(Integer) && ttl.between?(1, MAX_TTL_SECONDS)

      raise Internal.invalid("expiresIn must be a whole number of seconds, 1 to #{MAX_TTL_SECONDS}")
    end

    # @api private
    def self.build_token_claims(api_key, project_id, api, now, ttl, nonce)
      capabilities = {
        'r' => (!api['read'].nil? && api['read'] != false ? build_read_claims(api['read']) : nil),
        'u' => (api['upload'].nil? ? nil : build_upload_claims(api['upload'], nonce)),
        'a' => (api['author'].nil? ? nil : build_author_claims(api['author']))
      }.compact
      raise Internal.invalid('Pass at least one capability: read, upload, or author') if capabilities.empty?

      { 'v' => 1, 'p' => project_id, 'k' => key_prefix(api_key), 'e' => now + (ttl * 1000) }.merge(capabilities)
    end

    # @api private
    def self.build_read_claims(read)
      return {} if read == true
      raise Internal.invalid('read must be true or a Hash') unless read.is_a?(Hash)

      claims = {}
      if read.key?('folderId') && !read['folderId'].nil?
        Internal.segment(read['folderId'])
        claims['f'] = read['folderId']
      end
      if read.key?('accept') && !read['accept'].nil?
        accept = read['accept']
        unless accept.is_a?(String) && valid_accept?(accept)
          raise Internal.invalid('read.accept must be comma-separated file types such as image, video/mp4 or .pdf')
        end

        claims['t'] = accept
      end
      claims
    end

    # @api private
    def self.build_upload_claims(upload, nonce)
      raise Internal.invalid('upload must be a Hash') unless upload.is_a?(Hash)

      uploader_id = upload['uploaderId']
      Internal.segment(uploader_id)
      single_use = upload.key?('singleUse') && !upload['singleUse'].nil? ? upload['singleUse'] : true
      raise Internal.invalid('upload.singleUse must be a boolean') unless [true, false].include?(single_use)

      external_id = nil
      if upload.key?('externalId') && !upload['externalId'].nil?
        external_id = upload['externalId']
        raise Internal.invalid('upload.externalId must be a non-empty string') unless external_id.is_a?(String) && !external_id.empty?
      end

      parent_id = nil
      if upload.key?('parentId') && !upload['parentId'].nil?
        parent_id = upload['parentId']
        raise Internal.invalid('upload.parentId must be a non-empty string') unless parent_id.is_a?(String) && !parent_id.empty?
      end

      claims = { 'u' => uploader_id }
      claims['n'] = nonce unless single_use == false
      claims['x'] = external_id if external_id
      claims['p'] = parent_id if parent_id
      claims
    end

    # @api private
    def self.build_author_claims(author)
      raise Internal.invalid('author must be a Hash') unless author.is_a?(Hash)

      author_id = author['id']
      unless author_id.is_a?(String) && !author_id.empty? && utf16_length(author_id) <= MAX_AUTHOR_ID_LENGTH
        raise Internal.invalid('author.id must be a string of 1 to 256 characters')
      end

      claims = { 'u' => author_id }
      if author.key?('name') && !author['name'].nil?
        raise Internal.invalid('author.name must be a string') unless author['name'].is_a?(String)

        claims['n'] = author['name']
      end
      avatar_url = optional_text(author['avatarUrl'], 'author.avatarUrl')
      claims['a'] = avatar_url if avatar_url
      email = optional_text(author['email'], 'author.email')
      raise Internal.invalid('author.email must be an email address') if email && !email_address?(email)

      claims['m'] = email if email
      claims['g'] = true if age_confirmed?(author)
      claims['v'] = verified_claim(author['verified']) unless author['verified'].nil?
      claims
    end

    # Whether the author is marked as a confirmed adult.
    # @api private
    def self.age_confirmed?(author)
      confirmed = author['ageConfirmed']
      return confirmed == true if [true, false, nil].include?(confirmed)

      raise Internal.invalid('author.ageConfirmed must be a boolean')
    end

    # @api private
    def self.verified_claim(verified)
      return verified if [true, false].include?(verified)
      if verified.is_a?(Array) && verified.size.between?(1, 50) && verified.all? { |key| key.is_a?(String) && !key.empty? }
        return verified.dup
      end

      raise Internal.invalid('author.verified must be a boolean or an Array of 1 to 50 non-empty thread keys')
    end

    # @api private
    def self.valid_accept?(accept)
      return false if utf16_length(accept) > MAX_ACCEPT_LENGTH

      types = accept.split(',').map { |part| part.strip.downcase }.reject(&:empty?).uniq
      types.size.between?(1, MAX_ACCEPT_TYPES) && types.all? { |item| Internal::FileTypes.valid?(item) }
    end

    # The start of the API key that tokens name, so CalmLens finds the key that signed them: 13
    # characters of a `clsk_` key, 8 of any other.
    # @api private
    def self.key_prefix(api_key) = api_key[0, api_key.start_with?('clsk_') ? 13 : 8]

    # A signed token: `prefix`, the claims as unpadded base64url JSON, `.` and the hexadecimal
    # HMAC-SHA256 of `context` and that body, keyed by the API key's SHA-256 in hexadecimal.
    # @api private
    def self.seal(api_key, prefix, context, claims)
      # Written as JavaScript's JSON.stringify writes it: raw UTF-8, `/` and `<>&` unescaped.
      body = [JSON.generate(claims, script_safe: false, ascii_only: false)].pack('m0').tr('+/', '-_').delete('=')
      signature = OpenSSL::HMAC.hexdigest('SHA256', Digest::SHA256.hexdigest(api_key), context + body)
      "#{prefix}#{body}.#{signature}"
    end

    # Text that is left out when nil or empty.
    # @api private
    def self.optional_text(value, name)
      return nil if value.nil? || value == ''
      raise Internal.invalid("#{name} must be a string") unless value.is_a?(String)

      value
    end

    # One `@` with text either side, no whitespace, at most 320 characters.
    # @api private
    def self.email_address?(text) = text.length <= MAX_EMAIL_LENGTH && text.match?(/\A[^\s@]+@[^\s@]+\z/)

    # @api private
    def self.utf16_length(text) = text.encode(Encoding::UTF_16LE).bytesize / 2
  end

  # A signed client token from {ClientTokens#sign}: the `token` (`clct_…`) to pass to CalmLens
  # widgets or app clients, and when it expires (`expires_at`, milliseconds since the Unix epoch).
  class SignedClientToken < Model
    declare(token: ['token', nil], expires_at: ['expiresAt', nil])
  end
end
