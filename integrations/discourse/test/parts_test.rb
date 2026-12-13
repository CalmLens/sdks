# frozen_string_literal: true

require_relative "test_helper"

class PartsTest < Minitest::Test
  include DiscourseCalmLens

  def parts
    Parts
      .new
      .with("text:aa", asset_id: "asset_1", decision: "blocked")
      .with("upload:bb", asset_id: "asset_2", decision: "allowed")
  end

  def test_round_trips_through_the_custom_field
    assert_equal parts, Parts.parse(parts.to_json)
  end

  def test_reads_a_post_never_checked_or_a_damaged_field_as_empty
    assert_empty Parts.parse(nil)
    assert_empty Parts.parse("{not json")
  end

  def test_keys_name_the_content
    assert_equal Parts.text_key("Hello"), Parts.text_key("Hello")
    refute_equal Parts.text_key("Hello"), Parts.text_key("Hello again")
  end

  def test_finds_a_part_by_its_asset_and_lists_held_and_text_assets
    assert_equal "upload:bb", parts.key_of("asset_2")
    assert_nil parts.key_of("asset_9")
    assert_equal ["asset_1"], parts.held_asset_ids
    assert_equal ["asset_1"], parts.text_asset_ids
    assert_equal :hold, parts.outcome
  end

  def test_a_moderators_decision_replaces_the_held_decision
    assert_equal :show, parts.deciding(["asset_1"], "allowed").outcome
  end

  def test_drops_parts_an_edit_removed
    assert_equal :show, parts.only(["upload:bb"]).outcome
  end
end
