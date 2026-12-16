# frozen_string_literal: true

require 'json'
require 'minitest/autorun'
require 'net/http'
require 'uri'
require 'calmlens'
require_relative 'scripted_transport'

# What the client sends for decision long-polls, the events feed from a time, settings merge
# patches, text asset names and an upload's timeout.
class ClientRequestsTest < Minitest::Test
  include ScriptedTransport

  def test_wait_for_decision_long_polls_for_the_time_left_with_held_request_timeouts
    clock = 0.0
    sent = []
    transport = lambda do |request|
      query = URI.decode_www_form(URI(request.url).query.to_s).to_h
      sent << [query, request.timeout]
      clock += query.fetch('waitTimeout', '0').to_i
      CalmLens::Response.new(status: 200, headers: {},
                             body: JSON.generate('id' => 'asset-1', 'classification' => { 'status' => 'processing',
                                                                                          'moderation' => { 'decision' => nil } }))
    end
    client = CalmLens::ServerClient.new(api_key: 'key', project_id: 'project', transport: transport, timeout: 5)
    pauses = []
    client.instance_variable_get(:@session).use_clock(monotonic: -> { clock }, pause: lambda { |seconds|
      pauses << seconds
      clock += seconds
    })
    error = assert_raises(CalmLens::TimeoutError) { client.assets.wait_for_decision('asset-1', timeout: 70.5) }
    assert_equal({ 'assetId' => 'asset-1', 'classificationStatus' => 'processing', 'moderationDecision' => nil }, error.details)
    # Held checks follow each other at once and outlast their wait by the margin, whatever the
    # client's timeout; with under a second left it checks plainly, then pauses to the deadline.
    assert_equal([[{ 'waitFor' => 'decision', 'waitTimeout' => '30' }, 40], [{ 'waitFor' => 'decision', 'waitTimeout' => '30' }, 40],
                  [{ 'waitFor' => 'decision', 'waitTimeout' => '10' }, 20], [{}, 5]], sent)
    assert_equal [0.5], pauses
    sent.clear
    client.assets.retrieve('asset-1', wait_for: 'decision', wait_timeout: 3)
    assert_equal [[{ 'waitFor' => 'decision', 'waitTimeout' => '3' }, 13]], sent
    [1.5, true].each do |wait|
      assert_raises(CalmLens::InvalidArgumentError) { client.assets.retrieve('asset-1', wait_for: 'decision', wait_timeout: wait) }
    end
    # The API judges the wait's range; the response is still awaited for the wait asked for.
    sent.clear
    client.assets.retrieve('asset-1', wait_for: 'decision', wait_timeout: 45)
    assert_equal [[{ 'waitFor' => 'decision', 'waitTimeout' => '45' }, 55]], sent
  end

  def test_events_since_a_time_start_there_and_continue_by_cursor
    page = { 'items' => [], 'excludedTypes' => [] }
    client, sent = scripted([200, JSON.generate(page.merge('nextCursor' => 'c2', 'hasMore' => true))],
                            [200, JSON.generate(page.merge('nextCursor' => 'c3', 'hasMore' => false))])
    client.events.list(since: 1_700_000_000_000, types: ['asset.blocked']).each_page.to_a
    queries = sent.map { |request| URI.decode_www_form(URI(request.url).query.to_s).to_h }
    assert_equal [{ 'since' => '1700000000000', 'types' => 'asset.blocked' }, { 'cursor' => 'c2', 'types' => 'asset.blocked' }], queries
  end

  def test_find_similar_sends_the_asset_path_and_query_and_reads_the_typed_result
    match = JSON.parse(OK).merge('id' => 'a2', 'autoTags' => ['beach'], 'altText' => 'A beach')
    result = { 'mode' => 'duplicates', 'status' => 'ready', 'items' => [{ 'asset' => match, 'score' => nil, 'distance' => 3 }] }
    client, sent = scripted([200, JSON.generate(result)])
    similar = client.assets.find_similar('a 1', mode: 'duplicates', page_size: 5)
    assert_equal ['GET', '/v1/assets/a%201/similar', { 'mode' => 'duplicates', 'pageSize' => '5' }],
                 [sent[0].method, URI(sent[0].url).path, URI.decode_www_form(URI(sent[0].url).query.to_s).to_h]
    assert_instance_of CalmLens::SimilarAssets, similar
    assert_equal %w[duplicates ready], [similar.mode, similar.status]
    item = similar.items.first
    assert_instance_of CalmLens::SimilarAsset, item
    assert_equal ['a2', nil, 3, ['beach'], 'A beach'], [item.asset.id, item.score, item.distance, item.asset.auto_tags, item.asset.alt_text]
  end

  def test_update_sends_auto_tags_and_clears_alt_text_with_nil
    client, sent = scripted([200, OK])
    client.assets.update('a1', auto_tags: ['beach'], alt_text: nil)
    assert_equal({ 'autoTags' => ['beach'], 'altText' => nil }, JSON.parse(drain(sent[0])))
  end

  def test_policy_settings_and_project_settings_are_merge_patches
    client, sent = scripted([200, JSON.generate('id' => 'pol_1')], [200, JSON.generate('settings' => {}, 'revision' => 2)])
    client.policies.update('pol_1', revision: 3, settings: { category_settings: { spam: { action: 'hide' } } })
    assert_equal ['PATCH', { 'revision' => 3, 'settings' => { 'categorySettings' => { 'spam' => { 'action' => 'hide' } } } }],
                 [sent[0].method, JSON.parse(drain(sent[0]))]
    client.projects.update_settings(settings: { human_review: { allowed_sample_percent: nil } }, revision: 1)
    patch = { 'settings' => { 'humanReview' => { 'allowedSamplePercent' => nil } }, 'revision' => 1 }
    assert_equal ['PATCH', '/v1/projects/project/settings', patch],
                 [sent[1].method, URI(sent[1].url).path, JSON.parse(drain(sent[1]))]
  end

  def test_timeline_signals_search_batch_and_metadata_requests
    empty_page = JSON.generate('items' => [])
    client, sent = scripted([200, empty_page], [200, empty_page],
                            [200, JSON.generate('query' => 'cat', 'items' => [], 'hasMore' => false)],
                            [200, OK], [200, OK], [200, OK])
    client.assets.list_timeline('a1', cursor: 'cur_t', page_size: 5)
    assert_equal ['GET', '/v1/assets/a1/timeline', 'cursor=cur_t&pageSize=5'],
                 [sent[0].method, URI(sent[0].url).path, URI(sent[0].url).query]

    client.authors.list_signals('u1', page_size: 25)
    assert_equal ['GET', '/v1/projects/project/authors/u1/signals', 'pageSize=25'],
                 [sent[1].method, URI(sent[1].url).path, URI(sent[1].url).query]

    client.assets.search(query: 'cat', cursor: 'cur_1', folder_id: 'fld_1', accept: 'image/*', decision: 'allowed')
    search_query = URI.decode_www_form(URI(sent[2].url).query).to_h
    assert_equal(
      { 'query' => 'cat', 'cursor' => 'cur_1', 'folderId' => 'fld_1', 'accept' => 'image/*', 'decision' => 'allowed' },
      search_query
    )

    client.assets.create(url: 'https://example.com/a.jpg', alt_text: 'Cat', metadata: { 'tag' => 'pet' })
    assert_equal({ 'url' => 'https://example.com/a.jpg', 'altText' => 'Cat', 'metadata' => { 'tag' => 'pet' } },
                 JSON.parse(drain(sent[3])))

    client.assets.batch(asset_ids: ['a1'], operation: 'set-visibility', visibility: 'public')
    assert_equal({ 'assetIds' => ['a1'], 'operation' => 'set-visibility', 'visibility' => 'public' },
                 JSON.parse(drain(sent[4])))

    client.assets.batch(asset_ids: ['a1'], operation: 'update-metadata', metadata: { 'tag' => nil, 'note' => 'ok' })
    assert_equal({ 'assetIds' => ['a1'], 'operation' => 'update-metadata', 'metadata' => { 'tag' => nil, 'note' => 'ok' } },
                 JSON.parse(drain(sent[5])))
  end

  def test_a_text_asset_is_named_after_its_external_id_unless_named
    client, sent = scripted(*Array.new(3) { [200, OK] })
    client.text.classify(text: 'hi', external_id: 'post-1')
    client.text.classify(text: 'hi', external_id: 'post-2', name: 'Post')
    client.text.classify(text: 'hi')
    assert_equal(%w[post-1 Post text], sent.map { |request| JSON.parse(drain(request))['name'] })
  end

  def test_an_upload_timeout_names_its_idempotency_key_and_external_id_to_look_it_up
    client, sent = scripted(Net::ReadTimeout.new, [200, OK], max_retries: 0)
    error = assert_raises(CalmLens::TimeoutError) { client.text.classify(text: 'hi', external_id: 'post-1') }
    key = sent[0].headers['Idempotency-Key']
    assert_kind_of String, key
    assert_equal [CalmLens::SdkErrorCodes::TIMEOUT, key, 'post-1'],
                 [error.code, error.details['idempotencyKey'], error.details['externalId']]
    # Sent again with the same key, the upload replays rather than adding a second asset.
    client.text.classify(text: 'hi', external_id: 'post-1', request_options: { idempotency_key: key })
    assert_equal key, sent[1].headers['Idempotency-Key']
  end
end
