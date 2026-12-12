# frozen_string_literal: true

require 'minitest/autorun'
require 'calmlens/testing'

# The mock keeps an asset's versions as the API does: an overwrite upload takes over the external ID
# once approved, deleting a version for good keeps the rest of its chain linked, and a trashed asset
# keeps its external ID without reserving it.
class MockVersionsTest < Minitest::Test
  def upload(mock, name, **)
    mock.assets.classify(name: name, content: { data: name, type: 'text/plain' }, external_id: 'post-1', **)
  end

  def test_deleting_a_middle_version_for_good_links_its_newer_version_to_its_older_one
    mock = CalmLens::MockServerClient.new
    first = upload(mock, 'v1.txt')
    second = upload(mock, 'v2.txt', overwrite: true)
    third = upload(mock, 'v3.txt', overwrite: true)
    assert_equal [third.id, second.id, first.id], mock.assets.list_versions(first.id, page_size: 1).auto_paging_each.map(&:id)

    # For good at once, skipping the trash.
    mock.assets.delete(second.id, permanent: true)
    assert_equal [third.id, first.id], mock.assets.list_versions(third.id).map(&:id)
    assert_equal [third.id, nil], [mock.assets.retrieve(first.id).replaced_by_asset_id, mock.assets.retrieve(third.id).trashed_at]
    assert_equal first.id, mock.assets.retrieve(third.id).previous_asset_id
  end

  def test_a_trashed_asset_keeps_its_external_id_and_is_listed_only_in_the_trash
    mock = CalmLens::MockServerClient.new(now: -> { 1_000 })
    first = upload(mock, 'v1.txt')
    mock.assets.delete(first.id)
    # A trashed asset acts as deleted unless it's asked for with `include_trashed`.
    assert_equal 'asset/not-found', assert_raises(CalmLens::NotFoundError) { mock.assets.retrieve(first.id) }.code
    trashed = mock.assets.retrieve(first.id, include_trashed: true)
    assert_equal ['post-1', 1_000], [trashed.external_id, trashed.trashed_at]
    assert_equal [first.id], mock.assets.list(trashed: true).map(&:id)
    assert_empty mock.assets.list.to_a
  end

  def test_a_trashed_asset_restored_after_its_external_id_is_taken_names_the_holder
    mock = CalmLens::MockServerClient.new
    first = upload(mock, 'v1.txt')
    mock.assets.delete(first.id)
    second = upload(mock, 'v2.txt')
    error = assert_raises(CalmLens::ConflictError) { mock.assets.restore(first.id) }
    assert_equal ['asset/external-id-taken', second.id], [error.code, error.details['assetId']]
    refute_nil mock.assets.retrieve(first.id, include_trashed: true).trashed_at
  end
end
