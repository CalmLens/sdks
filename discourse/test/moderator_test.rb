# frozen_string_literal: true

require_relative "test_helper"

class ModeratorTest < Minitest::Test
  include DiscourseCalmLens

  def setup
    @mock = MockCalmLens.client
    @site = @mock.sites.create(name: "Forum", origins: ["https://forum.example"])
    @moderator = Moderator.new(client: @mock, site_id: @site.id)
  end

  def image(bytes, sha1: "c" * 40, type: "image/png")
    { sha1: sha1, name: "photo.png", type: type, read: -> { bytes } }
  end

  def check(text, parts: Parts.new, post_id: nil, images: [], context: [])
    @moderator.check(
      parts: parts,
      post_id: post_id,
      user_id: 3,
      text: text,
      images: images,
      context_asset_ids: context,
    )
  end

  def test_sends_a_new_posts_text_with_its_author_and_site
    parts = check("this is blocked")

    assert_equal :hold, parts.outcome
    sent = JSON.parse(MockCalmLens.uploads(@mock).last.body)
    assert_equal "discourse-user-3", sent["authorId"]
    assert_equal @site.id, sent["siteId"]
    assert_nil sent["externalId"]
  end

  def test_holds_a_post_whose_image_is_blocked
    parts = check("a fine caption", images: [image("png bytes, blocked")])

    assert_equal :hold, parts.outcome
    asset_id = parts[Parts.upload_key("c" * 40)].asset_id
    assert_equal "png bytes, blocked".b, @mock.state.content[asset_id]["parts"].values.join.b
  end

  def test_leaves_other_uploads_alone
    parts = check("a fine caption", images: [image("%PDF blocked", type: "application/pdf")])

    assert_equal :show, parts.outcome
    assert_equal 1, MockCalmLens.uploads(@mock).size
  end

  def test_sends_the_earlier_posts_as_context
    earlier = check("first post").text_asset_ids
    check("a reply", context: earlier)

    sent = JSON.parse(MockCalmLens.uploads(@mock).last.body)
    assert_equal [{ "assetId" => earlier.first }], sent.dig("context", "items")
  end

  def test_an_edit_checks_only_what_changed
    before = check("first words", images: [image("png bytes")])
    after = check("second words, blocked", parts: before, post_id: 7, images: [image("png bytes")])

    assert_equal 3, MockCalmLens.uploads(@mock).size
    assert_equal before[Parts.upload_key("c" * 40)], after[Parts.upload_key("c" * 40)]
    assert_nil after[Parts.text_key("first words")]
    assert_equal :hold, after.outcome
    sent = JSON.parse(MockCalmLens.uploads(@mock).last.body)
    assert_equal 7, ExternalId.post_id(sent["externalId"])
  end

  def test_an_edit_back_to_text_checked_before_reuses_its_asset
    check("same words", post_id: 7)
    again = check("same words", post_id: 7)

    assert_equal 1, @mock.state.assets.size
    assert_equal :show, again.outcome
  end

  def test_leaves_undecided_content_pending
    assert_equal :pending, check("pending words").outcome
  end

  def test_links_a_new_posts_assets_to_it_and_reads_their_decisions_back
    parts = check("this is blocked")
    @moderator.link(parts, 7)
    @moderator.link(parts, 7)
    asset_id = parts.held_asset_ids.first
    @mock.decide(asset_id, "allowed")

    assert_equal [7, "allowed"], @moderator.current(asset_id)
  end

  def test_reads_an_unlinked_asset_as_a_post_still_in_the_queue
    asset_id = check("this is blocked").held_asset_ids.first

    assert_equal [nil, "blocked"], @moderator.current(asset_id)
  end

  def test_ignores_assets_the_plugin_did_not_upload
    other = @mock.text.classify(text: "from elsewhere", external_id: "comment-1")

    assert_nil @moderator.current(other.id)
  end

  def test_records_a_forum_moderators_approval_in_calmlens
    asset_id = check("this is blocked").held_asset_ids.first
    @moderator.record_review([asset_id], approved: true, note: "Approved in Discourse")

    assert_equal "allowed", @mock.assets.retrieve(asset_id).classification.moderation.decision
  end

  def test_recording_the_decision_an_asset_already_has_succeeds
    asset_id = check("this is blocked").held_asset_ids.first
    @moderator.record_review([asset_id], approved: false, note: "Rejected in Discourse")

    assert_equal "blocked", @mock.assets.retrieve(asset_id).classification.moderation.decision
  end

  def test_an_approval_calmlens_cannot_record_yet_does_not_stop_the_others
    pending = check("this is pending").text_asset_ids.first
    blocked = check("this is blocked").held_asset_ids.first
    @moderator.record_review([pending, blocked], approved: true, note: "Approved in Discourse")

    assert_nil @mock.assets.retrieve(pending).classification.moderation.decision
    assert_equal "allowed", @mock.assets.retrieve(blocked).classification.moderation.decision
  end
end
