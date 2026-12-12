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
    # @option options [String, nil] :default_folder_id the folder new uploads from the site's visitors
    #   go into unless an uploader names its own; `nil`, the default, is the project's root
    # @option options [String] :human_check how the site checks visitors are people before they post
    #   a comment or start an upload through one of its uploaders: `off`, `invisible` (runs in the
    #   background and asks for a click only when needed) or `always`, by default `invisible`. Server uploads with an API
    #   key are never checked.
    # @option options [Boolean] :native_apps whether the site's native and React Native apps, which
    #   send no `Origin`, may upload and comment; `false` by default
    # @option options [Hash] :comments CalmLens Comments settings; those left out take their defaults
    # @option options [Hash] :theme how the site's comments and uploaders look; values left out take
    #   their defaults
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

    # Changes a site's name, origins, default folder, comments settings or theme; comments settings
    # and theme values left out stay.
    # @param site_id [String]
    # @option options [String] :name
    # @option options [Array<String>] :origins
    # @option options [String, nil] :default_folder_id a folder, or `nil` for the project's root
    # @option options [String] :human_check how the site checks visitors are people before they post
    #   a comment or start an upload through one of its uploaders: `off`, `invisible` (runs in the
    #   background and asks for a click only when needed) or `always`. Server uploads with an API
    #   key are never checked.
    # @option options [Boolean] :native_apps whether the site's native and React Native apps may
    #   upload and comment
    # @option options [Hash] :comments the comments settings to change
    # @option options [Hash] :theme the theme values to change
    # @option options [Integer] :revision the `revision` you last read, to refuse the update if the
    #   site changed since
    # @return [Site]
    def update(site_id, **options)
      call(with_ids(options, site_id: site_id), __method__) do |api, request|
        build(Site, request('PATCH', site_path(api), body: without(api, 'siteId'), request_options: request))
      end
    end

    # Deletes a site with its threads, comments and readers' profiles. Uploads and authors stay.
    # @param site_id [String]
    # @return [nil]
    def delete(site_id, **options)
      call(with_ids(options, site_id: site_id), __method__) do |api, request|
        request('DELETE', site_path(api), request_options: request)
        nil
      end
    end

    # Lists one page of the assets that came from a site: uploaded through its uploaders, attached
    # to its comments, or named with the site on a server upload. Takes the options of
    # {Assets#list} but `site_id`.
    # @param site_id [String]
    # @return [AssetPage] {Page#auto_paging_each} fetches the rest.
    def list_assets(site_id, **options)
      call(with_ids(options, site_id: site_id), __method__) do |api, request|
        response = request('GET', site_list_path(api, 'assets'), query: without(api, 'siteId'), request_options: request)
        page(AssetPage, response, options) { list_assets(site_id, **_1) }
      end
    end

    # Lists one page of the authors with uploads on a site, each with its `site` counts. An
    # author's status and strikes stay project-wide. Takes the options of {Authors#list} but `site_id`.
    # @param site_id [String]
    # @return [AuthorPage] {Page#auto_paging_each} fetches the rest.
    def list_authors(site_id, **options)
      call(with_ids(options, site_id: site_id), __method__) do |api, request|
        response = request('GET', site_list_path(api, 'authors'), query: without(api, 'siteId'), request_options: request)
        page(AuthorPage, response, options) { list_authors(site_id, **_1) }
      end
    end

    # Lists one page of a site's uploaders, oldest first unless `sort` says otherwise. Takes the
    # options of {Uploaders#list} but `site_id`.
    # @param site_id [String]
    # @return [UploaderPage] {Page#auto_paging_each} fetches the rest.
    def list_uploaders(site_id, **options)
      call(with_ids(options, site_id: site_id), __method__) do |api, request|
        response = request('GET', site_list_path(api, 'uploaders'), query: without(api, 'siteId'), request_options: request)
        page(UploaderPage, response, options) { list_uploaders(site_id, **_1) }
      end
    end

    # Creates a short-lived, read-only token that lets the media picker on one of the site's pages
    # list the site's allowed assets and folders, so no API key reaches the browser. It acts for
    # this client's API key, which needs `assets:read`. Create one per editor session.
    # @param site_id [String]
    # @option options [Integer] :expires_in_seconds lifetime in seconds, 1 to 3600 (default 600)
    # @option options [String] :folder_id the folder the picker is limited to, with its subfolders
    # @option options [String] :accept the file types the picker is limited to: MIME types or
    #   patterns such as `image/*` or `video/mp4`, comma-separated
    # @return [PickerToken] `token` and `expires_at` (milliseconds since the Unix epoch)
    def create_picker_token(site_id, **options)
      call(with_ids(options, site_id: site_id), __method__) do |api, request|
        path = "#{site_path(api)}/picker-tokens"
        build(PickerToken, request('POST', path, body: without(api, 'siteId'), request_options: request))
      end
    end

    # Imports up to 1,000 comments from another comment system, parents before their replies.
    # Comments imported before are skipped, so a failed import can be sent again, or corrected with
    # `update`, which applies their text and status again (an import never brings back a comment
    # that is down).
    # @param site_id [String]
    # @option options [Array<Hash>] :comments `[{id:, parent_id:, thread: {key:, url:, title:},
    #   author: {id:, name:, email:}, body:, created_at:, status:}]`
    # @option options [Boolean] :classify
    # @option options [Boolean] :update
    # @return [CommentImportResult]
    def import_comments(site_id, **options)
      call(with_ids(options, site_id: site_id), __method__) do |api, request|
        path = "#{site_path(api)}/comment-imports"
        build(CommentImportResult, request('POST', path, body: without(api, 'siteId'), request_options: request))
      end
    end

    private

    def site_path(api) = "/sites/#{Internal.segment(api['siteId'])}"
    def site_list_path(api, list) = project("sites/#{Internal.segment(api['siteId'])}/#{list}")
  end
end
