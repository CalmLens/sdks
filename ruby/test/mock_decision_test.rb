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

  def test_feature_not_evaluated_marks_person_and_face_detection_not_evaluated
    mock = CalmLens::MockServerClient.new(
      moderate: lambda do |_input|
        CalmLens::MockDecision.of('allowed')
                              .feature_not_evaluated(:person_detection)
                              .feature_not_evaluated('faceDetection', 'not-supported')
      end
    )

    asset = mock.assets.classify(
      name: 'unavailable.png',
      content: { data: 'img', type: 'image/png' },
      processing_options: {
        retain_content: true,
        features: { person_detection: { enabled: true }, face_detection: { enabled: true, age_estimation: true } }
      }
    )
    assert_equal 'not-evaluated', asset.classification.person_detection.status
    assert_equal 'unavailable', asset.classification.person_detection.reason
    assert_nil asset.classification.person_detection.people
    assert_equal 'not-evaluated', asset.classification.face_detection.status
    assert_equal 'not-supported', asset.classification.face_detection.reason
    assert_nil asset.classification.face_detection.faces

    backfilled = mock.assets.classify_features(asset.id, features: { person_detection: { enabled: true } })
    assert_equal 'evaluated', backfilled.classification.person_detection.status
  end

  def test_with_person_detection_overrides_feature_not_evaluated
    mock = CalmLens::MockServerClient.new(
      moderate: lambda do |_input|
        CalmLens::MockDecision.of('allowed')
                              .feature_not_evaluated(:person_detection)
                              .with_person_detection([{ 'box' => { 'left' => 0.1, 'top' => 0.1, 'width' => 0.2, 'height' => 0.2 },
                                                        'confidence' => 0.9 }])
      end
    )
    overridden = mock.assets.classify(
      name: 'override.png',
      content: { data: 'img', type: 'image/png' },
      processing_options: { features: { person_detection: { enabled: true } } }
    )
    assert_equal 'evaluated', overridden.classification.person_detection.status
    assert_equal 1, overridden.classification.person_detection.people.size
  end

  def test_feature_not_evaluated_refuses_unknown_feature_reason_or_undecided_status
    bad_feature = assert_raises(CalmLens::InvalidArgumentError) { CalmLens::MockDecision.of('allowed').feature_not_evaluated(:unknown) }
    assert_equal 'sdk/invalid-argument', bad_feature.code

    bad_reason = assert_raises(CalmLens::InvalidArgumentError) do
      CalmLens::MockDecision.of('allowed').feature_not_evaluated(:person_detection, 'bad-reason')
    end
    assert_equal 'sdk/invalid-argument', bad_reason.code

    undecided = assert_raises(CalmLens::InvalidArgumentError) do
      CalmLens::MockDecision.of('pending').feature_not_evaluated(:face_detection)
    end
    assert_equal 'sdk/invalid-argument', undecided.code
  end
end
