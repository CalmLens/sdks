# frozen_string_literal: true

module CalmLens
  # Shared pages show folders and chosen assets to people without an account, collect files from them,
  # or both. They show only content that passed moderation. Send a page's `url` to people, and delete
  # the page to take it down. Reach it through {ServerClient#shared_pages}.
  class SharedPages < Resource
    # The prefix of this resource's operations in Internal::OPTION_KEYS.
    OPERATIONS = 'sharedPages'

    # Lists one page of the project's shared pages, newest first.
    # @option options [String] :cursor the previous page's `next_cursor`
    # @option options [Integer] :page_size 1 to 100, default 50
    # @option options [String] :folder_id only pages with a section for this folder
    # @return [SharedPagePage] {Page#auto_paging_each} fetches the rest.
    def list(**options)
      call(options, __method__) do |api, request|
        page(SharedPagePage, request('GET', project('shared-pages'), query: api, request_options: request), options) { list(**_1) }
      end
    end

    # Creates a page that shows `sections`, collects files (`collect`) or both.
    # @option options [Array<Hash>] :sections up to 12 sections, in order. Each shows a `:folder_id`, with
    #   its subfolders unless `:include_subfolders` is false, or up to 100 `:asset_ids`, under an optional
    #   `:title`
    # @option options [Hash] :collect lets visitors send files, into `:folder_id` or, with `{}`, the
    #   project's root
    # @option options [String] :title the page's heading
    # @option options [String] :message shown under the heading
    # @option options [String] :slug a readable end for the page's address, such as `press-kit`
    # @option options [String] :cover_asset_id an image across the top of the page
    # @option options [Boolean] :allow_download whether visitors can download the files, default true
    # @option options [Integer, nil] :max_downloads how many downloads the page allows, 1 to 1,000,000;
    #   nil, the default, for no limit
    # @option options [Boolean] :notify_creator ignored with an API key, which has nobody to email
    # @option options [Boolean] :exclude_ai_safety_flagged leaves out files flagged for the `ai-safety`
    #   category, for pages an AI will read
    # @option options [Array<String>, nil] :allowed_emails who can open the page: email addresses, and
    #   domains such as `@example.com`; anyone with the link by default
    # @option options [Boolean] :allow_access_requests whether others can ask for access
    # @option options [String] :password a password the page asks for
    # @option options [Integer, nil] :expires_at milliseconds since the Unix epoch, seven days from
    #   now by default; nil for never
    # @return [SharedPage]
    def create(**options)
      call(options, __method__) do |api, request|
        build(SharedPage, request('POST', project('shared-pages'), body: api, request_options: request))
      end
    end

    # Gets a shared page with its current status.
    # @param shared_page_id [String]
    # @return [SharedPage]
    def retrieve(shared_page_id, **options)
      call(with_ids(options, shared_page_id: shared_page_id), __method__) do |api, request|
        build(SharedPage, request('GET', shared_page_path(api), request_options: request))
      end
    end

    # Changes a page; options left out stay, and nil stops it collecting files, or removes the title,
    # message, readable address, cover, download limit, email list, password or expiry. Its URL stays
    # the same unless `slug` changes.
    # @param shared_page_id [String]
    # @option options [Array<Hash>] :sections replaces every section
    # @option options [Hash, nil] :collect
    # @option options [String, nil] :title
    # @option options [String, nil] :message
    # @option options [String, nil] :slug
    # @option options [String, nil] :cover_asset_id
    # @option options [Boolean] :allow_download
    # @option options [Integer, nil] :max_downloads counting the downloads already made
    # @option options [Boolean] :notify_creator
    # @option options [Boolean] :exclude_ai_safety_flagged
    # @option options [Array<String>, nil] :allowed_emails
    # @option options [Boolean] :allow_access_requests
    # @option options [String, nil] :password
    # @option options [Integer, nil] :expires_at
    # @return [SharedPage]
    def update(shared_page_id, **options)
      call(with_ids(options, shared_page_id: shared_page_id), __method__) do |api, request|
        build(SharedPage, request('PATCH', shared_page_path(api), body: without(api, 'sharedPageId'), request_options: request))
      end
    end

    # Takes a page down: it and its files no longer open. The assets stay.
    # @param shared_page_id [String]
    # @return [nil]
    def delete(shared_page_id, **options)
      call(with_ids(options, shared_page_id: shared_page_id), __method__) do |api, request|
        request('DELETE', shared_page_path(api), request_options: request)
        nil
      end
    end

    private

    def shared_page_path(api) = "/shared-pages/#{Internal.segment(api['sharedPageId'])}"
  end
end
