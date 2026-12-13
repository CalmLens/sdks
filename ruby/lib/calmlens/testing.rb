# frozen_string_literal: true

require 'json'
require 'securerandom'
require 'uri'
require_relative '../calmlens'
require_relative 'testing/fake_api'
require_relative 'testing/test_inputs'

module CalmLens
  # An offline client for tests. Calls run the real client's validation, encoding, retries and
  # error handling, then reach an in-memory stand-in for the API and CDN instead of the network.
  #
  # By default the stand-in is stateful: uploads create assets you can retrieve, list, filter,
  # search, move and delete, folders and hash lists behave like the API's, the CDN serves stored bytes, and errors use
  # the API's codes, HTTP statuses and body shape. It does not classify content: the `moderate:`
  # callback decides each upload and retry with a status or a {MockDecision}, and the events
  # feed gets the pipeline's `asset.uploaded`, `asset.classified`, `asset.<status>` and `asset.failed`
  # events. Without it, queued uploads stay `pending` until {#complete_processing} and the rest are
  # `allowed`. Content retention follows upload, uploader and project settings; when disabled, content is removed
  # once classification is `completed`, as in the API.
  # A `purged` outcome removes the content with reason `policy`. The CDN answers like the real one:
  # `asset/not-found` (404) for removed content, as for an unknown asset,
  # `asset/not-available` (403) for blocked, purged or failed content,
  # `viewer/age-confirmation-required` (403) for an age-restricted asset without
  # `viewer_claims: {age_confirmed: true}`, whatever the key, and `auth/permission-denied` (403)
  # for a private asset unless `api_key` comes from {.create_api_key} with an `assets:download`
  # grant (the default key has no grants), or the URL is signed: {CDN#sign_asset_url} signs
  # `{cdn_base_url}/assets/{project_id}/sig_…` with the mock's API key, as against the API, and the
  # mock's CDN checks the grant as the CDN does, serving `original` only when signed for it. {#fetch_cdn} loads such a URL
  # without the API key, as a browser would; without the key or a grant, a private asset answers
  # as an unknown one does, `asset/not-found` (404) whatever its state, including its placeholder
  # and display info. {#decide} applies a reviewer's decision, and {Assets#wait_for_decision} takes no real
  # time: a pending asset times out at once.
  # Filters join comparisons with `;` (and), which binds tighter than `,` (or), and group them with
  # `( … )`; list cursors resume after the last item returned. {Assets#search} is the API's keyword
  # search: every query word (case-insensitive, up to 8) must match a searchable field (the name,
  # tags, automatic tags and alt text at the start of a word, the others anywhere), which
  # includes a text asset's own words (or OCR text) while its content is stored, and results carry
  # the API's `score` and `matchedFields`, ranked by score and then newest first.
  #
  # To script exact responses, enqueue them: queued responses and errors are used first, in order,
  # before the stand-in answers.
  #
  # @example
  #   mock = CalmLens::MockServerClient.new(moderate: ->(input) { input.content.text&.include?('spam') ? 'blocked' : 'allowed' })
  #   asset = mock.assets.classify(name: 'note', content: {plain_text: 'hi', type: 'text/plain'})
  #   mock.assets.retrieve(asset['id']).dig('classification', 'moderation', 'decision') # => "allowed"
  #   mock.enqueue(status: 503, body: {code: 'search/unavailable', message: 'Try again'})
  class MockServerClient < ServerClient
    # A request the mock received.
    #
    # `path` is relative to `base_url` for API calls (`/projects/<id>/assets`, without `/v1`) and to
    # `cdn_base_url` for CDN requests, with each segment decoded. `query` holds the decoded query
    # string; an upload's holds only transport values (`wait`, `contentType`, sizes and part
    # numbers). `headers` holds the headers sent by lowercase name, such as
    # `headers['idempotency-key']`. `body` is the bytes sent (streams are read), or nil: JSON text, including a text
    # upload (`{name, ..., content: {plainText, type}}`), an upload form, or a later part's bytes.
    # `status` is the HTTP status the mock answered with, or nil when the request failed without a
    # response.
    Request = Struct.new(:method, :url, :path, :query, :headers, :body, :status, keyword_init: true) do
      # @return [Object] the body parsed as JSON.
      def json = body && JSON.parse(body)

      # An upload form's asset fields and file: `{'options' => Hash, 'file' => String}`, the file as
      # UTF-8 text for a `text/*` content type and binary otherwise; nil for any other body.
      # @return [Hash, nil]
      def form
        type = headers['content-type']
        options, file = Testing::FakeAPI.upload_form(body, type)
        return nil unless options

        text = query['contentType'].to_s.downcase.start_with?('text/')
        { 'options' => JSON.parse(options), 'file' => text ? file.dup.force_encoding(Encoding::UTF_8) : file }
      end
    end

    # @return [Testing::State] the stored assets, folders, content and events.
    attr_reader :state

    # The prefix of mock API keys made by {.create_api_key}.
    API_KEY_PREFIX = 'sk_test_'
    # The ID of every mock API key: the `id` of the `actor` of the events its requests record and of
    # the `decided_by` of its {Assets#decide} reviews, where CalmLens gives your key's own ID.
    API_KEY_ID = Testing::FakeAPI::API_KEY_ID
    # Simulated failures for {#fail_next_request}, besides API error codes and exceptions.
    REQUEST_FAILURES = %w[transport-error timeout].freeze
    # The methods {#fail_next_request} can target, by resource. Iterators are their list calls.
    OPERATIONS = { assets: %i[search list retrieve retrieve_by_external_id list_children list_versions find_similar list_timeline update
                              create classify upload_part move classify_features retry complete_bundle decide request_review wait_for_decision
                              remove_content delete restore rollback batch],
                   folders: %i[list retrieve create update delete move],
                   authors: %i[list retrieve update delete list_signals export delete_avatar update_profile end_sessions],
                   sites: %i[list create retrieve update delete list_assets list_authors list_uploaders create_picker_token
                             import_comments],
                   domains: %i[list create retrieve update delete],
                   comment_threads: %i[list retrieve update],
                   comments: %i[list retrieve update],
                   hash_lists: %i[list retrieve create update delete list_entries add_entry remove_entry],
                   policies: %i[list retrieve retrieve_assigned create update reset upgrade set_automatic_updates delete
                                assign],
                   lenses: %i[list create retrieve update delete],
                   uploaders: %i[list ensure delete],
                   project_settings: %i[get update patch],
                   metadata_fields: %i[list ensure delete],
                   text: %i[classify], events: %i[list retrieve_asset],
                   cdn: %i[serve get_asset_info] }.freeze
    private_constant :OPERATIONS
    # The operation names {#fail_next_request} accepts, in their camelCase form.
    OPERATION_NAMES = (OPERATIONS.flat_map do |resource, methods|
      methods.map { |name| "#{Internal.camelize(resource)}.#{Internal.camelize(name)}" }
    end + %w[ensureLens ensureLenses]).freeze
    private_constant :OPERATION_NAMES

    # A mock API key carrying permission grants, such as
    # `[{ actions: ['assets:download'], folderId: nil, includeSubfolders: true }]` for CDN reads of
    # private and age-restricted assets.
    # @param grants [Array<Hash>] snake_case keys are converted.
    # @return [String]
    def self.create_api_key(grants = [])
      API_KEY_PREFIX + [JSON.generate(Internal.normalize(grants))].pack('m0').tr('+/', '-_').delete('=')
    end

    # The grants a key from {.create_api_key} carries; none for any other key.
    # @api private
    def self.grants_of(api_key)
      return [] unless api_key.start_with?(API_KEY_PREFIX)

      encoded = api_key.delete_prefix(API_KEY_PREFIX).tr('-_', '+/')
      grants = JSON.parse("#{encoded}#{'=' * (-encoded.size % 4)}".unpack1('m0'))
      grants.is_a?(Array) ? grants.grep(Hash) : []
    rescue ArgumentError, JSON::ParserError
      []
    end

    # Signs an upload token like {UploadTokens#sign}, with the same checks, at a fixed time and with
    # a fixed nonce, so tests can compare exact tokens.
    # @param api_key [String]
    # @param options [Hash] the options of {UploadTokens#sign}
    # @param now [Integer] the signing time in milliseconds since the Unix epoch
    # @param nonce [String]
    # @return [SignedUploadToken]
    def self.sign_upload_token(api_key, options, now:, nonce:)
      UploadTokens.sign_at(api_key, options, now: now, nonce: nonce)
    rescue KeyError, TypeError, ArgumentError, JSON::GeneratorError, EncodingError => e
      raise InvalidArgumentError.new(SdkErrorCodes::INVALID_ARGUMENT, e.message), cause: e
    end

    # Signs a commenter token like {CommenterTokens#sign}, with the same checks, at a fixed time, so
    # tests can compare exact tokens.
    # @param api_key [String]
    # @param options [Hash] the options of {CommenterTokens#sign}
    # @param now [Integer] the signing time in milliseconds since the Unix epoch
    # @return [SignedCommenterToken]
    def self.sign_commenter_token(api_key, options, now:)
      CommenterTokens.sign_at(api_key, options, now: now)
    rescue KeyError, TypeError, ArgumentError, JSON::GeneratorError, EncodingError => e
      raise InvalidArgumentError.new(SdkErrorCodes::INVALID_ARGUMENT, e.message), cause: e
    end

    # Signs an asset URL like {CDN#sign_asset_url}, with the same checks, at a fixed time, so tests
    # can compare exact URLs. It sends nothing.
    # @param api_key [String]
    # @param options [Hash] the options of {CDN#sign_asset_url}
    # @param project_id [String] the client's project, used unless `options` names another
    # @param now [Integer] the signing time in milliseconds since the Unix epoch
    # @param cdn_base_url [String]
    # @return [SignedAssetUrl]
    def self.sign_asset_url(api_key, options, project_id:, now:, cdn_base_url: DEFAULT_CDN_BASE_URL)
      raise Internal.invalid('now must be an Integer') unless now.is_a?(Integer)

      client = ServerClient.new(api_key: api_key, project_id: project_id, cdn_base_url: cdn_base_url,
                                transport: ->(_request) { raise Internal.invalid('sign_asset_url sends no request') })
      client.cdn.instance_variable_set(:@clock, -> { now })
      client.cdn.sign_asset_url(**options)
    end

    BASE62 = [*'0'..'9', *'A'..'Z', *'a'..'z'].join.freeze
    private_constant :BASE62

    # A new ID like the API's: `prefix`, `_` and 20 base62 characters from a CSPRNG (bytes 248 to
    # 255 are drawn again, so every character is equally likely).
    # @api private
    def self.new_id(prefix)
      body = +''
      SecureRandom.random_bytes(40).each_byte { |byte| body << BASE62[byte % 62] if byte < 248 } while body.size < 20
      "#{prefix}_#{body[0, 20]}"
    end

    # A clock in epoch milliseconds that follows the system time but never repeats or goes back.
    # @api private
    def self.monotonic_clock
      last = 0
      lock = Mutex.new
      -> { lock.synchronize { last = [(Time.now.to_f * 1000).to_i, last + 1].max } }
    end

    # @param project_id [String] `project-1` by default.
    # @param api_key [String] a key from {.create_api_key}; the default has no grants.
    # @param now [#call] returns the current time in epoch milliseconds. The default clock reads the
    #   system time but advances at least 1 ms per reading, so records made in a row have strictly
    #   increasing `createdAt` and order predictably. A clock you pass is used as is.
    # @param create_id [#call] receives the prefix of the kind of object (`asset`, `batch`, `evt`,
    #   `fldr`, `hl`, `hle`, `lens`, `pol`, `upl`, `rev`, `site`, `dom`, `cthr`, `cmt` or `cmtr`) and returns a new ID. The default is
    #   like the API's: the prefix, `_` and 20 random base62 characters, such as
    #   `asset_e5Gm2Rk8XqT3wLp9VbN4`.
    # @param moderate [#call, nil] decides each asset the mock moderates. It receives a
    #   {MockModerationInput} (the stored asset, its content, the trigger and whether the API would
    #   queue the work) and returns a status from {MockDecision::STATUSES} or a {MockDecision}. It is
    #   called on uploads (`assets.create`, `assets.classify`, `text.classify` and a final part:
    #   trigger `upload`), `assets.retry` (`retry`) and {#complete_processing} without a decision
    #   (`complete`). `pending` leaves the asset processing.
    #   Without it, queued work other than `complete` stays `pending` and the rest is `allowed`. It
    #   runs while the mock handles a request, so it must not call the mock.
    # @param complete_processing [Boolean] `true`: queued uploads and retries finish processing
    #   before the mock answers the next request, as {#complete_processing} would finish them, so
    #   {Assets#wait_for_decision} and polling see their decision without a call to
    #   {#complete_processing}. The upload itself still answers `processing`.
    # @param max_retries [Integer] retries after a retryable failure; 0 by default, so a simulated
    #   failure reaches the caller.
    # @param options [Hash] other {ServerClient#initialize} settings, such as `part_size_bytes`, except
    #   `api_key` and `transport`.
    #   Retries and decision checks wait no real time.
    def initialize(project_id: 'project-1', api_key: MockServerClient.create_api_key, base_url: 'https://api.calmlens.invalid/v1',
                   cdn_base_url: 'https://cdn.calmlens.invalid/v1', now: MockServerClient.monotonic_clock,
                   create_id: ->(prefix) { MockServerClient.new_id(prefix) }, moderate: nil, complete_processing: false,
                   max_retries: 0, **)
      raise Internal.invalid('moderate must respond to call') unless moderate.nil? || moderate.respond_to?(:call)

      @mock_lock = Mutex.new
      @queue = []
      @received = []
      @failures = []
      super(api_key: api_key, project_id: project_id, base_url: base_url, cdn_base_url: cdn_base_url, max_retries: max_retries,
            **, transport: method(:receive))
      @fake = Testing::FakeAPI.new(project_id: project_id, base_url: self.base_url, cdn_base_url: self.cdn_base_url,
                                   now: now, create_id: create_id, moderate: moderate, api_key: api_key,
                                   grants: MockServerClient.grants_of(api_key))
      @fake.completes_processing = complete_processing == true
      @state = @fake.state
      # Retries and decision checks advance this clock instead of sleeping.
      @waited = 0.0
      @session.use_clock(monotonic: -> { @mock_lock.synchronize { @waited } },
                         pause: ->(seconds) { @mock_lock.synchronize { @waited += seconds } })
      @cdn.instance_variable_set(:@clock, now)
      @fake.advance = ->(seconds) { @waited += seconds }
    end

    # Applies a reviewer's decision to a stored asset, as the portal or API would: the moderation
    # status changes (`purged` also removes the content), a `decided` entry whose `actor` is a `user`
    # joins `classification.moderation.history`, an `asset.<decision>` event whose `actor` is a `user`
    # joins the events feed, and a waiting `pendingReview` is settled. When the asset's review waits
    # in the queue, the reviewer settles it as the queue does: a decision the asset already has (or
    # one it can't take yet) only records the review, with no `asset.<decision>` event, and either
    # way `asset.review-completed` follows.
    # @param asset_id [String]
    # @param decision [String] `allowed`, `limited`, `age-restricted`, `blocked` or `purged`
    # @return [Asset]
    # @raise [APIError] `asset/not-found` for an unknown asset
    # @raise [InvalidArgumentError] for any other decision, such as `pending` or `failed`
    def decide(asset_id, decision)
      Asset.new(@mock_lock.synchronize { @fake.decide(asset_id, decision) } || raise(not_found))
    end

    # Finishes processing an asset as the moderation pipeline would: with `decision`, or else what
    # `moderate:` answers for the `complete` trigger (`allowed` without it). A decision adds the
    # `asset.classified` and automated `asset.<status>` events (or `asset.failed`); `pending` leaves
    # the asset processing. It records no manual review.
    # @param asset_id [String]
    # @param decision [String, MockDecision, nil] a status from {MockDecision::STATUSES} or a {MockDecision}
    # @return [Asset]
    # @raise [APIError] `asset/not-found` for an unknown asset
    # @raise [InvalidArgumentError] when the asset isn't processing, or for an unknown decision
    def complete_processing(asset_id, decision = nil)
      Asset.new(@mock_lock.synchronize { @fake.complete_processing(asset_id, decision) } || raise(not_found))
    end

    # Receives an upload through an uploader as if a browser sent it, for testing what your
    # server does with uploads it never makes itself (its `asset.*` events, webhooks or lookups).
    # Like the API, an uploader with `access: 'token'` needs an `upload_token` from
    # {UploadTokens#sign}, each token uploads one asset, and the asset takes the token's external
    # ID. The uploader's site, folder, visibility, processing options, accepted types and size limit
    # apply.
    # It arrives as a file, as browsers send them: a UTF-8 String is a `text/plain` file unless
    # `content_type` says otherwise.
    # @param uploader_id [String]
    # @param content [String] the file's bytes
    # @param name [String] the file name
    # @param content_type [String, nil] `text/plain` for UTF-8 content, else `application/octet-stream`
    # @param upload_token [String, nil]
    # @param wait [Boolean] false queues it, as `?wait=false` does
    # @return [Asset]
    # @raise [APIError] the API's errors, such as `uploader/token-required` or `upload-token/used`
    # @raise [InvalidArgumentError] without a name or String content
    def receive_uploader_upload(uploader_id, content, name:, content_type: nil, upload_token: nil, wait: true)
      raise Internal.invalid('name is required') unless name.is_a?(String) && !name.empty?
      raise Internal.invalid('content must be a String') unless content.is_a?(String)

      binary = content.encoding == Encoding::BINARY
      type = content_type || (binary ? 'application/octet-stream' : 'text/plain')
      data = binary ? content.dup : content.encode(Encoding::UTF_8).b
      Asset.new(@mock_lock.synchronize { @fake.receive_uploader_upload(uploader_id, data, name, type, upload_token, !wait) })
    rescue Testing::Failure => e
      status = e.status || ErrorCodes::STATUSES.fetch(e.code, 400)
      raise APIError.class_for(status).new(e.code, e.message, details: e.details, status: status)
    end

    # Changes the grants of the mock's API key, as editing the key in the portal would: later
    # requests, such as {CDN#serve}, use them. The key itself stays the same, so idempotency keys it
    # used still replay.
    # @param grants [Array<Hash>] like {.create_api_key}'s
    def api_key_grants=(grants)
      normalized = JSON.parse(JSON.generate(Internal.normalize(grants)))
      @mock_lock.synchronize { @fake.grants = normalized }
    end

    # Makes the next request (or the next one `operation` sends) fail instead of running, as if it
    # never completed, or the next `times` of them. A request takes the oldest queued failure that
    # matches it, using up one of its `times`, so a client retry takes the same failure again until
    # it is used up, then the next queued failure or the API.
    # @param failure [String, Exception] `transport-error` (`sdk/transport-error`), `timeout`
    #   (`sdk/timeout`), an API error code such as `upload/limit-exceeded` (answered with its HTTP
    #   status), or an exception for the transport to raise.
    # @param operation [String, nil] a method such as `assets.create`, `assets.upload_part`,
    #   `cdn.serve` or `ensure_lens` (JavaScript names such as `assets.uploadPart` work too).
    # @param times [Integer] how many requests it fails, 1 unless given.
    # @param details [Hash, nil] the API error's `details`, for an API error code.
    # @param retry_after [Integer, nil] whole seconds for the API error's `Retry-After` header.
    # @return [self]
    # @raise [InvalidArgumentError] for an unknown failure or operation, a `times` that isn't a
    #   positive Integer, or a `retry_after` that isn't a whole number of seconds
    def fail_next_request(failure = 'transport-error', operation: nil, times: 1, details: nil, retry_after: nil)
      raise Internal.invalid('times must be a positive whole number') unless times.is_a?(Integer) && times.positive?

      queue_failure(failure, operation: operation, times: times, details: details, retry_after: retry_after)
    end

    # Makes every request (or every one `operation` sends) fail as {#fail_next_request} would, until
    # {#clear_failures}. Queued after other failures, it fails the requests they don't.
    # @return [self]
    def fail_requests(failure = 'transport-error', operation: nil, details: nil, retry_after: nil)
      queue_failure(failure, operation: operation, times: Float::INFINITY, details: details, retry_after: retry_after)
    end

    # Drops every failure {#fail_next_request} and {#fail_requests} queued, so requests reach the
    # in-memory API again.
    # @return [self]
    def clear_failures
      @mock_lock.synchronize { @failures.clear }
      self
    end

    # Makes `url` answer with `content` and its content `type` when a URL upload fetches it, as a
    # site would. The upload then stores that content and is typed by `type`, as an upload of the
    # bytes would be: `image/png` is an image, and `text/html` a website, which stores nothing. A URL
    # not served this way is typed by its path's extension and has no content. Serving a URL again
    # replaces its content.
    # @param url [String] an absolute URL, compared once normalized
    # @param content [String] the bytes, or text sent as UTF-8
    # @param type [String] the `Content-Type` it answers with, such as `image/png`
    # @return [self]
    def serve_url(url, content:, type:)
      @mock_lock.synchronize { @fake.serve_url(url, content, type) }
      self
    end

    # Makes the mock hash an image upload of exactly `content` as `hash`, a PDQ hash, with `quality`,
    # instead of the SHA-256 of its bytes. Hash list entries match hashes up to 31 bits away, as in
    # CalmLens, so a test can make a resized or recompressed copy a near match of a listed image:
    # declare the copy's hash a few bits from the entry's.
    # @param content [String] the image's bytes, or text as UTF-8
    # @param hash [String] 64 hexadecimal characters
    # @param quality [Integer] 0 to 100
    # @return [self]
    # @raise [InvalidArgumentError] `sdk/invalid-argument` for an invalid hash or quality
    def set_perceptual_hash(content, hash, quality: 100)
      @mock_lock.synchronize { @fake.set_perceptual_hash(content, hash, quality) }
      self
    end

    # Fetches a URL of the mock's CDN as a browser would, with a GET and without the API key: a signed
    # asset URL from {CDN#sign_asset_url}, or a public one from {CDN#get_asset_url}. The request is
    # recorded like any other. Error statuses are returned, not raised. A private asset without a
    # grant answers `asset/not-found` (404) whatever its state, including its placeholder and display
    # info.
    # @param url [String]
    # @return [Response] with its body read
    def fetch_cdn(url)
      raise Internal.invalid('url must be a String') unless url.is_a?(String)

      @session.cdn('GET', url, {}, {}, authenticate: false)
    end

    # Queues a JSON response for the next request.
    # @param status [Integer]
    # @param body [Object] encoded as JSON
    # @param headers [Hash{String => String}]
    # @return [self]
    def enqueue(body:, status: 200, headers: {})
      enqueue_raw(status: status, body: JSON.generate(body), headers: { 'content-type' => 'application/json' }.merge(headers))
    end

    # Queues a response with a raw body, such as malformed JSON or binary CDN content.
    # @return [self]
    def enqueue_raw(body:, status: 200, headers: {})
      response = Response.new(status: status, body: body.to_s.dup,
                              headers: { 'x-request-id' => "mock-#{SecureRandom.hex(8)}" }.merge(headers))
      @mock_lock.synchronize { @queue << response }
      self
    end

    # Fails the next request with an exception raised by the transport, such as
    # `Net::ReadTimeout.new` (raised as `sdk/timeout`) or `Errno::ECONNRESET.new`
    # (`sdk/transport-error`). The client wraps it exactly as it wraps real network failures.
    # @return [self]
    def enqueue_error(error)
      @mock_lock.synchronize { @queue << error }
      self
    end

    # Adds an event to the mock's events feed. Fields you omit (`id`, `projectId`, `createdAt`,
    # `severity`, `title`, `facts`, and nil `description`) are filled in, and `actor` is the mock
    # API key (`{ 'type' => 'api-key', 'id' => API_KEY_ID }`) unless you pass one, such as
    # `actor: { type: 'user', id: nil }`. An event with an `asset_id` is about that asset: its
    # `resource` is `{ 'kind' => 'asset', 'id' => asset_id, 'sequence' => n }`, with the asset's next
    # number, which becomes the stored asset's `sequence`; it changes nothing else. Without one,
    # its `resource` is nil.
    # @param event [Hash] at least `type:`; snake_case keys are converted.
    # @return [Event] the stored event
    def enqueue_event(event)
      Event.new(@mock_lock.synchronize { JSON.parse(JSON.generate(@fake.enqueue_event(Internal.normalize(event)))) })
    end

    # @return [Array<Request>] copies of every request received since the mock was created or
    #   {#clear_requests} last ran, oldest first.
    def requests
      @mock_lock.synchronize { @received.map { |request| Request.new(**Marshal.load(Marshal.dump(request.to_h))) } }
    end

    # Forgets the requests recorded so far.
    # @return [self]
    def clear_requests
      @mock_lock.synchronize { @received.clear }
      self
    end

    # @return [Integer] queued responses and errors not used yet.
    def remaining_responses
      @mock_lock.synchronize { @queue.size }
    end

    def inspect = "#<#{self.class.name} project_id=#{project_id.inspect}>"

    private

    def not_found = APIError.class_for(404).new(ErrorCodes::ASSET_NOT_FOUND, 'Asset not found', status: 404)

    # Queues a failure for `times` matching requests, after checking it as {#fail_next_request} says.
    def queue_failure(failure, operation:, times:, details:, retry_after:)
      unless failure.is_a?(Exception) || REQUEST_FAILURES.include?(failure) || ErrorCodes::STATUSES.key?(failure)
        raise Internal.invalid("Unknown failure #{failure.inspect}: use #{REQUEST_FAILURES.join(', ')}, an API error code or an exception")
      end
      unless retry_after.nil? || (retry_after.is_a?(Integer) && retry_after >= 0)
        raise Internal.invalid('retry_after must be a whole number of seconds')
      end
      raise Internal.invalid('details must be a Hash') unless details.nil? || details.is_a?(Hash)
      if !(failure.is_a?(String) && ErrorCodes::STATUSES.key?(failure)) && !(details.nil? && retry_after.nil?)
        raise Internal.invalid('details and retry_after apply only to an API error code')
      end

      name = operation && operation.to_s.split('.').map { |part| Internal.camelize(part) }.join('.')
      if name && !OPERATION_NAMES.include?(name)
        raise Internal.invalid("Unknown operation #{operation.inspect}: use one of #{OPERATION_NAMES.join(', ')}")
      end

      @mock_lock.synchronize do
        @failures << { failure: failure, operation: name, remaining: times, details: details, retry_after: retry_after }
      end
      self
    end

    # The oldest queued failure that matches this request, using up one of its `times`.
    def failure_for(call)
      index = @failures.index { |queued| queued[:operation].nil? || queued[:operation] == call&.dig(:operation) }
      return unless index

      pending = @failures[index]
      pending[:remaining] -= 1
      @failures.delete_at(index) unless pending[:remaining].positive?
      pending
    end

    # Returns the response rather than yielding it: the client accepts either from a transport.
    def receive(request, &)
      body = request.body.respond_to?(:read) ? read_stream(request.body) : request.body&.b
      path, query = Internal.split_url(request.url).last.split('?', 2)
      base = request.url.start_with?("#{cdn_base_url}/") ? URI(cdn_base_url).path : URI(base_url).path
      # The method that sent the request, as on_request names it: calls a method makes count as
      # it, except an upload's later parts (assets.uploadPart) and its read-back (assets.retrieve).
      operation = Thread.current[:calmlens_operation]
      call = operation && { operation: operation }
      @mock_lock.synchronize do
        record = Request.new(method: request.method, url: request.url, path: decode_path(path.delete_prefix(base)),
                             query: URI.decode_www_form(query.to_s).to_h,
                             headers: request.headers.to_h { |name, value| [name.to_s.downcase, value] }, body: body)
        @received << record
        response = answer(request, body, failure_for(call))
        record.status = response.status
        response
      end
    end

    def answer(request, body, failure)
      started = Process.clock_gettime(Process::CLOCK_MONOTONIC)
      api = !request.url.start_with?("#{cdn_base_url}/")
      return timed(fail_request(failure), started) if failure

      queued = @queue.shift
      raise queued if queued.is_a?(Exception)
      return queued if queued

      response = @fake.handle(request.method, request.url, request.headers, body)
      api ? timed(response, started) : response
    end

    # The in-memory API's response with `Server-Timing`, as the API's carry, its total the time the
    # mock took, so `on_request` and errors get `server_timing` and `client_overhead_ms` as live.
    def timed(response, started)
      total = ((Process.clock_gettime(Process::CLOCK_MONOTONIC) - started) * 1000).round(3)
      Response.new(status: response.status, headers: response.headers.merge('server-timing' => "total;dur=#{total}"),
                   body: response.body)
    end

    # Each segment of a request path, percent-decoded.
    def decode_path(path)
      path.split('/', -1).map do |segment|
        segment.b.gsub(/%(\h\h)/) { Regexp.last_match(1).hex.chr }.force_encoding(Encoding::UTF_8)
      end.join('/')
    end

    def fail_request(pending)
      failure = pending[:failure]
      raise failure if failure.is_a?(Exception)
      raise Errno::ECONNRESET, 'Simulated network failure' if failure == 'transport-error'
      raise Net::ReadTimeout, 'Simulated timeout' if failure == 'timeout'

      @fake.error(failure, details: pending[:details] && JSON.parse(JSON.generate(pending[:details])), retry_after: pending[:retry_after])
    end

    def read_stream(io)
      buffer = String.new(encoding: Encoding::BINARY)
      while (chunk = io.read(64 * 1024))
        buffer << chunk
      end
      buffer
    end
  end
end
