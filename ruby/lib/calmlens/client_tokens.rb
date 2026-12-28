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
    MAX_NAME_LENGTH = 1024
    MAX_METADATA_ITEMS = 100
    MAX_METADATA_BYTES = 8_192
    MAX_TAGS = 100
    MAX_TAG_LENGTH = 256
    MAX_POLICY_ID_LENGTH = 64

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
    # @option options [Boolean, Hash] :read grant read/browse access (`true`, or `{folder_id:, accept:,
    #   include_unavailable:}`, with `accept` comma-separated file types such as `image,video/mp4,.pdf`;
    #   `include_unavailable: true` also lists files that are still being checked or unavailable, with
    #   their status but without a preview)
    # @option options [Hash] :upload grant upload access (`{uploader_id:, single_use:, external_id:, parent_id:}`).
    #   What the token fixes for its asset, whatever the app sends: `name:`, `visibility:`,
    #   `processing_options:` (overriding the uploader's), `policy_id:` (the moderation policy, instead of
    #   the uploader's and the project's), `metadata:` (by field ID, at most 100 fields and
    #   8,192 bytes as JSON; whoever holds the token can read it) and `tags:` (at most 100). What it
    #   allows, within the uploader's own limits: `max_size_in_bytes:` and `allowed_content_types:`, 1 to
    #   20 file types such as `image` or `image/jpeg`
    # @option options [Hash] :author attach signed-in user identity (`{id:, name:, avatar_url:, email:}`)
    # @option options [Integer] :expires_in lifetime in seconds, 1 to 3600 (default 600)
    # @option options [Boolean] :skip_human_check let uploads with the token, and posts by the author it
    #   signs in, skip the project's human check. For automated tests only: never set it on tokens for
    #   real visitors
    # @option options [Boolean] :update allow renaming the files `read` lists and changing their alt text;
    #   the API key needs `assets:update`
    # @option options [Boolean] :delete allow deleting the files `read` lists; the API key needs `assets:delete`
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

      changes = { 'w' => flag?(api, 'update'), 'd' => flag?(api, 'delete') }.select { |_, allowed| allowed }
      if changes.any? && !capabilities.key?('r')
        raise Internal.invalid('update and delete need read, which sets the files they reach')
      end

      { 'v' => 1, 'p' => project_id, 'k' => key_prefix(api_key), 'e' => now + (ttl * 1000) }
        .merge(capabilities, flag?(api, 'skipHumanCheck') ? { 'h' => true } : {}, changes.transform_values { true })
    end

    # Whether a boolean option is on.
    # @api private
    def self.flag?(options, name)
      value = options[name]
      return value == true if [true, false, nil].include?(value)

      raise Internal.invalid("#{name} must be a boolean")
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
      claims['s'] = true if flag?(read, 'includeUnavailable')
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
      claims.merge(build_asset_claims(upload), build_limit_claims(upload), build_policy_claim(upload))
            .then { |all| CLAIM_ORDER.filter_map { |name| [name, all[name]] if all.key?(name) }.to_h }
    end

    # An upload capability's claims in the order every SDK writes them.
    CLAIM_ORDER = %w[u n x p l v o s c m g y].freeze
    private_constant :CLAIM_ORDER

    # What an upload token fixes for its asset.
    # @api private
    def self.build_asset_claims(upload)
      name, visibility, processing, metadata, tags = upload.values_at('name', 'visibility', 'processingOptions', 'metadata', 'tags')
      raise Internal.invalid('upload.name must be a string of 1 to 1024 characters') unless name.nil? || text?(name, MAX_NAME_LENGTH)
      raise Internal.invalid('upload.visibility must be public or private') unless [nil, 'public', 'private'].include?(visibility)
      raise Internal.invalid('upload.processingOptions must be a Hash') unless processing.nil? || processing.is_a?(Hash)
      unless metadata.nil? || upload_metadata?(metadata)
        raise Internal.invalid('upload.metadata must be a Hash of at most 100 fields and 8192 bytes as JSON')
      end
      unless tags.nil? || (tags.is_a?(Array) && tags.size <= MAX_TAGS && tags.all? { |tag| text?(tag, MAX_TAG_LENGTH) })
        raise Internal.invalid('upload.tags must be an Array of at most 100 tags of 1 to 256 characters')
      end

      { 'l' => name, 'v' => visibility, 'o' => processing, 'm' => metadata, 'g' => tags }.compact
    end

    # What an upload token allows, within its uploader's own limits.
    # @api private
    def self.build_limit_claims(upload)
      size, types = upload.values_at('maxSizeInBytes', 'allowedContentTypes')
      raise Internal.invalid('upload.maxSizeInBytes must be a positive Integer') unless size.nil? || (size.is_a?(Integer) && size.positive?)
      unless types.nil? || (types.is_a?(Array) && types.all?(String) && valid_accept?(types.join(',')))
        raise Internal.invalid('upload.allowedContentTypes must be 1 to 20 file types such as image, video/mp4 or .pdf')
      end

      { 's' => size, 'c' => types&.join(',') }.compact
    end

    # The policy an upload token moderates its asset with.
    # @api private
    def self.build_policy_claim(upload)
      policy_id = upload['policyId']
      return {} if policy_id.nil?
      raise Internal.invalid('upload.policyId must be a string of 1 to 64 characters') unless text?(policy_id, MAX_POLICY_ID_LENGTH)

      { 'y' => policy_id }
    end

    # @api private
    def self.upload_metadata?(metadata)
      metadata.is_a?(Hash) && metadata.size <= MAX_METADATA_ITEMS && metadata.keys.none? { |key| key.to_s.strip.empty? } &&
        JSON.generate(metadata).bytesize <= MAX_METADATA_BYTES
    end

    # Whether a value is a String with more than whitespace, at most `longest` characters.
    # @api private
    def self.text?(value, longest) = value.is_a?(String) && !value.strip.empty? && utf16_length(value) <= longest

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
