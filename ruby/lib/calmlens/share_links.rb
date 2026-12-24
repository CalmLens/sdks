# frozen_string_literal: true

module CalmLens
  # Share links are pages that show a folder, or chosen assets, to anyone with the link. They show
  # only content that passed moderation. Send a link's `url` to people, and delete the link to stop
  # sharing. Reach it through {ServerClient#share_links}.
  class ShareLinks < Resource
    # The prefix of this resource's operations in Internal::OPTION_KEYS.
    OPERATIONS = 'shareLinks'

    # Lists one page of the project's share links, newest first.
    # @option options [String] :cursor the previous page's `next_cursor`
    # @option options [Integer] :page_size 1 to 100, default 50
    # @option options [String] :folder_id only links to this folder
    # @return [ShareLinkPage] {Page#auto_paging_each} fetches the rest.
    def list(**options)
      call(options, __method__) do |api, request|
        page(ShareLinkPage, request('GET', project('share-links'), query: api, request_options: request), options) { list(**_1) }
      end
    end

    # Shares a folder or chosen assets: pass one of `folder_id` and `asset_ids`.
    # @option options [String] :folder_id
    # @option options [Boolean] :include_subfolders whether the folder's subfolders open too, default true
    # @option options [Array<String>] :asset_ids up to 100 assets
    # @option options [String] :title the page's heading
    # @option options [String] :message shown under the heading
    # @option options [Boolean] :allow_download whether visitors can download the files, default true
    # @option options [Integer, nil] :max_downloads how many downloads the link allows, 1 to 1,000,000;
    #   nil, the default, for no limit
    # @option options [Boolean] :notify_creator ignored with an API key, which has nobody to email
    # @option options [Boolean] :exclude_ai_safety_flagged leaves out files flagged for the `ai-safety`
    #   category, for pages an AI will read
    # @option options [String] :password a password the page asks for
    # @option options [Integer, nil] :expires_at milliseconds since the Unix epoch, seven days from
    #   now by default; nil for never
    # @return [ShareLink]
    def create(**options)
      call(options, __method__) do |api, request|
        build(ShareLink, request('POST', project('share-links'), body: api, request_options: request))
      end
    end

    # Gets a share link with its current status.
    # @param share_link_id [String]
    # @return [ShareLink]
    def retrieve(share_link_id, **options)
      call(with_ids(options, share_link_id: share_link_id), __method__) do |api, request|
        build(ShareLink, request('GET', share_link_path(api), request_options: request))
      end
    end

    # Changes a link's text, downloads, password or expiry; options left out stay, and nil removes
    # the title, message, download limit, password or expiry. Its URL stays the same.
    # @param share_link_id [String]
    # @option options [String, nil] :title
    # @option options [String, nil] :message
    # @option options [Boolean] :allow_download
    # @option options [Integer, nil] :max_downloads counting the downloads already made
    # @option options [Boolean] :notify_creator
    # @option options [Boolean] :exclude_ai_safety_flagged
    # @option options [String, nil] :password
    # @option options [Integer, nil] :expires_at
    # @return [ShareLink]
    def update(share_link_id, **options)
      call(with_ids(options, share_link_id: share_link_id), __method__) do |api, request|
        build(ShareLink, request('PATCH', share_link_path(api), body: without(api, 'shareLinkId'), request_options: request))
      end
    end

    # Stops sharing: the page and its files no longer open. The assets stay.
    # @param share_link_id [String]
    # @return [nil]
    def delete(share_link_id, **options)
      call(with_ids(options, share_link_id: share_link_id), __method__) do |api, request|
        request('DELETE', share_link_path(api), request_options: request)
        nil
      end
    end

    private

    def share_link_path(api) = "/share-links/#{Internal.segment(api['shareLinkId'])}"
  end
end
