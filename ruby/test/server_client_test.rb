# frozen_string_literal: true

require 'minitest/autorun'
require 'calmlens'
require 'calmlens/testing'
require 'net/http'
require 'stringio'
require_relative 'scripted_transport'

class ServerClientTest < Minitest::Test
  include ScriptedTransport

  # An upload form's options (parsed) and file bytes.
  def form_of(request)
    options, file = CalmLens::Testing::FakeAPI.upload_form(drain(request), request.headers['Content-Type'])
    flunk "not an upload form: #{request.headers['Content-Type']}" unless options
    [JSON.parse(options), file]
  end

  def busy(status = 503, code = 'server/unavailable') = [status, %({"code":"#{code}"}), { 'retry-after' => '0' }]

  # Calls Ruby itself refuses (options passed positionally, a missing ID, an extra argument) raise
  # Ruby's own ArgumentError, as the methods' real signatures say; options the method doesn't take
  # raise InvalidArgumentError. Neither sends anything.
  def test_calls_ruby_refuses_raise_argument_errors_and_unknown_options_invalid_argument_errors
    mock = CalmLens::MockServerClient.new
    {
      'lenses.ensure positionally' => -> { mock.lenses.ensure([{ identifier: 'avatar', name: 'Avatar', type: 'image' }]) },
      'a resource method positionally' => -> { mock.folders.create({ name: 'Folder' }) },
      'a missing ID' => -> { mock.assets.retrieve },
      'an extra argument' => -> { mock.assets.retrieve('asset-1', 'asset-2') }
    }.each do |label, call|
      error = assert_raises(ArgumentError, label, &call)
      refute_kind_of CalmLens::Error, error, label
    end
    {
      'an unknown option' => -> { mock.assets.retrieve('asset-1', bogus: true) },
      'an unknown lens option' => -> { mock.lenses.ensure(lenses: [], bogus: true) }
    }.each do |label, call|
      assert_equal 'sdk/invalid-argument', assert_raises(CalmLens::InvalidArgumentError, label, &call).code, label
    end
    assert_empty mock.requests
  end

  def test_streamed_uploads_rewind_before_a_retry
    client, sent = scripted(Errno::ECONNRESET.new, [200, OK])
    io = StringIO.new('streamed')
    files = []
    test = self
    sent.define_singleton_method(:<<) do |request|
      files << test.form_of(request).last
      super(request)
    end
    client.assets.create(name: 'note.txt', content: { data: io, type: 'text/plain' })
    assert_equal %w[streamed streamed], files
  end

  def test_upload_attempts_are_reported_under_the_method_called
    operations = []
    mock = CalmLens::MockServerClient.new(on_request: ->(event) { operations << event[:operation] })
    mock.text.classify(text: 'hello')
    mock.assets.classify(name: 'note.txt', content: { data: 'hello', type: 'text/plain' })
    mock.assets.create(name: 'note.txt', content: { data: 'hello', type: 'text/plain' })
    # The names fail_next_request takes for the same calls.
    assert_equal %w[text.classify assets.classify assets.create], operations
  end

  def test_not_found_is_known_by_status_or_code
    client, = scripted([404, '{"code":"asset/not-found"}'], [410, '{"code":"folder/not-found"}'], [429, '{"code":"rate/limited"}'])
    assert assert_raises(CalmLens::NotFoundError) { client.assets.retrieve('x') }.not_found?
    assert assert_raises(CalmLens::APIError) { client.folders.retrieve('x') }.not_found?
    refute assert_raises(CalmLens::RateLimitError) { client.assets.retrieve('x', request_options: { max_retries: 0 }) }.not_found?
  end

  def test_the_request_id_comes_from_the_header_or_else_the_error_body
    body = '{"code":"asset/not-found","message":"Not found","requestId":"body-id","details":{"path":"assetId"}}'
    client, = scripted([404, body, { 'x-request-id' => 'header-id' }], [404, body])
    from_header = assert_raises(CalmLens::NotFoundError) { client.assets.retrieve('x') }
    assert_equal ['header-id', { 'path' => 'assetId' }], [from_header.request_id, from_header.details]
    assert_equal 'body-id', assert_raises(CalmLens::NotFoundError) { client.assets.retrieve('x') }.request_id
  end

  def test_upload_timeout_limits_each_attempt_of_a_binary_upload_only
    slow = lambda do |request|
      sleep 2 if request.headers['Content-Type'].start_with?('multipart/form-data')
      CalmLens::Response.new(status: 200, body: OK)
    end
    client = CalmLens::ServerClient.new(api_key: 'key', project_id: 'project', transport: slow, upload_timeout: 0.1, max_retries: 0)
    started = Process.clock_gettime(Process::CLOCK_MONOTONIC)
    error = assert_raises(CalmLens::TimeoutError) { client.assets.create(name: 'a.pdf', content: { data: 'pdf', type: 'application/pdf' }) }
    assert_equal 'sdk/timeout', error.code
    assert_operator Process.clock_gettime(Process::CLOCK_MONOTONIC) - started, :<, 1
    assert_equal 'asset', client.assets.create(name: 'a.txt', content: { plain_text: 'hi', type: 'text/plain' })['id']
  end

  def test_concurrent_identical_lens_ensures_send_the_definition_once
    sent = Queue.new
    transport = lambda do |request|
      sent << request
      sleep 0.05
      CalmLens::Response.new(status: 200, body: JSON.generate('lenses' => [{ 'id' => 'lens-1', 'identifier' => 'thumb' }]))
    end
    client = CalmLens::ServerClient.new(api_key: 'key', project_id: 'project', transport: transport)
    lens = { identifier: 'thumb', name: 'Thumb', type: 'image', active: true, transform: { width: 1, fit: 'cover' } }
    reordered = lens.merge(transform: { fit: 'cover', width: 1 })
    results = [lens, reordered].map { |definition| Thread.new { client.lenses.ensure(lenses: [definition]).first } }.map(&:value)
    assert_equal([%w[lens-1 thumb]] * 2, results.map { |saved| saved.to_h.values_at('id', 'identifier') })
    assert_equal 1, sent.size
  end

  def test_a_lens_without_active_is_the_same_definition_as_an_active_one
    sent = []
    transport = lambda do |request|
      sent << request.url
      CalmLens::Response.new(status: 200, body: JSON.generate('lenses' => [{ 'id' => 'lens-1', 'identifier' => 'thumb' }]))
    end
    client = CalmLens::ServerClient.new(api_key: 'key', project_id: 'project', transport: transport)
    lens = { identifier: 'thumb', name: 'Thumb', type: 'image' }
    client.lenses.ensure(lenses: [lens])
    client.lenses.ensure(lenses: [lens.merge(active: true)])
    assert_equal 1, sent.size
    client.lenses.ensure(lenses: [lens.merge(active: false)])
    assert_equal 2, sent.size
  end

  def test_a_lens_changed_through_lenses_update_is_sent_again_by_lenses_ensure
    methods = []
    transport = lambda do |request|
      methods << request.method
      saved = { 'id' => 'lens-thumb', 'identifier' => 'thumb', 'name' => 'Thumb' }
      body = request.method == 'PATCH' ? saved.merge('name' => 'Renamed') : { 'lenses' => [saved] }
      CalmLens::Response.new(status: 200, body: JSON.generate(body))
    end
    client = CalmLens::ServerClient.new(api_key: 'key', project_id: 'project', transport: transport)
    lens = { identifier: 'thumb', name: 'Thumb', type: 'image', active: true }
    2.times { client.lenses.ensure(lenses: [lens]) }
    assert_equal %w[PUT], methods
    client.lenses.update('lens-thumb', name: 'Renamed')
    client.lenses.ensure(lenses: [lens])
    assert_equal %w[PUT PATCH PUT], methods
  end

  def test_transport_failures_keep_their_cause
    [Net::HTTPBadResponse.new('bad'), Net::ProtocolError.new('chunk'), Zlib::DataError.new('gzip'), EOFError.new].each do |cause|
      client, = scripted(cause)
      error = assert_raises(CalmLens::ConnectionError) { client.events.list(request_options: { max_retries: 0 }) }
      assert_equal ['sdk/transport-error', cause], [error.code, error.cause]
    end
  end

  def test_invalid_configuration_raises_before_any_request
    valid = { api_key: 'key', project_id: 'project' }
    [{ api_key: "key\r\nX-Evil: 1" }, { base_url: 'not a url' }, { cdn_base_url: 'https://user:pw@example.com' },
     { open_timeout: Float::INFINITY }, { upload_timeout: 0 }, { max_response_bytes: 1.5 }, { retry_base_delay: -1 },
     { transport: Object.new }, { app_info: 'arena-poc/0.1' }, { app_info: { name: 'shop', 1 => 'x' } }].each do |override|
      error = assert_raises(CalmLens::ConfigurationError, override.inspect) { CalmLens::ServerClient.new(**valid, **override) }
      assert_equal 'sdk/invalid-config', error.code
    end
  end

  def test_invalid_arguments_raise_sdk_errors_without_sending
    client = CalmLens::ServerClient.new(api_key: 'key', project_id: 'project', transport: ->(_) { flunk 'sent a request' })
    [
      -> { client.assets.retrieve('') },
      -> { client.cdn.serve(asset_id: 'a', init: { headers: { 'X-Test' => "a\r\nb" } }) },
      -> { client.cdn.serve(asset_id: 'a', init: { method: 'POST' }) },
      -> { client.assets.list(request_options: { unknown: 1 }) },
      -> { client.assets.update('a', name: "\xFF".b.force_encoding('UTF-8')) },
      -> { client.assets.wait_for_decision('a', timeout: -1) }, -> { client.assets.wait_for_decision('') },
      -> { client.assets.create_bundle(name: 'P', sub_assets: []) },
      -> { client.assets.create_bundle(name: 'P', sub_assets: [{ folder_id: 'f' }]) }
    ].each_with_index do |action, index|
      assert_equal 'sdk/invalid-argument', assert_raises(CalmLens::InvalidArgumentError, index.to_s) { action.call }.code
    end
    # An idempotency key the API would refuse gets the API's code before anything is sent.
    error = assert_raises(CalmLens::InvalidArgumentError) do
      client.assets.create(name: 'n', content: { plain_text: 'x', type: 'text/plain' }, request_options: { idempotency_key: "bad key\n" })
    end
    assert_equal 'idempotency/invalid-key', error.code
  end

  # Upload fields such as earlier posts and author IDs never reach the URL, which
  # proxies and servers log: text sends them in its JSON body, a file in its upload form.
  PRIVATE_FIELDS = { author_id: 'pupil-7',
                     context: { items: [{ asset_id: 'asset_pupil8' }] } }.freeze

  def refute_private_fields_in_url(url)
    query = URI.decode_www_form(URI(url).query.to_s).to_h
    assert_empty query.keys & CalmLens::Assets::UPLOAD_OPTION_KEYS, url
    %w[pupil-7 asset_pupil8].each do |value|
      refute_includes URI.decode_www_form_component(url), value
    end
  end

  def test_text_classify_sends_its_fields_in_the_json_body_not_the_url
    client, sent = scripted([200, OK])
    client.text.classify(text: 'Same to you', **PRIVATE_FIELDS)
    refute_private_fields_in_url(sent.first.url)
    assert_equal({ 'wait' => 'true' }, URI.decode_www_form(URI(sent.first.url).query).to_h)
    body = JSON.parse(sent.first.body)
    assert_equal ['pupil-7', [{ 'assetId' => 'asset_pupil8' }]], [body['authorId'], body.dig('context', 'items')]
  end

  def test_plain_text_without_a_type_is_sent_as_text_plain
    client, sent = scripted([200, OK], [200, OK])
    client.assets.create(name: 'comment', content: { plain_text: 'Lovely photo!' })
    client.assets.classify(name: 'page', content: { plain_text: '<p>Hi</p>', type: 'text/html' })
    sent_content = sent.map { |request| JSON.parse(request.body)['content'] }
    assert_equal [{ 'plainText' => 'Lovely photo!', 'type' => 'text/plain' }, { 'plainText' => '<p>Hi</p>', 'type' => 'text/html' }],
                 sent_content
  end

  def test_a_file_upload_sends_its_fields_in_the_form_not_the_url
    client, sent = scripted([200, OK])
    client.assets.create(name: 'photo.png', content: { data: 'hello', type: 'image/png' }, tags: %w[catalogue backpacks],
                         **PRIVATE_FIELDS)
    refute_private_fields_in_url(sent.first.url)
    options, file = form_of(sent.first)
    assert_equal ['photo.png', 'pupil-7', %w[catalogue backpacks], 'hello'],
                 [options['name'], options['authorId'], options['tags'], file]
    assert_equal [{ 'assetId' => 'asset_pupil8' }], options.dig('context', 'items')
  end

  def test_structured_transform_numbers_match_javascript_and_other_values_are_rejected
    client = CalmLens::ServerClient.new(api_key: 'key', project_id: 'project', transport: ->(_) { flunk 'sent a request' })
    url = client.cdn.get_asset_url(asset_id: 'a', resource: 'rendered',
                                   transform: { brightness: 2.0, blur: 1.0e-7, contrast: -90, gamma: 1e21 })
    assert_equal 'https://cdn.calmlens.com/v1/assets/project/a/rendered/blur=1e-7,brightness=2,contrast=-90,gamma=1e%2B21', url
    [Float::INFINITY, Float::NAN, :png, 1r, { 'border-color' => 1 }].each do |value|
      error = assert_raises(CalmLens::InvalidArgumentError, value.inspect) do
        client.cdn.get_asset_url(asset_id: 'a', resource: 'rendered', transform: { width: value })
      end
      assert_equal 'sdk/invalid-argument', error.code
    end
    assert_equal 'https://cdn.calmlens.com/v1/assets/project/a/rendered/@thumb,background=ffaa00,trim.border.color=abc',
                 client.cdn.get_asset_url(asset_id: 'a', resource: 'rendered', lens: 'thumb',
                                          transform: { trim: { border: { color: '#ABC' } }, background: '#FFAA00' })
    [{}, { width: nil }, [{ width: 1 }]].each do |transform|
      error = assert_raises(CalmLens::InvalidArgumentError, transform.inspect) do
        client.cdn.get_asset_url(asset_id: 'a', resource: 'rendered', lens: 'thumb', transform: transform)
      end
      assert_equal 'sdk/invalid-argument', error.code
    end
  end

  INFO = '{"id":"a","projectId":"project","type":"image","externalUrl":null,"content":{},"availability":"available"}'

  def test_asset_info_is_read_beneath_the_url_without_the_api_key_and_with_the_viewers_claims
    restricted = INFO.sub('"availability":"available"', '"availability":"age-restricted"')
    client, sent = scripted([200, restricted], [200, INFO], [403, '{"code":"signed-url/expired"}'])
    signed = 'https://cdn.example/v1/assets/project/sig_00/?viewerClaims=%7B%22region%22%3A%22DE%22%7D'
    assert_equal 'age-restricted', client.cdn.get_asset_info(signed)['availability']
    assert_equal 'available', client.cdn.get_asset_info(signed, viewer_claims: { age_confirmed: true })['availability']
    error = assert_raises(CalmLens::PermissionDeniedError) { client.cdn.get_asset_info(signed) }
    assert_equal ['signed-url/expired', 403], [error.code, error.status]
    assert_equal ['https://cdn.example/v1/assets/project/sig_00/info?viewerClaims=%7B%22region%22%3A%22DE%22%7D',
                  'https://cdn.example/v1/assets/project/sig_00/info?viewerClaims=%7B%22ageConfirmed%22%3Atrue%7D'],
                 sent.first(2).map(&:url)
    assert_equal([['GET', nil]] * 3, sent.map { |request| [request.method, request.headers['X-Api-Key']] })
  end

  def test_asset_info_refuses_a_relative_url_and_a_response_that_is_not_asset_info
    client, sent = scripted([200, '{"id":"a"}'])
    assert_equal 'sdk/invalid-argument', assert_raises(CalmLens::InvalidArgumentError) { client.cdn.get_asset_info('/assets/p/a') }.code
    assert_empty sent
    error = assert_raises(CalmLens::InvalidResponseError) { client.cdn.get_asset_info('https://cdn.example/v1/assets/p/a') }
    assert_equal 'sdk/invalid-response', error.code
  end

  def test_snake_case_options_are_converted_but_metadata_keys_are_not
    client, sent = scripted([200, OK])
    client.assets.update('a', external_url: 'https://example.com/a', metadata: { 'my_key' => { 'inner_key' => 2 } })
    assert_equal({ 'externalUrl' => 'https://example.com/a', 'metadata' => { 'my_key' => { 'inner_key' => 2 } } },
                 JSON.parse(sent.first.body))
  end

  def test_an_empty_types_list_filters_nothing_and_types_must_be_strings
    client, sent = scripted([200, '{"items":[],"nextCursor":"c","hasMore":false}'])
    client.events.list(cursor: 'c', types: [])
    assert_equal 'cursor=c', URI.parse(sent.first.url).query
    error = assert_raises(CalmLens::InvalidArgumentError) { client.events.list(cursor: 'c', types: 'asset.blocked') }
    assert_equal CalmLens::SdkErrorCodes::INVALID_ARGUMENT, error.code
    assert_equal 1, sent.size
  end

  def test_unknown_options_are_refused_before_sending
    client, sent = scripted
    calls = {
      'text.classify' => -> { client.text.classify(text: 'hi', extrenal_id: 'post-1') },
      'assets.create' => -> { client.assets.create(name: 'a.txt', content: { plain_text: 'a', type: 'text/plain' }, visiblity: 'private') },
      'assets.retrieve' => -> { client.assets.retrieve('a', 'assetID' => 'b') },
      'assets.waitForDecision' => -> { client.assets.wait_for_decision('a', timeout_seconds: 5) },
      'cdn.getAssetUrl' => -> { client.cdn.get_asset_url(asset_id: 'a', lenz: 'thumbnail') },
      'clientTokens.sign' => -> { client.client_tokens.sign(upload: { uploader_id: 'upl_1' }, external: 'x') }
    }
    calls.each do |operation, call|
      error = assert_raises(CalmLens::InvalidArgumentError, operation) { call.call }
      assert_equal 'sdk/invalid-argument', error.code
      assert_includes error.message, operation
    end
    assert_empty sent
  end

  def test_every_request_option_applies_to_the_call_and_a_misspelt_one_is_refused
    client, sent = scripted([200, OK])
    options = { deadline_ms: 5000, timeout: 1, open_timeout: 1, max_retries: 0, max_response_bytes: 10_000, idempotency_key: 'key-1',
                headers: { 'X-Trace' => '1' }, extra_query: { future: '1' }, extra_body: { futureField: true } }
    client.assets.update('a', name: 'b', request_options: options)
    request = sent.fetch(0)
    assert_equal ['key-1', '1', { 'future' => '1' }, { 'name' => 'b', 'futureField' => true }, 1],
                 [request.headers['Idempotency-Key'], request.headers['X-Trace'], URI.decode_www_form(URI(request.url).query).to_h,
                  JSON.parse(request.body), request.timeout]
    error = assert_raises(CalmLens::InvalidArgumentError) { client.assets.update('a', name: 'b', request_options: { deadline: 5 }) }
    assert_equal 'sdk/invalid-argument', error.code
    assert_equal 1, sent.size
  end

  def test_a_deadline_shortens_each_attempts_timeouts_to_what_remains
    client, sent = scripted([200, OK])
    clock = 0.0
    client.instance_variable_get(:@session).use_clock(monotonic: -> { clock }, pause: ->(seconds) { clock += seconds })
    client.assets.retrieve('a', request_options: { deadline_ms: 2500, timeout: 30 })
    assert_equal [2.5, 2.5], [sent.fetch(0).timeout, sent.fetch(0).open_timeout]
  end

  def test_a_deadline_covers_every_part_of_an_upload_sent_in_parts
    started = [200, JSON.generate('id' => 'asset_1', 'upload' => { 'status' => 'uploading' },
                                  'classification' => { 'status' => 'queued', 'moderation' => { 'decision' => nil } })]
    clock = 0.0
    client, sent = scripted(started, part_size_bytes: 5 * 1024 * 1024)
    client.instance_variable_get(:@session).use_clock(monotonic: -> { clock }, pause: ->(seconds) { clock += seconds })
    sent.define_singleton_method(:<<) do |request|
      clock += 2
      super(request)
    end
    error = assert_raises(CalmLens::TimeoutError) do
      client.assets.create(name: 'big.bin', content: { data: 'x' * (6 * 1024 * 1024), type: 'application/pdf' },
                           request_options: { deadline_ms: 1000 })
    end
    assert_equal ['sdk/timeout', 1], [error.code, sent.size]
  end

  def test_a_list_deadline_covers_each_page_on_its_own
    first = [200, JSON.generate('items' => [{ 'id' => 'a' }], 'hasMore' => true, 'nextCursor' => 'next-token')]
    last = [200, JSON.generate('items' => [{ 'id' => 'b' }], 'hasMore' => false, 'nextCursor' => nil)]
    client, sent = scripted(first, last)
    clock = 0.0
    client.instance_variable_get(:@session).use_clock(monotonic: -> { clock }, pause: ->(seconds) { clock += seconds })
    page = client.assets.list(request_options: { deadline_ms: 1000 })
    clock += 5
    assert_equal %w[b], page.next_page.items.map(&:id)
    assert_equal 2, sent.size
  end

  def test_unknown_response_values_are_returned_unchanged
    client, = scripted([200,
                        '{"id": "a", "visibility": "team", "newField": {"x": 1}, ' \
                        '"classification": {"moderation": {"decision": "quarantined"}}}'])
    assert_equal({ 'id' => 'a', 'classification' => { 'moderation' => { 'decision' => 'quarantined' } },
                   'visibility' => 'team', 'newField' => { 'x' => 1 } },
                 client.assets.retrieve('a').to_h)
  end

  # The raw request returns a body that isn't JSON as its text; an operation still refuses it.
  def test_a_raw_request_returns_a_body_that_is_not_json_as_its_text
    client, sent = scripted([200, 'OK', { 'content-type' => 'text/plain; charset=utf-8' }],
                            [200, 'not json', { 'content-type' => 'application/json' }],
                            [200, '{"status":"ok"}', { 'content-type' => 'application/json' }],
                            [200, 'OK', { 'content-type' => 'text/plain' }])
    assert_equal ['OK', 'not json'], [client.request('GET', '/health-check'), client.request('GET', '/health-check')]
    json = client.request('GET', '/health-check')
    assert_equal [{ 'status' => 'ok' }, 200], [json.to_h, json.last_response.status]
    error = assert_raises(CalmLens::InvalidResponseError) { client.assets.retrieve('a') }
    assert_equal CalmLens::SdkErrorCodes::INVALID_RESPONSE, error.code
    assert_equal 4, sent.size
  end

  def test_wait_for_decision_checks_until_decided_backing_off_up_to_two_seconds
    asset = lambda { |processing, moderation|
      [200,
       '{"id": "asset-1", "upload": {"status": "completed"}, ' \
       "\"classification\": {\"status\": \"#{processing}\", \"moderation\": {\"decision\": \"#{moderation}\"}}}"]
    }
    client, sent = scripted(*Array.new(8) { asset.call('processing', 'pending') }, asset.call('completed', 'blocked'))
    delays = []
    client.assets.define_singleton_method(:sleep) { |seconds| delays << seconds }
    assert_equal({ 'id' => 'asset-1', 'upload' => { 'status' => 'completed' },
                   'classification' => { 'status' => 'completed', 'moderation' => { 'decision' => 'blocked' } } },
                 client.assets.wait_for_decision('asset-1').to_h)
    assert_equal(['/v1/assets/asset-1'] * 9, sent.map { |request| URI(request.url).path })
    assert_equal [0.5, 0.75, 1.125, 1.6875, 2.0, 2.0, 2.0, 2.0], delays
  end

  def test_wait_for_decision_keeps_waiting_while_queued_or_processing_even_once_a_reviewer_decided
    asset = lambda { |processing, moderation|
      [200, JSON.generate('id' => 'asset-1', 'classification' => { 'status' => processing, 'moderation' => { 'decision' => moderation } })]
    }
    client, sent = scripted(asset.call('queued', 'pending'), asset.call('processing', 'blocked'), asset.call('completed', 'blocked'))
    client.assets.define_singleton_method(:sleep) { |_seconds| nil }
    settled = client.assets.wait_for_decision('asset-1')
    assert_equal %w[completed blocked], [settled.classification.status, settled.classification.moderation.decision]
    assert_equal 3, sent.size
  end

  def test_asset_pages_are_fetched_only_as_items_are_needed
    page = [200, JSON.generate('items' => [{ 'id' => 'a' }, { 'id' => 'b' }], 'hasMore' => true, 'nextCursor' => 'next-token')]
    client, sent = scripted(page)
    assert_equal(['a'], client.assets.list.auto_paging_each.first(1).map { |asset| asset['id'] })
    assert_equal 1, sent.size
  end
end

class ServerClientCallbackTest < Minitest::Test
  def test_on_request_argument_error_propagates_without_invalid_argument_wrapping
    boom = ArgumentError.new('caller callback rejected event')
    mock = CalmLens::MockServerClient.new(on_request: ->(_event) { raise boom })
    error = assert_raises(ArgumentError) { mock.assets.list }
    assert_same boom, error
    refute_kind_of CalmLens::InvalidArgumentError, error

    # A failing request (observed inside rescue Error) also lets callback ArgumentError propagate unchanged.
    failing = CalmLens::MockServerClient.new(on_request: ->(_event) { raise boom })
    failing_error = assert_raises(ArgumentError) { failing.assets.retrieve('asset_00000000000000000000') }
    assert_same boom, failing_error
    refute_kind_of CalmLens::InvalidArgumentError, failing_error

    # Nested SDK call inside on_request unwraps its own callback ArgumentError without leaking CallerError.
    outer = CalmLens::MockServerClient.new(on_request: lambda { |_event|
      inner = CalmLens::MockServerClient.new(on_request: ->(_inner) { raise ArgumentError, 'inner' })
      caught = assert_raises(ArgumentError) { inner.request('GET', '/health-check') }
      assert_equal 'inner', caught.message
    })
    assert_empty outer.assets.list.items
    assert_equal 1, outer.requests.size

    # cdn.get_asset_info also lets callback ArgumentError propagate unchanged.
    cdn_mock = CalmLens::MockServerClient.new(on_request: ->(_event) { raise boom })
    cdn_error = assert_raises(ArgumentError) { cdn_mock.cdn.get_asset_info("#{cdn_mock.cdn_base_url}/assets/#{cdn_mock.project_id}/ast_1") }
    assert_same boom, cdn_error
  end
end

class ClientEnvConfigTest < Minitest::Test
  include ScriptedTransport

  def test_explicit_nil_credentials_and_base_url_fall_back_to_environment
    saved = %w[CALMLENS_API_KEY CALMLENS_PROJECT_ID CALMLENS_BASE_URL].to_h { |key| [key, ENV.fetch(key, nil)] }
    ENV['CALMLENS_API_KEY'] = 'env_key'
    ENV['CALMLENS_PROJECT_ID'] = 'proj_env'
    ENV['CALMLENS_BASE_URL'] = 'https://api.env.example.test/v1/'
    sent = []
    transport = lambda do |request|
      sent << request
      CalmLens::Response.new(status: 200, body: OK)
    end
    client = CalmLens::ServerClient.new(api_key: nil, project_id: nil, base_url: nil, transport: transport)
    assert_equal 'proj_env', client.project_id
    assert_equal 'https://api.env.example.test/v1', client.base_url
    client.assets.retrieve('asset-1')
    assert_equal 'env_key', sent.first.headers['X-Api-Key']
    assert_equal 'https://api.env.example.test/v1/assets/asset-1', sent.first.url

    assert_raises(CalmLens::ConfigurationError) do
      CalmLens::ServerClient.new(api_key: '', project_id: nil, transport: transport)
    end
  ensure
    saved.each { |key, value| value.nil? ? ENV.delete(key) : ENV[key] = value }
  end
end

class WebhookTest < Minitest::Test
  BODY = '{"id":"event-1","type":"asset.allowed","createdAt":1,"projectId":"p",' \
         '"data":{"assetId":"a","facts":[{"key":"test","value":true}]}}'

  def sign(body = BODY, at = 1_700_000_000) = CalmLens.create_webhook_signature_header(payload: body, timestamp: at, secret: 'whsec')

  def test_parsed_payloads_are_rejected
    [JSON.parse(BODY), nil, StringIO.new(BODY)].each do |payload|
      error = assert_raises(CalmLens::InvalidArgumentError) do
        CalmLens.verify_webhook_signature(payload: payload, signature: sign, timestamp: '1700000000', secret: 'whsec', now: 1_700_000_000)
      end
      assert_equal 'sdk/invalid-argument', error.code
      assert_raises(CalmLens::InvalidArgumentError) { CalmLens.create_webhook_signature_header(payload: payload, timestamp: 1, secret: 'whsec') }
    end
  end

  def test_binary_bodies_verify
    body = "{\"note\":\"h\xC3\xA9\"}".b
    assert CalmLens.verify_webhook_signature(payload: body, signature: sign(body.dup.force_encoding('UTF-8')), timestamp: '1700000000',
                                             secret: 'whsec', now: 1_700_000_000)
  end

  def test_to_webhook_event_payload_normalizes_symbol_and_snake_case_keys_and_round_trips
    now = 1_760_000_000
    payload = CalmLens.to_webhook_event_payload(
      id: 'evt_sym_1',
      project_id: 'proj_sym',
      actor: { type: 'api-key', id: 'key_1' },
      type: 'asset.allowed',
      severity: 'low',
      title: 'Asset allowed',
      resource: { kind: 'asset', id: 'ast_1', external_id: 'ext_1', sequence: 3 },
      facts: [{ key: 'changes', value: { keep_key: 1 } }, { key: 'test', value: true }],
      created_at: now * 1000
    )
    assert_equal({
                   'id' => 'evt_sym_1',
                   'projectId' => 'proj_sym',
                   'actor' => { 'type' => 'api-key', 'id' => 'key_1' },
                   'type' => 'asset.allowed',
                   'severity' => 'low',
                   'title' => 'Asset allowed',
                   'description' => nil,
                   'resource' => { 'kind' => 'asset', 'id' => 'ast_1', 'externalId' => 'ext_1', 'sequence' => 3 },
                   'facts' => [{ 'key' => 'changes', 'value' => { keep_key: 1 } }, { 'key' => 'test', 'value' => true }],
                   'createdAt' => now * 1000
                 }, payload)
    body = JSON.generate(payload)
    headers = CalmLens.create_webhook_headers(payload: body, delivery_id: 'dlv_1', secret: 'whsec', timestamp: now)
    parsed = CalmLens.parse_webhook_event(payload: body, headers: headers, secret: 'whsec', now: now)
    assert_equal 'proj_sym', parsed.project_id
    assert_equal 'ext_1', parsed.resource.external_id
    assert parsed.test?
  end

  def test_to_webhook_event_payload_requires_id_type_and_project_id
    base = { id: 'evt_1', type: 'asset.allowed', project_id: 'proj_1' }
    [
      base.except(:id),
      base.merge(id: '  '),
      base.except(:type),
      base.merge(type: ''),
      base.except(:project_id),
      base.merge(project_id: nil)
    ].each do |invalid|
      error = assert_raises(CalmLens::InvalidArgumentError, invalid.inspect) { CalmLens.to_webhook_event_payload(invalid) }
      assert_equal 'sdk/invalid-argument', error.code
    end
  end
end
