# frozen_string_literal: true

require_relative "test_helper"

class ExternalIdTest < Minitest::Test
  include DiscourseCalmLens

  def test_leads_back_to_the_post
    assert_equal 42, ExternalId.post_id(ExternalId.for(42, Parts.text_key("Hello")))
    assert_equal 42, ExternalId.post_id(ExternalId.for(42, Parts.upload_key("A" * 40)))
  end

  def test_ignores_external_ids_the_plugin_did_not_make
    assert_nil ExternalId.post_id("comment-42")
    assert_nil ExternalId.post_id(nil)
  end
end
