# frozen_string_literal: true

module CalmLens
  # Platform settings, picker tokens and discussion imports for this project.
  class Projects < Resource
    OPERATIONS = 'projects'

    def get_platform_settings(**options)
      call(options, __method__) do |_api, request|
        build(ProjectPlatformSettings, request('GET', project('platform-settings'), request_options: request))
      end
    end

    def update_platform_settings(**options)
      call(options, __method__) do |api, request|
        build(ProjectPlatformSettings, request('PATCH', project('platform-settings'), body: api, request_options: request))
      end
    end

    def create_picker_token(**options)
      call(options, __method__) do |api, request|
        build(PickerToken, request('POST', project('picker-tokens'), body: api, request_options: request))
      end
    end

    def import_discussions(**options)
      call(options, __method__) do |api, request|
        build(DiscussionImportResult, request('POST', project('discussion-imports'), body: api, request_options: request))
      end
    end
  end
end
