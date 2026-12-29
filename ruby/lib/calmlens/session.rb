# frozen_string_literal: true

require 'json'
require 'securerandom'
require 'timeout'
require 'uri'

module CalmLens
  # Sends API and CDN requests: authentication, JSON encoding, retries and error mapping.
  # The resources share one session per client. It never prints the API key.
  # @api private
  class Session
    RETRYABLE_STATUSES = [429, 500, 502, 503, 504].freeze
    USER_AGENT = "calmlens-ruby/#{VERSION} (ruby/#{RUBY_VERSION})".freeze
    # The `X-CalmLens-Client` every request sends: the SDK's name and version, as in its User-Agent.
    CLIENT_HEADER = "calmlens-ruby/#{VERSION}".freeze

    # Raised through the transport and {Resource#call} so an exception from a caller callback
    # (`on_request`, streaming `cdn.serve` block, logger, etc.) is re-raised unchanged instead of
    # being mistaken for a network, timeout or argument error.
    class CallerError < Exception # rubocop:disable Lint/InheritException
      attr_reader :error

      def initialize(error)
        super(error.message)
        @error = error
      end
    end

    # `timeout` is the client's per-request read timeout, in seconds.
    attr_reader :project_id, :base_url, :cdn_base_url, :timeout
    # Content larger than `part_size_bytes` that can be read again is uploaded in parts of that size;
    # `interrupted_uploads` holds the keys of such uploads that did not finish.
    attr_reader :part_size_bytes, :interrupted_uploads

    def initialize(api_key:, project_id:, base_url:, cdn_base_url:, timeout:, open_timeout:, max_retries:,
                   retry_base_delay:, max_retry_delay:, max_response_bytes:, upload_timeout:, part_size_bytes:, transport:,
                   user_agent: USER_AGENT, logger: nil, log_level: nil, on_request: nil)
      @api_key = api_key
      @part_size_bytes = part_size_bytes
      @project_id = project_id
      @base_url = base_url
      @cdn_base_url = cdn_base_url
      @timeout = timeout
      @open_timeout = open_timeout
      @max_retries = max_retries
      @retry_base_delay = retry_base_delay
      @max_retry_delay = max_retry_delay
      @max_response_bytes = max_response_bytes
      @upload_timeout = upload_timeout
      @transport = transport
      @user_agent = user_agent
      @logger = logger
      @log_level = log_level
      @on_request = on_request
      @last_response_key = :"calmlens_last_response_#{object_id}"
      @lenses = {}
      @lens_lock = Mutex.new
      @interrupted_uploads = InterruptedUploads.new
    end

    def inspect = "#<#{self.class.name} project_id=#{@project_id.inspect} api_key=[REDACTED]>"

    # Seconds on a monotonic clock, for decision deadlines. {MockServerClient} replaces it.
    def monotonic = @monotonic ? @monotonic.call : Process.clock_gettime(Process::CLOCK_MONOTONIC)

    # Waits between retries and decision checks. {MockServerClient} replaces it.
    def pause(seconds) = @pause ? @pause.call(seconds) : sleep(seconds)

    # Replaces the clock and wait used between retries and decision checks, so a mock's waits take no
    # real time.
    def use_clock(monotonic:, pause:)
      @monotonic = monotonic
      @pause = pause
    end

    def close
      @transport.close if @transport.respond_to?(:close)
    end

    def project(path) = "/projects/#{Internal.segment(@project_id)}/#{path}"

    # What the API answered to this thread's latest request, for the result's `last_response`.
    def last_response = Thread.current[@last_response_key]

    # Sends an API request and returns the parsed JSON body (nil for an empty 204 or DELETE response).
    #
    # @param idempotent [Boolean] send an `Idempotency-Key` (generated unless the caller gave one),
    #   reused across retries so the API runs the request at most once.
    # @param upload [Boolean] a binary upload: `upload_timeout`, when set, limits each attempt.
    # @param any_body [Boolean] return a 2xx body that isn't JSON as its text rather than raising
    #   `sdk/invalid-response` (the raw {ServerClient#request}).
    def request(method, path, request_options:, query: {}, body: nil, raw: nil, headers: {}, idempotent: false,
                upload: false, any_body: false)
      url = @base_url + path
      params = Internal.query(query.merge(request_options.fetch(:extra_query, {}).transform_keys(&:to_s)))
      url += "?#{URI.encode_www_form(params)}" unless params.empty?
      headers = Internal.headers(request_options.fetch(:headers, {})).merge(headers).merge('Accept' => 'application/json')
      body = with_extra_body(body, request_options[:extra_body]) if raw.nil?
      unless body.nil?
        raw = JSON.generate(body)
        headers['Content-Type'] = 'application/json'
      end
      raw = UploadBody.new(raw) if raw && !raw.is_a?(UploadBody)
      if raw&.size
        headers['Content-Length'] = raw.size.to_s
      elsif raw
        headers['Transfer-Encoding'] = 'chunked'
      end
      key = request_options[:idempotency_key] || (SecureRandom.uuid if idempotent)
      headers['Idempotency-Key'] = Internal.check_idempotency_key(key) if key
      limit = request_options.fetch(:max_response_bytes, @max_response_bytes)
      deadline = request_options.fetch(:upload_timeout, @upload_timeout) if upload
      execute(method, url, headers, raw, request_options, deadline: deadline) { |response| parse(method, response, limit, key, any_body:) }
    end

    # A JSON body with the caller's `extra_body` fields added.
    def with_extra_body(body, extra)
      return body if extra.nil? || extra.empty? || !(body.nil? || body.is_a?(Hash))

      (body || {}).merge(extra.transform_keys(&:to_s))
    end

    # Sends a CDN request, retrying like an API read, and returns the last response rather than
    # raising an error status. With a block, yields the streaming {Response} and returns the block's
    # value; otherwise returns the response with its body read. `authenticate: false` sends no API
    # key, as a browser would.
    def cdn(method, url, headers, request_options, authenticate: true, &block)
      limit = request_options.fetch(:max_response_bytes, nil)
      execute(method, url, headers, nil, request_options, allow_http_errors: true, authenticate: authenticate) do |response|
        next response.tap { response.body(limit: limit) } unless block

        streaming = Response.new(status: response.status, headers: response.headers) do |&sink|
          response.each_chunk { |chunk| invoke_callback { sink.call(chunk) } }
        end
        invoke_callback { block.call(streaming) }
      end
    end

    # Fetches JSON from the CDN without the API key, as a browser would, and returns it parsed. An
    # error status raises the error the CDN's body names, such as `signed-url/expired`.
    def cdn_json(url)
      execute('GET', url, { 'Accept' => 'application/json' }, nil, {}, authenticate: false) do |response|
        parse('GET', response, @max_response_bytes)
      end
    end

    # Resolves lens definitions, sending only definitions this client has not saved before, at most
    # ServerClient::ENSURE_LENSES_MAX_PER_REQUEST per request, in order. Calls are serialized, so concurrent calls
    # for the same definitions send them once.
    def ensure_lenses(lenses, request_options)
      if !lenses.is_a?(Array) || lenses.empty? || lenses.any? { |lens| !lens.is_a?(Hash) || lens['identifier'].to_s.empty? }
        raise Internal.invalid('At least one lens with an identifier is required')
      end

      @lens_lock.synchronize do
        keys = lenses.map { |lens| lens_key(lens) }
        missing = keys.zip(lenses).to_h.reject { |key, _| @lenses.key?(key) }
        # A key belongs to one request: when the lenses take several, request n carries `<key>:chunk-<n>`.
        key = request_options[:idempotency_key]
        split = missing.size > ServerClient::ENSURE_LENSES_MAX_PER_REQUEST
        if split && key && key.length > Assets::MAX_SPLIT_IDEMPOTENCY_KEY_LENGTH
          raise Internal.invalid("idempotency_key can have at most #{Assets::MAX_SPLIT_IDEMPOTENCY_KEY_LENGTH} characters " \
                                 'for lenses sent in several requests')
        end
        missing.each_slice(ServerClient::ENSURE_LENSES_MAX_PER_REQUEST).with_index(1) do |slice, number|
          chunk = slice.to_h
          options = split && key ? request_options.merge(idempotency_key: "#{key}:chunk-#{number}") : request_options
          returned = request('PUT', project('lenses'), body: { 'lenses' => chunk.values }, request_options: options)
          returned = returned['lenses'] if returned.is_a?(Hash)
          unless lenses_match?(returned, chunk.values)
            raise InvalidResponseError.new(SdkErrorCodes::INVALID_RESPONSE, 'Unexpected lens response')
          end

          # A changed lens replaces the cached definition with the same identifier.
          chunk.keys.zip(returned).each do |key, lens|
            @lenses.delete_if { |_, saved| saved['identifier'] == lens['identifier'] }
            @lenses[key] = lens
          end
        end
        keys.map do |key|
          raise InvalidResponseError.new(SdkErrorCodes::INVALID_RESPONSE, 'CalmLens did not return a lens') unless @lenses.key?(key)

          JSON.parse(JSON.generate(@lenses[key]))
        end
      end
    end

    # Drops the cached definitions of the lenses the block selects, which lenses.create, update
    # and delete changed, so ensure_lenses sends their definitions again.
    def forget_lenses(&selected)
      @lens_lock.synchronize { @lenses.delete_if { |_, lens| selected.call(lens) } }
    end

    def headers_for(extra, authenticate: true)
      headers = extra.reject do |name, _|
        %w[x-api-key user-agent x-calmlens-client authorization].include?(name.downcase)
      end
      headers = headers.merge('User-Agent' => @user_agent, 'X-CalmLens-Client' => CLIENT_HEADER)
      authenticate ? headers.merge('X-Api-Key' => @api_key) : headers
    end

    private

    # The fields that identify a lens definition, as canonical JSON: an unset description or
    # transform is the same definition as an explicit null, and an unset `active` as `true`. An unset
    # `renderOnUpload` keeps the lens's setting, so it isn't the same definition as `false`.
    def lens_key(lens)
      fields = %w[identifier name description type transform renderOnUpload].to_h { |key| [key, lens[key]] }
      fields['active'] = lens.fetch('active', true)
      JSON.generate(canonical(fields))
    end

    def canonical(value)
      case value
      when Hash then value.sort_by { |key, _| key.to_s }.to_h { |key, item| [key.to_s, canonical(item)] }
      when Array then value.map { |item| canonical(item) }
      else value
      end
    end

    # Whether the saved lenses line up, one for one and in order, with the definitions that were sent.
    def lenses_match?(returned, sent)
      returned.is_a?(Array) && returned.size == sent.size &&
        returned.zip(sent).all? { |saved, definition| saved.is_a?(Hash) && saved['identifier'] == definition['identifier'] }
    end

    # Sends a request, retrying transport failures, timeouts, 429, 500, 502–504 and
    # `idempotency/request-in-progress` when it is safe to repeat: reads, and requests with an
    # `Idempotency-Key` whose body can be sent again. Redirects are never followed.
    def execute(method, url, headers, body, request_options, allow_http_errors: false, deadline: nil, authenticate: true, &handler)
      retries = request_options.fetch(:max_retries, @max_retries)
      retryable = retries.positive? && (%w[GET HEAD].include?(method) || headers.key?('Idempotency-Key')) &&
                  (body.nil? || body.replayable?)
      request = Transport::Request.new(method: method, url: url, headers: headers_for(headers, authenticate: authenticate),
                                       body: body&.content,
                                       open_timeout: request_options.fetch(:open_timeout, @open_timeout),
                                       timeout: request_options.fetch(:timeout, @timeout))
      limit = request_options.fetch(:max_response_bytes, @max_response_bytes)
      deadline_at = request_options[:deadline_at]
      attempt = 0
      loop do
        body&.rewind if attempt.positive?
        context = { again: retryable && attempt < retries, attempt: attempt, limit: limit, deadline_at: deadline_at,
                    deadline: attempt_deadline(request, request_options, deadline, deadline_at),
                    allow_http_errors: allow_http_errors, started: Process.clock_gettime(Process::CLOCK_MONOTONIC),
                    authenticate: authenticate }
        outcome, value = observed_attempt(request, context, &handler)
        return value if outcome == :ok

        pause(value)
        attempt += 1
      end
    rescue CallerError => e
      raise if Thread.current[:calmlens_resource_call]

      raise e.error
    end

    # The whole-attempt limit in seconds, none without an upload timeout or a call deadline. The
    # call's deadline also shortens the attempt's connect and read timeouts, and once it has passed
    # no attempt starts.
    def attempt_deadline(request, request_options, upload_deadline, deadline_at)
      return upload_deadline unless deadline_at

      remaining = deadline_at - monotonic
      raise TimeoutError.new(SdkErrorCodes::TIMEOUT, "The call's deadline passed") unless remaining.positive?

      request.open_timeout = [request_options.fetch(:open_timeout, @open_timeout), remaining].min
      request.timeout = [request_options.fetch(:timeout, @timeout), remaining].min
      [upload_deadline, remaining].compact.min
    end

    # Whether a retry after `delay` seconds would start before the call's deadline.
    def in_time?(context, delay) = context[:deadline_at].nil? || monotonic + delay < context[:deadline_at]

    # One attempt, reported to the hook and logger: `[:ok, result]` or `[:retry, seconds]`; an error
    # that won't be retried is raised.
    def observed_attempt(request, context, &)
      log(:debug) do
        "calmlens: sending #{request.method} #{loggable_path(request.url,
                                                             context[:authenticate]) || '[cdn]'} attempt=#{context[:attempt] + 1}"
      end
      begin
        outcome, value = send_attempt(request, context, &)
      rescue Error => e
        observe(request, context, nil, e)
        raise
      end
      if outcome == :error
        delay = http_delay(value.retry_after, context[:attempt])
        unless context[:again] && delay <= ServerClient::RETRY_AFTER_MAX && value.retryable? && in_time?(context, delay)
          observe(request, context, nil, value)
          raise value
        end

        context[:error] = value
        outcome = :retry
        value = delay
      end
      observe(request, context, outcome == :retry ? value : nil, context[:error])
      [outcome, value]
    end

    # Reports one attempt to the `on_request` hook and the logger, never the API key, bodies or a
    # CDN URL, which may be signed, and gives `error` the attempt's timing.
    def observe(request, context, delay, error)
      duration_ms = ((Process.clock_gettime(Process::CLOCK_MONOTONIC) - context[:started]) * 1000).round(3)
      timing = ServerTiming.parse(context[:server_timing]) unless error&.local?
      overhead = ServerTiming.client_overhead_ms(duration_ms, timing)
      error&.record_timing(timing, overhead)
      if error.nil? && delay.nil? && context[:last_response]
        Thread.current[@last_response_key] = context[:last_response].with(server_timing: timing, client_overhead_ms: overhead)
      end
      return unless @on_request || @logger

      event = { operation: Thread.current[:calmlens_operation], method: request.method, delay_ms: delay && (delay * 1000).round,
                path: loggable_path(request.url, context[:authenticate]), attempt: context[:attempt] + 1,
                status: context[:status] || error&.status, request_id: context[:request_id] || error&.request_id,
                error_code: error&.code, duration_ms: duration_ms, server_timing: timing, client_overhead_ms: overhead }
      invoke_callback { @on_request.call(event) } if @on_request
      log(:info) do
        outcome = if delay
                    "retrying in #{delay}s"
                  else
                    (error ? "failed with #{error.code}" : 'done')
                  end
        "calmlens: #{event[:operation] || request.method} #{event[:method]} #{event[:path] || '[cdn]'} " \
          "status=#{event[:status].inspect} attempt=#{event[:attempt]} duration=#{event[:duration_ms].round}ms " \
          "#{timing&.summary(overhead)}request_id=#{event[:request_id].inspect} #{outcome}"
      end
    end

    # The path of an API request, without its query; nil for a CDN URL without the API key, which may be signed.
    def loggable_path(url, authenticate)
      authenticate ? URI(url).path : nil
    rescue URI::Error
      nil
    end

    def log(level, &)
      return unless @logger
      return if level == :debug && @log_level != 'debug'

      invoke_callback { @logger.public_send(level, &) }
    end

    # Runs a user-supplied callback (`on_request`, streaming block, logger) so any StandardError it
    # raises escapes transport and {Resource#call} error-wrapping unchanged.
    def invoke_callback
      outer = Thread.current[:calmlens_resource_call]
      Thread.current[:calmlens_resource_call] = nil
      yield
    rescue CallerError
      raise
    rescue StandardError => e
      raise CallerError, e
    ensure
      Thread.current[:calmlens_resource_call] = outer
    end

    # One attempt: `[:ok, result]`, `[:error, error]` for an error response, or `[:retry, seconds]`.
    # A response returned to the caller (or its streaming block) is never retried.
    def send_attempt(request, context, &handler)
      delivered = false
      within(context[:deadline]) do
        send_request(request) do |response|
          context[:status] = response.status
          context[:request_id] = response.headers['x-request-id']
          context[:server_timing] = response.headers['server-timing']
          raise redirect_error(response) if redirect?(response)

          if context[:allow_http_errors] && !response.success?
            delay = http_delay(Error.parse_retry_after(response.headers['retry-after']), context[:attempt])
            retry_status = RETRYABLE_STATUSES.include?(response.status) && delay <= ServerClient::RETRY_AFTER_MAX
            next [:retry, delay] if context[:again] && retry_status && in_time?(context, delay)
          end
          next [:error, http_error(response, context[:limit], request)] unless response.success? || context[:allow_http_errors]

          previous_last = Thread.current[@last_response_key]
          result = handler.call(response)
          context[:last_response] = Thread.current[@last_response_key] unless Thread.current[@last_response_key].equal?(previous_last)
          delivered = true
          [:ok, result]
        end
      end
    rescue Error => e
      delay = backoff(context[:attempt])
      raise unless context[:again] && !delivered && e.retryable? && in_time?(context, delay)

      context[:error] = e
      [:retry, delay]
    end

    # Runs one attempt within its deadline, when it has one.
    def within(deadline, &)
      deadline ? ::Timeout.timeout(deadline, &) : yield
    rescue ::Timeout::Error => e
      raise TimeoutError.new(SdkErrorCodes::TIMEOUT, 'Request timed out'), cause: e
    end

    def send_request(request, &handler)
      yielded = false
      result = nil
      returned = @transport.call(request) do |response|
        yielded = true
        result = handler.call(response)
      end
      if yielded
        result
      else
        handler.call(returned.is_a?(Response) ? returned : adapt(returned))
      end
    rescue Error
      raise
    rescue ::Timeout::Error => e
      raise TimeoutError.new(SdkErrorCodes::TIMEOUT, 'Request timed out'), cause: e
    rescue *Transport::ERRORS => e
      raise ConnectionError.new(SdkErrorCodes::TRANSPORT_ERROR, "Request failed: #{e.message}"), cause: e
    rescue ArgumentError, URI::Error => e
      raise InvalidArgumentError.new(SdkErrorCodes::INVALID_ARGUMENT, e.message), cause: e
    end

    # Accepts any response object with a status (or code), headers and body.
    def adapt(value)
      raise InvalidResponseError.new(SdkErrorCodes::INVALID_RESPONSE, 'The transport returned no response') if value.nil?

      status = value.respond_to?(:status) ? value.status : value.code
      headers = value.respond_to?(:to_hash) ? value.to_hash : (value.respond_to?(:headers) && value.headers) || {}
      Response.new(status: status, headers: headers, body: value.body.to_s)
    end

    # A redirect the SDK must not follow: it would send the API key to another origin.
    def redirect?(response) = response.status.between?(300, 399) && response.headers.key?('location')

    def redirect_error(response)
      Error.build(SdkErrorCodes::HTTP_ERROR, "Unexpected redirect (HTTP #{response.status})", status: response.status,
                                                                                              headers: response.headers)
    end

    # Exponential backoff with jitter: half the delay is fixed, the other half random.
    def backoff(attempt)
      delay = [@retry_base_delay * (2**attempt), @max_retry_delay].min
      ((delay / 2.0) + (rand * delay / 2.0)).round(3)
    end

    def http_delay(retry_after, attempt) = retry_after.nil? ? backoff(attempt) : retry_after

    def read(response, limit)
      declared = response.content_length
      raise too_large(response, limit) if declared && declared > limit

      response.body(limit: limit)
    rescue InvalidResponseError => e
      raise e unless e.code == SdkErrorCodes::RESPONSE_TOO_LARGE

      raise too_large(response, limit)
    end

    def too_large(response, limit)
      InvalidResponseError.new(SdkErrorCodes::RESPONSE_TOO_LARGE, "Response body exceeds #{limit} bytes",
                               status: response.status, headers: response.headers)
    end

    # The parsed JSON body. With `any_body`, a body whose Content-Type isn't JSON, or that doesn't
    # parse as JSON, is returned as its text instead (binary when it isn't UTF-8).
    def parse(method, response, limit, idempotency_key = nil, any_body: false)
      Thread.current[@last_response_key] = LastResponse.new(status: response.status, headers: response.headers.dup.freeze,
                                                            request_id: response.request_id, idempotency_key: idempotency_key)
      text = read(response, limit).dup.force_encoding(Encoding::UTF_8)
      return nil if text.empty? && (response.status == 204 || method == 'DELETE')

      any_body ? Internal.raw_body(text, response.content_type) : JSON.parse(text)
    rescue JSON::ParserError, EncodingError
      raise InvalidResponseError.new(SdkErrorCodes::INVALID_RESPONSE, "Invalid JSON response (HTTP #{response.status})",
                                     status: response.status, headers: response.headers)
    end

    # The error for a non-2xx response: the API's code and details, or `sdk/http-error`, with the
    # body as received. A CDN request's URL is left out: a signed URL grants access.
    def http_error(response, limit, request)
      text = read(response, limit).dup.force_encoding(Encoding::UTF_8)
      where = { body: text, http_method: request.method, url: (request.url if request.url.start_with?(@base_url)) }
      data = begin
        JSON.parse(text)
      rescue JSON::ParserError, EncodingError
        nil
      end
      unless data.is_a?(Hash) && data['code'].is_a?(String)
        return Error.build(SdkErrorCodes::HTTP_ERROR, "HTTP #{response.status}", status: response.status,
                                                                                 headers: response.headers, **where)
      end

      # The X-Request-Id header, or the body's `requestId` when a proxy dropped the header.
      request_id = response.headers['x-request-id'] || (data['requestId'] if data['requestId'].is_a?(String))
      message = data['message'].is_a?(String) ? data['message'] : nil
      details = data['details'].is_a?(Hash) ? data['details'] : nil
      Error.build(data['code'], message, status: response.status, details: details, headers: response.headers,
                                         request_id: request_id, trace_id: (data['traceId'] if data['traceId'].is_a?(String)), **where)
    rescue InvalidResponseError => e
      e
    end
  end
  private_constant :Session

  # The idempotency keys of uploads in parts a client started that did not finish (an error or
  # cancellation), the most recent {LIMIT}, so a later call with the key first asks the API which
  # parts it has. A generated key never comes back. Safe to share across threads.
  class InterruptedUploads
    LIMIT = 1000

    def initialize
      @keys = {}
      @lock = Mutex.new
    end

    # Runs an upload under `key`, yielding whether an earlier upload under it was interrupted. The
    # key is remembered unless the block returns.
    def track(key)
      finished = false
      result = yield(@lock.synchronize { @keys.key?(key) })
      finished = true
      result
    ensure
      remember(key, finished)
    end

    private

    def remember(key, finished)
      @lock.synchronize do
        @keys.delete(key)
        next if finished

        @keys[key] = true
        @keys.shift while @keys.size > LIMIT
      end
    end
  end
  private_constant :InterruptedUploads
end
