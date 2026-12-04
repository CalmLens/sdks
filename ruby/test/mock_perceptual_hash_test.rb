# frozen_string_literal: true

require 'minitest/autorun'
require 'calmlens/testing'

class MockPerceptualHashTest < Minitest::Test
  KEEP = { retain_content: true }.freeze

  def test_a_declared_perceptual_hash_makes_a_copy_a_near_match_of_a_listed_image
    flip = ->(hash, bits) { format('%064x', hash.to_i(16) ^ (((1 << bits) - 1) << (256 - bits))) }
    mock = CalmLens::MockServerClient.new
    original = mock.assets.classify(name: 'a.png', content: { data: 'original', type: 'image/png' }, processing_options: KEEP)
    listed = original.dig('content', 'perceptualHash')
    list = mock.hash_lists.create(name: 'Removed images', action: 'block')
    entry = mock.hash_lists.add_entry(list['id'], asset_id: original['id'])
    upload_copy = -> { mock.assets.classify(name: 'b.png', content: { data: 'resized', type: 'image/png' }, processing_options: KEEP) }

    mock.set_perceptual_hash('resized', flip.call(listed, 12))
    copy = upload_copy.call
    moderation = copy.to_h.dig('classification', 'moderation')
    assert_equal [flip.call(listed, 12), 'blocked', 'hash-list'],
                 [copy.dig('content', 'perceptualHash'), moderation['decision'], moderation.dig('automated', 'source')]
    assert_equal [{ 'source' => 'hash-list', 'hashListId' => list['id'], 'hashListEntryId' => entry['id'], 'distance' => 12,
                    'action' => 'block' }], moderation.dig('raw', 'hashMatches')

    # A block list only flags a looser match, and ignores one more than 31 bits away.
    mock.set_perceptual_hash('resized', flip.call(listed, 20))
    moderation = upload_copy.call.to_h.dig('classification', 'moderation')
    found = moderation.dig('raw', 'hashMatches').map { |match| match.values_at('distance', 'action') }
    assert_equal ['allowed', [[20, 'flag']]], [moderation['decision'], found]
    mock.set_perceptual_hash('resized', flip.call(listed, 32))
    assert_empty upload_copy.call.to_h.dig('classification', 'moderation', 'raw', 'hashMatches')

    # A hash below quality 50 matches nothing.
    mock.set_perceptual_hash('resized', listed, quality: 40)
    copy = upload_copy.call.to_h
    assert_equal [40, []], [copy.dig('content', 'perceptualHashQuality'), copy.dig('classification', 'moderation', 'raw', 'hashMatches')]
    [['abc', 100], ['0' * 64, 101]].each do |hash, quality|
      error = assert_raises(CalmLens::Error) { mock.set_perceptual_hash('resized', hash, quality: quality) }
      assert_equal 'sdk/invalid-argument', error.code
    end
  end
end
