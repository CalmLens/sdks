# frozen_string_literal: true

require 'digest'
require 'json'
require 'openssl'
require 'securerandom'

module CalmLens
  # Signs upload tokens, which let a browser upload through an uploader. Reach it through
  # {ServerClient#upload_tokens}. Signing happens locally with the API key; no request is made.
  class UploadTokens < Resource
    # The prefix of this resource's operations in Internal::OPTION_KEYS.
    OPERATIONS = 'uploadTokens'

    TOKEN_PREFIX = 'clut_'
    SIGNING_CONTEXT = 'calmlens-upload-token:v1:'
    DEFAULT_TTL_SECONDS = 600

    # @api private
    def initialize(session, api_key)
      super(session)
      @api_key = api_key
    end

    # Signs a single-use token. Hand it to the browser as its bearer token; give each upload its own.
    # @option options [String] :uploader_id the uploader the token may upload through
    # @option options [String] :external_id the external ID the uploaded asset gets (not empty)
    # @option options [String] :author_id your ID for the person uploading (not empty): the uploaded
    #   asset gets it as its `author_id`, so moderation counts it towards their strikes, and the
    #   browser can't name another author
    # @option options [String] :parent_id an open bundle the upload joins as one of its sub-assets (not
    #   empty). Create the bundle with {Assets#create} and `type: 'bundle'`, sign a token for each
    #   sub-asset, and complete it with {Assets#complete_bundle} once the browser has uploaded them.
    # @option options [Integer] :expires_in lifetime in seconds, 1 to 3600 (default 600)
    # @return [SignedUploadToken] `token` and `expires_at` (milliseconds since the Unix epoch)
    def sign(**options)
      call(options, __method__) { UploadTokens.sign_at(@api_key, options, now: (Time.now.to_f * 1000).to_i, nonce: SecureRandom.uuid) }
    end

    # Signs like {#sign} at a fixed time with a fixed nonce. {MockServerClient.sign_upload_token}
    # exposes it to tests that need exact tokens.
    # @api private
    def self.sign_at(api_key, options, now:, nonce:)
      api, = Internal.options(options)
      uploader_id = api['uploaderId']
      Internal.segment(uploader_id)
      ttl = api.fetch('expiresIn', DEFAULT_TTL_SECONDS)
      raise Internal.invalid('expiresIn must be a whole number, 1 or more') unless ttl.is_a?(Integer) && ttl >= 1

      external_id = api['externalId']
      if api.key?('externalId') && !(external_id.is_a?(String) && !external_id.empty?)
        raise Internal.invalid('externalId must be a non-empty string')
      end

      author_id = api['authorId']
      if api.key?('authorId') && !(author_id.is_a?(String) && !author_id.empty?)
        raise Internal.invalid('authorId must be a non-empty string')
      end

      parent_id = api['parentId']
      if api.key?('parentId') && !(parent_id.is_a?(String) && !parent_id.empty?)
        raise Internal.invalid('parentId must be a non-empty string')
      end

      expires_at = now + (ttl * 1000)
      claims = { 'v' => 1, 'u' => uploader_id, 'k' => key_prefix(api_key), 'e' => expires_at, 'n' => nonce }
      claims['x'] = external_id if external_id
      claims['a'] = author_id if author_id
      claims['p'] = parent_id if parent_id
      SignedUploadToken.new({ 'token' => seal(api_key, TOKEN_PREFIX, SIGNING_CONTEXT, claims), 'expiresAt' => expires_at })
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
  end

  # A signed upload token from {UploadTokens#sign}: the `token` to hand to the browser and when it
  # expires (`expires_at`, milliseconds since the Unix epoch).
  class SignedUploadToken < Model
    declare(token: ['token', nil], expires_at: ['expiresAt', nil])
  end
end
