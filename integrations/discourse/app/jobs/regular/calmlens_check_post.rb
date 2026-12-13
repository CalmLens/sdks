# frozen_string_literal: true

module ::Jobs
  # Checks an edited post's text and images, hiding it when the policy holds it.
  class CalmlensCheckPost < ::Jobs::Base
    def execute(args)
      DiscourseCalmLens::Forum.check_post(Post.find_by(id: args[:post_id]))
    end
  end
end
