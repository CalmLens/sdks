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
end
