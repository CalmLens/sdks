# frozen_string_literal: true

require 'minitest/autorun'
require 'calmlens/testing'

# A replacement version through the mock: the asset filter finds the decided original, and waiting
# for a resource the original won't render times out.
class AssetVersionsTest < Minitest::Test
  def test_a_new_version_replaces_the_original_once_decided
    assets = CalmLens::MockServerClient.new.assets
    first = assets.classify(name: 'one', external_id: 'post', content: { plain_text: 'one', type: 'text/plain' })
    second = assets.create_version(name: 'two', external_id: 'post', content: { plain_text: 'two', type: 'text/plain' })
    refute_equal first.id, second.id
    assert second.processing?
    assert_equal 'allowed', first.decision
    assert_equal [first.id], assets.list(filter: CalmLens::AssetFilter.decision.eq('allowed')).map(&:id)
    assert_raises(CalmLens::TimeoutError) { assets.wait_for_delivery(first.id, resource: 'preview', timeout: 0) }
  end
end
