# frozen_string_literal: true

module DiscourseCalmLens
  # The `external_id` each asset carries once its post exists: the post and the part's key (see
  # {Parts.text_key} and {Parts.upload_key}), such as `discourse-post-42-text-0123456789abcdef`, so a
  # webhook about an asset leads back to its post.
  module ExternalId
    PATTERN = /\Adiscourse-post-(\d+)-(?:text|upload)-[0-9a-f]{16}\z/

    module_function

    # @param post_id [Integer]
    # @param key [String] a part key
    def for(post_id, key) = "discourse-post-#{Integer(post_id)}-#{key.tr(":", "-")}"

    # @param external_id [String, nil]
    # @return [Integer, nil] the post an external ID names, or nil for one this plugin didn't make
    def post_id(external_id)
      match = PATTERN.match(external_id.to_s)
      match && Integer(match[1], 10)
    end
  end
end
