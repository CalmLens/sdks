# frozen_string_literal: true

require 'digest'
require 'securerandom'

module CalmLens
  # The generated asset model, with shortcuts for its moderation state.
  class Asset
    def decision
      classification.moderation.decision
    end

    def processing?
      %w[queued processing].include?(classification.status)
    end
  end

  # Uploads, moderation and management of assets. Reach it through {ServerClient#assets}.
  #
  # Methods take an asset's ID as their first argument and options as snake_case keywords; keys
  # inside `metadata` are sent unchanged. Any method also accepts
  # `request_options: { idempotency_key:, timeout:, deadline_ms:, open_timeout:, max_retries: }`; `deadline_ms:`
  # bounds the whole call: every attempt, the waits between retries and {#wait_for_decision}'s checks.
  # Results are {Asset} models. Enum values added to the API later appear as they are, so compare
  # `classification.moderation.decision` and similar values with known strings and treat anything
  # else as not ready.
  class Assets < Resource
    include DecisionPolling
    include ParallelParts

    # The prefix of this resource's operations in Internal::OPTION_KEYS.
    OPERATIONS = 'assets'

    # The asset fields an upload carries in its body: the JSON body for text, the `options` part of
    # an upload form for files. They never go in the URL, which proxies and servers log, and the
    # API refuses them there.
    UPLOAD_OPTION_KEYS = %w[name processingOptions visibility metadata tags altText authorId context externalId overwrite
                            returnExisting parentId externalUrl folderId folder uploaderId policyId].freeze
    # The options of one of {#create_bundle}'s sub-assets: content or a URL, with the fields a sub-asset may
    # have. A sub-asset takes its bundle's folder and visibility and has no external ID of its own.
    BUNDLE_SUB_ASSET_OPTION_KEYS = %w[name content url sizeInBytes metadata tags altText authorId context processingOptions
                                      externalUrl].freeze
    # The longest `idempotency_key` of an upload sent in parts: each part's key adds `:part-<n>`.
    MAX_SPLIT_IDEMPOTENCY_KEY_LENGTH = 240
    # The classification statuses of a settled asset: `completed` (with its decision in
    # `classification.moderation.decision`) or `failed`. {#wait_for_decision} returns at the first.
    SETTLED_STATUSES = %w[completed failed].freeze
    DEFAULT_DECISION_TIMEOUT = 60
    # The longest {#retrieve} asks the API to hold its answer for a decision, in seconds.
    MAX_DECISION_WAIT = 30
    # A held request ({#retrieve} with `wait_for:`) waits for its response at least its
    # `wait_timeout` plus this many seconds, whatever the client's `timeout`.
    HELD_RESPONSE_TIMEOUT_MARGIN = 10

    # Searches assets by meaning or keyword.
    # @option options [String] :query
    # @option options [String] :mode `hybrid`, `semantic` or `keyword`
    # @option options [Integer] :page_size how many results, 1 to 20 (default 10)
    # @option options [String] :uploader_id only assets uploaded through this uploader
    # @option options [String] :folder_id only assets inside this folder
    # @option options [String] :accept limit results to these file types, comma-separated (e.g. `image,video/mp4,.pdf`)
    # @option options [String] :decision only assets with this moderation status (`allowed`, `limited`,
    #   `age-restricted`, `blocked`, `purged`, or `pending`)
    # @option options [String] :cursor pagination cursor returned by the previous search page's `next_cursor`
    # @return [AssetSearchResult] enumerable over its `items` (each with `asset`, `score` and `matched_fields`), with `query`,
    #   `semantic_status`, `next_cursor` and `has_more`
    def search(**options)
      call(options, __method__) do |api, request|
        build(AssetSearchResult, request('GET', project('assets/search'), query: api, request_options: request))
      end
    end

    # Lists one page of assets, newest first unless `sort` says otherwise.
    # @option options [String] :cursor from the previous page
    # @option options [Integer] :page_size 1 to 100, default 50
    # @option options [String, nil] :filter an RSQL filter such as `classification.moderation.decision==allowed`;
    #   `folderId==fldr_…` lists one folder's assets and `folderId==null` the project root's
    # @option options [String] :sort `createdAt` and `id`, comma-separated, descending when prefixed
    #   with `-`, such as `-createdAt,id`; `-createdAt` by default
    # @option options [Boolean] :trashed `true` lists only the assets in the project's trash;
    #   otherwise they are left out. Previous versions are never listed: see {#list_versions}.

    # @option options [String] :uploader_id only assets uploaded through this uploader
    # @option options [String] :folder_id only assets inside this folder
    # @option options [String] :accept limit results to these file types, comma-separated (e.g. `image,video/mp4,.pdf`)
    # @return [AssetPage] {Page#auto_paging_each} fetches the rest.
    def list(**options)
      call(options, __method__) do |api, request|
        page(AssetPage, request('GET', project('assets'), query: api, request_options: request), options) { list(**_1) }
      end
    end

    # Lists one page of an asset's children, such as frames extracted from a video.
    # @param asset_id [String]
    # @option options [String] :cursor
    # @option options [Integer] :page_size
    # @option options [String] :sort as for {#list}
    # @return [AssetPage] {Page#auto_paging_each} fetches the rest.
    def list_children(asset_id, **options)
      call(with_ids(options, asset_id: asset_id), __method__) do |api, request|
        response = request('GET', "#{asset_path(api)}/children", query: without(api, 'assetId'), request_options: request)
        page(AssetPage, response, options) { list_children(asset_id, **_1) }
      end
    end

    # Lists one page of an asset's versions, uploaded with the same `external_id` and
    # `overwrite: true`, newest first: the current version, then each earlier one it replaced. Name
    # any version of the chain.
    # @param asset_id [String]
    # @option options [String] :cursor
    # @option options [Integer] :page_size
    # @return [AssetPage] {Page#auto_paging_each} fetches the rest.
    def list_versions(asset_id, **options)
      call(with_ids(options, asset_id: asset_id), __method__) do |api, request|
        response = request('GET', "#{asset_path(api)}/versions", query: without(api, 'assetId'), request_options: request)
        page(AssetPage, response, options) { list_versions(asset_id, **_1) }
      end
    end

    # Finds the project's assets most like this one, closest first: by what they show, say or read
    # (`similar`), or images that are the same picture (`duplicates`). The asset itself is never listed.
    # @param asset_id [String]
    # @option options [String] :mode `similar` (the default) or `duplicates`

    # @option options [Integer] :page_size how many results, 1 to 20 (default 10)
    # @return [SimilarAssets] enumerable over its `items` (each with `asset`, `score` and `distance`), with
    #   `mode` and `status`: `ready`, or why the list may be empty (`indexing`, `not-supported`, `unavailable`)
    def find_similar(asset_id, **options)
      call(with_ids(options, asset_id: asset_id), __method__) do |api, request|
        build(SimilarAssets, request('GET', "#{asset_path(api)}/similar", query: without(api, 'assetId'), request_options: request))
      end
    end

    # Lists one page of an audio or video asset's findings timeline, in time order.
    # `classification.moderation.timeline.segmentCount` says how many segments there are. Pass each
    # page's `next_cursor` back unchanged; cursors are opaque.
    # @param asset_id [String]
    # @option options [String] :cursor
    # @option options [Integer] :page_size
    # @return [AssetTimelinePage] {Page#auto_paging_each} fetches the rest.
    def list_timeline(asset_id, **options)
      call(with_ids(options, asset_id: asset_id), __method__) do |api, request|
        response = request('GET', "#{asset_path(api)}/timeline", query: without(api, 'assetId'), request_options: request)
        page(AssetTimelinePage, response, options) { list_timeline(asset_id, **_1) }
      end
    end

    # With `wait_for: 'decision'`, the API holds its answer until the asset's classification
    # completes or fails, for up to `wait_timeout` seconds, then returns the asset as it is, settled
    # or still pending. The request then waits for its response at least `wait_timeout` plus 10
    # seconds, whatever the client's `timeout`.
    #
    # An asset in the project's trash is `asset/not-found`, as if deleted, unless `include_trashed: true`
    # asks for it, with its `trashedAt`; that needs the `assets:trash` permission.
    # @param asset_id [String]
    # @option options [Boolean] :include_trashed `true` also returns the asset while it is in the trash
    # @option options [String] :wait_for `decision`
    # @option options [Integer] :wait_timeout whole seconds from 1 to 30; 30 by default
    # @return [Asset]
    def retrieve(asset_id, **options)
      call(with_ids(options, asset_id: asset_id), __method__) do |api, request|
        get_asset(api['assetId'], request, without(api, 'assetId'))
      end
    end

    # Retrieves the project's asset that has this `external_id`, such as the one an
    # `asset/duplicate-external-id` error names in `details['assetId']`.
    # @param external_id [String] the `external_id` the asset was uploaded or updated with
    # @return [Asset]
    # @raise [NotFoundError] `asset/not-found` when no asset in the project has it.
    def retrieve_by_external_id(external_id, **options)
      call(with_ids(options, external_id: external_id), __method__) do |api, request|
        path = project("assets/by-external-id/#{Internal.segment(api['externalId'])}")
        build(Asset, request('GET', path, request_options: request))
      end
    end

    # Waits until an asset is settled, its `classification.status` `completed` (with its decision in
    # `classification.moderation.decision`) or `failed`, and returns the asset. A `queued` or `processing`
    # asset is still waiting, even when a reviewer has already decided it. Each check asks the API to
    # hold its answer until the decision is made ({#retrieve} with `wait_for: 'decision'`), for the
    # whole seconds left, at most 30, so the decision arrives as soon as it is made; with under a
    # second left it checks plainly. A check that comes back pending sooner is followed by a wait of
    # 0.5 seconds, then 1.5 times longer each time, up to 2 seconds. With `timeout: 0` it checks once.
    # Webhooks report decisions without polling.
    #
    # `timeout:` is the whole wait in seconds; `request_options: {timeout:}` still limits each request.
    # To stop waiting early, run the call in a thread you can stop: it only sleeps and sends requests.
    # @param asset_id [String]
    # @option options [Numeric] :timeout seconds to wait for a decision (default 60)
    # @return [Asset] the settled asset
    # @raise [TimeoutError] `sdk/timeout` when the asset isn't settled in time; `details` holds
    #   `'assetId'` and the last `'classificationStatus'` and `'moderationDecision'`.
    def wait_for_decision(asset_id, **options)
      wait_for_asset(asset_id, options, nil)
    end

    def wait_for_delivery(asset_id, resource:, **options)
      raise Internal.invalid('Choose rendered, preview or hls') unless %w[rendered preview hls].include?(resource)

      wait_for_asset(asset_id, options, resource)
    end

    def create_version(external_id:, **)
      raise Internal.invalid('An external ID is required') if external_id.to_s.empty?

      create(**, external_id: external_id, overwrite: true)
    end

    # Updates an asset's name, tags, visibility, metadata and similar fields. `auto_tags` and
    # `alt_text` edit what automatic tagging wrote; `nil` clears them.
    # @param asset_id [String]
    # @return [Asset] the updated asset
    def update(asset_id, **options)
      call(with_ids(options, asset_id: asset_id), __method__) do |api, request|
        build(Asset, request('PATCH', asset_path(api), body: without(api, 'assetId'), request_options: request))
      end
    end

    # Run missing person or face detection on a stored image.
    # @return [Asset]
    def classify_features(asset_id, **options)
      call(with_ids(options, asset_id: asset_id), __method__) do |api, request|
        build(Asset, request('POST', "#{asset_path(api)}/classify-features", body: without(api, 'assetId'), request_options: request))
      end
    end

    # Processes an asset whose `classification.status` is `failed` again.
    # @param asset_id [String]
    # @return [Asset]
    def retry(asset_id, **options)
      call(with_ids(options, asset_id: asset_id), __method__) do |api, request|
        build(Asset, request('POST', "#{asset_path(api)}/retry", request_options: request))
      end
    end

    # Records a reviewer's decision, replacing the policy's: `classification.moderation.decision`
    # becomes the decision, a `decided` entry with the note and categories joins
    # `classification.moderation.history`, and the matching `asset.<status>` event is sent with the
    # API key as its `actor`. A decision settles a review the asset waits for, sending
    # `asset.review-completed`; the asset's current status settles it without changing the decision
    # (`applied: false`), and is refused with `asset/decision-unchanged` when no review waits. An
    # asset still pending moderation can only be blocked or purged. Purging needs `confirm_purge: true` and the
    # `assets:delete` permission, and permanently deletes the stored content. Retried only with
    # `request_options: {idempotency_key:}`, which makes a repeat safe.
    # @param asset_id [String]
    # @option options [String] :decision `allowed`, `limited`, `age-restricted`, `blocked` or `purged`
    # @option options [String] :note why, 1 to 1499 characters
    # @option options [Array<String>] :categories the categories the decision is about, each once;
    #   an `allowed` decision records none
    # @option options [String] :reason why, when no category says it: `fake`, `off-topic`,
    #   `duplicate`, `misleading`, `legal` or `other`
    # @option options [Boolean] :confirm_purge must be true to purge
    # @return [Asset]
    def decide(asset_id, **options)
      call(with_ids(options, asset_id: asset_id), __method__) do |api, request|
        build(Asset, request('POST', "#{asset_path(api)}/decisions", body: without(api, 'assetId'), request_options: request))
      end
    end

    # Sends an asset to the project's human review queue, such as when one of your app's users
    # reports it, with an optional note reviewers see. It doesn't change how the asset is delivered:
    # a reviewer's decision does. Every report joins `classification.moderation.history` as a
    # `reported` entry and sends `asset.reported`. Returns the review: a new one with the reason
    # `reported` (HTTP 201, sending `asset.review-requested`), or the one already waiting for the
    # asset (HTTP 200); `last_response.status` tells them apart. An asset with no decision yet
    # (still uploading or processing, or failed) takes the report too, with nothing queued: its review
    # joins the queue, setting `pendingReview` and sending `asset.review-requested`, once a decision
    # lands. Retried only with
    # `request_options: {idempotency_key:}`, which makes a repeat safe.
    # @param asset_id [String]
    # @option options [String] :note what the reporter said, 1 to 1499 characters
    # @option options [String] :reporter_id your identifier for who reported it, 1 to 256 characters
    # @return [AssetReviewRequest] `id`, `asset_id`, `reason`, `status`, `note` and `created_at`
    # @raise [ConflictError] `asset/not-reviewable`, whose `details['reason']` is `child-asset` or
    #   `content-unavailable`
    # @raise [APIError] `asset/held` while the asset is under a safety hold
    def request_review(asset_id, **options)
      call(with_ids(options, asset_id: asset_id), __method__) do |api, request|
        build(AssetReviewRequest, request('POST', "#{asset_path(api)}/review-requests", body: without(api, 'assetId'),
                                                                                        request_options: request))
      end
    end

    # Removes the stored content and returns the asset with `content.status` `removed` (reason
    # `requested`); the record and classification results are kept.
    # @param asset_id [String]
    # @return [Asset]
    def remove_content(asset_id, **options)
      call(with_ids(options, asset_id: asset_id), __method__) do |api, request|
        build(Asset, request('DELETE', "#{asset_path(api)}/content", request_options: request))
      end
    end

    # Deletes the asset with its child assets. It goes into the project's trash for
    # `trashRetentionDays` (30 by default), where it is no longer delivered or listed but can be
    # restored with {#restore}, and is then deleted for good. An asset in the trash acts as deleted:
    # deleting it again raises `asset/not-found`. `permanent: true` deletes the asset for good at
    # once, from the trash or not, and needs the `assets:trash` permission too; in a project whose
    # `trashRetentionDays` is 0, every deletion is for good. An asset extracted from another (one
    # with a `parentId`) raises `asset/child-not-deletable`: delete its parent instead. The result's
    # `asset` is the asset in the trash, with `trashed_at` set, or `nil` once it is deleted for good.
    # @param asset_id [String]
    # @option options [Boolean] :permanent `true` deletes the asset for good at once, skipping the trash
    # @return [DeleteAssetResult]
    def delete(asset_id, **options)
      call(with_ids(options, asset_id: asset_id), __method__) do |api, request|
        query = without(api, 'assetId')
        build(DeleteAssetResult, request('DELETE', asset_path(api), query: query, request_options: request))
      end
    end

    # Restores an asset from the project's trash, with its child assets: it is delivered and listed
    # again.
    # @param asset_id [String]
    # @return [Asset]
    # @raise [ConflictError] `asset/not-trashed` for an asset that isn't in the trash.
    def restore(asset_id, **options)
      call(with_ids(options, asset_id: asset_id), __method__) do |api, request|
        build(Asset, request('POST', "#{asset_path(api)}/restore", request_options: request))
      end
    end

    # Makes an earlier version of an asset current again: it takes back the `external_id`, and the
    # versions uploaded after it leave the chain as standalone assets. The current version is
    # returned as it is.
    # @param asset_id [String]
    # @return [Asset]
    # @raise [ConflictError] `asset/version-not-restorable` (its `details['reason']` says why) for an
    #   asset that was never a version, is in the trash, had its content removed or isn't approved
    #   for everyone.
    def rollback(asset_id, **options)
      call(with_ids(options, asset_id: asset_id), __method__) do |api, request|
        build(Asset, request('POST', "#{asset_path(api)}/rollback", request_options: request))
      end
    end

    # Runs one operation on up to 500 assets in one request. Every asset must exist in the project,
    # and only `delete-permanently` and `restore` take assets in the trash, which the other
    # operations treat as not found (`asset/not-found`). The key needs `assets:delete` for each
    # asset's folder to delete or remove content, `assets:trash` to restore, both to delete for good,
    # or `assets:update` to tag, move, describe or edit metadata. `delete`, `delete-permanently` and
    # `restore` can't name an asset extracted from another (`asset/child-not-deletable`), or nothing
    # is queued. Returns once the operation is queued; the work runs in the background and records
    # `asset.trashed`, `asset.deleted`, `asset.restored` or `asset.content-removed` for each asset it
    # deletes, restores or empties, with a `batch-id` fact naming `batchId`. `auto-tag` has each asset
    # ask for automatic tagging and describes it with `auto_tags` and `alt_text`; one already
    # described is left as it is. Assets under a safety hold are skipped. Not retried: it carries no
    # `Idempotency-Key`.
    # @option options [Array<String>] :asset_ids 1 to 500 asset IDs
    # @option options [String] :operation `delete` (into the trash, or for good when the project
    #   keeps no trash), `delete-permanently` (for good, from the trash or not), `restore`,
    #   `remove-content`, `add-tags` or `remove-tags` (with `tags`), `move` (with `folder_id`),
    #   `set-visibility` (with `visibility`), `update-metadata` (with `metadata`) or `auto-tag`
    # @option options [Array<String>] :tags `add-tags` and `remove-tags` only: 1 to 50 tags
    # @option options [String, nil] :folder_id `move` only: the folder, or `nil` for the root
    # @option options [String] :visibility `set-visibility` only: `'public'` or `'private'`
    # @option options [Hash{String => Object}] :metadata `update-metadata` only: custom metadata
    #   entries to set by field ID; a `nil` value removes that key
    # @return [AssetBatch] `batch_id`, `status` (`queued`) and `asset_count`
    def batch(**options)
      call(options, __method__) do |api, request|
        ids = api['assetIds']
        # The API checks the batch's size, the IDs, the operation and its arguments.
        raise Internal.invalid('asset_ids must be an Array of Strings') unless ids.is_a?(Array) && ids.all?(String)

        body = { 'assetIds' => ids }.merge(api.slice('operation', 'tags', 'folderId', 'visibility', 'metadata'))
        build(AssetBatch, request('POST', project('assets/batch'), body: body, request_options: request))
      end
    end

    # Moves an asset into a folder, by its ID or its path, or to the project root with `folder_id: nil`.
    # @param asset_id [String]
    # @option options [String, nil] :folder_id
    # @option options [Hash] :folder `{path: 'users/123', create_if_missing: true}`, the folder by its path,
    #   as for {#create}, instead of `folder_id`
    # @return [Asset]
    def move(asset_id, **options)
      call(with_ids(options, asset_id: asset_id), __method__) do |api, request|
        # Without either, the API refuses the empty body with `validation/invalid-request`.
        body = api.slice(api['folder'] ? 'folder' : 'folderId')
        build(Asset, request('POST', "#{asset_path(api)}/move", body: body, request_options: request))
      end
    end

    # Uploads content and returns without waiting for its decision (`wait=false`), with
    # `classification.status` `queued`.
    # Watch for `asset.allowed`, `asset.limited`, `asset.age-restricted`, `asset.blocked` and
    # `asset.purged` events or retrieve the asset later.
    #
    # Give exactly one of `content:` (a whole file), `part:` (the first part of a multipart upload) or
    # `url:` (a web page or file to fetch). Content is `{type:, plain_text:}`, `{type:, base64:}` or
    # `{type:, data:}` where `data` is a binary String or an IO. An IO streams without being read into
    # memory; pass `size_in_bytes:` when its length is unknown (a pipe or socket).
    #
    # Text is sent as a JSON body. Other content is sent as `multipart/form-data`: the asset's fields
    # (name, metadata, author ID, context and so on) in its `options` part, then the
    # file. The URL carries only transport values (`wait`, the content type and sizes), never the
    # asset's fields.
    #
    # The request carries an `Idempotency-Key` (generated unless you pass
    # `request_options: {idempotency_key:}`), so a retried upload never creates a second asset.
    #
    # `content:` larger than the client's `part_size_bytes` (8 MiB by default) whose size is known and
    # that can be read again (a binary String, base64, or a File, StringIO or other seekable IO) is
    # sent as a multipart upload in parts of that size. Each part carries the key
    # `<idempotency_key>:part-<n>` and is retried on its own; calling again with the same
    # `idempotency_key` (at most 240 characters) resumes an interrupted upload. When the upload with
    # that key was interrupted on this client, the call first asks which parts the API has and sends
    # only the rest; otherwise it starts with part 1, which the API replays if it already has it.
    # Pipes, sockets and text are sent in one request. The parts after the first go several at once,
    # each with its checksum.
    # @option options [String] :name
    # @option options [Hash] :content
    # @option options [Hash] :part `{type:, data:, is_final:}` for the first multipart part
    #   With `sha256:` in `content:` or `part:`, the SHA-256 checksum of its bytes in hexadecimal, the
    #   API refuses bytes that don't have it (`upload/checksum-mismatch`)
    # @option options [Integer] :total_size_in_bytes the whole file's size, for multipart uploads
    # @option options [String] :total_sha256 the whole file's checksum, for multipart uploads, checked
    #   once every part has arrived
    # @option options [Boolean] :parallel_parts `true` to send the parts after the first in any order and
    #   several at once. Needs `total_size_in_bytes:`, and every part but the last the size of the first
    # @option options [String] :url
    # @option options [Array<String>] :tags tags for the asset, such as `['catalogue', 'backpacks']`
    # @option options [String] :author_id your identifier for who wrote the content; CalmLens only
    #   compares it with the author IDs in `context`, to tell which posts share a speaker.
    # @option options [Hash] :context `{items: [{asset_id:}]}`, the earlier posts in the conversation,
    #   oldest first, as references to their assets in this project. CalmLens reads each post's text
    #   and author from its asset and uses the most recent ones it needs.
    # @option options [Hash] :folder `{path: 'users/123', create_if_missing: true}`, the folder to put the
    #   asset in, by its path from the project's root, instead of `folder_id`. With `create_if_missing`,
    #   the folders that don't exist yet are created, which needs `folders:create`; without it, a
    #   missing folder is refused with `folder/not-found`.
    # @option options [Boolean] :return_existing when an asset already has this `external_id`, return that
    #   asset instead of being refused with `asset/duplicate-external-id`. Nothing is uploaded, moderated or
    #   charged for, and the asset isn't changed. Uploads sent at the same moment return the same asset.
    #   Needs `external_id`, and `assets:read` in the asset's folder.
    # @option options [String] :uploader_id an uploader whose rules apply to the upload
    # @option options [String] :policy_id one of your organisation's moderation policies to moderate the
    #   upload with, instead of the uploader's and the project's; an unknown one is refused with
    #   `policy/not-found`

    #   include it; an upload through an uploader takes the uploader's project
    # @option options [String] :parent_id an open bundle to add the upload to as one of its sub-assets. A
    #   sub-asset takes the bundle's folder and visibility, has no `external_id` of its own, and is decided
    #   with the bundle once the bundle is completed ({#complete_bundle}).
    # @option options [String] :type `'bundle'` creates an open bundle with no content of its own,
    #   instead of uploading content: upload its sub-assets with `parent_id:` set to its ID, then complete
    #   it with {#complete_bundle} (or do all three with {#create_bundle}). It is sent as JSON with the
    #   bundle's fields, and a bundle not completed within an hour expires.
    # @return [Asset]
    def create(**options)
      call(options, __method__) { |api, request| submit(api, request, false) }
    end

    # Uploads content and waits for the moderation decision where the content type supports it.
    # Documents, websites, audio, video, plain text over 4 MiB and files over 20 MiB sent in parts
    # always finish in the background: they return with `classification.status` `queued` or
    # `processing` and no `classification.moderation.decision` yet. Takes the options of {#create}.
    # @return [Asset] show it to everyone only when `classification.moderation.decision` is
    #   `allowed` or `limited` (reduce the reach of `limited` assets). Serve `age-restricted` assets
    #   only behind your own age check, through signed URLs.
    def classify(**options)
      call(options, __method__) do |api, request|
        submit(api, request, true)
      end
    end

    # Completes an open bundle: it takes no more sub-assets, and CalmLens moderates its sub-assets together and
    # gives the bundle one decision. Returns the bundle, still pending: wait for its decision with
    # {#wait_for_decision} or its decision event.
    # @param asset_id [String] the bundle
    # @return [Asset] the bundle, with `bundle.status` `completed`
    # @raise [ConflictError] `bundle/empty` before any sub-asset is uploaded, `bundle/closed` once the
    #   bundle is completed or expired (`details['status']`), and `bundle/not-a-bundle` for another asset
    def complete_bundle(asset_id, **options)
      call(with_ids(options, asset_id: asset_id), __method__) do |api, request|
        build(Asset, request('POST', "#{asset_path(api)}/complete", request_options: request))
      end
    end

    # Creates a bundle, uploads `sub_assets` in order and completes it, so
    # CalmLens moderates the sub-assets together and gives the bundle one decision. Takes the bundle's own
    # fields as {#create} does (without `parent_id:` or `overwrite:`) and `sub_assets:`. Returns the
    # completed bundle, still pending; its sub-assets are its children ({#list_children}). A failed step
    # raises its error and sends nothing more, leaving the bundle open until it expires an hour after
    # it was created. With `request_options: {idempotency_key:}`, the steps send the keys
    # `<key>:bundle`, `<key>:part-<n>` (from 1) and `<key>:complete`, so the whole call can be
    # retried safely; otherwise each step generates its own.
    # @option options [String] :name the bundle's name
    # @option options [Array<Hash>] :sub_assets 1 to 20 sub-assets, uploaded in order: each has `content:` or
    #   `url:`, with `name:`, `metadata:`, `tags:`, `author_id:`, `context:`, `processing_options:`,

    # @return [Asset] the bundle, with `bundle.status` `completed`
    def create_bundle(**options)
      call(options, __method__) do |api, request|
        sub_assets = api.delete('subAssets')
        raise Internal.invalid('sub_assets must list at least one sub-asset') unless sub_assets.is_a?(Array) && !sub_assets.empty?

        sub_assets = sub_assets.map { |sub_asset| bundle_sub_asset(sub_asset) }
        key = request[:idempotency_key]
        step = ->(suffix) { key ? request.merge(idempotency_key: "#{key}:#{suffix}") : request.except(:idempotency_key) }
        bundle = as_operation('assets.create') { submit(api.merge('type' => 'bundle'), step.call('bundle'), false) }
        sub_assets.each_with_index do |sub_asset, index|
          as_operation('assets.create') { submit(sub_asset.merge('parentId' => bundle.id), step.call("part-#{index + 1}"), false) }
        end
        as_operation('assets.completeBundle') do
          build(Asset, request('POST', "/assets/#{Internal.segment(bundle.id)}/complete", request_options: step.call('complete')))
        end
      end
    end

    # Uploads a later part of a multipart upload started with {#create} or {#classify} and `part:`.
    # Whether the final part waits for the decision was chosen when the upload started; pass `wait:`
    # only to override it.
    # @param asset_id [String]
    # @option options [Hash] :part `{data:, part_number:, is_final:}`; part numbers start at 2. With
    #   `sha256:`, the checksum of its bytes, the API refuses bytes that don't have it.
    # @option options [Boolean] :wait `true` to wait for the decision, `false` to return with the
    #   asset `queued`
    # @return [Asset] `upload.status` stays `uploading`, and `classification.status` `queued`, until
    #   the final part.
    def upload_part(asset_id, **options)
      call(with_ids(options, asset_id: asset_id), __method__) do |api, request|
        Internal.segment(api['assetId'])
        part = api['part']
        raise Internal.invalid('part is required') unless part.is_a?(Hash)

        number = part['partNumber']
        raise Internal.invalid('partNumber must be an Integer', ErrorCodes::UPLOAD_PART_INVALID_NUMBER) unless number.is_a?(Integer)

        check_multipart_options({}, part, true)
        body = UploadBody.from(part, multipart: true)
        send_part(api['assetId'], number, part.fetch('isFinal', false), body, api.fetch('wait', nil), request,
                  checksum: part['sha256'])
      end
    end

    private

    # Waits between decision checks; a mock client's waits take no real time.
    def sleep(seconds) = @session.pause(seconds)

    def asset_path(api) = "/assets/#{Internal.segment(api['assetId'])}"

    # Retrieves an asset; with `waitFor`, the request waits for its response at least its
    # `waitTimeout` plus HELD_RESPONSE_TIMEOUT_MARGIN.
    def get_asset(asset_id, request_options, query = {})
      path = "/assets/#{Internal.segment(asset_id)}"
      return build(Asset, request('GET', path, request_options: request_options)) if query.empty?

      # Only a wait for the decision holds the response.
      if query.key?('waitFor') || query.key?('waitTimeout')
        request_options = Internal.held(request_options, query.fetch('waitTimeout', MAX_DECISION_WAIT), @session.timeout)
      end
      build(Asset, request('GET', path, query: query, request_options: request_options))
    end

    # Uploads with an idempotency key, generated unless the caller gave one. A timeout names the key
    # and the external ID, since the upload may have been created: sending it again with the key
    # replays it, and the external ID finds it.
    def submit(options, request_options, wait)
      key = request_options[:idempotency_key] || SecureRandom.uuid
      send_upload(options, request_options.merge(idempotency_key: key), wait)
    rescue TimeoutError => e
      raise Internal.upload_timeout(e, key, options['externalId'])
    end

    def send_upload(options, request_options, wait)
      # A bundle has no content of its own: its sub-assets are uploaded next, with its ID as parentId.
      if options.key?('type')
        return expect_asset(request('POST', project('assets'), query: { 'wait' => wait }, body: options,
                                                               idempotent: true, request_options: request_options))
      end
      unless %w[content part url].one? { |key| options.key?(key) } && !options.key?('isFinal')
        raise Internal.invalid('Supply exactly one of content, part, or url; isFinal belongs in part',
                               ErrorCodes::UPLOAD_PAYLOAD_INVALID)
      end
      if options.key?('url')
        return expect_asset(request('POST', project('assets'), query: { 'wait' => wait }, body: options,
                                                               idempotent: true, request_options: request_options))
      end

      multipart = options.key?('part')
      content = options.fetch(multipart ? 'part' : 'content')
      raise Internal.invalid('Upload content must be a Hash', ErrorCodes::UPLOAD_PAYLOAD_INVALID) unless content.is_a?(Hash)

      check_multipart_options(options, content, multipart)

      # As the API does, `content` text without a type is `text/plain`.
      content = content.merge('type' => 'text/plain') if !multipart && content.key?('plainText') && content['type'].nil?
      check_mime(content['type'])
      body = UploadBody.from(content, multipart: multipart)
      return upload_in_parts(options, request_options, wait, body) if !multipart && splits?(content, body)

      part_query = first_part_query(options, content) if multipart
      if content.key?('plainText')
        return expect_asset(request('POST', project('assets'), query: { 'wait' => wait },
                                                               body: text_body(options, content, multipart),
                                                               idempotent: true, request_options: request_options))
      end

      query = { 'wait' => wait, 'contentType' => content['type'], 'sizeInBytes' => body.size, 'sha256' => content['sha256'] }
      send_form(query.compact.merge(part_query || {}), upload_fields(options), content['type'], body, multipart, request_options)
    end

    # Checksums and `parallel_parts` are for bytes, and all but the content's own checksum for `part`.
    def check_multipart_options(options, content, multipart)
      whole = options.slice('totalSha256', 'parallelParts').compact
      raise Internal.invalid('total_sha256 and parallel_parts are only used with part') unless multipart || whole.empty?
      return unless content.key?('plainText') && (content['sha256'] || !whole.empty?)

      raise Internal.invalid('Checksums and parallel_parts need the text as bytes: pass data instead of plain_text')
    end

    # One of {#create_bundle}'s sub-assets as upload options, without unset values the API can't take as
    # null. A key a sub-asset can't have is refused, as {#create} refuses an unknown option.
    def bundle_sub_asset(sub_asset)
      raise Internal.invalid('Each sub-asset must be a Hash') unless sub_asset.is_a?(Hash)

      unknown = sub_asset.keys - BUNDLE_SUB_ASSET_OPTION_KEYS
      raise Internal.invalid("Unknown sub-asset option#{'s' if unknown.size > 1}: #{unknown.join(', ')}") unless unknown.empty?

      nullable = Internal::NULLABLE_OPTION_KEYS.fetch('assets.create', [])
      sub_asset.reject { |key, value| value.nil? && !nullable.include?(key) }
    end

    # The asset fields an upload sends, without unset values.
    def upload_fields(options) = options.slice(*UPLOAD_OPTION_KEYS).compact

    # The JSON body of a text upload: its fields and `content`, or a first `part` with the sizes.
    def text_body(options, content, multipart)
      text = content.except('sizeInBytes')
      return upload_fields(options).merge('content' => text) unless multipart

      sizes = { 'sizeInBytes' => options['sizeInBytes'] || content['sizeInBytes'],
                'totalSizeInBytes' => options['totalSizeInBytes'] }.compact
      upload_fields(options).merge('part' => text, **sizes)
    end

    # Sends file content, or a first part, as an upload form: the fields in its `options` part and
    # the bytes in its `file` part. The query holds only transport values.
    def send_form(query, fields, type, body, multipart, request_options, headers: {})
      form, form_type = body.to_form(JSON.generate(fields), type)
      expect_asset(request('POST', project('assets'),
                           query: query, raw: form, idempotent: true, request_options: request_options, upload: true,
                           headers: { 'Content-Type' => form_type, 'X-CalmLens-Upload' => multipart ? 'part' : 'content',
                                      **headers }))
    end

    # Asks which parts the upload an earlier call started under the first part's key (in
    # `request_options`) holds: the first part's form and query with an empty file. Returns that
    # asset, or nil (204) when no upload has the key.
    def existing_upload(query, fields, type, request_options)
      form, form_type = UploadBody.new(''.b).to_form(JSON.generate(fields), type)
      found = request('POST', project('assets'),
                      query: query, raw: form, idempotent: true, request_options: request_options, upload: true,
                      headers: { 'Content-Type' => form_type, 'X-CalmLens-Upload' => 'part', 'Idempotency-Replay-Only' => 'true' })
      found.nil? ? nil : expect_asset(found)
    end

    # Whether content goes in parts: not text, of known size, readable again and larger than a part.
    def splits?(content, body)
      !content.key?('plainText') && !body.size.nil? && body.replayable? && body.size > @session.part_size_bytes
    end

    # Uploads `body` as a multipart upload of `part_size_bytes` parts and returns the final part's
    # asset. Part `n` after the first carries the key `<key>:part-<n>`. When an earlier call on this
    # client with the caller's key did not finish, the call first asks which parts it stored, with
    # the first part's options and an empty file (`Idempotency-Replay-Only`), and sends only the
    # missing parts. Any other call sends part 1 at once: the API replays a part it already has.
    def upload_in_parts(options, request_options, wait, body)
      key = request_options[:idempotency_key]
      if key.length > MAX_SPLIT_IDEMPOTENCY_KEY_LENGTH
        raise Internal.invalid("idempotency_key can have at most #{MAX_SPLIT_IDEMPOTENCY_KEY_LENGTH} characters " \
                               'for content uploaded in parts')
      end
      total = body.size
      part_size = @session.part_size_bytes
      count = (total + part_size - 1) / part_size
      piece = ->(number) { body.slice((number - 1) * part_size, [part_size, total - ((number - 1) * part_size)].min) }
      type = options.dig('content', 'type')
      query = { 'wait' => wait, 'contentType' => type, 'sizeInBytes' => [part_size, total].min, 'partNumber' => 1,
                'isFinal' => false, 'totalSizeInBytes' => total, 'totalSha256' => options.dig('content', 'sha256'),
                'sha256' => Digest::SHA256.hexdigest(piece.call(1).read_all), 'parallelParts' => true }.compact
      @session.interrupted_uploads.track(key) do |interrupted|
        existing = existing_upload(query, upload_fields(options), type, request_options) if interrupted
        next existing if existing&.upload&.status == 'completed'

        asset = existing || send_form(query, upload_fields(options), type, piece.call(1), true, request_options)
        # An API that takes parts in any order says when the upload expires; another takes them in turn.
        if asset.upload.expires_at && asset.upload.status != 'completed'
          next send_parts_together(asset.id, count, piece, key, request_options, resumed: !existing.nil?)
        end

        send_remaining_parts(asset, count, piece, key, request_options)
      end
    end

    # Sends the parts after the last one the API has, to `count`. A part the API already has (its
    # response was lost) is skipped, and a final part that finds the upload completed reads the asset
    # back.
    def send_remaining_parts(asset, count, piece, key, request_options)
      id = asset.id
      received = asset.upload&.parts_received
      # Part 1 is stored by now: carry on after the last part the API has.
      number = received.is_a?(Integer) && received >= 2 && received < count ? received + 1 : 2
      while number <= count
        final = number == count
        begin
          part_options = request_options.merge(idempotency_key: "#{key}:part-#{number}")
          asset = as_operation('assets.uploadPart') { send_part(id, number, final, piece.call(number), nil, part_options) }
        rescue Error => e
          expected = e.details.is_a?(Hash) ? e.details['expectedPartNumber'] : nil
          if e.code == ErrorCodes::UPLOAD_PART_INVALID_NUMBER && expected.is_a?(Integer) && expected > number && expected <= count
            number = expected
            next
          end
          if final && e.code == ErrorCodes::UPLOAD_NOT_OPEN
            return as_operation('assets.retrieve') { get_asset(id, request_options.except(:idempotency_key)) }
          end

          raise
        end
        number += 1
      end
      asset
    end

    def send_part(asset_id, number, final, body, wait, request_options, checksum: nil)
      query = { 'partNumber' => number, 'isFinal' => final, 'sizeInBytes' => body.size }
      query['sha256'] = checksum if checksum
      query['wait'] = wait unless wait.nil?
      headers = { 'Content-Type' => 'application/octet-stream', 'X-CalmLens-Upload' => 'part' }
      expect_asset(request('POST', "/assets/#{Internal.segment(asset_id)}/parts", query: query, raw: body, idempotent: true,
                                                                                  request_options: request_options, upload: true,
                                                                                  headers: headers))
    end

    # The transport values of a first multipart part: its number (1 unless one is given, for the
    # API to judge), whether it is the last and the declared total.
    def first_part_query(options, content)
      total = options['totalSizeInBytes']
      unless total.nil? || total.is_a?(Integer)
        raise Internal.invalid('totalSizeInBytes must be an Integer', ErrorCodes::UPLOAD_PAYLOAD_INVALID)
      end

      number = content.fetch('partNumber', 1)
      raise Internal.invalid('partNumber must be an Integer', ErrorCodes::UPLOAD_PAYLOAD_INVALID) unless number.is_a?(Integer)

      { 'partNumber' => number, 'isFinal' => content.fetch('isFinal', false), 'totalSizeInBytes' => total,
        'totalSha256' => options['totalSha256'], 'parallelParts' => options['parallelParts'] || nil }.compact
    end

    # Like the API's asset responses: an ID, string statuses for the upload and classification, and a
    # moderation decision, null until moderation decides.
    def expect_asset(data)
      valid = data.is_a?(Hash) && data['id'].is_a?(String) && !data['id'].empty? &&
              data['upload'].is_a?(Hash) && data['upload']['status'].is_a?(String) &&
              data['classification'].is_a?(Hash) && data['classification']['status'].is_a?(String) &&
              data.dig('classification', 'moderation').is_a?(Hash) &&
              data.dig('classification', 'moderation').key?('decision') &&
              [String, NilClass].include?(data.dig('classification', 'moderation', 'decision').class)
      return build(Asset, data) if valid

      raise InvalidResponseError.new(SdkErrorCodes::INVALID_RESPONSE, 'Expected an asset response', status: 200)
    end

    # An upload needs a type for its form part; which types are accepted is the API's to say.
    def check_mime(type)
      unless type.is_a?(String) && !type.strip.empty?
        raise InvalidArgumentError.new(ErrorCodes::UPLOAD_UNSUPPORTED_TYPE,
                                       'The upload has no type: pass a MIME type such as image/png, application/pdf or text/plain')
      end
      raise Internal.invalid('Content type cannot contain line breaks') unless type.match?(Internal::HEADER_VALUE)
    end
  end
end
