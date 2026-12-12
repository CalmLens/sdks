# frozen_string_literal: true

module DiscourseCalmLens
  # The plugin's Discourse side: which posts are checked, how their parts are stored, and how a held
  # post waits in the review queue. The CalmLens calls are {Moderator}'s.
  #
  # - A new post or topic is checked before Discourse creates it. When the policy holds it, it goes
  #   to the review queue as a queued post (ReviewableQueuedPost) and is created only when a
  #   moderator approves it, or when a CalmLens reviewer allows it.
  # - An edited post, and a published post CalmLens later blocks, is hidden and queued for review
  #   (ReviewablePost), as Discourse does for posts its own automation holds. A moderator's
  #   approval unhides it; a later CalmLens decision to allow it unhides it too.
  # - Moderators' decisions on held posts are recorded in CalmLens as reviewer decisions.
  module Forum
    PARTS_FIELD = "calmlens_parts"
    # The NewPostManager argument, and queued post payload key, that carries a new post's parts.
    PARTS_ARG = :calmlens_parts
    REASON = "calmlens_blocked"

    module_function

    def configured?
      SiteSetting.calmlens_enabled && SiteSetting.calmlens_api_key.present? &&
        SiteSetting.calmlens_project_id.present?
    end

    def moderator
      client =
        CalmLens::ServerClient.new(
          api_key: SiteSetting.calmlens_api_key,
          project_id: SiteSetting.calmlens_project_id,
          base_url: SiteSetting.calmlens_api_url,
          app_info: {
            name: PLUGIN_NAME,
            version: CalmLens::VERSION,
          },
        )
      yield Moderator.new(client: client, site_id: SiteSetting.calmlens_site_id)
    ensure
      client&.close
    end

    def hold_pending? = SiteSetting.calmlens_hold_undecided

    def held?(parts) = Outcome.held?(parts.outcome, hold_pending: hold_pending?)

    # Whether posts by this user in this kind of topic are checked.
    def checks?(user, private_message:)
      return false if user.nil? || user.id <= 0
      return false if user.staff? && !SiteSetting.calmlens_check_staff
      !private_message || SiteSetting.calmlens_check_private_messages
    end

    # NewPostManager handler: checks a post before Discourse creates it and queues it for review
    # when it is held. Returns nil to let Discourse carry on.
    def check_new_post(manager)
      return nil unless configured?

      args = manager.args
      topic = args[:topic_id].present? ? Topic.find_by(id: args[:topic_id]) : nil
      private_message =
        topic ? topic.private_message? : args[:archetype] == Archetype.private_message
      return nil unless checks?(manager.user, private_message: private_message)

      text = text_of(topic ? nil : args[:title], args[:raw].to_s)
      images = images_of(Upload.where(id: Upload.extract_upload_ids(args[:raw])))
      context = topic ? context_of(topic, args[:reply_to_post_number]) : []
      parts =
        moderator do |calmlens|
          calmlens.check(
            parts: Parts.new,
            post_id: nil,
            user_id: manager.user.id,
            text: text,
            images: images,
            context_asset_ids: context,
          )
        end
      args[PARTS_ARG] = parts.to_json
      held?(parts) ? manager.enqueue(REASON) : nil
    rescue CalmLens::Error => e
      # CalmLens unreachable or refusing the key: hold the post only when the forum holds undecided
      # posts, so a CalmLens outage never loses a post.
      Rails.logger.warn("[discourse-calmlens] Checking a new post failed: #{e.code}")
      hold_pending? ? manager.enqueue(REASON) : nil
    end

    # A post was created: from the composer, or (with skip_events) when a moderator approved a
    # queued post, which `queued_post_approved` handles.
    def created(post, parts_json)
      return if parts_json.blank?

      post.upsert_custom_fields(PARTS_FIELD => parts_json)
      Jobs.enqueue(:calmlens_link_post, post_id: post.id)
    end

    def edited(post)
      Jobs.enqueue(:calmlens_check_post, post_id: post.id) if configured?
    end

    def parts_of(post) = Parts.parse(post.custom_fields[PARTS_FIELD])

    def store(post, parts)
      post.upsert_custom_fields(PARTS_FIELD => parts.to_json)
    end

    # The text CalmLens reads: the title with a topic's first post, then the raw post.
    def text_of(title, raw) = title.present? ? "#{title}\n\n#{raw}" : raw

    def post_text(post) = text_of(post.is_first_post? ? post.topic&.title : nil, post.raw.to_s)

    # The images to check, each read from the store only when CalmLens needs it.
    def images_of(uploads)
      return [] unless SiteSetting.calmlens_check_images

      uploads.filter_map do |upload|
        type = MiniMime.lookup_by_extension(upload.extension.to_s)&.content_type
        next unless Moderator.image?(type)

        {
          sha1: upload.sha1,
          name: upload.original_filename.presence || "image.#{upload.extension}",
          type: type,
          read: -> { Discourse.store.download!(upload) },
        }
      end
    end

    # The text assets of the topic's first post and the post replied to, so a reply is read in its
    # conversation.
    def context_of(topic, reply_to_post_number)
      numbers = [1, reply_to_post_number.presence&.to_i].compact.uniq
      Post
        .where(topic_id: topic.id, post_number: numbers)
        .order(:post_number)
        .flat_map { |post| parts_of(post).text_asset_ids }
    end

    # Checks an edited post's new text and images and holds or shows it.
    def check_post(post)
      return unless configured? && post && !post.trashed?
      return unless checks?(post.user, private_message: post.topic&.private_message?)

      parts =
        moderator do |calmlens|
          calmlens.check(
            parts: parts_of(post),
            post_id: post.id,
            user_id: post.user_id,
            text: post_text(post),
            images: images_of(post.uploads),
            context_asset_ids:
              (post.topic ? context_of(post.topic, post.reply_to_post_number) : []) -
                parts_of(post).text_asset_ids,
          )
        end
      store(post, parts)
      apply(post, parts)
    end

    # Hides a post the parts hold, and unhides one CalmLens held when they no longer do.
    def apply(post, parts)
      if held?(parts)
        hide(post) unless post.hidden?
      elsif post.hidden? && (reviewable = held_review(post))
        begin
          reviewable.perform(Discourse.system_user, :approve_and_unhide)
        rescue Reviewable::InvalidAction
          post.unhide!
        end
      end
    end

    # Hides the post and asks moderators to review it, as Discourse's own automation does.
    def hide(post)
      reviewable =
        ReviewableFlaggedPost.pending.find_by(target: post) ||
          ReviewablePost.needs_review!(
            target: post,
            created_by: Discourse.system_user,
            reviewable_by_moderator: true,
          )
      reviewable.add_score(
        Discourse.system_user,
        ReviewableScore.types[:needs_approval],
        reason: REASON,
        force_review: true,
      )
      post.hide!(PostActionType.types[:notify_moderators])
    end

    # The pending review CalmLens opened for a hidden post, if any.
    def held_review(post)
      ReviewablePost
        .pending
        .where(target: post)
        .joins(:reviewable_scores)
        .where(reviewable_scores: { reason: REASON })
        .first
    end

    # A CalmLens webhook reported a new decision on an asset.
    def apply_decision(asset_id)
      return unless configured?

      post_id, decision = moderator { |calmlens| calmlens.current(asset_id) }
      return if post_id.nil? && decision.nil?

      if post_id
        post = Post.find_by(id: post_id)
        parts = post && parts_of(post)
        return if parts.nil? || !parts.key_of(asset_id)

        parts = parts.with(parts.key_of(asset_id), asset_id: asset_id, decision: decision)
        store(post, parts)
        apply(post, parts)
      else
        apply_to_queued_post(asset_id, decision)
      end
    end

    # A decision on a post still in the review queue: approve it once nothing holds it.
    def apply_to_queued_post(asset_id, decision)
      reviewable =
        ReviewableQueuedPost
          .pending
          .where(
            "payload->>'#{PARTS_ARG}' LIKE ?",
            "%#{ActiveRecord::Base.sanitize_sql_like(asset_id)}%",
          )
          .first
      return unless reviewable

      parts = Parts.parse(reviewable.payload[PARTS_ARG.to_s])
      key = parts.key_of(asset_id)
      return unless key

      parts = parts.with(key, asset_id: asset_id, decision: decision)
      reviewable.payload[PARTS_ARG.to_s] = parts.to_json
      reviewable.save!
      return if held?(parts)

      action = reviewable.topic&.closed? ? :approve_post_closed : :approve_post
      reviewable.perform(Discourse.system_user, action)
    end

    # A queued post was approved, by a moderator or after CalmLens allowed it.
    def queued_post_approved(reviewable, post)
      json = reviewable.payload[PARTS_ARG.to_s]
      return if json.blank?

      parts = Parts.parse(json)
      held = held_asset_ids(parts)
      store(post, parts.deciding(held, "allowed"))
      Jobs.enqueue(:calmlens_link_post, post_id: post.id)
      record_review(held, approved: true, post_id: post.id)
    end

    def queued_post_rejected(reviewable)
      json = reviewable.payload[PARTS_ARG.to_s]
      return if json.blank?

      record_review(held_asset_ids(Parts.parse(json)), approved: false)
    end

    # A moderator decided a post CalmLens hid: approving it shows it, rejecting it keeps it hidden.
    def hidden_post_reviewed(status, reviewable, acting_user)
      unless reviewable.is_a?(ReviewablePost) && %i[approved rejected].include?(status.to_sym)
        return
      end
      return if acting_user.nil? || acting_user.id == Discourse.system_user.id
      return unless reviewable.reviewable_scores.any? { |score| score.reason == REASON }

      post = reviewable.target
      return unless post

      parts = parts_of(post)
      held = held_asset_ids(parts)
      approved = status.to_sym == :approved
      store(post, parts.deciding(held, "allowed")) if approved
      record_review(held, approved: approved, post_id: post.id)
    end

    # The assets that held a post: blocked ones, and undecided ones when undecided posts are held.
    def held_asset_ids(parts)
      parts.to_h.filter_map do |_, part|
        outcome = Outcome.of(part.decision)
        part.asset_id if outcome == :hold || (outcome == :pending && hold_pending?)
      end
    end

    def record_review(asset_ids, approved:, post_id: nil)
      return if asset_ids.empty?

      Jobs.enqueue(
        :calmlens_record_review,
        asset_ids: asset_ids,
        approved: approved,
        post_id: post_id,
      )
    end
  end
end
