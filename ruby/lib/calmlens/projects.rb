# frozen_string_literal: true

module CalmLens
  # Platform settings, picker tokens and comment imports for this project.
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

    def import_comments(**options)
      call(options, __method__) do |api, request|
        build(CommentImportResult, request('POST', project('comment-imports'), body: api, request_options: request))
      end
    end
  end
end
