# frozen_string_literal: true

module CalmLens
  # Discussion imports for this project. Reach it through {ServerClient#discussions}.
  class Discussions < Resource
    # The prefix of this resource's operations in Internal::OPTION_KEYS.
    OPERATIONS = 'discussions'

    # Imports up to 1,000 posts from another discussion system, parents before their replies. Posts
    # imported before are skipped, or updated with `update: true`.
    # @option options [Array<Hash>] :posts
    # @option options [Boolean] :classify moderate each imported post as an upload
    # @option options [Boolean] :update update posts imported before (a post down in CalmLens stays down)
    # @return [DiscussionImportResult]
    def import(**options)
      call(options, __method__) do |api, request|
        build(DiscussionImportResult, request('POST', project('discussion-imports'), body: api, request_options: request))
      end
    end
  end
end
