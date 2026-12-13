# frozen_string_literal: true

module CalmLens
  # A project's comment threads: one per page that shows comments, found by its `key`. Reach it
  # through {ServerClient#comment_threads}.
  class CommentThreads < Resource
    # The prefix of this resource's operations in Internal::OPTION_KEYS.
    OPERATIONS = 'commentThreads'

    # Lists one page of a project's threads, newest first.
    # @param project_id [String]
    # @option options [String] :cursor the previous page's `next_cursor`
    # @option options [Integer] :page_size 1 to 100, default 50
    # @option options [String] :status `open` or `closed`
    # @option options [String] :key the thread of one page
    # @return [CommentThreadPage] {Page#auto_paging_each} fetches the rest.
    def list(**options)
      call(options, __method__) do |api, request|
        path = project('comment-threads')
        response = request('GET', path, query: api, request_options: request)
        page(CommentThreadPage, response, options) { list(**_1) }
      end
    end

    # @param thread_id [String]
    # @return [CommentThread]
    def retrieve(thread_id, **options)
      call(with_ids(options, thread_id: thread_id), __method__) do |api, request|
        build(CommentThread, request('GET', thread_path(api), request_options: request))
      end
    end

    # Closes or reopens a thread, or changes its pre-moderation, title or URL.
    # @param thread_id [String]
    # @option options [String] :status `open` or `closed`
    # @option options [String, nil] :premoderation `off`, `new-commenters` or `all`; nil follows the project
    # @option options [String, nil] :title
    # @option options [String, nil] :url
    # @return [CommentThread]
    def update(thread_id, **options)
      call(with_ids(options, thread_id: thread_id), __method__) do |api, request|
        build(CommentThread, request('PATCH', thread_path(api), body: without(api, 'threadId'), request_options: request))
      end
    end

    private

    def thread_path(api) = "/comment-threads/#{Internal.segment(api['threadId'])}"
  end
end
