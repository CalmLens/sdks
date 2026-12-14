# frozen_string_literal: true

module CalmLens
  # The project's uploaders: the rules for uploads made from browsers and apps.
  # {#ensure} creates or replaces uploaders by `key`, for applications
  # that declare theirs in code or configuration. Reach it through {ServerClient#uploaders}.
  class Uploaders < Resource
    # The prefix of this resource's operations in Internal::OPTION_KEYS.
    OPERATIONS = 'uploaders'

    # Lists one page of the project's uploaders, oldest first unless `sort` says otherwise.
    # @option options [String] :cursor the previous page's `next_cursor`
    # @option options [Integer] :page_size 1 to 100, default 50
    # @option options [String] :sort `createdAt` and `id`, comma-separated, descending when prefixed
    #   with `-`; `createdAt` by default

    # @return [UploaderPage] {Page#auto_paging_each} fetches the rest.
    def list(**options)
      call(options, __method__) do |api, request|
        page(UploaderPage, request('GET', project('uploaders'), query: api, request_options: request), options) { list(**_1) }
      end
    end

    # Retrieves an uploader by ID.
    # @param uploader_id [String]
    # @return [Uploader]
    def retrieve(uploader_id, **options)
      call(with_ids(options, uploader_id: uploader_id), __method__) do |api, request|
        build(Uploader, request('GET', "/uploaders/#{Internal.segment(api['uploaderId'])}", request_options: request))
      end
    end

    # Creates a new uploader in the project. The `key` must be unique within the project.
    # @return [Uploader]
    def create(**options)
      call(options, __method__) do |api, request|
        build(Uploader, request('POST', project('uploaders'), body: api, request_options: request))
      end
    end

    # Updates an existing uploader. Send `revision` to guard against concurrent edits.
    # @param uploader_id [String]
    # @return [Uploader]
    def update(uploader_id, **options)
      call(with_ids(options, uploader_id: uploader_id), __method__) do |api, request|
        build(Uploader, request('PATCH', "/uploaders/#{Internal.segment(api['uploaderId'])}",
                                body: without(api, 'uploaderId'), request_options: request))
      end
    end

    # Creates each uploader, or replaces it with the definition sent, by `key`. Fields left out take
    # their defaults; an unchanged uploader keeps its revision. Every uploader is checked before any
    # is saved. Send each uploader's `revision` (0 for one that must not exist yet) to refuse a change
    # made since with `uploader/revision-conflict`.

    # @return [UploadersEnsured] `uploaders`: the stored uploaders, in the order sent.
    def ensure(**options)
      call(options, __method__) do |api, request|
        build(UploadersEnsured, request('PUT', project('uploaders'), body: api, request_options: request))
      end
    end

    # Deletes an uploader. Browsers can no longer upload through it; assets already uploaded stay.
    # @param uploader_id [String]
    # @return [nil]
    def delete(uploader_id, **options)
      call(with_ids(options, uploader_id: uploader_id), __method__) do |api, request|
        request('DELETE', "/uploaders/#{Internal.segment(api['uploaderId'])}", request_options: request)
        nil
      end
    end
  end

  # The project's settings, including origins, discussions, human check and widget theme, with
  # defaults filled in. {#update} patches only the settings you send; {#replace} replaces them, and
  # settings left out return to their defaults. Send the `revision` you read to refuse a change made
  # since with `project-settings/revision-conflict`. Reach it through {ServerClient#project_settings}.
  class ProjectSettings < Resource
    # The prefix of this resource's operations in Internal::OPTION_KEYS.
    OPERATIONS = 'projectSettings'

    # @return [ProjectSettingsResource] `project_id`, `revision`, uploader IDs and `settings`.
    def retrieve(**options)
      call(options, __method__) do |_api, request|
        build(ProjectSettingsResource, request('GET', project('settings'), request_options: request))
      end
    end

    # Replaces the project's settings; unchanged settings keep their revision. The project's policy
    # and metadata fields have their own methods.
    # @option options [Integer] :revision the revision you read
    # @option options [Hash] :settings the complete settings
    # @option options [Numeric] :search_indexing_budget_units needed when turning on
    #   `aiMediaSearchEnabled`: the most indexing units you accept for existing media
    # @return [ProjectSettingsResource] `project_id`, `revision`, uploader IDs and `settings`.
    def replace(**options)
      call(options, __method__) do |api, request|
        build(ProjectSettingsResource, request('PUT', project('settings'), body: api, request_options: request))
      end
    end

    # Changes some of the project's settings, as a JSON Merge Patch: the settings sent replace those
    # stored, `nil` returns a setting to its default, and a list replaces the whole list. The rest are kept.
    # @option options [Integer] :revision the revision you read
    # @option options [Hash] :settings the settings to change
    # @option options [Numeric] :search_indexing_budget_units needed when turning on
    #   `aiMediaSearchEnabled`: the most indexing units you accept for existing media
    # @return [ProjectSettingsResource] `project_id`, `revision`, uploader IDs and `settings`.
    def update(**options)
      call(options, __method__) do |api, request|
        build(ProjectSettingsResource, request('PATCH', project('settings'), body: api, request_options: request))
      end
    end
  end

  # The project's metadata fields, in display order. They share the project settings' `revision`;
  # {#ensure} creates or replaces fields by ID and keeps the others. Reach it through
  # {ServerClient#metadata_fields}.
  class MetadataFields < Resource
    # The prefix of this resource's operations in Internal::OPTION_KEYS.
    OPERATIONS = 'metadataFields'

    # @return [MetadataFieldsResource] `project_id`, `revision` and `fields`.
    def list(**options)
      call(options, __method__) do |_api, request|
        build(MetadataFieldsResource, request('GET', project('metadata-fields'), request_options: request))
      end
    end

    # Retrieves one of the project's metadata field definitions by ID.
    # @param field_id [String]
    # @return [MetadataFieldsResource::Field]
    def retrieve(field_id, **options)
      call(with_ids(options, field_id: field_id), __method__) do |api, request|
        build(MetadataFieldsResource::Field,
              request('GET', project("metadata-fields/#{Internal.segment(api['fieldId'])}"), request_options: request))
      end
    end

    # Creates a metadata field definition in the project. `icon` defaults to `'tag'` and `color` to `'#64748b'`.
    # @option options [Integer] :revision the revision you read
    # @option options [String] :id
    # @option options [String] :title
    # @option options [String] :description
    # @option options [String] :type
    # @option options [String] :icon
    # @option options [String] :color
    # @return [MetadataFieldsResource::Field]
    def create(**options)
      call(options, __method__) do |api, request|
        build(MetadataFieldsResource::Field,
              request('POST', project('metadata-fields'), body: api, request_options: request))
      end
    end

    # Updates a metadata field definition. Send `revision` to guard against concurrent edits.
    # @param field_id [String]
    # @return [MetadataFieldsResource::Field]
    def update(field_id, **options)
      call(with_ids(options, field_id: field_id), __method__) do |api, request|
        build(MetadataFieldsResource::Field,
              request('PATCH', project("metadata-fields/#{Internal.segment(api['fieldId'])}"),
                      body: without(api, 'fieldId'), request_options: request))
      end
    end

    # Creates each field, or replaces it by ID. Other fields are kept; new ones are added at the end.
    # `icon` defaults to `'tag'` and `color` to `'#64748b'`.
    # @option options [Integer] :revision the revision you read
    # @option options [Array<Hash>] :fields `[{id:, title:, type:, icon:, color:, description:}]`
    # @return [MetadataFieldsResource] `project_id`, `revision` and `fields`.
    def ensure(**options)
      call(options, __method__) do |api, request|
        build(MetadataFieldsResource, request('PUT', project('metadata-fields'), body: api, request_options: request))
      end
    end

    # Deletes a field definition; assets keep the metadata values they hold.
    # @param field_id [String]
    # @option options [Integer] :revision the revision you read
    # @return [nil]
    def delete(field_id, **options)
      call(with_ids(options, field_id: field_id), __method__) do |api, request|
        request('DELETE', project("metadata-fields/#{Internal.segment(api['fieldId'])}"),
                query: without(api, 'fieldId'), request_options: request)
        nil
      end
    end
  end
end
