# frozen_string_literal: true

require_relative "test_helper"

class OutcomeTest < Minitest::Test
  include DiscourseCalmLens

  def test_shows_allowed_and_limited_posts
    assert_equal :show, Outcome.combine(%w[allowed limited])
  end

  def test_holds_age_restricted_posts_because_the_forum_has_no_age_check
    assert_equal :hold, Outcome.combine(%w[allowed age-restricted])
  end

  def test_a_held_part_holds_the_post_even_when_another_is_undecided
    assert_equal :hold, Outcome.combine([nil, "blocked"])
    assert_equal :pending, Outcome.combine([nil, "allowed"])
  end

  def test_treats_an_unknown_status_as_undecided
    assert_equal :pending, Outcome.of("reviewing")
  end

  def test_holds_undecided_posts_only_when_the_forum_asks
    assert Outcome.held?(:pending, hold_pending: true)
    refute Outcome.held?(:pending, hold_pending: false)
    assert Outcome.held?(:hold, hold_pending: false)
  end
end
