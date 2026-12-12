# frozen_string_literal: true

module ::Jobs
  # Gives a new post's CalmLens assets their external IDs, so later decisions find the post.
  class CalmlensLinkPost < ::Jobs::Base
    def execute(args)
      post = Post.find_by(id: args[:post_id])
      return unless post && DiscourseCalmLens::Forum.configured?

      parts = DiscourseCalmLens::Forum.parts_of(post)
      DiscourseCalmLens::Forum.moderator { |calmlens| calmlens.link(parts, post.id) }
    end
  end
end
