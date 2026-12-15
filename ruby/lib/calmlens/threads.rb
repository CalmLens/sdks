# frozen_string_literal: true

module CalmLens
  # A project's discussion threads: one per page or topic, found by its `key`. Reach it through
  # {ServerClient#threads}.
  class Threads < Resource
    # The prefix of this resource's operations in Internal::OPTION_KEYS.
    OPERATIONS = 'threads'

    # Lists one page of a project's threads, newest first.
    # @option options [String] :cursor the previous page's `next_cursor`
    # @option options [Integer] :page_size 1 to 100, default 50
    # @option options [String] :status `open` or `closed`
    # @option options [String] :key the thread of one page
    # @option options [Array<String>] :keys up to 50 page keys to look up
    # @option options [String] :namespace the thread's namespace
    # @return [DiscussionThreadPage] {Page#auto_paging_each} fetches the rest.
    def list(**options)
      call(options, __method__) do |api, request|
        if api.key?('keys')
          keys = api['keys']
          raise Internal.invalid('keys must be an Array of thread keys') unless keys.is_a?(Array) && keys.all?(String)

          if keys.empty?
            api.delete('keys')
          else
            api['keys'] = keys.join(',')
          end
        end
        path = project('threads')
        response = request('GET', path, query: api, request_options: request)
        page(DiscussionThreadPage, response, options) { list(**_1) }
      end
    end

    # @param thread_id [String]
    # @return [DiscussionThread]
    def retrieve(thread_id, **options)
      call(with_ids(options, thread_id: thread_id), __method__) do |api, request|
        build(DiscussionThread, request('GET', thread_path(api), request_options: request))
      end
    end

    # Closes or reopens a thread, or changes its pre-moderation, title or URL.
    # @param thread_id [String]
    # @option options [String] :status `open` or `closed`
    # @option options [String, nil] :premoderation `off`, `new-authors` or `all`; nil follows the project
    # @option options [String, nil] :title
    # @option options [String, nil] :url
    # @option options [Integer] :revision current revision to refuse stale updates (`thread/changed`)
    # @return [DiscussionThread]
    def update(thread_id, **options)
      call(with_ids(options, thread_id: thread_id), __method__) do |api, request|
        build(DiscussionThread, request('PATCH', thread_path(api), body: without(api, 'threadId'), request_options: request))
      end
    end

    private

    def thread_path(api) = "/threads/#{Internal.segment(api['threadId'])}"
  end
end
