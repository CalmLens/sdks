# frozen_string_literal: true

module ::Jobs
  # Records a moderator's decision on a held post in CalmLens.
  class CalmlensRecordReview < ::Jobs::Base
    def execute(args)
      return unless DiscourseCalmLens::Forum.configured?

      note =
        if args[:approved]
          "Approved by a moderator in Discourse"
        else
          "Rejected by a moderator in Discourse"
        end
      note += " (post #{args[:post_id]})" if args[:post_id]
      DiscourseCalmLens::Forum.moderator do |calmlens|
        calmlens.record_review(args[:asset_ids], approved: args[:approved], note: note)
      end
    end
  end
end
