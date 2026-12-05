# frozen_string_literal: true

require 'minitest/autorun'
require 'calmlens'
require 'calmlens/testing'

# What the decision builder refuses beyond the shared scenarios.
class MockDecisionTest < Minitest::Test
  def test_pending_review_refuses_uncertain_categories_that_are_not_a_list
    error = assert_raises(CalmLens::InvalidArgumentError) { CalmLens::MockDecision.of('allowed').pending_review('uncertain', 'hate') }
    assert_equal 'sdk/invalid-argument', error.code
  end

  def test_flag_refuses_a_qualifier_of_another_name_with_the_same_details_as_a_test_input
    # `harassment.insult` is a test input signal; the qualifier it declares is harassment-abuse.
    error = assert_raises(CalmLens::InvalidArgumentError) do
      CalmLens::MockDecision.of('blocked').flag('harassment', 0.93, 'harassment-insult' => 0.91)
    end
    assert_equal 'sdk/invalid-argument', error.code
    assert_equal({ 'category' => 'harassment', 'qualifier' => 'harassment-insult', 'reason' => 'unknown-qualifier' },
                 error.details.slice('category', 'qualifier', 'reason'))
    assert_includes error.details['allowed'], 'harassment-abuse'
  end
end
