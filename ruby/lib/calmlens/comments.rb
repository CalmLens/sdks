# frozen_string_literal: true

module CalmLens
  # A project's comments, in any status, for moderators. Reach it through {ServerClient#comments}.
  class Comments < Resource
    # The prefix of this resource's operations in Internal::OPTION_KEYS.
    OPERATIONS = 'comments'

    # Lists one page of a project's comments, newest first.
    # @param project_id [String]
    # @option options [String] :cursor the previous page's `next_cursor`
    # @option options [Integer] :page_size 1 to 100, default 50
    # @option options [String] :thread_id one thread's comments
    # @option options [String] :author_id one reader's comments, by their author ID (`cmtr_…`)
    # @option options [String] :status `published`, `limited`, `pending`, `removed` or `deleted`
    # @return [CommentPage] {Page#auto_paging_each} fetches the rest.
    def list(**options)
      call(options, __method__) do |api, request|
        path = project('comments')
        response = request('GET', path, query: api, request_options: request)
        page(CommentPage, response, options) { list(**_1) }
      end
    end

    # @param comment_id [String]
    # @return [Comment]
    def retrieve(comment_id, **options)
      call(with_ids(options, comment_id: comment_id), __method__) do |api, request|
        build(Comment, request('GET', comment_path(api), request_options: request))
      end
    end

    # Features a comment, takes it down (`status: 'removed'`) or restores one a moderator removed
    # (`status: 'published'`).
    # @param comment_id [String]
    # @option options [Boolean] :featured
    # @option options [String] :status `removed` or `published`
    # @return [Comment]
    def update(comment_id, **options)
      call(with_ids(options, comment_id: comment_id), __method__) do |api, request|
        build(Comment, request('PATCH', comment_path(api), body: without(api, 'commentId'), request_options: request))
      end
    end

    private

    def comment_path(api) = "/comments/#{Internal.segment(api['commentId'])}"
  end
end
