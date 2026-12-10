# frozen_string_literal: true

module CalmLens
  # Sites are the websites and apps the project serves to its visitors, each with the origins its
  # pages load from and its CalmLens Comments settings. Reach it through {ServerClient#sites}.
  class Sites < Resource
    # The prefix of this resource's operations in Internal::OPTION_KEYS.
    OPERATIONS = 'sites'

    # Lists one page of the project's sites, newest first.
    # @option options [String] :cursor the previous page's `next_cursor`
    # @option options [Integer] :page_size 1 to 100, default 50
    # @return [SitePage] {Page#auto_paging_each} fetches the rest.
    def list(**options)
      call(options, __method__) do |api, request|
        page(SitePage, request('GET', project('sites'), query: api, request_options: request), options) { list(**_1) }
      end
    end

    # Adds a website or app, with the origins its pages load from.
    # @option options [String] :name
    # @option options [Array<String>] :origins up to 20, such as `https://example.com`, without a path
    # @option options [Hash] :comments CalmLens Comments settings; those left out take their defaults
    # @return [Site]
    def create(**options)
      call(options, __method__) do |api, request|
        build(Site, request('POST', project('sites'), body: api, request_options: request))
      end
    end

    # @param site_id [String]
    # @return [Site]
    def retrieve(site_id, **options)
      call(with_ids(options, site_id: site_id), __method__) do |api, request|
        build(Site, request('GET', site_path(api), request_options: request))
      end
    end

    # Changes a site's name, origins or comments settings; comments settings left out stay.
    # @param site_id [String]
    # @option options [String] :name
    # @option options [Array<String>] :origins
    # @option options [Hash] :comments the comments settings to change
    # @option options [Integer] :revision the `revision` you last read, to refuse the update if the
    #   site changed since
    # @return [Site]
    def update(site_id, **options)
      call(with_ids(options, site_id: site_id), __method__) do |api, request|
        build(Site, request('PATCH', site_path(api), body: without(api, 'siteId'), request_options: request))
      end
    end

    # Deletes a site with its threads, comments and commenters. Their uploads stay.
    # @param site_id [String]
    # @return [nil]
    def delete(site_id, **options)
      call(with_ids(options, site_id: site_id), __method__) do |api, request|
        request('DELETE', site_path(api), request_options: request)
        nil
      end
    end

    # Imports up to 1,000 comments from another comment system, parents before their replies.
    # Comments imported before are skipped, so a failed import can be sent again.
    # @param site_id [String]
    # @option options [Array<Hash>] :comments `[{id:, parent_id:, thread: {key:, url:, title:},
    #   author: {id:, name:, email:, avatar_url:}, body:, created_at:, status:}]`
    # @option options [Boolean] :classify
    # @return [CommentImportResult]
    def import_comments(site_id, **options)
      call(with_ids(options, site_id: site_id), __method__) do |api, request|
        path = "#{site_path(api)}/comment-imports"
        build(CommentImportResult, request('POST', path, body: without(api, 'siteId'), request_options: request))
      end
    end

    private

    def site_path(api) = "/sites/#{Internal.segment(api['siteId'])}"
  end
end
