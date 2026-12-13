# frozen_string_literal: true

require "calmlens"

module DiscourseCalmLens
  # Verifies CalmLens webhook deliveries and picks out the assets whose status changed.
  class Webhook
    # @param secret [String] the webhook's signing secret from the CalmLens portal
    def initialize(secret:)
      @secret = secret
    end

    # @param payload [String] the raw request body
    # @param headers [Hash] the request headers, or a Rack env
    # @return [String, nil] the ID of the asset whose status changed, or nil for other events and
    #   test sends
    # @raise [CalmLens::WebhookVerificationError] when the delivery isn't signed with the secret
    def asset_id(payload:, headers:)
      event = CalmLens::Webhooks.parse_event(payload: payload, headers: headers, secret: @secret)
      return nil if event.test? || !Moderator::STATUS_EVENTS.include?(event.type)

      resource = event.resource
      resource && resource.kind == "asset" ? resource.id : nil
    end
  end
end
