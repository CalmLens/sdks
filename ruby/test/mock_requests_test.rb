# frozen_string_literal: true

require 'minitest/autorun'
require 'calmlens/testing'

# How the mock answers plain text without a type, review requests, URL uploads of served URLs and requests it was told to fail,
# beyond what mock-scenarios.json checks.
class MockRequestsTest < Minitest::Test
  KEEP = { retain_content: true }.freeze
  # A key that may read private content from the CDN; the default key may not.
  DOWNLOAD = CalmLens::MockServerClient.create_api_key([{ actions: ['assets:download'], folder_id: nil, include_subfolders: true }])

  def test_plain_text_without_a_type_is_stored_as_a_text_document
    asset = CalmLens::MockServerClient.new.assets.create(name: 'comment', content: { plain_text: 'Hello' })
    assert_equal 'plaintext-document', asset['type']
  end

  def test_review_requests_refuse_held_and_child_assets
    mock = CalmLens::MockServerClient.new
    held = mock.assets.classify(name: 'held.png', content: { data: 'held', type: 'image/png' }, processing_options: KEEP)
    mock.state.assets[held['id']]['content']['safetyHold'] = { 'reason' => 'suspected-csam' }
    child = mock.assets.classify(name: 'frame.png', content: { data: 'frame', type: 'image/png' }, processing_options: KEEP)
    mock.state.assets[child['id']]['parentId'] = held['id']
    error = assert_raises(CalmLens::APIError) { mock.assets.request_review(held['id']) }
    assert_equal ['asset/held', 423, { 'hold' => 'safety' }], [error.code, error.status, error.details]
    error = assert_raises(CalmLens::ConflictError) { mock.assets.request_review(child['id'], note: 'Reported') }
    assert_equal ['asset/not-reviewable', { 'reason' => 'child-asset' }], [error.code, error.details]
    assert_nil mock.assets.retrieve(child['id']).classification.moderation.pending_review
  end

  def test_child_assets_move_with_their_parent_and_never_on_their_own
    mock = CalmLens::MockServerClient.new
    folder = mock.folders.create(name: 'Pages')['id']
    ids = %w[page extracted nested].map { |name| mock.assets.create(name: name, content: { plain_text: name })['id'] }
    # The mock extracts no children itself, so these are linked as the pipeline would link them.
    mock.state.assets[ids[1]]['parentId'] = ids[0]
    mock.state.assets[ids[2]]['parentId'] = ids[1]
    folders = -> { ids.map { |id| mock.assets.retrieve(id)['folderId'] } }
    assert_equal folder, mock.assets.move(ids[0], folder_id: folder)['folderId']
    assert_equal [folder] * 3, folders.call
    error = assert_raises(CalmLens::ConflictError) { mock.assets.move(ids[1], folder_id: nil) }
    assert_equal ['asset/child-not-movable', 409], [error.code, error.status]
    # The whole batch is refused, so the parent named before the child stays where it is.
    error = assert_raises(CalmLens::ConflictError) { mock.assets.batch(asset_ids: ids.take(2), operation: 'move', folder_id: nil) }
    assert_equal 'asset/child-not-movable', error.code
    assert_equal [folder] * 3, folders.call
    mock.assets.batch(asset_ids: ids.take(1), operation: 'move', folder_id: nil)
    assert_equal [nil] * 3, folders.call
  end

  def test_serve_url_needs_an_absolute_url_and_a_content_type
    mock = CalmLens::MockServerClient.new(api_key: DOWNLOAD)
    [['/photo', 'image/png'], ['https://example.test/photo', ' ']].each do |url, type|
      error = assert_raises(CalmLens::InvalidArgumentError) { mock.serve_url(url, content: 'bytes', type: type) }
      assert_equal 'sdk/invalid-argument', error.code
    end
    mock.serve_url('HTTPS://Example.test/photo', content: 'first', type: 'image/png')
    mock.serve_url('https://example.test/photo', content: 'second', type: 'image/png')
    asset = mock.assets.classify(name: 'photo', url: 'https://example.test/photo', processing_options: KEEP)
    assert_equal 'second'.b, mock.cdn.serve(asset_id: asset['id'], resource: 'original').body.b
  end

  def test_fail_requests_takes_the_requests_earlier_failures_leave
    mock = CalmLens::MockServerClient.new
    mock.fail_next_request('server/internal-error')
    mock.fail_requests('timeout')
    codes = Array.new(3) { assert_raises(CalmLens::Error) { mock.folders.list }.code }
    assert_equal %w[server/internal-error sdk/timeout sdk/timeout], codes
    mock.clear_failures
    assert_empty mock.folders.list.items
  end
end
