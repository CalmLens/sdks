# frozen_string_literal: true

module CalmLens
  # Discussion imports for this project.
  class Projects < Resource
    OPERATIONS = 'projects'

    def import_discussions(**options)
      call(options, __method__) do |api, request|
        build(DiscussionImportResult, request('POST', project('discussion-imports'), body: api, request_options: request))
      end
    end
  end
end
