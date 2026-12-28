# frozen_string_literal: true

require_relative 'js_number'
require_relative 'validation_messages'

module CalmLens
  module Testing
    # The messages the mock's validation refusals carry, read from the API's own (see
    # validation_messages.rb), so a refusal reads like the API's `validation/invalid-request`.
    # @api private
    module MockValidation
      # The value at a missing field, which zod reports as `undefined`.
      ABSENT = Object.new.freeze
      # The fields read with `z.coerce.number()`, as `<operation> <path>`.
      COERCED = Set.new(MOCK_VALIDATION_COERCED).freeze

      # The SDK operation each API route answers, by method and path (`*` for an ID), under the name
      # the message table gives its request.
      ROUTE_OPERATIONS = {
        'GET projects/*/events' => 'events.list',
        'PUT projects/*/lenses' => 'lenses.ensure',
        'GET projects/*/lenses' => 'lenses.list',
        'POST projects/*/lenses' => 'lenses.create',
        'GET projects/*/folders' => 'folders.list',
        'POST projects/*/folders' => 'folders.create',
        'GET projects/*/authors' => 'authors.list',
        'GET projects/*/authors/*/signals' => 'authors.listSignals',
        'PATCH projects/*/authors/*' => 'authors.update',
        'GET projects/*/domains' => 'domains.list',
        'POST projects/*/domains' => 'domains.create',
        'GET projects/*/shared-pages' => 'sharedPages.list',
        'POST projects/*/shared-pages' => 'sharedPages.create',
        'GET projects/*/hash-lists' => 'hashLists.list',
        'POST projects/*/hash-lists' => 'hashLists.create',
        'PUT projects/*/policy' => 'policies.assign',
        'GET projects/*/assets' => 'assets.list',
        'POST projects/*/assets' => 'assets.create',
        'GET projects/*/assets/search' => 'assets.search',
        'GET projects/*/assets/by-external-id/*' => 'assets.retrieveByExternalId',
        'POST projects/*/assets/batch' => 'assets.batch',
        'GET projects/*/uploaders' => 'uploaders.list',
        'POST projects/*/uploaders' => 'uploaders.create',
        'PUT projects/*/uploaders' => 'uploaders.ensure',
        'GET uploaders/*' => 'uploaders.retrieve',
        'PATCH uploaders/*' => 'uploaders.update',
        'GET projects/*/settings' => 'projects.retrieveSettings',
        'PUT projects/*/settings' => 'projects.replaceSettings',
        'PATCH projects/*/settings' => 'projects.updateSettings',
        'GET projects/*/usage' => 'projects.retrieveUsage',
        'POST projects/*/metadata-fields' => 'metadataFields.create',
        'PUT projects/*/metadata-fields' => 'metadataFields.ensure',
        'GET projects/*/metadata-fields/*' => 'metadataFields.retrieve',
        'PATCH projects/*/metadata-fields/*' => 'metadataFields.update',
        'DELETE projects/*/metadata-fields/*' => 'metadataFields.delete',
        'GET assets/*' => 'assets.retrieve',
        'PATCH assets/*' => 'assets.update',
        'GET assets/*/children' => 'assets.listChildren',
        'GET assets/*/versions' => 'assets.listVersions',
        'GET assets/*/timeline' => 'assets.listTimeline',
        'POST assets/*/restore' => 'assets.restore',
        'POST assets/*/rollback' => 'assets.rollback',
        'GET assets/*/similar' => 'assets.findSimilar',
        'POST assets/*/decisions' => 'assets.decide',
        'POST assets/*/review-requests' => 'assets.requestReview',
        'POST assets/*/move' => 'assets.move',
        'POST assets/*/parts' => 'assets.uploadPart',
        'GET folders' => 'folders.list',
        'PATCH folders/*' => 'folders.update',
        'POST folders/*/move' => 'folders.move',
        'PATCH hash-lists/*' => 'hashLists.update',
        'GET hash-lists/*/entries' => 'hashLists.listEntries',
        'POST hash-lists/*/entries' => 'hashLists.addEntry',
        'GET policies' => 'policies.list',
        'POST policies' => 'policies.create',
        'PATCH policies/*' => 'policies.update',
        'POST policies/*/reset' => 'policies.reset',
        'POST policies/*/upgrade' => 'policies.upgrade',
        'PUT policies/*/automatic-updates' => 'policies.setAutomaticUpdates',
        'PATCH lenses/*' => 'lenses.update',
        'PATCH domains/*' => 'domains.update',
        'PATCH shared-pages/*' => 'sharedPages.update',
        'POST projects/*/discussion-imports' => 'discussions.import',
        'GET projects/*/threads' => 'threads.list',
        'POST projects/*/threads' => 'threads.create',
        'GET projects/*/posts' => 'posts.list',
        'PATCH threads/*' => 'threads.update',
        'PATCH posts/*' => 'posts.update',
        'POST posts/*/decisions' => 'posts.decide'
      }.freeze

      module_function

      # The SDK operation whose request `method` sends to the path `parts`, nil for one the table
      # doesn't cover (such as a browser upload through an uploader). The first matching route counts, as in the fake's router.
      def operation_for(method, parts)
        ROUTE_OPERATIONS.find do |route, _|
          verb, *pattern = route.split(%r{[ /]})
          verb == method && pattern.size == parts.size && pattern.zip(parts).all? { |want, part| want == '*' || want == part }
        end&.last
      end

      # The issue message the API gives for `code` at `path` (`.`-separated, array items by index)
      # in a request `operation` sends (a JavaScript method path such as `assets.decide`): `value` is
      # what was sent there (ABSENT for a missing field), `key` an unknown field's name (or the field
      # a sort lists twice) and `variant` the reason for a refusal that has one, such as `too-long`.
      # A field the API reads with `z.coerce.number()` has its value read as JavaScript's Number
      # does. "Invalid input" when the table has no message for it.
      def message(operation, path, code, value = ABSENT, key: nil, variant: nil)
        pattern = path.split('.').map { |segment| segment.match?(/\A\d+\z/) ? '*' : segment }.join('.')
        base = "#{operation} #{pattern} #{code}"
        index = (variant && MOCK_VALIDATION_MESSAGE_INDEX["#{base} #{variant}"]) || MOCK_VALIDATION_MESSAGE_INDEX[base]
        return 'Invalid input' unless index

        value = MockJsNumber.read(value) if coerced?(operation, path)

        MOCK_VALIDATION_MESSAGES[index].gsub('{received}', received_type(value))
                                       .gsub('{number}', fractional?(value) ? 'int' : 'number')
                                       .gsub('{key}', key.to_s)
      end

      # The API's refusal for one issue: `validation/invalid-request` (400) with its message, which
      # leads with the path unless the issue is about the whole request.
      def failure(operation, path, code, value = ABSENT, key: nil, variant: nil)
        issue = message(operation, path, code, value, key: key, variant: variant)
        Failure.new(ErrorCodes::VALIDATION_INVALID_REQUEST, path.empty? ? issue : "#{path}: #{issue}",
                    details: { 'issues' => [{ 'path' => path, 'message' => issue, 'code' => code }] }, status: 400)
      end

      # zod's name for the type of a JSON value.
      def received_type(value)
        case value
        when ABSENT then 'undefined'
        when nil then 'null'
        when Array then 'array'
        when String then 'string'
        when true, false then 'boolean'
        when Float then value.nan? ? 'NaN' : 'number'
        when Numeric then 'number'
        else 'object' # a Hash, the only other JSON value
        end
      end

      # Whether a value is a finite number that isn't whole, which zod expects as an `int`.
      def fractional?(value) = value.is_a?(Float) && value.finite? && !(value % 1).zero?

      # Whether the API reads the field at `path` of `operation`'s request with `z.coerce.number()`.
      def coerced?(operation, path)
        pattern = path.split('.').map { |segment| segment.match?(/\A\d+\z/) ? '*' : segment }.join('.')
        COERCED.include?("#{operation} #{pattern}")
      end

      # The value at `key` of a Hash, or ABSENT when it has no such key (or isn't a Hash).
      def at(object, key) = object.is_a?(Hash) && object.key?(key) ? object[key] : ABSENT
    end
  end
end
