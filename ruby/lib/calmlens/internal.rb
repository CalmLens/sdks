# frozen_string_literal: true

require 'json'
require 'uri'

module CalmLens
  # Option conversion, identifier encoding and argument checks shared by the resources.
  # @api private
  module Internal
    # A key the API accepts once HTTP has trimmed spaces and tabs at either end (`check_idempotency_key`).
    IDEMPOTENCY_KEY = /\A[\x20-\x7e]{1,255}\z/n
    HEADER_VALUE = /\A[^\r\n\0]*\z/
    # The CDN resources that take no lens or transform: the exact upload, the adaptive stream, the embed page,
    # the placeholder and the display info.
    UNSELECTABLE_CDN_RESOURCES = %w[original hls embed placeholder info].freeze

    module_function

    # A raw request's body: the parsed JSON when its Content-Type is `application/json` or a `+json`
    # type and it parses, else its text (binary when it isn't UTF-8).
    def raw_body(text, content_type)
      content_type.to_s.match?(%r{\A\s*application/([\w.-]+\+)?json\s*(;|\z)}i) ? JSON.parse(text) : as_text(text)
    rescue JSON::ParserError, EncodingError
      as_text(text)
    end

    def as_text(text) = text.valid_encoding? ? text : text.force_encoding(Encoding::BINARY)

    # @return [InvalidArgumentError]
    def invalid(message, code = SdkErrorCodes::INVALID_ARGUMENT)
      InvalidArgumentError.new(code, message)
    end

    # Refuses, before sending, a key the API would refuse: it takes 1 to 255 printable ASCII
    # characters once HTTP has trimmed spaces and tabs at either end. The error has the API's code,
    # `idempotency/invalid-key`.
    def check_idempotency_key(key)
      return key if key.b.gsub(/\A[ \t]+|[ \t]+\z/n, '').match?(IDEMPOTENCY_KEY)

      raise invalid('An idempotency key must be 1 to 255 printable ASCII characters, such as a UUID.',
                    ErrorCodes::IDEMPOTENCY_INVALID_KEY)
    end

    # The request options of a request the API holds for `wait` seconds, 1 to
    # {Assets::MAX_DECISION_WAIT}: its timeout outlasts the wait by {Assets::HELD_RESPONSE_TIMEOUT_MARGIN}
    # seconds, whatever the client's `timeout`.
    def held(request_options, wait, timeout)
      unless wait.is_a?(Integer) && wait.between?(1, Assets::MAX_DECISION_WAIT)
        raise invalid("wait_timeout must be a whole number of seconds from 1 to #{Assets::MAX_DECISION_WAIT}")
      end

      request_options.merge(timeout: [request_options.fetch(:timeout, timeout), wait + Assets::HELD_RESPONSE_TIMEOUT_MARGIN].max)
    end

    # An upload's timeout, explained: the upload may have landed, so it names the idempotency key to
    # send it again with and the external ID to look it up by, in its message and details.
    # @return [TimeoutError]
    def upload_timeout(error, key, external)
      return error if error.details.is_a?(Hash) && error.details.key?('idempotencyKey')

      external = nil unless external.is_a?(String)
      lookup = external ? " or look it up with assets.retrieve_by_external_id(#{external.inspect})" : ''
      error.explain("#{error.message}. The upload may have been created: send it again with " \
                    "request_options: { idempotency_key: #{key.inspect} }#{lookup}",
                    { 'idempotencyKey' => key, **(external ? { 'externalId' => external } : {}) })
    end

    # Converts one snake_case option name to the API's camelCase. camelCase names are unchanged.
    def camelize(key)
      key.to_s.gsub(/_+([a-z0-9])/i) { Regexp.last_match(1).upcase }
    end

    # Converts one option name to snake_case: `assetId` → `asset_id`.
    def snake(key) = key.to_s.gsub(/([a-z\d])([A-Z])/, '\1_\2').downcase

    # Converts every Hash key to camelCase strings, except inside `metadata`, whose keys are yours.
    def normalize(value)
      case value
      when Model then value.to_h
      when Hash
        value.to_h do |key, item|
          name = camelize(key)
          [name, name == 'metadata' ? item : normalize(item)]
        end
      when Array then value.map { |item| normalize(item) }
      else value
      end
    end

    # Splits a method's options into API options (camelCase strings) and per-call request options.
    # @return [Array(Hash, Hash)]
    def options(value)
      value = {} if value.nil?
      raise invalid("Options must be a Hash, got #{value.class}") unless value.is_a?(Hash)

      request = value.find { |key, _| %w[request_options requestOptions].include?(key.to_s) }&.last || {}
      raise invalid('request_options must be a Hash') unless request.is_a?(Hash)

      request = request.to_h { |key, item| [key.to_s.gsub(/([a-z])([A-Z])/, '\1_\2').downcase.to_sym, item] }
      unknown = request.keys - REQUEST_OPTIONS
      raise invalid("Unknown request option: #{unknown.join(', ')}") unless unknown.empty?

      check_request_options(request)
      api = value.reject { |key, _| %w[request_options requestOptions].include?(key.to_s) }
      [normalize(api), request]
    end

    def positive?(value)
      value.is_a?(Numeric) && value.real? && value.to_f.finite? && value.positive?
    end

    # Whether the API accepts an upload of this MIME type: an image, audio, video, text, document or
    # website type, not a container such as `application/octet-stream`. It refuses any other type
    # with `upload/invalid-mime-type`.
    def accepted_upload_mime_type?(type)
      mime = type.to_s.split(';', 2).first.to_s.strip.downcase
      return false if UPLOAD_MIME_REJECTED.include?(mime)

      mime.start_with?(*UPLOAD_MIME_PREFIXES) || mime.end_with?(*UPLOAD_MIME_SUFFIXES) || UPLOAD_MIME_TYPES.include?(mime)
    end

    # Fetches a required option.
    def required(options, key, code = SdkErrorCodes::INVALID_ARGUMENT)
      raise invalid("#{key} is required", code) unless options.key?(key)

      options[key]
    end

    # Encodes an identifier as one path segment. "." and ".." are rejected because URL resolution
    # treats them as relative segments, which would reach another route.
    def segment(value)
      text = value.to_s
      raise invalid('Identifier is required') if text.empty?
      raise invalid('Identifier cannot be "." or ".."') if %w[. ..].include?(text)

      component(text)
    end

    # Percent-encodes text like JavaScript's encodeURIComponent.
    def component(text) = text.encode(Encoding::UTF_8).b.gsub(/[^A-Za-z0-9\-_.!~*'()]/n) { |byte| format('%%%02X', byte.ord) }

    # Splits an absolute URL into its parsed origin and its raw request target. Only the origin is
    # parsed, so the request target is sent exactly as the SDK built it.
    # @return [Array(URI::Generic, String)]
    def split_url(url)
      match = %r{\A([A-Za-z][A-Za-z0-9+.-]*://[^/?#]*)([^#]*)}.match(url.to_s)
      raise URI::InvalidURIError, "Invalid URL: #{url}" unless match && match[2].match?(/\A[!-~]*\z/)

      target = match[2]
      target = "/#{target}" unless target.start_with?('/')
      [URI(match[1]), target]
    end

    # Checks caller-supplied HTTP headers: names and values must be strings without line breaks.
    def headers(value)
      raise invalid('headers must be a Hash') unless value.is_a?(Hash)

      value.to_h do |name, item|
        name = name.to_s
        unless name.match?(/\A[!#$%&'*+\-.^_`|~0-9A-Za-z]+\z/) && item.is_a?(String) && item.match?(HEADER_VALUE)
          raise invalid("Invalid header #{name.inspect}: names are tokens and values are single-line strings")
        end

        [name, item]
      end
    end

    # Encodes query values the way the API's parser expects: strings as-is, everything else as JSON.
    def query(params)
      params.compact.transform_values { |value| value.is_a?(String) ? value : JSON.generate(value) }
    end
  end
  private_constant :Internal
end
