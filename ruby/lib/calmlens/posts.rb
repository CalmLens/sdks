# frozen_string_literal: true

module CalmLens
  # A project's discussion posts, in any status, for moderators. Reach it through {ServerClient#posts}.
  class Posts < Resource
    # The prefix of this resource's operations in Internal::OPTION_KEYS.
    OPERATIONS = 'posts'

    # Lists one page of a project's posts, newest first.
    # @option options [String] :cursor the previous page's `next_cursor`
    # @option options [Integer] :page_size 1 to 100, default 50
    # @option options [String] :thread_id one thread's posts
    # @option options [String] :author_id one author's posts
    # @option options [String] :status `published`, `limited`, `pending`, `removed` or `deleted`
    # @return [DiscussionPostPage] {Page#auto_paging_each} fetches the rest.
    def list(**options)
      call(options, __method__) do |api, request|
        path = project('posts')
        response = request('GET', path, query: api, request_options: request)
        page(DiscussionPostPage, response, options) { list(**_1) }
      end
    end

    # @param post_id [String]
    # @return [DiscussionPost]
    def retrieve(post_id, **options)
      call(with_ids(options, post_id: post_id), __method__) do |api, request|
        build(DiscussionPost, request('GET', post_path(api), request_options: request))
      end
    end

    # Features a post, or stops featuring it.
    # @param post_id [String]
    # @option options [Boolean] :featured
    # @option options [Integer] :revision current revision to refuse stale updates (`post/changed`)
    # @return [DiscussionPost]
    def update(post_id, **options)
      call(with_ids(options, post_id: post_id), __method__) do |api, request|
        build(DiscussionPost, request('PATCH', post_path(api), body: without(api, 'postId'), request_options: request))
      end
    end

    # Takes a post down, limits it or brings it back, by recording a reviewer's decision on its
    # asset as {Assets#decide} does. The post's `status` follows the decision.
    # @param post_id [String]
    # @option options [String] :decision `allowed`, `limited`, `age-restricted` or `blocked`
    # @option options [String] :note why, 1 to 1499 characters
    # @option options [Array<String>] :categories the categories the decision is about, each once
    # @option options [String] :reason why, when no category says it: `fake`, `off-topic`,
    #   `duplicate`, `misleading`, `legal` or `other`
    # @return [DiscussionPost]
    def decide(post_id, **options)
      call(with_ids(options, post_id: post_id), __method__) do |api, request|
        build(DiscussionPost, request('POST', "#{post_path(api)}/decisions", body: without(api, 'postId'), request_options: request))
      end
    end

    private

    def post_path(api) = "/posts/#{Internal.segment(api['postId'])}"
  end
end
