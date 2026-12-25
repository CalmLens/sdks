# frozen_string_literal: true

require_relative 'upload_mime_types'

module CalmLens
  module Internal
    # File types, the names an uploader's `allowed_content_types` and `by_type` and an `accept` list
    # tell files apart by: an asset type (`image`), a MIME type (`image/png`, `image/*`) or a file
    # extension (`.pdf`), all lower-case. Matched as the API does (packages/shared/src/FileTypes.ts).
    module FileTypes
      MEDIA_TYPES = %w[image video audio].freeze
      ASSET_TYPES = [*MEDIA_TYPES, 'plaintext-document', 'multimedia-document'].freeze
      MIME_PATTERN = %r{\A[a-z0-9][a-z0-9!\#$&^_.+-]*/(\*|[a-z0-9][a-z0-9!\#$&^_.+-]*)\z}

      module_function

      # Whether `value`, lower-cased, names a file type.
      def valid?(value)
        ASSET_TYPES.include?(value) || FILE_EXTENSIONS.key?(value) || value.match?(MIME_PATTERN)
      end

      # Whether a file of this MIME type is of the file type.
      def match?(type, mime_type)
        canonical = canonical_mime_type(mime_type)
        return asset_type(canonical) == type if ASSET_TYPES.include?(type)
        return canonical.split('/', 2).first == type.delete_suffix('/*') if type.end_with?('/*')

        (FILE_EXTENSIONS[type] || canonical_mime_type(type)) == canonical
      end

      # The setting for a file of this MIME type, among settings by file type: that of the closest
      # type with one (an extension or MIME type, then `image/*`, then `image`), and the largest where
      # two are as close. Nil when none applies.
      def largest(values, mime_type)
        values.filter_map { |type, value| [specificity(type), value] if value && match?(type, mime_type) }.max&.last
      end

      # A MIME type lower-cased, without parameters, by its usual name.
      def canonical_mime_type(mime_type)
        type = mime_type.to_s.split(';', 2).first.to_s.strip.downcase
        MIME_ALIASES.fetch(type, type)
      end

      # The asset type of a canonical MIME type, or nil for a website or a type of no asset type.
      def asset_type(mime_type)
        family = mime_type.split('/', 2).first
        return family if MEDIA_TYPES.include?(family)
        return 'multimedia-document' if UPLOAD_MIME_DOCUMENTS.include?(mime_type)
        return if mime_type.start_with?('text/html')

        plain = family == 'text' || mime_type.end_with?(*UPLOAD_MIME_SUFFIXES) || UPLOAD_MIME_TYPES.include?(mime_type)
        'plaintext-document' if plain
      end

      def specificity(type)
        return 0 if ASSET_TYPES.include?(type)

        type.end_with?('/*') ? 1 : 2
      end
    end
  end
end
