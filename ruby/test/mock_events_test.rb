# frozen_string_literal: true

require 'minitest/autorun'
require 'calmlens/testing'

# Events carry only their asset's ID, in `resource`: the mock's assets carry the `sequence` that orders them
# against events, and `events.retrieve_asset` reads an event's asset as it is now.
class MockEventsTest < Minitest::Test
  def test_each_asset_the_mock_returns_has_the_resource_sequence_of_its_latest_event
    mock = CalmLens::MockServerClient.new(moderate: ->(_input) { 'pending' })
    start = mock.events.list['nextCursor']
    latest = -> { mock.events.list(cursor: start, page_size: 100)['items'].last }

    # asset.uploaded only: processing hasn't settled.
    uploaded = mock.assets.classify(name: 'note.txt', content: { data: 'hello', type: 'text/plain' })
    assert_equal 1, uploaded.sequence
    # asset.classified and asset.allowed follow.
    processed = mock.complete_processing(uploaded.id, 'allowed')
    assert_equal [3, 3], [latest.call.resource.sequence, processed.sequence]
    decided = mock.decide(uploaded.id, 'blocked')
    assert_equal ['asset.blocked', 4], [latest.call.type, latest.call.resource.sequence]
    assert_equal 4, decided.sequence
    assert_equal 4, mock.assets.retrieve(uploaded.id).sequence
    assert_equal [4], mock.assets.list['items'].map(&:sequence)
    assert_equal([4], mock.assets.search(query: 'note')['items'].map { |item| item.asset.sequence })

    # An enqueued event changes nothing else about the asset but takes its next number.
    queued = mock.enqueue_event(type: 'asset.review-requested', asset_id: uploaded.id)
    assert_equal ['asset', uploaded.id, 5], queued.resource.to_h.values_at('kind', 'id', 'sequence')
    mock.clear_requests
    retrieved = mock.events.retrieve_asset(queued)
    assert_equal [uploaded.id, 5], [retrieved.id, retrieved.sequence]
    assert_equal([['GET', "/assets/#{uploaded.id}"]], mock.requests.map { [_1.method, _1.path] })
  end

  def test_the_moderate_callback_sees_the_sequence_the_asset_has_when_it_is_asked
    sequences = []
    mock = CalmLens::MockServerClient.new(moderate: lambda { |input|
      sequences << input.asset['sequence']
      'pending'
    })
    asset = mock.assets.classify(name: 'note.txt', content: { data: 'hello', type: 'text/plain' })
    mock.complete_processing(asset.id, nil)
    # Before asset.uploaded, then after it.
    assert_equal [0, 1], sequences
  end

  def test_events_retrieve_asset_returns_nil_for_an_event_without_an_asset_sending_nothing
    mock = CalmLens::MockServerClient.new
    event = mock.enqueue_event(type: 'api-key.created')
    mock.clear_requests
    assert_nil mock.events.retrieve_asset(event)
    assert_nil mock.events.retrieve_asset(event.to_h)
    # An event about another kind of resource isn't about an asset either.
    %w[member api-key].each do |kind|
      about = CalmLens::Event.new(event.to_h.merge('resource' => { 'kind' => kind, 'id' => 'mem_1', 'sequence' => 2 }))
      assert_nil mock.events.retrieve_asset(about)
      assert_nil mock.events.retrieve_asset(about.to_h)
    end
    assert_empty mock.requests
    error = assert_raises(CalmLens::InvalidArgumentError) { mock.events.retrieve_asset('evt_1') }
    assert_equal 'sdk/invalid-argument', error.code
  end

  def test_events_retrieve_asset_reads_a_webhook_body_and_raises_not_found_once_the_asset_is_deleted
    mock = CalmLens::MockServerClient.new
    start = mock.events.list['nextCursor']
    asset = mock.assets.classify(name: 'note.txt', content: { data: 'hello', type: 'text/plain' })
    event = mock.events.list(cursor: start)['items'].first
    assert_equal asset.id, mock.events.retrieve_asset(CalmLens.to_webhook_event_payload(event)).id
    # For good at once, skipping the trash.
    mock.assets.delete(asset.id, permanent: true)
    error = assert_raises(CalmLens::NotFoundError) { mock.events.retrieve_asset(event) }
    assert_equal 'asset/not-found', error.code
  end

  def test_duplicate_external_id_errors_name_the_asset_holding_it_on_upload_and_update
    mock = CalmLens::MockServerClient.new
    holder = mock.assets.classify(name: 'a.txt', content: { data: 'a', type: 'text/plain' }, external_id: 'post-1')
    upload = assert_raises(CalmLens::ConflictError) do
      mock.assets.classify(name: 'b.txt', content: { data: 'b', type: 'text/plain' }, external_id: 'post-1')
    end
    assert_equal ['asset/duplicate-external-id', { 'assetId' => holder.id }], [upload.code, upload.details]
    other = mock.assets.classify(name: 'c.txt', content: { data: 'c', type: 'text/plain' })
    update = assert_raises(CalmLens::ConflictError) { mock.assets.update(other.id, external_id: 'post-1') }
    assert_equal ['asset/duplicate-external-id', { 'assetId' => holder.id }], [update.code, update.details]
  end

  def test_events_list_defaults_since_to_zero_when_cursor_and_since_are_omitted
    clock = 1_000
    mock = CalmLens::MockServerClient.new(now: -> { clock += 100 })
    asset = mock.assets.classify(name: 'note.txt', content: { data: 'hello', type: 'text/plain' })
    events = mock.events.list
    refute_empty events.items
    assert_includes events.items.map { |event| event.resource&.id }, asset.id
  end
end
