# frozen_string_literal: true

module ::Jobs
  # Applies a CalmLens asset's current decision, which a webhook reported, to its post.
  class CalmlensApplyDecision < ::Jobs::Base
    def execute(args)
      DiscourseCalmLens::Forum.apply_decision(args[:asset_id])
    end
  end
end
