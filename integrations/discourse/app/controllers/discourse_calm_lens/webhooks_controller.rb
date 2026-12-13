# frozen_string_literal: true

module ::DiscourseCalmLens
  # Receives CalmLens webhooks at /calmlens/webhook. A delivery about an asset's new status is
  # verified with the webhook's signing secret, then applied to its post in a job.
  class WebhooksController < ::ApplicationController
    requires_plugin PLUGIN_NAME

    skip_before_action :verify_authenticity_token,
                       :check_xhr,
                       :redirect_to_login_if_required,
                       :preload_json

    def receive
      secret = SiteSetting.calmlens_webhook_secret
      return head :service_unavailable if secret.blank?

      asset_id =
        Webhook.new(secret: secret).asset_id(
          payload: request.raw_post,
          headers: request.headers.env,
        )
      Jobs.enqueue(:calmlens_apply_decision, asset_id: asset_id) if asset_id
      head :no_content
    rescue CalmLens::WebhookVerificationError
      head :unauthorized
    end
  end
end
