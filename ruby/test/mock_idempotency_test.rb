# frozen_string_literal: true

require 'minitest/autorun'
require 'calmlens/testing'

# The mock honours an Idempotency-Key on every write, as CalmLens does.
class MockIdempotencyTest < Minitest::Test
  # Like the API, every write runs under its key, not only uploads; reads ignore it.
  def test_every_write_replays_a_repeated_idempotency_key
    mock = CalmLens::MockServerClient.new
    keyed = ->(key) { { request_options: { idempotency_key: key } } }
    first = mock.folders.create(name: 'Uploads', **keyed.call('folder-1'))
    again = mock.folders.create(name: 'Uploads', **keyed.call('folder-1'))
    assert_equal [first.id, 'true'], [again.id, again.last_response.headers['idempotent-replayed']]
    assert_nil first.last_response.headers['idempotent-replayed']
    assert_equal [first.id], mock.state.folders.keys
    reused = assert_raises(CalmLens::ConflictError) { mock.folders.create(name: 'Other', **keyed.call('folder-1')) }
    assert_equal CalmLens::ErrorCodes::IDEMPOTENCY_KEY_REUSED, reused.code

    mock.folders.delete(first.id, **keyed.call('delete-1'))
    # The repeated delete replays its first answer instead of finding no folder.
    mock.folders.delete(first.id, **keyed.call('delete-1'))
    assert_equal 200, mock.requests.last.status
    assert_empty mock.state.folders
    missing = assert_raises(CalmLens::NotFoundError) { mock.folders.retrieve(first.id, **keyed.call('delete-1')) }
    assert_equal CalmLens::ErrorCodes::FOLDER_NOT_FOUND, missing.code
  end

  def test_a_keyed_write_is_retried_and_an_unkeyed_one_is_not
    mock = CalmLens::MockServerClient.new(max_retries: 1, retry_base_delay: 0)
    mock.enqueue(status: 503, body: { code: 'search/unavailable', message: 'Try again' })
    mock.hash_lists.create(name: 'Known', action: 'flag', request_options: { idempotency_key: 'list-1' })
    sent = mock.requests.map { |r| [r.headers['Idempotency-Key'], r.status] }
    assert_equal [['list-1', 503], ['list-1', 201]], sent
    assert_equal 1, mock.state.hash_lists.size

    mock.enqueue(status: 503, body: { code: 'search/unavailable', message: 'Try again' })
    assert_raises(CalmLens::ServerError) { mock.hash_lists.create(name: 'Unkeyed', action: 'flag') }
    assert_equal 3, mock.requests.size
  end

  def test_ensure_lenses_gives_each_request_of_a_keyed_call_its_own_key
    mock = CalmLens::MockServerClient.new
    lenses = Array.new(101) { |n| { identifier: "lens-#{n}", name: "Lens #{n}", type: 'image', transform: { width: 100 + n } } }
    assert_equal 101, mock.ensure_lenses(lenses: lenses, request_options: { idempotency_key: 'lenses-1' }).size
    assert_equal(%w[lenses-1:chunk-1 lenses-1:chunk-2], mock.requests.map { |r| r.headers['Idempotency-Key'] })
    more = lenses.map { |lens| lens.merge(identifier: "other-#{lens[:identifier]}") }
    error = assert_raises(CalmLens::InvalidArgumentError) do
      mock.ensure_lenses(lenses: more, request_options: { idempotency_key: 'k' * 241 })
    end
    assert_equal CalmLens::SdkErrorCodes::INVALID_ARGUMENT, error.code
    assert_equal 2, mock.requests.size
  end
end
