# frozen_string_literal: true

module CalmLens
  # Project settings, including origins, discussions, human check and widget theme, with defaults
  # filled in. {#update_settings} patches only the settings you send; {#replace_settings} replaces
  # them, and settings left out return to their defaults. Send the `revision` you read to refuse a
  # change made since with `project-settings/revision-conflict`. Reach it through
  # {ServerClient#projects}.
  class Projects < Resource
    OPERATIONS = 'projects'

    # @return [ProjectSettingsResource] `project_id`, `revision`, uploader IDs and `settings`.
    def retrieve_settings(**options)
      call(options, __method__) do |_api, request|
        build(ProjectSettingsResource, request('GET', project('settings'), request_options: request))
      end
    end

    # Gets the project's usage totals and daily counts for the current billing period (`month`,
    # default) or the past year (`year`).
    # @option options [String] :period `'month'` or `'year'`
    # @return [ProjectUsage] `project_id`, `period`, `updated_at` and `meters`.
    def retrieve_usage(**options)
      call(options, __method__) do |api, request|
        build(ProjectUsage, request('GET', project('usage'), query: api, request_options: request))
      end
    end

    # Replaces the project's settings; unchanged settings keep their revision. The project's policy
    # and metadata fields have their own methods.
    # @option options [Integer] :revision the revision you read
    # @option options [Hash] :settings the complete settings
    # @option options [Numeric] :search_indexing_budget_units needed when turning on
    #   `aiMediaSearchEnabled`: the most indexing units you accept for existing media
    # @return [ProjectSettingsResource] `project_id`, `revision`, uploader IDs and `settings`.
    def replace_settings(**options)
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
    def update_settings(**options)
      call(options, __method__) do |api, request|
        build(ProjectSettingsResource, request('PATCH', project('settings'), body: api, request_options: request))
      end
    end
  end
end
