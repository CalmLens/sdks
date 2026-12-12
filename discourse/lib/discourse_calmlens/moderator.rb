# frozen_string_literal: true

require "calmlens"

module DiscourseCalmLens
  # The CalmLens calls the plugin makes, through the Ruby SDK. It knows nothing of Discourse: the
  # plugin passes it post IDs, user IDs, text and image bytes, and stores the {Parts} it builds.
  #
  # A new post is checked before Discourse creates it, so its assets are uploaded without a post and
  # {#link} gives them their {ExternalId} once it exists. Edits are checked with the post's ID.
  class Moderator
    # The image types CalmLens moderates as images. Other uploads (PDFs, archives) are left alone.
    IMAGE_TYPES = %w[
      image/jpeg
      image/png
      image/gif
      image/webp
      image/avif
      image/heic
      image/heif
      image/bmp
      image/tiff
    ].freeze
    # Asset events whose status may change what a post shows.
    STATUS_EVENTS = %w[
      asset.allowed
      asset.limited
      asset.age-restricted
      asset.blocked
      asset.purged
    ].freeze

    # @param client [CalmLens::ServerClient]
    # @param site_id [String, nil] the project's site the forum is, so its lists include the posts
    def initialize(client:, site_id: nil)
      @client = client
      @site_id = site_id.to_s.empty? ? nil : site_id
    end

    # The author ID CalmLens records for a Discourse user, so its author rules and strikes follow them.
    def self.author_id(user_id) = "discourse-user-#{Integer(user_id)}"

    def self.image?(type) = IMAGE_TYPES.include?(type.to_s.downcase)

    # Checks a post's text and images, reusing the parts already checked, and returns its parts.
    # @param parts [Parts] what the post had before, empty for a new post
    # @param post_id [Integer, nil] nil for a post Discourse hasn't created yet
    # @param user_id [Integer]
    # @param text [String] the raw text, with the title for a topic's first post
    # @param images [Array<Hash>] `{sha1:, name:, type:, read:}`, where `read` returns the bytes
    #   (a String or IO) when the image needs checking
    # @param context_asset_ids [Array<String>] the text assets of earlier posts in the conversation,
    #   oldest first, so CalmLens reads a reply in its thread
    # @return [Parts] only the parts the post has now
    def check(parts:, post_id:, user_id:, text:, images: [], context_asset_ids: [])
      keys = []
      unless text.strip.empty?
        key = Parts.text_key(text)
        keys << key
        parts =
          parts.with(
            key,
            **check_text(post_id, key, user_id, text, context_asset_ids).to_h,
          ) unless parts[key]
      end
      images.each do |image|
        next unless Moderator.image?(image[:type])

        key = Parts.upload_key(image[:sha1])
        keys << key
        parts = parts.with(key, **check_image(post_id, key, user_id, image).to_h) unless parts[key]
      end
      parts.only(keys)
    end

    # Gives a new post's assets their external IDs once Discourse has created it.
    # @param parts [Parts]
    # @param post_id [Integer]
    def link(parts, post_id)
      parts.to_h.each do |key, part|
        @client.assets.update(part.asset_id, external_id: ExternalId.for(post_id, key))
      rescue CalmLens::ConflictError => e
        # Already linked, as when a retried job runs again.
        raise unless e.code == CalmLens::ErrorCodes::ASSET_DUPLICATE_EXTERNAL_ID
      end
    end

    # The asset a status webhook is about, read again so its current decision counts whatever order
    # deliveries arrive in.
    # @return [Array(Integer, String), nil] the post ID (nil for a post still waiting in the review
    #   queue, before it exists) and the asset's decision; nil for an asset this plugin didn't upload
    def current(asset_id)
      asset = @client.assets.retrieve(asset_id)
      external_id = asset.external_id
      return nil if external_id && !ExternalId.post_id(external_id)

      [ExternalId.post_id(external_id), asset.classification&.moderation&.decision]
    end

    # Reviews CalmLens can't record and that retrying won't change: the asset already has the
    # decision, is still being moderated (which only a block may settle) or its content was purged.
    UNRECORDABLE_REVIEWS = [
      CalmLens::ErrorCodes::ASSET_DECISION_UNCHANGED,
      CalmLens::ErrorCodes::ASSET_PROCESSING,
      CalmLens::ErrorCodes::ASSET_DECISION_NOT_ALLOWED,
      CalmLens::ErrorCodes::ASSET_CONTENT_PURGED,
    ].freeze

    # Records a forum moderator's decision on assets in CalmLens, so the project's history, author
    # strikes and later webhooks agree with the forum.
    # @param asset_ids [Array<String>]
    # @param approved [Boolean] whether the moderator let the post be shown
    # @param note [String]
    def record_review(asset_ids, approved:, note:)
      decision = approved ? "allowed" : "blocked"
      asset_ids.each do |asset_id|
        @client.assets.decide(
          asset_id,
          decision: decision,
          note: note,
          request_options: {
            idempotency_key: "discourse-review-#{asset_id}-#{decision}",
          },
        )
      rescue CalmLens::APIError => e
        raise if UNRECORDABLE_REVIEWS.none?(e.code)
      end
    end

    private

    def check_text(post_id, key, user_id, text, context_asset_ids)
      options = upload_options(post_id, key, user_id)
      options[:context] = {
        items: context_asset_ids.map { |id| { asset_id: id } },
      } unless context_asset_ids.empty?
      part_of(once(options[:external_id]) { @client.text.classify(text: text, **options) })
    end

    def check_image(post_id, key, user_id, image)
      options = upload_options(post_id, key, user_id)
      part_of(
        once(options[:external_id]) do
          @client.assets.classify(
            name: image[:name],
            content: {
              data: image[:read].call,
              type: image[:type],
            },
            **options,
          )
        end,
      )
    end

    def upload_options(post_id, key, user_id)
      options = { author_id: Moderator.author_id(user_id) }
      options[:external_id] = ExternalId.for(post_id, key) if post_id
      options[:site_id] = @site_id if @site_id
      options
    end

    # Runs an upload once per external ID: when CalmLens already has the asset, it is read instead.
    def once(external_id)
      yield
    rescue CalmLens::ConflictError => e
      raise unless external_id && e.code == CalmLens::ErrorCodes::ASSET_DUPLICATE_EXTERNAL_ID

      @client.assets.retrieve_by_external_id(external_id)
    end

    def part_of(asset)
      Parts::Part.new(asset_id: asset.id, decision: asset.classification&.moderation&.decision)
    end
  end
end
