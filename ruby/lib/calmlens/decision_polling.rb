# frozen_string_literal: true

module CalmLens
  # How {Assets#wait_for_decision} and {Assets#wait_for_delivery} check an asset until it settles.
  module DecisionPolling
    # When a decision check comes back pending before its wait has passed (a proxy that doesn't hold
    # it, or a mock), the next check waits this many seconds.
    DECISION_POLL_FIRST_DELAY = 0.5
    # Each wait between decision checks is this many times the one before, up to DECISION_POLL_MAX_DELAY.
    DECISION_POLL_FACTOR = 1.5
    DECISION_POLL_MAX_DELAY = 2.0

    private

    def wait_for_asset(asset_id, options, resource)
      call(with_ids(options, asset_id: asset_id), :wait_for_decision) do |api, request|
        timeout = api.fetch('timeout', Assets::DEFAULT_DECISION_TIMEOUT)
        unless timeout.is_a?(Numeric) && timeout.real? && timeout.to_f.finite? && !timeout.negative?
          raise Internal.invalid('timeout must be a non-negative number of seconds')
        end

        poll_for_decision(api['assetId'], request, timeout, resource)
      end
    end

    def poll_for_decision(asset_id, request_options, timeout, resource)
      started = @session.monotonic
      deadline = started + timeout
      delay = DECISION_POLL_FIRST_DELAY
      seen = nil
      loop do
        left = deadline - @session.monotonic
        break if timeout.positive? && !left.positive?

        left = [left, request_options[:deadline_at] - @session.monotonic].min if request_options[:deadline_at]
        wait = [Assets::MAX_DECISION_WAIT, left.floor].min if left >= 1
        checked = @session.monotonic
        asset = check_asset(asset_id, request_options, timeout.zero? ? nil : deadline, wait)
        remaining = deadline - @session.monotonic
        break if timeout.positive? && !remaining.positive?

        seen = asset
        return asset if settled?(asset, resource)
        break unless remaining.positive?

        # A check the API held for its whole wait is followed at once by the next.
        next if wait && @session.monotonic - checked >= wait

        pause = [delay, remaining].min
        # The next check must start before the call's deadline, too.
        break if request_options[:deadline_at] && @session.monotonic + pause >= request_options[:deadline_at]

        sleep(pause)
        delay = [delay * DECISION_POLL_FACTOR, DECISION_POLL_MAX_DELAY].min
      end
      raise ::Timeout::Error
    rescue ::Timeout::Error
      classification = seen&.classification
      raise TimeoutError.new(SdkErrorCodes::TIMEOUT, "Asset #{asset_id} was not settled after #{(@session.monotonic - started).round(3)}s",
                             details: { 'assetId' => asset_id, 'classificationStatus' => classification&.status,
                                        'moderationDecision' => classification&.moderation&.decision })
    end

    # One check, which may ask the API to hold its answer for `wait` seconds. The outer deadline
    # covers transport retries and the entire response read.
    def check_asset(asset_id, request_options, deadline, wait)
      ::Timeout.timeout(deadline && (deadline - @session.monotonic)) do
        get_asset(asset_id, request_options, wait ? { 'waitFor' => 'decision', 'waitTimeout' => wait } : {})
      end
    end

    # Whether the asset is settled, or with a resource, whether that resource is ready to deliver.
    # A resource that can no longer become ready raises `asset/content-unavailable`.
    def settled?(asset, resource)
      processing = asset.classification&.status
      return Assets::SETTLED_STATUSES.include?(processing) unless resource

      stream = asset.content.hls&.status
      if processing == 'failed' || asset.content.status == 'removed' ||
         %w[blocked purged].include?(asset.classification&.moderation&.decision) ||
         (resource == 'hls' && stream == 'unavailable')
        raise Error.build(ErrorCodes::ASSET_CONTENT_UNAVAILABLE, 'Requested asset resource is unavailable')
      end

      resource == 'hls' ? stream == 'ready' : asset.content.public_send(resource)
    end
  end
end
