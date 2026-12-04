# frozen_string_literal: true

require 'minitest/autorun'
require 'calmlens/testing'

# The mock's asset history: decisions, reports and the reviews they settle.
class MockHistoryTest < Minitest::Test
  def test_a_decision_through_the_api_is_recorded_in_the_history_as_the_api_keys
    mock = CalmLens::MockServerClient.new
    asset = mock.assets.classify(name: 'note.txt', content: { data: 'hello', type: 'text/plain' })
    blocked = mock.assets.decide(asset['id'], decision: 'blocked', note: '  Spam  ', categories: %w[spam harassment])
    history = blocked.dig('classification', 'moderation', 'history').map(&:to_h)
    key = { 'type' => 'api-key', 'id' => CalmLens::MockServerClient::API_KEY_ID, 'name' => nil }
    assert_equal([%w[moderated allowed], %w[decided blocked]], history.map { |entry| entry.values_at('type', 'decision') })
    assert_equal({ 'actor' => key, 'previousDecision' => 'allowed', 'applied' => true, 'note' => 'Spam',
                   'categories' => %w[spam harassment], 'reviewId' => nil, 'appealId' => nil },
                 history.last.slice('actor', 'previousDecision', 'applied', 'note', 'categories', 'reviewId', 'appealId'))
    # The reviewer's decision is in force, with its categories; the automated one stays as moderation made it.
    moderation = blocked.classification.moderation
    assert_equal ['reviewer', %w[spam harassment], 'allowed', []],
                 [moderation.decided_by, moderation.flagged_categories, moderation.automated.decision,
                  moderation.automated.flagged_categories]
    assert_equal({ 'decision' => 'blocked', 'categories' => %w[spam harassment], 'note' => 'Spam', 'at' => history.last['at'],
                   'actor' => key, 'reviewId' => nil, 'appealId' => nil }, moderation.review.to_h)
    event = mock.events.list(since: 0).items.find { |item| item.type == 'asset.blocked' }
    assert_equal [%w[spam harassment], 'An API key'], CalmLens.get_event_facts(event).values_at('reviewer-categories', 'reviewer-name')
    error = assert_raises(CalmLens::APIError) { mock.assets.decide(asset['id'], decision: 'allowed', note: 'x', categories: %w[spam spam]) }
    assert_equal CalmLens::ErrorCodes::VALIDATION_INVALID_REQUEST, error.code
  end

  def test_reports_join_the_history_and_an_api_decision_settles_the_waiting_review
    mock = CalmLens::MockServerClient.new
    asset = mock.text.classify(text: 'hello')
    first = mock.assets.request_review(asset['id'], note: 'rude', reporter_id: ' user-1 ')
    second = mock.assets.request_review(asset['id'], note: 'still rude')
    assert_equal [201, 200, first['id'], 'still rude'],
                 [first.last_response.status, second.last_response.status, second['id'], second['note']]
    mock.assets.decide(asset['id'], decision: 'allowed', note: 'fine')
    history = mock.assets.retrieve(asset['id']).dig('classification', 'moderation', 'history').map(&:to_h)
    assert_equal(%w[moderated reported review-requested reported decided], history.map { |entry| entry['type'] })
    assert_equal([['user-1', first['id']], [nil, first['id']]],
                 history.select { |entry| entry['type'] == 'reported' }.map { |entry| entry.values_at('reporterId', 'reviewId') })
    assert_equal [false, first['id']], history.last.values_at('applied', 'reviewId')
    events = mock.events.list(since: 0).items
    assert_equal(2, events.count { |event| event.type == 'asset.reported' })
    completed = events.find { |event| event.type == 'asset.review-completed' }
    assert_equal [first['id'], 'allowed', false], CalmLens.get_event_facts(completed).values_at('review-id', 'decision', 'applied-to-asset')
    error = assert_raises(CalmLens::APIError) { mock.assets.decide(asset['id'], decision: 'allowed', note: 'again') }
    assert_equal CalmLens::ErrorCodes::ASSET_DECISION_UNCHANGED, error.code
  end
end
