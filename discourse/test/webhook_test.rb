# frozen_string_literal: true

require_relative "test_helper"

class WebhookTest < Minitest::Test
  SECRET = "whsec_test"

  def delivery(type, facts: [], secret: SECRET)
    body =
      JSON.generate(
        "id" => "evt_1",
        "projectId" => "project-1",
        "type" => type,
        "createdAt" => 1,
        "resource" => {
          "kind" => "asset",
          "id" => "asset_9",
          "sequence" => 3,
        },
        "facts" => facts,
      )
    [body, CalmLens::Webhooks.headers(payload: body, delivery_id: "dlv_1", secret: secret)]
  end

  def asset_id(type, **)
    body, headers = delivery(type, **)
    DiscourseCalmLens::Webhook.new(secret: SECRET).asset_id(payload: body, headers: headers)
  end

  def test_names_the_asset_of_a_status_change
    assert_equal "asset_9", asset_id("asset.blocked")
    assert_equal "asset_9", asset_id("asset.allowed")
  end

  def test_ignores_other_events_and_test_sends
    assert_nil asset_id("asset.uploaded")
    assert_nil asset_id("asset.blocked", facts: [{ "key" => "test", "value" => true }])
  end

  def test_refuses_a_delivery_signed_with_another_secret
    error =
      assert_raises(CalmLens::WebhookVerificationError) do
        asset_id("asset.blocked", secret: "whsec_other")
      end
    assert_equal CalmLens::SdkErrorCodes::INVALID_WEBHOOK_SIGNATURE, error.code
  end
end
