# frozen_string_literal: true

# name: discourse-calmlens
# about: Moderates posts, topics and uploaded images with CalmLens, holding what your policy blocks in the review queue.
# version: 0.69.0
# authors: CalmLens
# url: https://calmlens.com/docs/integrations/discourse
# required_version: 3.4.0

gem "calmlens", "0.69.0"

enabled_site_setting :calmlens_enabled

require_relative "lib/discourse_calmlens"

after_initialize do
  require_relative "lib/discourse_calmlens/forum"
  require_relative "app/controllers/discourse_calm_lens/webhooks_controller"
  require_relative "app/jobs/regular/calmlens_check_post"
  require_relative "app/jobs/regular/calmlens_link_post"
  require_relative "app/jobs/regular/calmlens_apply_decision"
  require_relative "app/jobs/regular/calmlens_record_review"

  register_post_custom_field_type(DiscourseCalmLens::Forum::PARTS_FIELD, :string)
  NewPostManager.add_plugin_payload_attribute(DiscourseCalmLens::Forum::PARTS_ARG)
  add_reviewable_score_link(DiscourseCalmLens::Forum::REASON, "calmlens_enabled")

  Discourse::Application.routes.append do
    post "/calmlens/webhook" => "discourse_calm_lens/webhooks#receive"
  end

  # New posts and topics are checked before Discourse creates them: what the policy blocks waits in
  # the review queue for a moderator, or for a CalmLens reviewer's decision.
  NewPostManager.add_handler(10) { |manager| DiscourseCalmLens::Forum.check_new_post(manager) }

  on(:post_created) do |post, opts, _user|
    DiscourseCalmLens::Forum.created(post, opts[DiscourseCalmLens::Forum::PARTS_ARG])
  end

  on(:post_edited) do |post, _topic_changed, revisor|
    DiscourseCalmLens::Forum.edited(post) if revisor.raw_changed? || revisor.topic_title_changed?
  end

  on(:approved_post) do |reviewable, post|
    DiscourseCalmLens::Forum.queued_post_approved(reviewable, post)
  end

  on(:rejected_post) { |reviewable| DiscourseCalmLens::Forum.queued_post_rejected(reviewable) }

  on(:reviewable_transitioned_to) do |status, reviewable, acting_user: nil|
    DiscourseCalmLens::Forum.hidden_post_reviewed(status, reviewable, acting_user)
  end
end
