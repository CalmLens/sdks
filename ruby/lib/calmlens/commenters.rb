# frozen_string_literal: true

module CalmLens
  # The people who comment on a site; a commenter's ID is also their `author_id` in {Authors}.
  # Reach it through {ServerClient#commenters}.
  class Commenters < Resource
    # The prefix of this resource's operations in Internal::OPTION_KEYS.
    OPERATIONS = 'commenters'

    # Lists one page of a site's commenters, newest first.
    # @param site_id [String]
    # @option options [String] :cursor the previous page's `next_cursor`
    # @option options [Integer] :page_size 1 to 100, default 50
    # @return [CommenterPage] {Page#auto_paging_each} fetches the rest.
    def list(site_id, **options)
      call(with_ids(options, site_id: site_id), __method__) do |api, request|
        path = "/sites/#{Internal.segment(api['siteId'])}/commenters"
        response = request('GET', path, query: without(api, 'siteId'), request_options: request)
        page(CommenterPage, response, options) { list(site_id, **_1) }
      end
    end

    # @param commenter_id [String]
    # @return [Commenter]
    def retrieve(commenter_id, **options)
      call(with_ids(options, commenter_id: commenter_id), __method__) do |api, request|
        build(Commenter, request('GET', commenter_path(api), request_options: request))
      end
    end

    # Everything CalmLens holds about a commenter: their details, comments and likes.
    # @param commenter_id [String]
    # @return [CommenterExport]
    def export(commenter_id, **options)
      call(with_ids(options, commenter_id: commenter_id), __method__) do |api, request|
        build(CommenterExport, request('GET', "#{commenter_path(api)}/export", request_options: request))
      end
    end

    # Erases a commenter: their details go, and their comments read as deleted.
    # @param commenter_id [String]
    # @return [nil]
    def delete(commenter_id, **options)
      call(with_ids(options, commenter_id: commenter_id), __method__) do |api, request|
        request('DELETE', commenter_path(api), request_options: request)
        nil
      end
    end

    # Removes a commenter's profile picture, so readers see their initial. A picture from your
    # sign-in token comes back only when the token brings a new `avatar_url`.
    # @param commenter_id [String]
    # @return [Commenter]
    def delete_avatar(commenter_id, **options)
      call(with_ids(options, commenter_id: commenter_id), __method__) do |api, request|
        build(Commenter, request('DELETE', "#{commenter_path(api)}/avatar", request_options: request))
      end
    end

    private

    def commenter_path(api) = "/commenters/#{Internal.segment(api['commenterId'])}"
  end
end
