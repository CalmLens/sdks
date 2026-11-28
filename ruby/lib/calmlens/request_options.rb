# frozen_string_literal: true

module CalmLens
  # The per-call request options every method takes under `request_options:`, and their checks.
  # @api private
  module Internal
    # The Ruby name of each request option in the contract's REQUEST_OPTION_KEYS (option_keys.rb):
    # `timeout` is in seconds, like the client's, and `signal` has none, as a call runs in its caller's thread.
    CONTRACT_REQUEST_OPTIONS = { 'deadlineMs' => :deadline_ms, 'extraBody' => :extra_body, 'extraQuery' => :extra_query,
                                 'headers' => :headers, 'idempotencyKey' => :idempotency_key, 'maxRetries' => :max_retries,
                                 'signal' => nil, 'timeoutMs' => :timeout }.freeze
    # Per-call settings accepted under the `request_options:` option of any method: the contract's,
    # and the connection, upload and response size limits this SDK also lets a call change.
    REQUEST_OPTIONS = (REQUEST_OPTION_KEYS.filter_map { |key| CONTRACT_REQUEST_OPTIONS.fetch(key) } +
                       %i[open_timeout upload_timeout max_response_bytes]).freeze

    module_function

    def check_request_options(request)
      key = request[:idempotency_key]
      if !key.nil? && !(key.is_a?(String) && key.match?(IDEMPOTENCY_KEY))
        raise invalid('idempotency_key must be a non-empty String without line breaks')
      end

      %i[timeout open_timeout upload_timeout].each do |name|
        next if request[name].nil? || positive?(request[name])

        raise invalid("#{name} must be a positive number of seconds")
      end
      retries = request[:max_retries]
      raise invalid('max_retries must be a non-negative Integer') unless retries.nil? || (retries.is_a?(Integer) && retries >= 0)

      limit = request[:max_response_bytes]
      raise invalid('max_response_bytes must be a positive Integer') unless limit.nil? || (limit.is_a?(Integer) && limit.positive?)

      deadline = request[:deadline_ms]
      unless deadline.nil? || (deadline.is_a?(Integer) && deadline.positive?)
        raise invalid('deadline_ms must be a positive Integer of milliseconds')
      end

      headers(request[:headers]) if request.key?(:headers)
      %i[extra_query extra_body].each do |name|
        raise invalid("#{name} must be a Hash") unless request[name].nil? || request[name].is_a?(Hash)
      end
    end
  end
end
