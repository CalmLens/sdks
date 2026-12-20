# frozen_string_literal: true

require 'minitest/autorun'
require 'calmlens/testing'

class MockTest < Minitest::Test
  def test_filtered_versions
    assets = CalmLens::MockServerClient.new.assets
    first = assets.classify(name: 'one', external_id: 'post', content: { plain_text: 'one', type: 'text/plain' })
    second = assets.create_version(name: 'two', external_id: 'post', content: { plain_text: 'two', type: 'text/plain' })
    refute_equal first.id, second.id
    assert second.processing?
    assert_equal 'allowed', first.decision
    assert_equal [first.id], assets.list(filter: CalmLens::AssetFilter.decision.eq('allowed')).map(&:id)
    assert_raises(CalmLens::TimeoutError) { assets.wait_for_delivery(first.id, resource: 'preview', timeout: 0) }
  end

  KEEP = { retain_content: true }.freeze
  # A key that may read private content from the CDN; the default key may not.
  DOWNLOAD = CalmLens::MockServerClient.create_api_key([{ actions: ['assets:download'], folder_id: nil, include_subfolders: true }])
  # A key that may share assets, as signed asset URLs need.
  SHARE = CalmLens::MockServerClient.create_api_key([{ actions: %w[assets:share] }])

  def test_blocked_assets_keep_content_but_are_not_served
    mock = CalmLens::MockServerClient.new(moderate: ->(_input) { 'blocked' })
    asset = mock.assets.classify(name: 'note.txt', content: { data: 'hello', type: 'text/plain' }, processing_options: KEEP)
    assert_equal %w[completed blocked stored],
                 [asset.dig('classification', 'status'), asset.dig('classification', 'moderation', 'decision'),
                  asset.dig('content', 'status')]
    assert_equal 403, mock.cdn.serve(asset_id: asset['id']).status
    assert mock.state.content.key?(asset['id'])
  end

  def test_typed_responses_fetch_fields_as_a_hash_does
    mock = CalmLens::MockServerClient.new
    asset = mock.assets.classify(name: 'note.txt', content: { data: 'hello', type: 'text/plain' }, external_id: nil)
    # By reader name or API key, including a field sent as null.
    assert_equal [asset.id, asset.id, nil], [asset.fetch(:id), asset.fetch('id'), asset.fetch(:external_id)]
    assert_equal ['fallback', 'missing nothing_here'],
                 [asset.fetch(:nothing_here, 'fallback'), asset.fetch(:nothing_here) { |key| "missing #{key}" }]
    error = assert_raises(KeyError) { asset.fetch(:nothing_here) }
    assert_equal [asset, :nothing_here], [error.receiver, error.key]
  end

  def test_cdn_serves_transformed_urls_and_signed_urls_carry_the_serialized_selector_beneath_the_grant
    mock = CalmLens::MockServerClient.new(api_key: CalmLens::MockServerClient.create_api_key([{ actions: %w[assets:download
                                                                                                            assets:share] }]))
    asset = mock.assets.classify(name: 'photo.png', content: { data: 'hello', type: 'image/png' }, processing_options: KEEP)
    transform = { width: 10, border: { color: '#fff' } }
    assert_equal 'hello', mock.cdn.serve(asset_id: asset['id'], transform: transform).body
    assert_equal "/assets/project-1/#{asset['id']}/rendered/border.color=fff,width=10", mock.requests.last.path
    signed = mock.cdn.sign_asset_url(asset_id: asset['id'], resource: 'rendered', transform: transform)['url']
    fetched = mock.fetch_cdn(signed)
    assert_equal [200, 'hello'], [fetched.status, fetched.body]
    assert_match %r{\A/assets/project-1/sig_[\w-]+/rendered/border\.color=fff,width=10\z}, mock.requests.last.path
  end

  def test_a_signed_asset_url_expires_and_the_cdn_then_refuses_it
    now = 1_760_000_000_000
    mock = CalmLens::MockServerClient.new(api_key: SHARE, now: -> { now })
    asset = mock.assets.classify(name: 'photo.png', content: { data: 'hello', type: 'image/png' }, processing_options: KEEP)
    signed = mock.cdn.sign_asset_url(asset_id: asset['id'], expires_in: 60)
    assert_equal now + 60_000, signed['expiresAt']
    assert_equal 200, mock.fetch_cdn(signed['url']).status
    now += 60_000
    expired = mock.fetch_cdn(signed['url'])
    assert_equal [403, 'signed-url/expired'], [expired.status, JSON.parse(expired.body)['code']]
    error = assert_raises(CalmLens::PermissionDeniedError) { mock.cdn.get_asset_info(signed['url']) }
    assert_equal 'signed-url/expired', error.code
  end

  def test_fetch_cdn_sends_no_api_key_where_serve_sends_it
    mock = CalmLens::MockServerClient.new(api_key: DOWNLOAD)
    asset = mock.assets.classify(name: 'photo.png', content: { data: 'hello', type: 'image/png' }, processing_options: KEEP)
    assert_equal 200, mock.cdn.serve(asset_id: asset['id']).status
    refused = mock.fetch_cdn(mock.cdn.get_asset_url(asset_id: asset['id'], resource: 'rendered'))
    assert_equal [404, 'asset/not-found'], [refused.status, JSON.parse(refused.body)['code']]
    assert_equal [DOWNLOAD, nil], mock.requests.map { |request| request.headers['x-api-key'] }.last(2)
  end

  def test_cdn_serve_passes_the_age_restricted_parameter_and_rejects_non_booleans
    mock = CalmLens::MockServerClient.new(api_key: DOWNLOAD)
    asset = mock.assets.classify(name: 'photo.png', content: { data: 'hello', type: 'image/png' }, processing_options: KEEP)
    served = mock.cdn.serve(asset_id: asset['id'], lens: 'thumb', viewer_claims: { age_confirmed: true })
    request = mock.requests.last
    assert_equal ["/assets/project-1/#{asset['id']}/rendered/@thumb", { 'viewerClaims' => '{"ageConfirmed":true}' }],
                 [request.path, request.query]
    assert_equal 200, served.status
    error = assert_raises(CalmLens::InvalidArgumentError) { mock.cdn.get_asset_url(asset_id: asset['id'], viewer_claims: { age_confirmed: 'yes' }) }
    assert_equal 'sdk/invalid-argument', error.code
  end

  def test_decided_audio_renders_as_m4a_with_a_waveform_preview_until_its_content_is_removed
    # Audio is moderated in the background; `moderate` allows it at once.
    mock = CalmLens::MockServerClient.new(api_key: DOWNLOAD, moderate: ->(_) { 'allowed' })
    asset = mock.assets.classify(name: 'take.wav', content: { data: 'hello', type: 'audio/wav' }, processing_options: KEEP)
    assert_equal({ 'kind' => 'audio', 'format' => 'audio/mp4', 'width' => nil, 'height' => nil, 'peaks' => [] },
                 asset.dig('content', 'rendered').to_h)
    assert_equal [1200, 300, '#7f7f7f'], asset.dig('content', 'preview').values_at('width', 'height', 'averageColor')
    rendered = mock.cdn.serve(asset_id: asset['id'])
    assert_equal [200, 'hello', 'audio/mp4'], [rendered.status, rendered.body, rendered.headers['content-type']]
    preview = mock.cdn.serve(asset_id: asset['id'], resource: 'preview')
    assert_equal [200, 'image/png'], [preview.status, preview.headers['content-type']]

    removed = mock.assets.remove_content(asset['id'])
    assert_equal [nil, nil], removed['content'].values_at('rendered', 'preview')
    assert_equal 'asset/not-found', JSON.parse(mock.cdn.serve(asset_id: asset['id'], resource: 'placeholder').body)['code']
  end

  def test_a_safety_hold_refuses_every_cdn_resource_and_the_timeline
    mock = CalmLens::MockServerClient.new(api_key: DOWNLOAD)
    asset = mock.assets.classify(name: 'photo.png', content: { data: 'hello', type: 'image/png' }, processing_options: KEEP)
    assert_equal 200, mock.cdn.serve(asset_id: asset['id'], resource: 'placeholder').status
    mock.state.assets[asset['id']]['content']['safetyHold'] = { 'placedAt' => 1, 'reason' => 'suspected-illegal-content' }

    %w[original rendered preview hls captions embed placeholder].each do |resource|
      served = mock.cdn.serve(asset_id: asset['id'], resource: resource)
      assert_equal [403, 'asset/not-available'], [served.status, JSON.parse(served.body)['code']], resource
    end
    error = assert_raises(CalmLens::APIError) { mock.assets.list_timeline(asset['id']) }
    assert_equal ['asset/held', 423, { 'hold' => 'safety' }], [error.code, error.status, error.details]
  end

  def test_the_mock_prepares_no_hls_stream_and_the_embed_page_takes_no_selector_and_shows_any_asset
    # Video is moderated in the background; `moderate` allows it at once, so the CDN may deliver it.
    mock = CalmLens::MockServerClient.new(moderate: ->(_) { 'allowed' })
    video = mock.assets.classify(name: 'clip.mp4', content: { data: 'hello', type: 'video/mp4' }, processing_options: KEEP,
                                 visibility: 'public')
    assert_nil video['content']['hls']
    assert_nil video['content']['captions']
    base = "#{mock.cdn_base_url}/assets/project-1"
    # The client builds only the master playlist's URL and refuses a selector on the embed page, so
    # these requests go straight to the mock's transport. The selector is refused before the asset is
    # looked up; the stream has neither a master nor a media playlist.
    [["#{base}/missing/embed/@thumbnail", 400, 'transform/invalid'],
     ["#{base}/#{video['id']}/hls/index.m3u8", 404, 'asset/no-rendered-version'],
     ["#{base}/#{video['id']}/hls/video-720p.m3u8", 404, 'asset/no-rendered-version'],
     # The mock transcribes nothing, so it has no captions, and they take no selector.
     ["#{base}/#{video['id']}/captions.vtt", 404, 'asset/no-rendered-version'],
     ["#{base}/missing/captions.vtt/@thumbnail", 400, 'transform/invalid']].each do |url, status, code|
      response = mock.send(:receive, CalmLens::Transport::Request.new(method: 'GET', url: url, headers: {}, body: nil))
      assert_equal [status, code], [response.status, JSON.parse(response.body)['code']], url
    end
    # Unlike the stream, the embed page serves every asset type that may be delivered.
    sheet = mock.assets.classify(name: 'sheet.csv', content: { data: 'a,b', type: 'text/csv' }, processing_options: KEEP,
                                 visibility: 'public')
    [video, sheet].each do |asset|
      embed = mock.cdn.serve(asset_id: asset['id'], resource: 'embed', init: { method: 'HEAD' })
      assert_equal [200, 'text/html; charset=utf-8', ''], [embed.status, embed.headers['content-type'], embed.body], asset['name']
    end
  end

  def test_hash_list_entries_take_an_assets_hash_and_go_with_their_list
    mock = CalmLens::MockServerClient.new
    list = mock.hash_lists.create(name: 'Removed images', action: 'flag')
    asset = mock.assets.classify(name: 'note.txt', content: { plain_text: 'hello', type: 'text/plain' })
    error = assert_raises(CalmLens::APIError) { mock.hash_lists.add_entry(list['id'], asset_id: asset['id']) }
    assert_equal ['hash-list/asset-not-hashed', 409], [error.code, error.status]

    mock.state.assets[asset['id']]['content'].merge!('perceptualHash' => 'ab' * 32, 'perceptualHashQuality' => 80)
    entry = mock.hash_lists.add_entry(list['id'], asset_id: asset['id'], label: 'Report 1042')
    assert_equal ['ab' * 32, 80, asset['id'], 'Report 1042'], entry.values_at('hash', 'quality', 'assetId', 'label')
    again = mock.hash_lists.add_entry(list['id'], hash: 'AB' * 32)
    assert_equal [entry['id'], 1], [again['id'], mock.state.hash_list_entries.size]

    mock.hash_lists.delete(list['id'])
    assert_empty mock.state.hash_list_entries
    error = assert_raises(CalmLens::APIError) { mock.hash_lists.remove_entry(list['id'], entry['id']) }
    assert_equal ['hash-list/not-found', 404], [error.code, error.status]
    other = mock.hash_lists.create(name: 'Other', action: 'flag')
    entry_error = assert_raises(CalmLens::APIError) { mock.hash_lists.remove_entry(other['id'], entry['id']) }
    assert_equal ['hash-list-entry/not-found', 404], [entry_error.code, entry_error.status]
    error = assert_raises(CalmLens::APIError) { mock.hash_lists.list_entries(list['id']) }
    assert_equal 'hash-list/not-found', error.code
  end

  def test_uploads_store_their_tags_from_a_raw_upload_or_a_url
    mock = CalmLens::MockServerClient.new
    uploaded = mock.assets.create(name: 'photo.png', content: { data: 'hello', type: 'image/png' }, tags: %w[catalogue backpacks])
    site = mock.assets.create(name: 'site', url: 'https://example.com', tags: ['landing'])
    assert_equal %w[catalogue backpacks], uploaded['tags']
    assert_equal ['landing'], mock.assets.retrieve(site['id'])['tags']
  end

  def test_wait_for_decision_holds_each_check_on_the_mock_clock_and_reads_the_mock_storage
    mock = CalmLens::MockServerClient.new
    asset = mock.assets.create(name: 'later.txt', content: { plain_text: 'x', type: 'text/plain' })
    error = assert_raises(CalmLens::TimeoutError) { mock.assets.wait_for_decision(asset['id'], timeout: 0) }
    assert_equal ['sdk/timeout', { 'assetId' => asset['id'], 'classificationStatus' => 'processing', 'moderationDecision' => nil }],
                 [error.code, error.details]
    before = mock.requests.size
    # A decision on an asset still processing keeps it waiting until processing completes.
    mock.state.assets[asset['id']]['classification']['moderation']['decision'] = 'age-restricted'
    assert_raises(CalmLens::TimeoutError) { mock.assets.wait_for_decision(asset['id'], timeout: 45) }
    assert_equal [{ 'waitFor' => 'decision', 'waitTimeout' => '30' }, { 'waitFor' => 'decision', 'waitTimeout' => '15' }],
                 mock.requests.drop(before).map(&:query)
    mock.state.assets[asset['id']]['classification']['status'] = 'completed'
    decided = mock.assets.wait_for_decision(asset['id'])
    assert_equal %w[completed age-restricted],
                 [decided.dig('classification', 'status'), decided.dig('classification', 'moderation', 'decision')]
    error = assert_raises(CalmLens::NotFoundError) { mock.assets.wait_for_decision('asset_00000000000000000000') }
    assert_equal CalmLens::ErrorCodes::ASSET_NOT_FOUND, error.code
  end

  def test_filters_sort_and_pagination_are_applied
    clock = 0
    mock = CalmLens::MockServerClient.new(now: -> { clock += 1 }, moderate: lambda { |input|
      input.asset['name'].start_with?('bad') ? 'blocked' : 'allowed'
    })
    %w[good-b bad-a good-a good-c].each { |name| mock.assets.classify(name: name, content: { plain_text: name, type: 'text/plain' }) }

    page = mock.assets.list(filter: 'classification.moderation.decision==allowed', sort: 'createdAt', page_size: 2)
    assert_equal [%w[good-b good-a], true], [page['items'].map { |asset| asset['name'] }, page['hasMore']]
    assert_equal(%w[good-c good-a bad-a good-b], mock.assets.list.auto_paging_each.map { |asset| asset['name'] })
    either = mock.assets.list(filter: 'classification.moderation.decision==blocked,name==good-c', sort: 'createdAt')
    assert_equal(%w[bad-a good-c], either['items'].map { |asset| asset['name'] })
    ascending = mock.assets.list(filter: 'name==good-*;classification.moderation.decision!=blocked', page_size: 1, sort: 'createdAt')
    assert_equal(%w[good-b good-a good-c], ascending.auto_paging_each.map { |asset| asset['name'] })
    by_name = lambda do |filter|
      mock.assets.list(filter: filter, sort: 'createdAt').map { |asset| asset['name'] }
    end
    created = mock.assets.list.auto_paging_each.to_h { |asset| [asset['name'], asset['createdAt']] }
    assert_equal %w[bad-a good-c], by_name.call("name=in=(bad-a,\"good-c\");createdAt>#{created['good-b']}")
    assert_equal %w[good-b good-a], by_name.call('name=out=(bad-a,good-c)')
    assert_equal %w[good-b bad-a], by_name.call("createdAt<=#{created['bad-a']}")
  end

  def test_mock_errors_always_carry_a_details_object_and_request_id
    error = assert_raises(CalmLens::NotFoundError) { CalmLens::MockServerClient.new.assets.retrieve('asset_00000000000000000000') }
    assert_equal [{}, 'mock-request-1'], [error.details, error.request_id]
  end

  def test_mock_events_have_the_public_event_fields
    mock = CalmLens::MockServerClient.new
    cursor = mock.events.list['nextCursor']
    mock.enqueue_event(type: 'api-key.created')
    event = mock.events.list(cursor: cursor)['items'].first
    assert_equal %w[actor createdAt description facts id projectId resource severity title type], event.to_h.keys.sort
    assert_equal({ 'type' => 'api-key', 'id' => CalmLens::MockServerClient::API_KEY_ID }, event['actor'].to_h)
    assert_equal [nil, nil], event.values_at('description', 'resource')
    assert_equal event.to_h, CalmLens.to_webhook_event_payload(event)
  end

  def test_each_mock_event_names_who_caused_it
    mock = CalmLens::MockServerClient.new
    cursor = mock.events.list['nextCursor']
    asset = mock.assets.classify(name: 'note.txt', content: { data: 'hello', type: 'text/plain' }, processing_options: KEEP)
    mock.assets.decide(asset['id'], decision: 'blocked', note: 'Spam')
    mock.decide(asset['id'], 'allowed')
    mock.enqueue_event(type: 'api-key.created', actor: { type: 'user', id: 'user_8fK2mQx7Lp4NvB3tRz9Y' })
    events = mock.events.list(cursor: cursor)['items']
    assert_equal([%w[asset.uploaded api-key], %w[asset.classified automated], %w[asset.allowed automated],
                  %w[asset.blocked api-key], %w[asset.allowed user], %w[api-key.created user]],
                 events.map { |event| [event['type'], event['actor']['type']] })
    key = CalmLens::MockServerClient::API_KEY_ID
    assert_equal([key, nil, nil, key, nil, 'user_8fK2mQx7Lp4NvB3tRz9Y'], events.map { |event| event['actor']['id'] })
    keys = events.flat_map { |event| event['facts'].map { |fact| fact['key'] } }
    refute_includes keys, 'decided-by'
    refute_includes keys, 'reviewer-user-id'
  end

  def test_the_events_feed_refuses_an_unknown_type_and_a_malformed_asset_id
    mock = CalmLens::MockServerClient.new
    { { types: %w[asset.uploaded bogus] } => 'types.1', { asset_id: 'fldr_7Nc4Wq2Lm8Xt5Rk9Bv3P' } => 'assetId' }.each do |options, path|
      error = assert_raises(CalmLens::BadRequestError, path) { mock.events.list(**options) }
      assert_equal 'validation/invalid-request', error.code
      assert_equal([path], error.details['issues'].map { |issue| issue['path'] })
    end
  end

  def test_queued_responses_come_first_then_the_fake_answers
    mock = CalmLens::MockServerClient.new
    mock.enqueue(status: 503, body: { code: 'server/unavailable', message: 'Busy' }, headers: { 'x-request-id' => 'req-1' })
    error = assert_raises(CalmLens::ServerError) { mock.assets.list }
    assert_equal ['server/unavailable', 503, 'req-1', 'Busy'], [error.code, error.status, error.request_id, error.message]
    assert_equal 0, mock.assets.list['items'].length
  end

  def test_enqueued_errors_are_wrapped_like_network_failures
    mock = CalmLens::MockServerClient.new.enqueue_error(Net::ReadTimeout.new).enqueue_error(Errno::ECONNREFUSED.new)
    assert_equal 'sdk/timeout', assert_raises(CalmLens::TimeoutError) { mock.events.list }.code
    assert_equal 'sdk/transport-error', assert_raises(CalmLens::ConnectionError) { mock.events.list }.code
    assert_equal 2, mock.requests.size
  end

  def test_a_moderate_answer_that_is_not_a_decision_is_refused
    [nil, 'maybe', :blocked].each do |answer|
      mock = CalmLens::MockServerClient.new(moderate: ->(_input) { answer })
      error = assert_raises(CalmLens::InvalidArgumentError, answer.inspect) do
        mock.assets.classify(name: 'note.txt', content: { plain_text: 'hi', type: 'text/plain' })
      end
      assert_equal 'sdk/invalid-argument', error.code
    end
    error = assert_raises(CalmLens::InvalidArgumentError) { CalmLens::MockServerClient.new(moderate: 'blocked') }
    assert_equal 'sdk/invalid-argument', error.code
  end

  def test_decisions_take_symbol_qualifiers_and_refuse_scores_that_are_not_finite
    decision = CalmLens::MockDecision.of('blocked').flag(:violence, 0.9, 'violence-threat': 0.7)
    assert_equal({ 'violence-threat' => { 'status' => 'evaluated', 'someScore' => 0.7, 'likelihood' => 'likely' } },
                 decision.report.dig('raw', 'categories', 'violence', 'qualifiers'))
    [Float::NAN, Float::INFINITY, '0.5', Complex(0.5, 0)].each do |score|
      error = assert_raises(CalmLens::InvalidArgumentError, score.inspect) { CalmLens::MockDecision.of('blocked').flag('hate', score) }
      assert_equal 'sdk/invalid-argument', error.code
    end
  end

  def test_fail_next_request_refuses_partial_seconds_and_details_for_an_exception
    mock = CalmLens::MockServerClient.new
    [-> { mock.fail_next_request(Errno::ECONNRESET.new, details: { 'reason' => 'reset' }) },
     -> { mock.fail_next_request(Errno::ECONNRESET.new, retry_after: 1) },
     -> { mock.fail_next_request('upload/rate-limit-reached', retry_after: 1.5) },
     -> { mock.fail_next_request('upload/rate-limit-reached', retry_after: -1) }].each do |queue|
      assert_equal 'sdk/invalid-argument', assert_raises(CalmLens::InvalidArgumentError) { queue.call }.code
    end
    # Nothing was queued, so the next request reaches the API.
    assert_empty mock.assets.list['items']
    mock.fail_next_request('timeout', operation: 'assets.upload_part')
    assert_empty mock.assets.list['items']
  end

  def test_requests_are_snapshots
    mock = CalmLens::MockServerClient.new
    mock.assets.classify(name: 'text', content: { plain_text: 'hi', type: 'text/plain' })
    mock.requests[0].body.replace('changed')
    assert_equal 'hi', mock.requests[0].json.dig('content', 'plainText')
    assert_empty CalmLens::MockServerClient.new.requests
  end

  # Upload fields such as earlier posts and author IDs travel in the body, so a
  # request's recorded query (and URL) holds only transport values.
  def test_uploads_send_their_fields_in_the_body_and_only_transport_values_in_the_query
    mock = CalmLens::MockServerClient.new
    earlier = mock.text.classify(text: 'Another pupil wrote this', author_id: 'pupil-8').id
    fields = { author_id: 'pupil-7', context: { items: [{ asset_id: earlier }] } }
    earlier_posts = { 'items' => [{ 'assetId' => earlier }] }
    text = mock.text.classify(text: 'Same to you', **fields)
    file = mock.assets.create(name: 'photo.png', content: { data: 'hello', type: 'image/png' }, **fields)
    sent_text, sent_file = mock.requests.last(2)

    assert_equal [{ 'wait' => 'true' }, { 'wait' => 'false', 'contentType' => 'image/png', 'sizeInBytes' => '5' }],
                 [sent_text.query, sent_file.query]
    [sent_text, sent_file].each do |request|
      ['pupil-7', earlier].each do |value|
        refute_includes URI.decode_www_form_component(request.url), value
      end
    end
    assert_equal [{ 'plainText' => 'Same to you', 'type' => 'text/plain' }, 'pupil-7', earlier_posts],
                 sent_text.json.values_at('content', 'authorId', 'context')
    assert_nil sent_text.form
    assert_equal({ 'options' => { 'name' => 'photo.png', 'authorId' => 'pupil-7',
                                  'context' => earlier_posts },
                   'file' => 'hello' }, sent_file.form)
    [text, file].each { |asset| assert_equal 'pupil-7', asset['authorId'] }
  end

  # The newest posts' text fills 8,000 characters, so a reply's context leaves out the oldest; at most
  # 10 posts count; a deleted post is listed as missing; one whose content isn't kept is refused.
  def test_a_replys_context_keeps_the_latest_posts_whose_text_fits
    mock = CalmLens::MockServerClient.new
    keep = { retain_content: true }
    ids = ['first', "\u{1F30D}" * 1_999, 'x' * 2_000, 'y' * 2_000, 'z' * 2_000].map do |text|
      mock.text.classify(text: text, processing_options: keep).id
    end
    reply = mock.assets.create(name: 'reply.png', content: { data: 'hello', type: 'image/png' },
                               context: { items: ids.map { |id| { asset_id: id } } }, processing_options: keep)
    assert_equal ids.drop(1), reply.context.items.map(&:asset_id)
    many = Array.new(12) { |index| mock.text.classify(text: "post #{index}", processing_options: keep).id }
    gone = mock.text.classify(text: 'deleted', processing_options: keep).id
    # For good at once, skipping the trash.
    mock.assets.delete(gone, permanent: true)
    reply = mock.assets.create(name: 'reply.png', content: { data: 'hello', type: 'image/png' }, processing_options: keep,
                               context: { items: (many + [gone]).map { |id| { asset_id: id } } })
    context = reply.to_h['context']
    assert_equal [many.last(10), [{ 'assetId' => gone }]], [context['items'].map { |item| item['assetId'] }, context['missingItems']]
    temporary = mock.text.classify(text: 'not kept', processing_options: { retain_content: false }).id
    error = assert_raises(CalmLens::APIError) do
      mock.text.classify(text: 'reply', context: { items: [{ asset_id: temporary }] })
    end
    assert_equal [CalmLens::ErrorCodes::CONTEXT_CONTENT_NOT_RETAINED, { 'assetId' => temporary }], [error.code, error.details]
  end

  def form_body(boundary, options, file)
    "--#{boundary}\r\nContent-Disposition: form-data; name=\"options\"\r\nContent-Type: application/json\r\n\r\n" \
      "#{JSON.generate(options)}\r\n--#{boundary}\r\nContent-Disposition: form-data; name=\"file\"\r\n" \
      "Content-Type: image/png\r\n\r\n#{file}\r\n--#{boundary}--\r\n"
  end

  # Sends a request to the mock as a client of another SDK would, and returns the response.
  def raw_upload(mock, query, body, content_type, key: nil)
    headers = { 'X-Api-Key' => mock.instance_variable_get(:@api_key), 'Content-Type' => content_type,
                'X-CalmLens-Upload' => 'content' }
    headers['Idempotency-Key'] = key if key
    request = CalmLens::Transport::Request.new(method: 'POST', url: "#{mock.base_url}/projects/project-1/assets?#{query}",
                                               headers: headers, body: body)
    mock.send(:receive, request)
  end

  def test_the_mock_refuses_upload_fields_in_the_query_before_storing_anything
    mock = CalmLens::MockServerClient.new
    form = form_body('b1', { name: 'photo.png' }, 'hello')
    response = raw_upload(mock, 'wait=false&contentType=image%2Fpng&context=%7B%7D&authorId=pupil-7', form,
                          'multipart/form-data; boundary=b1')
    body = JSON.parse(response.body)
    assert_equal [400, CalmLens::ErrorCodes::UPLOAD_OPTIONS_IN_QUERY, { 'fields' => %w[authorId context] }],
                 [response.status, body['code'], body['details']]
    assert_empty mock.state.assets
  end

  def test_the_mock_refuses_a_raw_upload_that_is_not_an_upload_form
    mock = CalmLens::MockServerClient.new
    response = raw_upload(mock, 'wait=false&contentType=image%2Fpng', 'hello', 'image/png')
    assert_equal [415, CalmLens::ErrorCodes::REQUEST_UNSUPPORTED_CONTENT_TYPE], [response.status, JSON.parse(response.body)['code']]
    assert_empty mock.state.assets
  end

  # Like the API, a retried upload form matches by its options and file, not its boundary.
  def test_an_upload_form_retried_with_a_new_boundary_replays_and_other_options_reuse_the_key
    mock = CalmLens::MockServerClient.new
    query = 'wait=false&contentType=image%2Fpng'
    first = raw_upload(mock, query, form_body('b1', { name: 'a.png' }, 'hello'), 'multipart/form-data; boundary=b1', key: 'k1')
    again = raw_upload(mock, query, form_body('b2', { name: 'a.png' }, 'hello'), 'multipart/form-data; boundary=b2', key: 'k1')
    other = raw_upload(mock, query, form_body('b3', { name: 'b.png' }, 'hello'), 'multipart/form-data; boundary=b3', key: 'k1')

    assert_equal [200, 'true'], [again.status, again.headers['idempotent-replayed']]
    assert_equal JSON.parse(first.body)['id'], JSON.parse(again.body)['id']
    assert_equal CalmLens::ErrorCodes::IDEMPOTENCY_KEY_REUSED, JSON.parse(other.body)['code']
    assert_equal 1, mock.state.assets.size
  end
end

class MockModerationInputTest < Minitest::Test
  def test_mock_moderation_input_asset_is_a_model_with_method_and_hash_access
    seen = []
    mock = CalmLens::MockServerClient.new(moderate: lambda { |input|
      seen << [
        input.asset.class,
        input.asset.type,
        input.asset.name,
        input.asset.author_id,
        input.asset['type'],
        input.asset['name'],
        input.asset['authorId']
      ]
      'allowed'
    })
    mock.text.classify(text: 'hello', author_id: 'author-42')
    mock.assets.classify(name: 'photo.png', author_id: 'author-99', content: { data: 'png', type: 'image/png' })
    assert_equal [
      [CalmLens::Asset, 'plaintext-document', 'text', 'author-42', 'plaintext-document', 'text', 'author-42'],
      [CalmLens::Asset, 'image', 'photo.png', 'author-99', 'image', 'photo.png', 'author-99']
    ], seen
  end
end

class MockCleanupsTest < Minitest::Test
  def test_metadata_map_validation_on_create_classify_update_and_batch
    mock = CalmLens::MockServerClient.new
    seed_metadata_fields(mock)
    asset = mock.assets.create(
      name: 'photo.png', alt_text: 'A photo', content: { data: 'png', type: 'image/png' },
      metadata: { 'title' => 'Hello', 'count' => 3, 'active' => true,
                  'publishedOn' => '2026-01-15', 'source' => 'https://example.com' }
    )
    assert_equal 'A photo', asset.alt_text
    assert_equal({ 'title' => 'Hello', 'count' => 3, 'active' => true,
                   'publishedOn' => '2026-01-15', 'source' => 'https://example.com' }, asset.metadata)

    [{ 'title' => 123 }, { 'count' => 'three' }, { 'active' => 'yes' },
     { 'publishedOn' => 'not-a-date' }, { 'source' => 'not-a-url' }].each do |bad_meta|
      assert_raises(CalmLens::BadRequestError, bad_meta.inspect) do
        mock.assets.classify(name: 'bad.txt', content: { data: 'x', type: 'text/plain' }, metadata: bad_meta)
      end
      assert_raises(CalmLens::BadRequestError, bad_meta.inspect) { mock.assets.update(asset.id, metadata: bad_meta) }
      assert_raises(CalmLens::BadRequestError, bad_meta.inspect) do
        mock.assets.batch(asset_ids: [asset.id], operation: 'update-metadata', metadata: bad_meta)
      end
    end
  end

  def test_batch_set_visibility_and_metadata_clear
    mock = CalmLens::MockServerClient.new
    seed_metadata_fields(mock)
    asset = mock.assets.create(name: 'photo.png', content: { data: 'png', type: 'image/png' },
                               metadata: { 'title' => 'Hello', 'count' => 3 })

    mock.assets.batch(asset_ids: [asset.id], operation: 'set-visibility', visibility: 'public')
    assert_equal 'public', mock.assets.retrieve(asset.id).visibility

    mock.assets.batch(asset_ids: [asset.id], operation: 'update-metadata', metadata: { 'title' => nil, 'count' => 5 })
    after_batch = mock.assets.retrieve(asset.id)
    refute after_batch.metadata.key?('title')
    assert_equal 5, after_batch.metadata['count']
  end

  def test_legacy_metadata_item_arrays_on_create_multipart_update_and_batch
    mock = CalmLens::MockServerClient.new
    seed_metadata_fields(mock)
    created = mock.assets.create(
      name: 'legacy.txt',
      content: { data: 'hello', type: 'text/plain' },
      metadata: [{ 'id' => 'title', 'value' => 'First' }, { 'id' => 'title', 'value' => 'Legacy' },
                 { 'id' => 'count', 'value' => 7 }, { 'id' => 'ignored', 'value' => nil }]
    )
    assert_equal({ 'title' => 'Legacy', 'count' => 7 }, created.metadata)

    part_asset = mock.assets.create(
      name: 'legacy-part.txt',
      part: { data: 'part', type: 'text/plain', is_final: true },
      metadata: [{ 'id' => 'title', 'value' => 'Part' }, { 'id' => 'ignored', 'value' => nil }]
    )
    assert_equal({ 'title' => 'Part' }, part_asset.metadata)

    updated = mock.assets.update(created.id, metadata: [{ 'id' => 'title', 'value' => 'Updated' },
                                                        { 'id' => 'count', 'value' => nil }])
    assert_equal({ 'title' => 'Updated' }, updated.metadata)

    mock.assets.batch(asset_ids: [created.id], operation: 'update-metadata',
                      metadata: [{ 'id' => 'title', 'value' => nil }, { 'id' => 'count', 'value' => 12 }])
    assert_equal({ 'count' => 12 }, mock.assets.retrieve(created.id).metadata)
  end

  def test_legacy_metadata_validation_shapes_and_batch_errors
    mock = CalmLens::MockServerClient.new
    seed_metadata_fields(mock)
    mock.assets.create(name: 'seed.txt', content: { data: 'hello', type: 'text/plain' })

    bad_type = assert_raises(CalmLens::BadRequestError) do
      mock.assets.create(name: 'bad-legacy.txt', content: { data: 'hi', type: 'text/plain' },
                         metadata: [{ 'id' => 'count', 'value' => 'not-a-number' }])
    end
    assert_equal('validation/invalid-type', bad_type.details['issues'][0]['code'])
    assert_equal('metadata.count', bad_type.details['issues'][0]['path'])

    [
      ['x', 'metadata', 'validation/invalid-value'], [5, 'metadata', 'validation/invalid-value'],
      [true, 'metadata', 'validation/invalid-value'], [['x'], 'metadata.0', 'validation/invalid-type'],
      [[{ 'value' => 1 }], 'metadata.0.id', 'validation/invalid-type'],
      [[{ 'id' => 1, 'value' => 1 }], 'metadata.0.id', 'validation/invalid-type'],
      [[{ 'id' => '', 'value' => 1 }], 'metadata.0.id', 'validation/invalid-value'],
      [[{ 'id' => 'a' * 256, 'value' => 1 }], 'metadata.0.id', 'validation/invalid-value'],
      [[{ 'id' => 'ok' }], 'metadata.0.value', 'validation/invalid-value'],
      [(0..100).map { |i| { 'id' => "k#{i}", 'value' => i } }, 'metadata', 'validation/too-big'],
      [(0..100).to_h { |i| ["k#{i}", i] }, 'metadata', 'validation/too-big'],
      [[{ 'id' => 'big', 'value' => 'x' * 16_500 }], 'metadata', 'validation/too-big'],
      [{ 'big' => 'x' * 16_500 }, 'metadata', 'validation/too-big']
    ].each do |bad_shape, expected_path, expected_code|
      error = assert_raises(CalmLens::BadRequestError) do
        mock.assets.create(name: 'bad-shape.txt', content: { data: 'hi', type: 'text/plain' }, metadata: bad_shape)
      end
      assert_equal([expected_path, expected_code],
                   [error.details['issues'][0]['path'], error.details['issues'][0]['code']])
    end
  end

  def test_batch_update_metadata_rejects_nil_and_empty_inputs
    mock = CalmLens::MockServerClient.new
    asset = mock.assets.create(name: 'seed.txt', content: { data: 'hello', type: 'text/plain' })
    [[nil, 'validation/invalid-value'], [[], 'validation/too-small'], [{}, 'validation/too-small']].each do |bad_batch, code|
      error = assert_raises(CalmLens::BadRequestError) do
        mock.assets.batch(asset_ids: [asset.id], operation: 'update-metadata', metadata: bad_batch)
      end
      assert_equal(['metadata', code], [error.details['issues'][0]['path'], error.details['issues'][0]['code']])
    end
  end

  def seed_metadata_fields(mock)
    mock.metadata_fields.create(id: 'title', title: 'Title', type: 'string')
    mock.metadata_fields.create(id: 'count', title: 'Count', type: 'number')
    mock.metadata_fields.create(id: 'active', title: 'Active', type: 'boolean')
    mock.metadata_fields.create(id: 'publishedOn', title: 'Published', type: 'date')
    mock.metadata_fields.create(id: 'source', title: 'Source', type: 'url')
  end

  def test_authors_list_signals_page_size_and_asset_timeline_route
    mock = CalmLens::MockServerClient.new
    a1 = mock.assets.classify(name: 'a1.txt', author_id: 'u1', content: { data: 'a', type: 'text/plain' })
    mock.assets.classify(name: 'a2.txt', author_id: 'u1', content: { data: 'b', type: 'text/plain' })
    mock.decide(a1.id, 'blocked')

    mock.clear_requests
    signals = mock.authors.list_signals('u1', page_size: 1)
    assert_equal 'pageSize=1', URI(mock.requests.last.url).query
    assert_operator signals.items.size, :<=, 1

    assert_raises(CalmLens::BadRequestError) { mock.authors.list_signals('u1', page_size: 0) }
    assert_raises(CalmLens::BadRequestError) { mock.authors.list_signals('u1', page_size: 101) }

    mock.clear_requests
    timeline = mock.assets.list_timeline(a1.id)
    assert_equal "/assets/#{a1.id}/timeline", mock.requests.last.path
    assert_kind_of Array, timeline.items
  end

  def test_plaintext_document_serves_rendered_utf8_without_model_rendered_field
    mock = CalmLens::MockServerClient.new
    keep = { retain_content: true }
    note = mock.assets.classify(
      name: 'note.md',
      content: { plain_text: 'Hello, world!', type: 'text/markdown; charset=iso-8859-1' },
      processing_options: keep,
      visibility: 'private'
    )
    assert_equal 'plaintext-document', note['type']
    assert_nil note['content']['rendered']

    signed = mock.cdn.sign_asset_url(asset_id: note['id'], resource: 'rendered')
    fetched = mock.fetch_cdn(signed.url)
    assert_equal [200, 'text/markdown; charset=utf-8', 'Hello, world!'],
                 [fetched.status, fetched.headers['content-type'], fetched.body]

    public_note = mock.assets.classify(
      name: 'public.txt',
      content: { plain_text: 'Public note', type: 'text/plain' },
      processing_options: keep,
      visibility: 'public'
    )
    served = mock.cdn.serve(asset_id: public_note['id'], resource: 'rendered')
    assert_equal [200, 'text/plain; charset=utf-8', 'Public note'],
                 [served.status, served.headers['content-type'], served.body]

    rejected = mock.cdn.serve(asset_id: public_note['id'], resource: 'rendered', transform: 'width=10')
    assert_equal [400, CalmLens::ErrorCodes::TRANSFORM_INVALID], [rejected.status, JSON.parse(rejected.body)['code']]

    preview = mock.cdn.serve(asset_id: public_note['id'], resource: 'preview')
    assert_equal [404, CalmLens::ErrorCodes::ASSET_NO_RENDERED_VERSION], [preview.status, JSON.parse(preview.body)['code']]
  end
end
