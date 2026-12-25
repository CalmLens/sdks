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
    # @option options [String] :visibility `public` or `private`
    # @option options [String] :member_id only private threads with this author as a member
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

    # Creates a thread before anyone posts in it, such as a `private` one for its `members`. A public
    # thread doesn't need this: its first post creates it.
    # @option options [String] :key the page or topic the thread is for
    # @option options [String] :namespace `default` when left out
    # @option options [String] :visibility `public` (the default) or `private`; it can't change later
    # @option options [Array<String>] :members the 1 to 100 author IDs a private thread is for, the
    #   ones you sign author tokens for; only for a private thread
    # @option options [String, nil] :title
    # @option options [String, nil] :url
    # @option options [String, nil] :premoderation `off`, `new-authors` or `all`; nil follows the project
    # @return [DiscussionThread]
    def create(**options)
      call(options, __method__) do |api, request|
        build(DiscussionThread, request('POST', project('threads'), body: api, request_options: request))
      end
    end

    # Closes or reopens a thread, or changes its pre-moderation, title or URL, or a private thread's
    # members.
    # @param thread_id [String]
    # @option options [String] :status `open` or `closed`
    # @option options [String, nil] :premoderation `off`, `new-authors` or `all`; nil follows the project
    # @option options [String, nil] :title
    # @option options [String, nil] :url
    # @option options [Array<String>] :members replaces a private thread's members; an empty list leaves
    #   nobody who can read it or post in it but your server
    # @option options [Integer] :revision current revision to refuse stale updates (`thread/changed`)
    # @return [DiscussionThread]
    def update(thread_id, **options)
      call(with_ids(options, thread_id: thread_id), __method__) do |api, request|
        build(DiscussionThread, request('PATCH', thread_path(api), body: without(api, 'threadId'), request_options: request))
      end
    end

    # Deletes a thread for good, with its posts, their likes and their uploads. Nobody can read it or
    # post in it once this returns; what it held is deleted in the background soon after.
    # @param thread_id [String]
    # @return [nil]
    def delete(thread_id, **options)
      call(with_ids(options, thread_id: thread_id), __method__) do |api, request|
        request('DELETE', thread_path(api), request_options: request)
        nil
      end
    end

    private

    def thread_path(api) = "/threads/#{Internal.segment(api['threadId'])}"
  end
end
