# frozen_string_literal: true

require "digest"
require "json"

module DiscourseCalmLens
  # The CalmLens assets that make up one post: its text and each image uploaded with it, each with
  # the asset's ID and its latest decision. Discourse stores it as JSON in a post custom field.
  # Keys name the content, so text or an image checked before is recognised: `text:<digest>` and
  # `upload:<digest>`.
  class Parts
    Part = Struct.new(:asset_id, :decision, keyword_init: true)

    # @param text [String] the text as sent, with the title for a topic's first post
    def self.text_key(text) = "text:#{Digest::SHA256.hexdigest(text)[0, 16]}"

    # @param sha1 [String] the upload's SHA-1, as Discourse stores it
    def self.upload_key(sha1) = "upload:#{sha1.downcase[0, 16]}"

    # @param json [String, nil] what {#to_json} stored, or nil for a post never checked
    # @return [Parts]
    def self.parse(json)
      data = json.nil? || json.empty? ? {} : JSON.parse(json)
      new(
        data.to_h do |key, part|
          [key, Part.new(asset_id: part["assetId"], decision: part["decision"])]
        end,
      )
    rescue JSON::ParserError
      new({})
    end

    def initialize(parts = {})
      @parts = parts.freeze
    end

    # @return [Hash{String => Part}]
    def to_h = @parts

    def empty? = @parts.empty?

    def [](key) = @parts[key]

    def keys = @parts.keys

    # @return [Parts] with this part set
    def with(key, asset_id:, decision:)
      Parts.new(@parts.merge(key => Part.new(asset_id: asset_id, decision: decision)))
    end

    # @return [Parts] with only these keys, for a post whose text or images changed
    def only(keys)
      Parts.new(@parts.slice(*keys))
    end

    # @return [String, nil] the key of the part that is this asset
    def key_of(asset_id)
      @parts.find { |_, part| part.asset_id == asset_id }&.first
    end

    # @return [Array<String>] the asset IDs of the post's text, for the context of replies to it
    def text_asset_ids
      @parts.select { |key, _| key.start_with?("text:") }.values.map(&:asset_id)
    end

    # @return [Parts] with these assets' decisions replaced, such as after a moderator decided them
    def deciding(asset_ids, decision)
      Parts.new(
        @parts.transform_values do |part|
          if asset_ids.include?(part.asset_id)
            Part.new(asset_id: part.asset_id, decision: decision)
          else
            part
          end
        end,
      )
    end

    # @return [Array<String>] the asset IDs of the parts CalmLens holds
    def held_asset_ids
      @parts.values.select { |part| Outcome.of(part.decision) == :hold }.map(&:asset_id)
    end

    # @return [Symbol] see {Outcome.combine}
    def outcome = Outcome.combine(@parts.values.map(&:decision))

    def to_json(*)
      JSON.generate(
        @parts.transform_values do |part|
          { "assetId" => part.asset_id, "decision" => part.decision }
        end,
      )
    end

    def ==(other) = other.is_a?(Parts) && other.to_h == to_h
  end
end
