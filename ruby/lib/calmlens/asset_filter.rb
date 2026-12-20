# frozen_string_literal: true

module CalmLens
  # Build an expression for assets.list or assets.auto_paging_each.
  module AssetFilter
    # A list field, such as `tags`: matches assets whose list holds any of, or none of, the values.
    class Tags
      def initialize(name)
        @name = name
      end

      def one_of(first, *more) = "#{@name}=in=(#{[first, *more].map { |v| encode(v) }.join(',')})"

      def none_of(first, *more) = "#{@name}=out=(#{[first, *more].map { |v| encode(v) }.join(',')})"

      private

      def encode(value)
        return 'null' if value.nil?
        return value.to_s unless value.is_a?(String)

        "\"#{value.gsub(/["\\]/) { |c| "\\#{c}" }}\""
      end
    end

    # A single-valued field: compares it with a value, or matches any of, or none of, several.
    class Field < Tags
      def eq(value) = "#{@name}==#{encode(value)}"

      def ne(value) = "#{@name}!=#{encode(value)}"

      def gt(value) = "#{@name}>#{encode(value)}"

      def gte(value) = "#{@name}>=#{encode(value)}"

      def lt(value) = "#{@name}<#{encode(value)}"

      def lte(value) = "#{@name}<=#{encode(value)}"
    end

    def self.all_of(first, second, *rest) = "(#{[first, second, *rest].join(';')})"

    def self.any_of(first, second, *rest) = "(#{[first, second, *rest].join(',')})"

    # BEGIN GENERATED ASSET FIELDS
    def self.id
      Field.new('id')
    end

    def self.parent_id
      Field.new('parentId')
    end

    def self.folder_id
      Field.new('folderId')
    end

    def self.uploader_id
      Field.new('uploaderId')
    end

    def self.created_at
      Field.new('createdAt')
    end

    def self.updated_at
      Field.new('updatedAt')
    end

    def self.type
      Field.new('type')
    end

    def self.name
      Field.new('name')
    end

    def self.external_id
      Field.new('externalId')
    end

    def self.external_url
      Field.new('externalUrl')
    end

    def self.author_id
      Field.new('authorId')
    end

    def self.tags
      Tags.new('tags')
    end

    def self.auto_tags
      Tags.new('autoTags')
    end

    def self.alt_text
      Field.new('altText')
    end

    def self.auto_tagging_status
      Field.new('autoTaggingStatus')
    end

    def self.visibility
      Field.new('visibility')
    end

    def self.upload_status
      Field.new('upload.status')
    end

    def self.upload_updated_at
      Field.new('upload.updatedAt')
    end

    def self.classification_status
      Field.new('classification.status')
    end

    def self.classification_updated_at
      Field.new('classification.updatedAt')
    end

    def self.classification_completed_at
      Field.new('classification.completedAt')
    end

    def self.decision
      Field.new('classification.moderation.decision')
    end

    def self.content_status
      Field.new('content.status')
    end

    def self.content_removal_reason
      Field.new('content.removalReason')
    end

    def self.content_updated_at
      Field.new('content.updatedAt')
    end

    def self.content_format
      Field.new('content.format')
    end

    def self.content_extension
      Field.new('content.extension')
    end

    def self.content_size_in_bytes
      Field.new('content.sizeInBytes')
    end

    def self.trashed_at
      Field.new('trashedAt')
    end

    def self.previous_asset_id
      Field.new('previousAssetId')
    end

    def self.version_external_id
      Field.new('versionExternalId')
    end
    # END GENERATED ASSET FIELDS
  end
end
