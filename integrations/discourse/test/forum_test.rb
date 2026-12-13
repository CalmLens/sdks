# frozen_string_literal: true

require_relative "test_helper"
require "minitest/mock"
require_relative "fake_discourse"
require_relative "../lib/discourse_calmlens/forum"

class ForumTest < Minitest::Test
  Forum = DiscourseCalmLens::Forum

  def setup
    SiteSetting.reset!
    Topic.topics.clear
    @mock = MockCalmLens.client
  end

  def user(id: 3, staff: false) = FakeManager::User.new(id, staff)

  def new_post(raw, user: self.user, **args)
    manager =
      FakeManager.new(user, { raw: raw, title: "A topic", archetype: "regular" }.merge(args))
    result = CalmLens::ServerClient.stub(:new, @mock) { Forum.check_new_post(manager) }
    [result, manager]
  end

  def test_queues_a_new_topic_the_policy_blocks
    result, manager = new_post("this is blocked")

    assert_equal :enqueued, result.action
    assert_equal Forum::REASON, manager.enqueued
    parts = DiscourseCalmLens::Parts.parse(manager.args[Forum::PARTS_ARG])
    assert_equal :hold, parts.outcome
  end

  def test_sends_the_topic_title_with_its_first_post
    new_post("fine words", title: "A blocked title")

    assert_equal "A blocked title\n\nfine words",
                 JSON.parse(MockCalmLens.uploads(@mock).last.body).dig("content", "plainText")
  end

  def test_lets_discourse_create_an_allowed_post_and_keeps_its_parts
    result, manager = new_post("fine words")

    assert_nil result
    assert_nil manager.enqueued
    assert_equal :show, DiscourseCalmLens::Parts.parse(manager.args[Forum::PARTS_ARG]).outcome
  end

  def test_leaves_staff_posts_alone_unless_the_forum_checks_them
    assert_nil new_post("this is blocked", user: user(staff: true)).first
    assert_empty MockCalmLens.uploads(@mock)

    SiteSetting.calmlens_check_staff = true
    assert_equal :enqueued, new_post("this is blocked", user: user(staff: true)).first.action
  end

  def test_leaves_personal_messages_alone_unless_the_forum_checks_them
    Topic.topics[9] = FakeManager::Topic.new(9, true)
    assert_nil new_post("this is blocked", topic_id: 9).first

    SiteSetting.calmlens_check_private_messages = true
    assert_equal :enqueued, new_post("this is blocked", topic_id: 9).first.action
  end

  def test_shows_undecided_posts_unless_the_forum_holds_them
    assert_nil new_post("pending words").first

    SiteSetting.calmlens_hold_undecided = true
    assert_equal :enqueued, new_post("pending words").first.action
  end

  def test_an_outage_never_loses_a_post
    @mock.fail_requests("transport-error")
    assert_nil new_post("this is blocked").first

    SiteSetting.calmlens_hold_undecided = true
    assert_equal :enqueued, new_post("this is blocked").first.action
  end

  def test_does_nothing_until_configured
    SiteSetting.calmlens_api_key = ""

    assert_nil new_post("this is blocked").first
    assert_empty MockCalmLens.uploads(@mock)
  end

  def test_counts_undecided_assets_as_held_only_when_the_forum_holds_them
    parts = DiscourseCalmLens::Parts.new.with("text:a", asset_id: "asset_1", decision: nil)

    assert_empty Forum.held_asset_ids(parts)
    SiteSetting.calmlens_hold_undecided = true
    assert_equal ["asset_1"], Forum.held_asset_ids(parts)
  end
end
