# frozen_string_literal: true

require 'minitest/autorun'
require 'calmlens/testing'

class MockSearchTest < Minitest::Test
  def test_search_results_enumerate_their_items
    mock = CalmLens::MockServerClient.new
    first = mock.assets.classify(name: 'red bicycle.txt', content: { data: 'hello', type: 'text/plain' })
    second = mock.assets.classify(name: 'red bicycle bell.txt', content: { data: 'hello', type: 'text/plain' })
    results = mock.assets.search(query: 'red bicycle')
    assert_equal [first.id, second.id].sort, results.map { |item| item.asset.id }.sort
    assert(results.all? { |item| item.score.is_a?(Numeric) && item.matched_fields.is_a?(Array) })
    refute_empty results
    # to_h stays the API's JSON form rather than Enumerable#to_h.
    assert_equal 'red bicycle', results.to_h['query']
    assert_empty mock.assets.search(query: 'unicycle').to_a
  end

  def test_search_paginates_with_cursors_and_filters_by_folder_and_accept
    mock = CalmLens::MockServerClient.new
    folder = mock.folders.create(name: 'Bikes')
    3.times do |i|
      mock.assets.classify(name: "bike-#{i}.png", folder_id: folder.id,
                           content: { data: 'png', type: 'image/png' })
    end
    mock.assets.classify(name: 'bike-note.txt', folder_id: folder.id,
                         content: { data: 'hello', type: 'text/plain' })

    first = mock.assets.search(query: 'bike', folder_id: folder.id, accept: 'image/*', page_size: 2)
    assert_equal [2, true], [first.items.size, first.has_more]
    refute_nil first.next_cursor

    second = mock.assets.search(query: 'bike', folder_id: folder.id, accept: 'image/*', page_size: 2,
                                cursor: first.next_cursor)
    assert_equal [1, false, nil], [second.items.size, second.has_more, second.next_cursor]
    assert_equal 3, (first.items + second.items).map { |item| item.asset.id }.uniq.size

    bad = assert_raises(CalmLens::BadRequestError) do
      mock.assets.search(query: 'other', cursor: first.next_cursor)
    end
    assert_equal 'cursor/invalid', bad.code
  end

  def test_search_filters_by_decision_and_validates_decision
    mock = CalmLens::MockServerClient.new(
      moderate: lambda { |input|
        return 'pending' if input.asset.name.start_with?('pending')

        input.asset.name.start_with?('blocked') ? 'blocked' : 'allowed'
      }
    )
    allowed = mock.assets.classify(name: 'allowed-item.txt', content: { data: 'hello', type: 'text/plain' })
    blocked = mock.assets.classify(name: 'blocked-item.txt', content: { data: 'hello', type: 'text/plain' })
    pending = mock.assets.create(name: 'pending-item.txt', content: { data: 'hello', type: 'text/plain' })

    assert_equal([allowed.id], mock.assets.search(query: 'item', decision: 'allowed').map { |item| item.asset.id })
    assert_equal([blocked.id], mock.assets.search(query: 'item', decision: 'blocked').map { |item| item.asset.id })
    assert_equal([pending.id], mock.assets.search(query: 'item', decision: 'pending').map { |item| item.asset.id })

    error = assert_raises(CalmLens::BadRequestError) { mock.assets.search(query: 'item', decision: 'invalid') }
    assert_equal 'validation/invalid-request', error.code
    assert_equal([%w[decision validation/invalid-value]], error.details['issues'].map { |issue| [issue['path'], issue['code']] })
  end

  def test_find_similar_finds_nothing_and_refuses_what_the_api_refuses
    mock = CalmLens::MockServerClient.new
    asset = mock.assets.classify(name: 'note.txt', content: { data: 'hello', type: 'text/plain' })
    assert_equal [[], nil], [asset.auto_tags, asset.alt_text]
    result = mock.assets.find_similar(asset.id, mode: 'duplicates')
    assert_equal ['duplicates', [], 'unavailable'], [result.mode, result.items, result.status]
    { { mode: 'nearby' } => %w[mode validation/invalid-value], { page_size: 0 } => %w[pageSize validation/too-small],
      { page_size: 21 } => %w[pageSize validation/too-big] }.each do |options, issue|
      error = assert_raises(CalmLens::BadRequestError, issue.join(' ')) { mock.assets.find_similar(asset.id, **options) }
      assert_equal 'validation/invalid-request', error.code
      assert_equal([issue], error.details['issues'].map { |found| [found['path'], found['code']] })
    end
    error = assert_raises(CalmLens::NotFoundError) { mock.assets.find_similar('asset_missing') }
    assert_equal CalmLens::ErrorCodes::ASSET_NOT_FOUND, error.code
  end

  def test_update_sets_and_clears_automatic_tags_and_alt_text
    mock = CalmLens::MockServerClient.new
    asset = mock.assets.classify(name: 'note.txt', content: { data: 'hello', type: 'text/plain' })
    updated = mock.assets.update(asset.id, auto_tags: ['beach'], alt_text: 'A beach')
    assert_equal [['beach'], 'A beach'], [updated.auto_tags, updated.alt_text]
    cleared = mock.assets.update(asset.id, auto_tags: nil, alt_text: nil)
    assert_equal [[], nil], [cleared.auto_tags, cleared.alt_text]
  end
end
