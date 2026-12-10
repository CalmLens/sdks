# frozen_string_literal: true

module CalmLens
  # Signs commenter tokens on your server, so CalmLens Comments signs your signed-in user in
  # without a second account. Reach it through {ServerClient#commenter_tokens}. Signing happens
  # locally with the API key; no request is made.
  class CommenterTokens < Resource
    # The prefix of this resource's operations in Internal::OPTION_KEYS.
    OPERATIONS = 'commenterTokens'

    TOKEN_PREFIX = 'clct_'
    SIGNING_CONTEXT = 'calmlens-commenter-token:v1:'
    DEFAULT_TTL_SECONDS = 600
    # A longer lifetime signs for this long, as CalmLens does.
    MAX_TTL_SECONDS = 3600
    # The longest user ID, in UTF-16 code units as the API counts them.
    MAX_USER_ID_LENGTH = 256

    # @api private
    def initialize(session, api_key)
      super(session)
      @api_key = api_key
    end

    # Signs a token for `user` on `site_id`. Give `token` to the comments widget on your page.
    # @option options [String] :site_id the site the user comments on
    # @option options [Hash] :user `{id:, name:, avatar_url:, email:}`: your user's ID (the same ID
    #   signs in as the same commenter, 1 to 256 characters), the name readers see, and optionally a
    #   picture's URL and an email address for reply emails. CalmLens imports the picture once per
    #   URL, moderates it and serves it from its CDN; a picture the commenter uploaded themselves
    #   takes precedence
    # @option options [Integer] :expires_in_seconds how long the token can sign in, 1 or more
    #   (default 600); a lifetime over an hour signs for an hour
    # @return [SignedCommenterToken] `token` and `expires_at` (milliseconds since the Unix epoch)
    def sign(**options)
      call(options, __method__) { CommenterTokens.sign_at(@api_key, options, now: (Time.now.to_f * 1000).to_i) }
    end

    # Signs like {#sign} at a fixed time. {MockServerClient.sign_commenter_token} exposes it to tests
    # that need exact tokens.
    # @api private
    def self.sign_at(api_key, options, now:)
      api, = Internal.options(options)
      site_id, user = api.values_at('siteId', 'user')
      raise Internal.invalid('siteId is required') unless site_id.is_a?(String) && !site_id.empty?
      raise Internal.invalid('user is required') unless user.is_a?(Hash)

      user_id, name = user.values_at('id', 'name')
      unless user_id.is_a?(String) && !user_id.empty? && utf16_length(user_id) <= MAX_USER_ID_LENGTH
        raise Internal.invalid('user.id must be a string of 1 to 256 characters')
      end
      raise Internal.invalid('user.name must be a string') unless name.is_a?(String)

      ttl = api.fetch('expiresInSeconds', DEFAULT_TTL_SECONDS)
      raise Internal.invalid('expiresInSeconds must be a whole number of seconds, at least 1') unless ttl.is_a?(Integer) && ttl >= 1

      avatar_url = optional_text(user['avatarUrl'], 'user.avatarUrl')
      email = optional_text(user['email'], 'user.email')
      expires_at = now + ([ttl, MAX_TTL_SECONDS].min * 1000)
      claims = { 'v' => 1, 's' => site_id, 'k' => UploadTokens.key_prefix(api_key), 'e' => expires_at, 'u' => user_id, 'n' => name }
      claims['a'] = avatar_url if avatar_url
      claims['m'] = email if email
      SignedCommenterToken.new({ 'token' => UploadTokens.seal(api_key, TOKEN_PREFIX, SIGNING_CONTEXT, claims),
                                 'expiresAt' => expires_at })
    end

    # Text that is left out when nil or empty.
    # @api private
    def self.optional_text(value, name)
      return nil if value.nil? || value == ''
      raise Internal.invalid("#{name} must be a string") unless value.is_a?(String)

      value
    end

    # @api private
    def self.utf16_length(text) = text.encode(Encoding::UTF_16LE).bytesize / 2
  end

  # A signed commenter token from {CommenterTokens#sign}: the `token` to give the comments widget
  # and when it stops signing in (`expires_at`, milliseconds since the Unix epoch).
  class SignedCommenterToken < Model
    declare(token: ['token', nil], expires_at: ['expiresAt', nil])
  end
end
