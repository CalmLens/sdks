# frozen_string_literal: true

require 'date'
require 'digest'
require 'json'
require 'openssl'
require 'securerandom'
require 'uri'
require_relative 'placeholder'
require_relative 'mock_decision'
require_relative 'jurisdictions'
require_relative 'rsql'
require_relative 'url_asset_types'
require_relative 'text_links'
require_relative 'mock_validation'
require_relative 'upload_limits'
require_relative 'viewer_claims'

module CalmLens
  module Testing
    # Raised inside the fake API to answer with a CalmLens error response.
    # @api private
    class Failure < StandardError
      attr_reader :code, :details, :status

      def initialize(code, message = nil, details: nil, status: nil)
        super(message || code)
        @code = code
        @details = details
        @status = status
      end
    end

    # In-memory records behind {MockServerClient}. Change them to arrange a test, such as setting an
    # asset's `classification.moderation.decision`.
    #
    # @!attribute assets [Hash{String => Hash}] assets by ID, with API field names.
    # @!attribute folders [Hash{String => Hash}] folders by ID.
    # @!attribute content [Hash{String => Hash}] stored bytes by asset ID: `{'type', 'parts' => {n => bytes}}`.
    # @!attribute events [Array<Hash>] the events feed, oldest first.
    # @!attribute lenses [Hash{String => Hash}] lenses by identifier.
    # @!attribute authors [Hash{String => Hash}] authors by author ID, with their `createdAt` (the
    #   API's `firstSeenAt`) and the ID as `id`; strikes are counted when an author is read.
    # @!attribute hash_lists [Hash{String => Hash}] hash lists by ID.
    # @!attribute hash_list_entries [Hash{String => Hash}] hash list entries by ID.
    # @!attribute domains [Hash{String => Hash}] custom domains by ID.
    # @!attribute shared_pages [Hash{String => Hash}] shared pages by ID, without their `status` and `url`.
    # @!attribute threads [Hash{String => Hash}] discussion threads by ID, without their counts.
    # @!attribute posts [Hash{String => Hash}] discussion posts by ID, with their `authorId` and the
    #   source `importId` of an imported one.
    State = Struct.new(:assets, :folders, :content, :events, :lenses, :uploads, :idempotency, :authors, :hash_lists,
                       :hash_list_entries, :domains, :shared_pages, :threads, :posts, keyword_init: true)

    # A stateful stand-in for the CalmLens API and CDN. It stores assets and folders, applies
    # filters and sorting, serves stored bytes, and answers errors with the API's codes, statuses,
    # details and body shape, checking requests in the API's order. It moderates through the
    # `moderate` callback rather than classifying content, and does not run transforms or index for
    # semantic search.
    # @api private
    class FakeAPI
      JSON_QUERY = %w[wait isFinal parallelParts sizeInBytes totalSizeInBytes partNumber pageSize since waitTimeout].freeze
      # Keyword search fields, in the order matches are reported, and where each value sits in the
      # asset; `content.extractedText` follows them, from the asset's retained text.
      SEARCH_FIELDS = { 'name' => %w[name], 'id' => %w[id], 'externalId' => %w[externalId],
                        'tags' => %w[tags], 'autoTags' => %w[autoTags], 'altText' => %w[altText], 'type' => %w[type],
                        'content.format' => %w[content format], 'content.extension' => %w[content extension],
                        'classification.moderation.decision' => %w[classification moderation decision] }.freeze
      MAX_SEARCH_TOKENS = 8
      # The fields a token matches only at the start of a word, like the API's (AssetSearch.ts).
      SEARCH_WORD_FIELDS = %w[name tags autoTags altText].freeze
      # The characters after which a word starts, besides the value's start.
      SEARCH_WORD_BREAKS = ' -_./"'
      # The project settings' author rules and signals by default (Author.ts, DEFAULT_AUTHOR_RULES and
      # DEFAULT_AUTHOR_SIGNAL_RULES).
      DEFAULT_AUTHOR_RULES = { 'enabled' => false, 'strikes' => 3, 'windowDays' => 30, 'status' => 'watched',
                               'durationDays' => 7 }.freeze
      DEFAULT_AUTHOR_SIGNALS = {
        'velocity' => { 'enabled' => false, 'uploads' => 30, 'windowMinutes' => 10, 'effect' => 'watch',
                        'durationDays' => 1 }.freeze,
        'repetition' => { 'enabled' => true, 'copies' => 5, 'windowHours' => 24, 'acrossAuthors' => false,
                          'effect' => 'watch', 'durationDays' => 7 }.freeze
      }.freeze
      # Like the API, a reply's context uses the latest earlier posts within these limits, reading at
      # most CONTEXT_MAX_ITEM_CHARACTERS (Unicode code points) of each.
      CONTEXT_USED_ITEMS = 10
      CONTEXT_MAX_DESCRIPTION = 1_000
      CONTEXT_USED_CHARACTERS = 8_000
      CONTEXT_MAX_ITEM_CHARACTERS = 2_000
      MAX_SEARCH_PAGE_SIZE = 20
      MAX_SEARCH_QUERY_LENGTH = 200
      MAX_METADATA_BYTES = 16_384
      # Every API cursor list returns this many items unless `pageSize` says otherwise.
      DEFAULT_PAGE_SIZE = 50
      MAX_PAGE_SIZE = 100
      REVIEW_DECISIONS = %w[allowed limited age-restricted blocked purged].freeze
      DECISION_REASONS = %w[fake off-topic duplicate misleading legal other].freeze
      MODERATION_STATUSES = (%w[pending] + REVIEW_DECISIONS).freeze
      # The statuses an author can have (Author.ts, AUTHOR_STATUSES).
      AUTHOR_STATUSES = %w[active watched suspended banned].freeze
      # The fields an author update takes (AUTHOR_UPDATE_BODY_SCHEMA, a strict schema).
      AUTHOR_UPDATE_KEYS = %w[status statusUntil reason revision].freeze
      # The longest reason an author update takes (AUTHOR_STATUS_REASON_MAX_LENGTH).
      AUTHOR_REASON_MAX_LENGTH = 500
      SITE_ORIGINS_MAX = 20
      # An origin a project's pages load from (SITE_ORIGIN_SCHEMA): scheme, host and optional port, any
      # port of localhost or 127.0.0.1 (`:*`), or a native app's capacitor, ionic or tauri origin.
      SITE_ORIGIN_PATTERN = %r{\A(?:https?://(?:[a-z0-9.-]+(?::\d{1,5})?|(?:localhost|127\.0\.0\.1):\*)
                              |(?:capacitor|ionic|tauri)://[a-z0-9.-]+)\z}x
      # The most custom domains a project has (CUSTOM_DOMAINS_MAX_PER_PROJECT), the fields a domain's
      # create and update bodies take, and its hostname: a subdomain ending in an alphabetic top-level
      # domain, of up to 253 characters (CustomDomain.ts).
      CUSTOM_DOMAINS_MAX_PER_PROJECT = 10
      DOMAIN_CREATE_KEYS = %w[hostname cloudinaryPaths sharedPages].freeze
      DOMAIN_UPDATE_KEYS = %w[cloudinaryPaths sharedPages].freeze
      DOMAIN_HOSTNAME_PATTERN = /\A(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.){2,}[a-z]{2,63}\z/
      DOMAIN_HOSTNAME_MAX_LENGTH = 253
      # A shared page's limits (SharedPage.ts), and the fields its bodies and their sections take.
      SHARED_PAGES_MAX_PER_PROJECT = 1000
      SHARED_PAGE_MAX_SECTIONS = 12
      SHARED_PAGE_SECTION_MAX_ASSETS = 100
      SHARED_PAGE_MAX_ALLOWED_EMAILS = 500
      SHARED_PAGE_DEFAULT_LIFETIME_MS = 7 * 24 * 60 * 60_000
      SHARED_PAGE_MAX_DOWNLOAD_LIMIT = 1_000_000
      SHARED_PAGE_KEYS = %w[sections collect title message slug coverAssetId allowDownload maxDownloads notifyCreator
                            excludeAiSafetyFlagged allowedEmails allowAccessRequests password expiresAt].freeze
      SHARED_PAGE_SECTION_KEYS = %w[title folderId includeSubfolders assetIds].freeze
      # What takes null, and what only an update does, to clear it.
      SHARED_PAGE_NULLABLE_KEYS = %w[collect maxDownloads allowedEmails expiresAt].freeze
      SHARED_PAGE_CLEARABLE_KEYS = %w[title message slug coverAssetId password].freeze
      # A page's readable address: words joined by hyphens, never one that could be a page's random
      # address or a path its host uses for something else.
      SHARED_PAGE_SLUG_PATTERN = /\A(?![0-9a-z]{22}\z)[a-z0-9]+(?:-[a-z0-9]+)*\z/
      SHARED_PAGE_RESERVED_SLUGS = %w[share-assets favicon robots sitemap well-known].freeze
      # Who may open a page: an address, or `@example.com` for everyone at a domain.
      SHARED_PAGE_ALLOWED_EMAIL_PATTERN =
        /\A[^\s@,;<>"]*@(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}\z/
      # What every domain's CNAME record points to (customDomainCnameTarget).
      DOMAIN_CNAME_TARGET = 'domains.calmlens.com'
      # The longest project origin, page URL, thread title, thread key, import source ID, author
      # name and post body the API takes (ProjectPlatformSettings.ts, Discussions.ts).
      SITE_ORIGIN_MAX_LENGTH = 253
      HTTP_URL_MAX_LENGTH = 2048
      THREAD_TITLE_MAX_LENGTH = 300
      THREAD_KEY_MAX_LENGTH = 256
      AUTHOR_ID_MAX_LENGTH = 256
      PRIVATE_THREAD_MAX_MEMBERS = 100
      THREAD_VISIBILITIES = %w[public private].freeze
      IMPORT_ID_MAX_LENGTH = 256
      AUTHOR_NAME_MAX_LENGTH = 64
      POST_BODY_MAX_LENGTH = 5_000
      # Pictures and videos one post may carry (POST_ATTACHMENTS_MAX).
      POST_ATTACHMENTS_MAX = 4
      # The most lines one discussion import takes (DISCUSSION_IMPORT_MAX_LINES).
      DISCUSSION_IMPORT_MAX_LINES = 1_000
      # The earliest time an imported post may have, 1990 (DISCUSSION_IMPORT_EARLIEST_CREATED_AT), and
      # how far ahead of the clock it may be (DISCUSSION_IMPORT_CLOCK_SKEW_MS).
      DISCUSSION_IMPORT_EARLIEST_CREATED_AT = 631_152_000_000
      DISCUSSION_IMPORT_CLOCK_SKEW_MS = 24 * 60 * 60 * 1000
      POST_STATUSES = %w[published limited pending removed deleted].freeze
      DISCUSSION_PREMODERATIONS = %w[off new-authors all].freeze
      # How a project checks visitors are people (HumanCheck.ts); `invisible` when a new project leaves it out.
      HUMAN_CHECK_MODES = %w[off invisible always].freeze
      STREAM_MAX_RESOLUTIONS = %w[1080p 1440p 2160p].freeze
      USAGE_PERIODS = %w[month year].freeze
      DISCUSSION_SORTS = %w[newest oldest top].freeze
      DISCUSSION_SETTING_BOOLEANS = %w[enabled reactions replyEmails avatarUploads attachments branding].freeze
      # A theme palette's colours, one palette per colour scheme (SITE_THEME_PALETTE_SCHEMA).
      SITE_THEME_COLORS = %w[primary surface].freeze
      SITE_THEME_SCHEMES = %w[light dark].freeze
      # A new project's discussions settings (DEFAULT_DISCUSSION_SETTINGS).
      DEFAULT_DISCUSSION_SETTINGS = {
        'enabled' => true, 'signIn' => { 'sso' => true, 'email' => true }.freeze, 'premoderation' => 'off',
        'newAuthorPosts' => 3, 'sort' => 'newest', 'reactions' => true, 'replyEmails' => true, 'avatarUploads' => true,
        'attachments' => false, 'closeAfterDays' => nil, 'branding' => true
      }.freeze
      # A new project's theme (DEFAULT_SITE_THEME).
      DEFAULT_SITE_THEME_PALETTE = { 'primary' => nil, 'surface' => nil }.freeze
      DEFAULT_SITE_THEME = {
        'colorScheme' => 'auto', 'light' => DEFAULT_SITE_THEME_PALETTE,
        'dark' => DEFAULT_SITE_THEME_PALETTE, 'radius' => nil, 'fontFamily' => nil
      }.freeze
      ISO_DATE_PATTERN = /\A\d{4}-\d{2}-\d{2}(?:[T ]\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})?)?\z/i
      METADATA_FIELD_TYPES = %w[string number boolean date url select].freeze
      METADATA_FIELD_ICONS = %w[tag hash user folder layers photo link].freeze
      # The actions a policy category takes.
      POLICY_ACTIONS = %w[allow limit age-restrict block purge].freeze
      # How strict each moderation status is, for regional outcomes (Jurisdiction.ts).
      REGIONAL_RANK = { 'allowed' => 0, 'limited' => 1, 'age-restricted' => 2, 'blocked' => 3, 'purged' => 4 }.freeze
      # How far past the longest URL lifetime the CDN accepts a grant's expiry, for clock skew.
      GRANT_CLOCK_SKEW_MS = 60_000
      # The longest a signed URL and a client token may last, in seconds.
      MAX_SIGNED_URL_EXPIRES_IN = 24 * 60 * 60
      MAX_CLIENT_TOKEN_EXPIRES_IN = 60 * 60
      MAX_DECISION_NOTE_LENGTH = 1499
      # The ID of every mock API key ({MockServerClient::API_KEY_ID}).
      API_KEY_ID = 'key_mock0000000000000000'
      # The actor of the events and reviews the mock's API key causes.
      API_KEY_ACTOR = { 'type' => 'api-key', 'id' => API_KEY_ID }.freeze
      # The reviewer name `asset.review-completed` gives for a decision through the API; history
      # entries name no API key.
      API_KEY_REVIEWER_NAME = 'An API key'
      # History actors: moderation's own entries, the mock's API key, and a reviewer through
      # {MockServerClient#decide}.
      AUTOMATED_HISTORY_ACTOR = { 'type' => 'automated', 'id' => nil, 'name' => nil }.freeze
      API_KEY_HISTORY_ACTOR = { 'type' => 'api-key', 'id' => API_KEY_ID, 'name' => nil }.freeze
      REVIEWER_HISTORY_ACTOR = { 'type' => 'user', 'id' => nil, 'name' => nil }.freeze
      # The most entries an asset's history keeps; decisions and content removals are always added.
      MAX_HISTORY_ENTRIES = 500
      MAX_REPORTER_ID_LENGTH = 256
      # The actor of a reviewer's decision through {MockServerClient#decide}.
      REVIEWER_ACTOR = { 'type' => 'user', 'id' => nil }.freeze
      # The actor of the pipeline's processing events.
      AUTOMATED_ACTOR = { 'type' => 'automated', 'id' => nil }.freeze
      # An event type's shape (`resource.action`), as the mock checks `types` without the catalog.
      EVENT_TYPE_PATTERN = /\A[a-z][a-z-]*\.[a-z][a-z-]*\z/
      # The most event types an events request may filter by (each catalog type once).
      MAX_EVENT_TYPES = 31
      # The resources an asset's CDN path names.
      RESOURCES = %w[original rendered preview hls captions embed placeholder info].freeze
      # The resources served at a path segment other than their name.
      RESOURCE_SEGMENTS = { 'captions.vtt' => 'captions' }.freeze
      # The page the mock serves at `/embed`, standing in for the CDN's embed page.
      EMBED_HTML = '<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Embed</title></head>' \
                   '<body></body></html>'

      MIN_PART = 5 * 1024 * 1024
      # Like the API: an upload has at most this many parts.
      MAX_PARTS = 10_000
      # Like the API (MAX_BUNDLE_SUB_ASSETS): a bundle takes at most this many sub-assets.
      MAX_BUNDLE_SUB_ASSETS = 20
      # Like the API (BUNDLE_OPEN_MS): a bundle expires this many milliseconds after it is created
      # unless it is completed. The mock doesn't expire bundles: they stay open until completed.
      BUNDLE_OPEN_MS = 3_600_000
      # How long an unfinished multipart upload takes parts. The mock reports it, but keeps uploads open.
      UPLOAD_EXPIRY_MS = 7 * 24 * 3_600_000
      # The fields an upload joining a bundle may not set, checked in this order.
      BUNDLE_SUB_ASSET_FIELDS_NOT_ALLOWED = %w[externalId overwrite returnExisting folderId folder visibility policyId].freeze
      # Like the API (MAX_FOLDER_PATH_DEPTH): an upload's `folder` path has at most this many names.
      MAX_FOLDER_PATH_DEPTH = 10
      # The ThumbHash the mock gives every processed asset's preview, standing in for one computed
      # from its pixels. The `placeholder` resource serves it as a PNG, like the CDN.
      THUMBHASH = '1QcSHQRnh493V4dIh4eXh1h4kJUI'
      # Removing or withholding content removes its rendered file, adaptive stream, captions and preview, as
      # the API does.
      NO_RENDERING = { 'rendered' => nil, 'hls' => nil, 'captions' => nil, 'preview' => nil }.freeze
      # The size of the waveform the API makes as an audio asset's preview.
      WAVEFORM_SIZE = { 'width' => 1200, 'height' => 300 }.freeze
      # Audio and video formats browsers play as uploaded, so the API serves them as stored (Asset.ts).
      BROWSER_SAFE_MEDIA_FORMATS = %w[video/mp4 audio/mpeg audio/aac audio/mp4 audio/x-m4a audio/ogg].freeze
      # Spreadsheets, which have no rendered file or preview (Asset.ts).
      SPREADSHEET_MIME_TYPES = %w[application/vnd.openxmlformats-officedocument.spreadsheetml.sheet
                                  application/vnd.ms-excel.sheet.macroenabled.12 application/vnd.ms-excel
                                  application/vnd.oasis.opendocument.spreadsheet].freeze
      # The settings of the mock's presets: every category with its default action (`allow` for
      # personal information and profanity, `block` otherwise) and no rules. The mock holds no
      # built-in preset settings, and uploads are never decided by a policy.
      PRESET_SETTINGS = {
        'categorySettings' => MockClassification::CATEGORIES.to_h do |category|
          [category, { 'action' => %w[personal-information profanity].include?(category) ? 'allow' : 'block',
                       'allowances' => [], 'restrictions' => [] }]
        end
      }.freeze
      # The built-in presets the mock knows, by display name.
      PRESET_NAMES = { 'general-community' => 'General', 'children-platform' => 'Kids',
                       'education-support' => 'Learning and support', 'wholesome-community' => 'Teen-safe',
                       'dating-app' => 'Dating' }.freeze
      # Like the API: 1 to 255 printable ASCII characters, once HTTP has trimmed the header value.
      IDEMPOTENCY_KEY = /\A[\x21-\x7e](?:[\x20-\x7e]{0,253}[\x21-\x7e])?\z/
      # Hashes with a lower PDQ quality never match (HashList.ts, HASH_MATCH_MIN_QUALITY).
      HASH_MATCH_MIN_QUALITY = 50
      # Hashes this many bits apart or fewer match (HASH_MATCH_MAX_DISTANCE); a block list blocks
      # only matches this close and flags looser ones (HASH_BLOCK_MAX_DISTANCE).
      HASH_MATCH_MAX_DISTANCE = 31
      HASH_BLOCK_MAX_DISTANCE = 16
      # The most hash matches an asset records (HashList.ts).
      MAX_RECORDED_HASH_MATCHES = 10
      # Content types a URL upload stores nothing for: the URL is a web page, a `website` asset.
      WEBSITE_TYPES = %w[text/html application/xhtml+xml].freeze
      # Content a browser could run as a document, which the CDN serves as a download.
      ACTIVE_TYPES = %w[image/svg+xml application/xhtml+xml text/html application/xml text/xml].freeze
      # The asset types automatic tagging describes.
      AUTO_TAGGED_TYPES = %w[image audio video plaintext-document multimedia-document].freeze

      attr_reader :state
      # Finishes processing queued uploads and retries before answering each request
      # (`complete_processing:`).
      attr_writer :completes_processing
      # The mock API key's `{ 'actions', 'folderId', 'includeSubfolders' }` grants.
      attr_accessor :grants
      # Moves the client's clock on by a number of seconds, for a request the API would hold.
      attr_writer :advance

      # Splits an upload form as the API reads it: exactly an `options` part, then a `file` part, then
      # the closing boundary.
      # @return [Array(String, String), nil] the options part's text and the file's bytes, or nil
      #   when the body isn't such a form.
      def self.upload_form(body, content_type)
        boundary = content_type.to_s.match(%r{\Amultipart/form-data\s*;\s*boundary=(?:"([^"]+)"|([^;\s]+))}i)
        return nil unless boundary

        framed = "\r\n".b + body.to_s.b
        delimiter = "\r\n--#{boundary[1] || boundary[2]}".b
        return nil unless framed.start_with?(delimiter)

        parts = []
        at = 0
        until framed.byteslice(at + delimiter.bytesize, 2) == '--'
          start = at + delimiter.bytesize
          header_end = framed.index("\r\n\r\n".b, start)
          following = header_end && framed.index(delimiter, header_end + 4)
          return nil unless following

          name = framed.byteslice(start, header_end - start)[/content-disposition:\s*form-data\s*;[^\r\n]*?\bname="([^"]*)"/i, 1]
          parts << [name, framed.byteslice(header_end + 4, following - header_end - 4)]
          at = following
        end
        return nil unless parts.map(&:first) == %w[options file]

        [parts[0][1].force_encoding(Encoding::UTF_8), parts[1][1]]
      end

      def initialize(project_id:, base_url:, cdn_base_url:, now:, create_id:, moderate:, api_key:, grants:)
        @project_id = project_id
        @api_key = api_key
        @base_url = base_url
        @cdn_base_url = cdn_base_url
        @now = now
        @create_id = create_id
        @moderate = moderate
        @grants = grants
        @state = State.new(assets: {}, folders: {}, content: {}, events: [], lenses: {}, uploads: {}, idempotency: {},
                           authors: {}, hash_lists: {}, hash_list_entries: {}, domains: {}, shared_pages: {}, threads: {},
                           posts: {})
        # Stored policies (the API's shape without `projectIds` and `preset.latestVersion`, plus their
        # reset `baseline`) and the one the project moderates with.
        @policies = {}
        @project_policy_id = nil
        # The project's configuration: uploaders by key, the settings it has set, its metadata
        # fields in display order and the revision the settings and fields share.
        @uploaders = {}
        # The nonces of the client tokens {#receive_uploader_upload} used.
        @used_client_tokens = Set.new
        @project_settings = {}
        @metadata_fields = []
        @settings_revision = 1
        @request_count = 0
        # Each asset's latest `resource.sequence`, which the API keeps on the asset row and returns as
        # its `sequence`. Kept here as well as on stored assets, which a deleted asset's events outlive.
        @asset_event_sequences = Hash.new(0)
        # The processing options each asset was uploaded with, which the API keeps but doesn't return.
        @processing_options = {}
        # Each served URL's content, by its normalized URL (see {#serve_url}).
        @served_urls = {}
        # Each image's declared perceptual hash and quality, by its bytes (see {#set_perceptual_hash}).
        @perceptual_hashes = {}
        # The review the queue holds for each asset waiting for one, by asset ID.
        @pending_reviews = {}
        # The review of each asset reported before its decision, which joins the queue once it lands,
        # and the assets whose review joined while their decision's events are still to come.
        @early_reports = {}
        @joined_reports = Set.new
      end

      # Makes `url` answer a URL upload's fetch with `bytes` of content type `type`.
      def serve_url(url, bytes, type)
        key = FakeAPI.url_key(url)
        raise Internal.invalid('url must be an absolute URL') unless key
        raise Internal.invalid('type must be a content type, such as image/png') unless type.is_a?(String) && !type.strip.empty?
        raise Internal.invalid('content must be a String of bytes') unless bytes.is_a?(String)

        @served_urls[key] = { bytes: bytes.b, type: type.strip }
      end

      # Makes an image upload of exactly `bytes` hash as `hash` with `quality`, instead of the
      # SHA-256 of its bytes.
      def set_perceptual_hash(bytes, hash, quality)
        raise Internal.invalid('content must be a String of bytes') unless bytes.is_a?(String)
        unless hash.is_a?(String) && hash.strip.match?(/\A\h{64}\z/)
          raise Internal.invalid('hash must be a PDQ hash of 64 hexadecimal characters')
        end
        raise Internal.invalid('quality must be a whole number from 0 to 100') unless quality.is_a?(Integer) && quality.between?(0, 100)

        @perceptual_hashes[bytes.b] = [hash.strip.downcase, quality]
      end

      # A URL as {#serve_url} compares it, parsed and normalized; nil for one that isn't absolute.
      def self.url_key(url)
        uri = URI.parse(url.to_s)
        uri.absolute? && uri.host ? uri.normalize.to_s : nil
      rescue URI::InvalidURIError
        nil
      end

      # Adds an event to the feed, filling the fields the API always sets. Its `actor` is the mock's
      # API key unless the event names another. With an `assetId` it is about that asset; without,
      # about no resource.
      def add_event(event)
        record_event(event, nil)
      end

      def record_event(event, resource)
        time = @now.call
        asset_id = event['assetId']
        record = { 'id' => @create_id.call('evt'), 'projectId' => @project_id, 'actor' => deep_copy(API_KEY_ACTOR),
                   'severity' => 'low', 'description' => nil, 'facts' => [],
                   'createdAt' => time }.merge(event.except('assetId', 'resource'))
        record['title'] ||= record['type']
        # Like the API: each event about an asset takes the asset's next number; others have none.
        stored = asset_id && @state.assets[asset_id]
        record['resource'] = if asset_id
                               { 'kind' => 'asset', 'id' => asset_id, 'externalId' => stored ? stored['externalId'] : nil,
                                 'sequence' => (@asset_event_sequences[asset_id] += 1) }
                             else
                               resource
                             end
        stored['sequence'] = record['resource']['sequence'] if stored
        @state.events << record
        record
      end

      # Adds an event like {#add_event}, for {MockServerClient#enqueue_event}.
      def enqueue_event(event) = add_event(event)

      # Applies a reviewer's decision, adds the matching events and returns the asset, or nil when
      # there is no such asset. A purge removes the content with reason `requested`.
      def decide(asset_id, decision)
        unless REVIEW_DECISIONS.include?(decision)
          raise InvalidArgumentError.new(SdkErrorCodes::INVALID_ARGUMENT,
                                         "Review decisions are #{REVIEW_DECISIONS.join(', ')} (got #{decision.inspect})")
        end
        item = own_asset(asset_id)
        return unless item

        waiting = pending_review_of(item)
        status = item['classification']['moderation']['decision']
        # Like the review queue (HumanReviewApi.ts): agreeing with the asset's decision, or deciding one
        # still undecided, only records the review; a purge or a changed decision applies.
        applied = !waiting || decision == 'purged' || (!status.nil? && decision != status)
        if applied
          record_decision(item, decision, nil, false)
        else
          item['classification']['moderation']['pendingReview'] = nil
          append_history(item, { 'type' => 'decided', 'at' => @now.call, 'actor' => deep_copy(REVIEWER_HISTORY_ACTOR),
                                 'decision' => decision, 'previousDecision' => status, 'applied' => false, 'note' => nil,
                                 'categories' => [], 'reviewId' => waiting['id'], 'appealId' => nil })
        end
        review_completed(item, waiting, decision, applied, [], nil, by_reviewer: true) if waiting
        settle_version(item)
        deep_copy(item)
      end

      # Finishes processing an asset as the pipeline would, with `decision` or else what `moderate`
      # answers for the `complete` trigger, and returns it; nil when there is no such asset.
      def complete_processing(asset_id, decision)
        item = own_asset(asset_id)
        return unless item
        raise Internal.invalid("Asset #{asset_id} isn't processing") unless item['classification']['status'] == 'processing'

        resolved = decision.nil? ? nil : MockDecision.from(decision)
        complete_bundle_children(item) if resolved.nil? && item['type'] == 'bundle'
        moderate_stored(item, 'complete', resolved)
        deep_copy(item)
      end

      # Finishes processing every uploaded asset still processing, as {#complete_processing} would
      # without a decision, for `complete_processing:`.
      def complete_queued
        queued = project_assets.select do |item|
          item['classification']['status'] == 'processing' && item['upload']['status'] == 'completed'
        end
        queued.sort_by { |item| [item['type'] == 'bundle' ? 1 : 0, item['createdAt'], item['id']] }.each do |item|
          next unless item['classification']['status'] == 'processing' && item['upload']['status'] == 'completed'

          moderate_stored(item, 'complete')
        end
      end

      # An upload through an uploader as a browser sends it, like the API's uploader upload route:
      # the uploader, then the token, then the upload, which arrives as a file. A token is used once
      # its upload is stored, and the asset takes the token's external ID and author ID.
      def receive_uploader_upload(uploader_id, data, name, type, token, queue)
        uploader = @uploaders.values.find { |item| item['id'] == uploader_id }
        fail!(ErrorCodes::UPLOADER_NOT_FOUND) unless uploader
        fail!(ErrorCodes::UPLOADER_DISABLED) unless uploader['enabled']
        fail!('client-token/required', status: 401) if uploader['access'] == 'token' && token.nil?
        claims = token.nil? ? nil : client_upload_token_claims(token, uploader_id)
        fields = { 'name' => name, 'uploaderId' => uploader_id, 'contentType' => type }
        upload_claims = claims&.dig('u')
        author_claims = claims&.dig('a')
        fields['externalId'] = upload_claims['x'] if upload_claims&.key?('x')
        fields['authorId'] = author_claims['u'] if author_claims&.key?('u')
        fields['policyId'] = upload_claims['y'] if upload_claims&.key?('y')
        # Like the API, the token's bundle (claim `u.p`) takes the upload as one of its sub-assets, queued.
        if upload_claims&.key?('p')
          fields['parentId'] = upload_claims['p']
          bundle_sub_asset?(fields.slice('parentId', 'externalId', 'policyId'))
          queue = true
        end
        asset = create_whole(apply_uploader(fields, data), data, queue)
        @used_client_tokens << upload_claims['n'] if upload_claims&.dig('n').is_a?(String)
        deep_copy(asset)
      end

      # @return [Response]
      def handle(method, url, headers, body)
        complete_queued if @completes_processing
        @operation = nil
        @raw_query = {}
        if url.start_with?("#{@cdn_base_url}/")
          serve(method, url.delete_prefix(@cdn_base_url), headers)
        else
          api(method, url.delete_prefix(@base_url), headers, body)
        end
      rescue Failure => e
        error(e.code, e.message, details: e.details, status: e.status)
      end

      # An API error response, as the API sends it: `{ code, message, requestId, traceId, details }` with the
      # code's status, `requestId` matching the `x-request-id` header and `details` always an object.
      # `retry_after` is whole seconds for the `Retry-After` header.
      def error(code, message = nil, details: nil, status: nil, retry_after: nil)
        id = request_id
        body = {
          'code' => code, 'message' => message || code, 'requestId' => id,
          'traceId' => "mock-trace-#{code}", 'details' => details || {}
        }
        headers = retry_after.nil? ? {} : { 'retry-after' => retry_after.to_s }
        respond(status || ErrorCodes::STATUSES.fetch(code, 400), body, headers, id: id)
      end

      private

      def respond(status, data, headers = {}, id: request_id)
        Response.new(status: status, body: data.nil? ? '' : JSON.generate(data),
                     headers: { 'content-type' => 'application/json', 'x-request-id' => id }.merge(headers))
      end

      def request_id = "mock-request-#{@request_count += 1}"

      # A client token's claims, checked as the API checks them for an uploader upload: signed
      # with the mock's key for this project and uploader, unexpired and unused.
      def client_upload_token_claims(token, uploader_id)
        match = /\Aclct_([A-Za-z0-9_-]+)\.([0-9a-f]{64})\z/.match(token.to_s)
        fail!('client-token/invalid', status: 401) unless match
        body, signature = match.captures
        expected = OpenSSL::HMAC.hexdigest('SHA256', Digest::SHA256.hexdigest(@api_key), ClientTokens::SIGNING_CONTEXT + body)
        claims = decode_token_claims(body)
        fail!('client-token/invalid', status: 401) unless valid_client_upload_claims?(claims, uploader_id)
        fail!('client-token/expired', status: 401) unless claims['e'] > @now.call
        if claims['e'] > @now.call + (MAX_CLIENT_TOKEN_EXPIRES_IN * 1000) + GRANT_CLOCK_SKEW_MS
          fail!('client-token/invalid',
                "The client token lasts longer than #{MAX_CLIENT_TOKEN_EXPIRES_IN} seconds, " \
                'the longest a client token may last. Sign it with a shorter expiresIn.',
                details: { 'maxExpiresInSeconds' => MAX_CLIENT_TOKEN_EXPIRES_IN }, status: 401)
        end
        fail!('client-token/invalid', status: 401) unless OpenSSL.fixed_length_secure_compare(signature, expected)
        nonce = claims['u']['n']
        unless nonce.nil?
          fail!('client-token/invalid', status: 401) unless nonce.is_a?(String) && !nonce.empty?
          fail!('client-token/used', status: 409) if @used_client_tokens.include?(nonce)
        end
        claims
      end

      def decode_token_claims(body)
        JSON.parse("#{body.tr('-_', '+/')}#{'=' * (-body.size % 4)}".unpack1('m0'))
      rescue ArgumentError, JSON::ParserError
        nil
      end

      def valid_client_upload_claims?(claims, uploader_id)
        claims.is_a?(Hash) && claims['v'] == 1 && claims['p'] == @project_id &&
          claims['k'].is_a?(String) && !claims['k'].empty? &&
          claims['u'].is_a?(Hash) && claims['u']['u'] == uploader_id &&
          (claims['e'].is_a?(Integer) || (claims['e'].is_a?(Float) && claims['e'].finite?))
      end

      def own_asset(asset_id)
        item = @state.assets[asset_id]
        item if item && item['projectId'] == @project_id
      end

      # The project's asset with this ID, or `asset/not-found`. Like the API (uzeAssetWithAccessOrThrow),
      # an asset in the trash acts as deleted unless `include_trashed` asks for it: only the trash's own
      # operations (retrieving with `includeTrashed`, restoring, deleting for good) see it, and they
      # check `assets:trash` with {#require_grant!}. A test's own controls use {#own_asset}, which
      # still reaches an asset in the trash.
      def find_own_asset!(asset_id, include_trashed: false)
        item = own_asset(asset_id)
        fail!(ErrorCodes::ASSET_NOT_FOUND) unless item && (include_trashed || !item['trashedAt'])
        item
      end

      # `auth/permission-denied` unless the mock API key holds `action` in the folder, as the API's
      # permission check refuses it. The mock's default key has no grants and holds every permission,
      # as a full-access key does; give it grants to check what a narrower key may do.
      def require_grant!(action, folder_id)
        return if @grants.empty? || permits?(action, folder_id)

        fail!(ErrorCodes::AUTH_PERMISSION_DENIED, details: { 'permission' => action })
      end

      # `GET /assets/:assetId`'s `includeTrashed`: `true` or `false`, else `validation/invalid-type`.
      def include_trashed?(query)
        raw = query['includeTrashed']
        invalid!('validation/invalid-type', 'includeTrashed', raw) unless [nil, 'true', 'false'].include?(raw)
        raw == 'true'
      end

      # Applies a reviewer's decision like `decideAssetManually` in the API: the status, a `decided`
      # history entry and the `review` that repeats it, then (for `purged`) the content removal, its entry and its event, then
      # `asset.<decision>`. A decision through the API (`by_api_key`) is the API key's and settles a
      # waiting review, sending `asset.review-completed`; the test hook's is a reviewer's (a `user`).
      def record_decision(item, decision, note, by_api_key, categories = [], reason = nil)
        moderation = item['classification']['moderation']
        previous = moderation['decision']
        waiting = pending_review_of(item)
        apply_outcome(item, decision, 'requested')
        now = @now.call
        # Allowing records no categories or reason.
        categories = [] if decision == 'allowed'
        given = reason && decision != 'allowed' ? { 'reason' => reason } : {}
        actor = by_api_key ? API_KEY_ACTOR : REVIEWER_ACTOR
        history_actor = by_api_key ? API_KEY_HISTORY_ACTOR : REVIEWER_HISTORY_ACTOR
        # Like the API: the human review queue's decision settles its review, and so does the app's own
        # decision through the API.
        moderation['pendingReview'] = nil
        @pending_reviews.delete(item['id']) unless by_api_key
        append_history(item, { 'type' => 'decided', 'at' => now, 'actor' => deep_copy(history_actor), 'decision' => decision,
                               'previousDecision' => previous, 'applied' => true, 'note' => note, 'categories' => categories,
                               **given, 'reviewId' => waiting&.fetch('id'), 'appealId' => nil })
        # The applied decision is the reviewer's, and its categories say why it applies.
        moderation.merge!('decidedBy' => 'reviewer', 'flaggedCategories' => categories.dup,
                          'review' => { 'decision' => decision, 'categories' => categories.dup, **given, 'note' => note, 'at' => now,
                                        'actor' => deep_copy(history_actor), 'reviewId' => waiting&.fetch('id'),
                                        'appealId' => nil })
        if decision == 'purged'
          append_history(item, { 'type' => 'content-removed', 'at' => now, 'actor' => deep_copy(history_actor), 'reason' => 'policy' })
          lifecycle_event('asset.content-removed', item, actor: actor)
        end
        facts = [{ 'key' => 'asset-type', 'value' => item['type'] }, asset_name_fact(item)]
        facts << { 'key' => 'reviewer-name', 'value' => API_KEY_REVIEWER_NAME } if by_api_key
        facts.concat(decision_facts(categories, given['reason'], note))
        type, severity, leading = decision_event(item, decision)
        add_event('type' => type, 'severity' => severity, 'title' => type, 'assetId' => item['id'],
                  'actor' => deep_copy(actor), 'facts' => leading + facts)
        review_completed(item, waiting, decision, true, categories, note, reason: given['reason']) if by_api_key && waiting
        settle_version(item)
      end

      def decision_facts(categories, reason, note)
        [({ 'key' => 'reviewer-categories', 'value' => categories } unless categories.empty?),
         ({ 'key' => 'reason', 'value' => reason } if reason), { 'key' => 'note', 'value' => note }].compact
      end

      # Settles a waiting review like the API, with `asset.review-completed`: by the API key, or by a
      # reviewer in the queue, who has no name in the mock.
      def review_completed(item, review, decision, applied, categories, note, by_reviewer: false, reason: nil)
        @pending_reviews.delete(item['id'])
        facts = [asset_name_fact(item), { 'key' => 'asset-type', 'value' => item['type'] },
                 { 'key' => 'review-id', 'value' => review['id'] }, { 'key' => 'decision', 'value' => decision },
                 { 'key' => 'applied-to-asset', 'value' => applied },
                 { 'key' => 'reviewer-name', 'value' => by_reviewer ? nil : API_KEY_REVIEWER_NAME }]
        facts.concat(decision_facts(categories, reason, note))
        add_event('type' => 'asset.review-completed', 'severity' => 'low', 'assetId' => item['id'], 'facts' => facts,
                  'actor' => deep_copy(by_reviewer ? REVIEWER_ACTOR : API_KEY_ACTOR))
      end

      # Adds entries to an asset's history, like the API: at most MAX_HISTORY_ENTRIES, where reports
      # and queue entries stop once it is full and decisions and content removals are always added.
      def append_history(item, *entries)
        history = item['classification']['moderation']['history']
        entries.each do |entry|
          history << entry if %w[decided content-removed].include?(entry['type']) || history.size < MAX_HISTORY_ENTRIES
        end
      end

      # Like the API, the history's first entry is the asset's one automated decision (a retry replaces
      # it), and a decision left waiting for review records the queue entry after it.
      def record_automated(item, report, now)
        moderation = item['classification']['moderation']
        history = moderation['history'].reject { |entry| entry['type'] == 'moderated' }
        entries = [{ 'type' => 'moderated', 'at' => now, 'actor' => deep_copy(AUTOMATED_HISTORY_ACTOR),
                     'decision' => report['automated']['decision'], 'source' => report['automated']['source'],
                     'categories' => report['automated']['flaggedCategories'].dup }]
        pending = report['pendingReview']
        early = @early_reports.delete(item['id'])
        if early && reviewable?(item)
          entries << join_early_report(item, early)
        elsif pending
          review = { 'id' => @create_id.call('rev'), 'assetId' => item['id'], 'reason' => pending['reason'],
                     'status' => 'pending', 'note' => nil, 'createdAt' => pending['requestedAt'] }
          @pending_reviews[item['id']] = review
          entries << { 'type' => 'review-requested', 'at' => pending['requestedAt'], 'actor' => deep_copy(AUTOMATED_HISTORY_ACTOR),
                       'reviewId' => review['id'], 'reason' => pending['reason'],
                       'uncertainCategories' => Array(pending['uncertainCategories']).dup }
        end
        # The queue entry follows the decision it waits on, whenever the review was requested.
        keyed = history.map { |entry| [entry['at'], entry] } + entries.map { |entry| [now, entry] }
        moderation['history'] = keyed.each_with_index.sort_by { |(at, _), index| [at, index] }.map { |(_, entry), _| entry }
      end

      # Queues a report made before the decision under its own review ID, like the API, even when the
      # decision is also sampled or uncertain: `pendingReview` takes the report's reason and time,
      # with no uncertain categories, its `review-requested` entry (the reporter's) is recorded now
      # and its event after the decision's ({#record_processing_events}).
      def join_early_report(item, review)
        @pending_reviews[item['id']] = review
        item['classification']['moderation']['pendingReview'] = { 'requestedAt' => review['createdAt'], 'reason' => 'reported',
                                                                  'uncertainCategories' => [] }
        @joined_reports << item['id']
        { 'type' => 'review-requested', 'at' => @now.call, 'actor' => deep_copy(API_KEY_HISTORY_ACTOR),
          'reviewId' => review['id'], 'reason' => 'reported', 'uncertainCategories' => [] }
      end

      # Records `asset.review-requested` for a report that joined the queue as its decision landed.
      def review_joined(item)
        review = @joined_reports.delete?(item['id']) && @pending_reviews[item['id']]
        review_requested_event(item, review, []) if review
      end

      def review_requested_event(item, review, uncertain)
        facts = [asset_name_fact(item), { 'key' => 'asset-type', 'value' => item['type'] },
                 { 'key' => 'review-id', 'value' => review['id'] },
                 { 'key' => 'automated-status', 'value' => item['classification']['moderation']['decision'] },
                 { 'key' => 'review-reason', 'value' => 'reported' }, { 'key' => 'uncertain-categories', 'value' => uncertain }]
        add_event('type' => 'asset.review-requested', 'severity' => 'low', 'assetId' => item['id'], 'facts' => facts)
      end

      # A deleted asset's reviews, which never join the queue.
      def forget_reports(id)
        @early_reports.delete(id)
        @joined_reports.delete(id)
        @pending_reviews.delete(id)
      end

      # Whether the review queue can take a decided asset: not purged, with its content.
      def reviewable?(item)
        item['classification']['moderation']['decision'] != 'purged' && item['content']['status'] != 'removed'
      end

      # `POST /assets/:id/decisions` as the API validates and applies it, with the API key as its
      # events' actor. An asset still uploading or processing is refused with `asset/processing`.
      def decide_request(item, json)
        decision, note, categories, reason = read_decision(json, REVIEW_DECISIONS)
        processing = item['upload']['status'] == 'uploading' || item['classification']['status'] == 'processing'
        fail!(ErrorCodes::ASSET_PROCESSING) if processing
        status = item['classification']['moderation']['decision']
        fail!(ErrorCodes::ASSET_DECISION_NOT_ALLOWED) if status.nil? && !%w[blocked purged].include?(decision)
        if status == decision
          # Like the API: agreeing with the decision a queued review waits on settles the review,
          # recorded in the history with its note, leaving the decision as it is.
          waiting = pending_review_of(item)
          fail!(ErrorCodes::ASSET_DECISION_UNCHANGED) unless waiting
          recorded = decision == 'allowed' ? [] : categories.uniq
          reason = nil if decision == 'allowed'
          item['classification']['moderation']['pendingReview'] = nil
          append_history(item, { 'type' => 'decided', 'at' => @now.call, 'actor' => deep_copy(API_KEY_HISTORY_ACTOR),
                                 'decision' => decision, 'previousDecision' => decision, 'applied' => false, 'note' => note,
                                 'categories' => recorded, **(reason ? { 'reason' => reason } : {}),
                                 'reviewId' => waiting['id'], 'appealId' => nil })
          review_completed(item, waiting, decision, false, recorded, note, reason: reason)
          return item
        end
        fail!(ErrorCodes::ASSET_CONTENT_PURGED) if status == 'purged' && decision != 'blocked'

        record_decision(item, decision, note, true, categories, reason)
        item
      end

      # A decision on an asset or a post as the API's schema reads it: the decision, note,
      # categories and reason.
      def read_decision(json, decisions)
        decision = json['decision']
        invalid!('validation/invalid-value', 'decision', MockValidation.at(json, 'decision')) unless decisions.include?(decision)
        note = MockValidation.at(json, 'note')
        invalid!('validation/invalid-type', 'note', note) unless note.is_a?(String)
        note = note.strip
        invalid!('validation/too-small', 'note', note) if note.empty?
        invalid!('validation/too-big', 'note', note) if note.length > MAX_DECISION_NOTE_LENGTH
        categories = decision_categories(json)
        check_enum(json['reason'], 'reason', DECISION_REASONS) if json.key?('reason')
        if decision == 'purged' && json['confirmPurge'] != true
          invalid!('validation/invalid-value', 'confirmPurge', MockValidation.at(json, 'confirmPurge'))
        end
        [decision, note, categories, json['reason']]
      end

      # A decision's `categories` as the API's schema reads them: known categories, each once.
      def decision_categories(json)
        return [] unless json.key?('categories')

        categories = json['categories']
        invalid!('validation/invalid-type', 'categories', categories) unless categories.is_a?(Array)
        invalid!('validation/too-big', 'categories', categories) if categories.size > MockClassification::CATEGORIES.size
        categories.each_with_index do |category, index|
          invalid!('validation/invalid-value', "categories.#{index}", category) unless MockClassification::CATEGORIES.include?(category)
        end
        invalid!('validation/invalid-value', 'categories', categories) unless categories.uniq.size == categories.size
        categories
      end

      # The review the queue holds for an asset, or nil when none is waiting. A review a decision left
      # waiting (`pendingReview`) gets its ID the first time it is read.
      def pending_review_of(item)
        pending = item['classification']['moderation']['pendingReview']
        unless pending
          @pending_reviews.delete(item['id'])
          return
        end

        @pending_reviews[item['id']] ||= { 'id' => @create_id.call('rev'), 'assetId' => item['id'], 'reason' => pending['reason'],
                                           'status' => 'pending', 'note' => nil, 'createdAt' => pending['requestedAt'] }
      end

      # `POST /assets/:assetId/review-requests`, like the API (publicPostAssetReviewRequest.ts and
      # getReportRefusal): a held asset is `asset/held`; a child asset, and a decided one that is
      # purged or whose content is gone, are `asset/not-reviewable` with that `reason`. Every report
      # records a `reported` history entry and `asset.reported`. A review already waiting (or an
      # undecided asset's earlier report) is returned with 200 and this report's note; otherwise a
      # `reported` review is created with 201. A decided asset's review joins the queue at once,
      # setting `pendingReview` and recording a `review-requested` entry and
      # `asset.review-requested`, all with the API key as their actor. An undecided asset's (still
      # uploading, processing or failed) joins only once a decision lands ({#record_automated}).
      def request_review(item, json)
        fail!(ErrorCodes::ASSET_HELD, details: { 'hold' => 'safety' }) if item['content']['safetyHold']
        reporter = reporter_id(json)
        decision = item['classification']['moderation']['decision']
        check_reviewable(item, decision)
        now = @now.call
        note = json['note']&.strip
        waiting = decision.nil? ? @early_reports[item['id']] : pending_review_of(item)
        review = waiting || { 'id' => @create_id.call('rev'), 'assetId' => item['id'], 'reason' => 'reported',
                              'status' => 'pending', 'note' => note, 'createdAt' => now }
        append_history(item, { 'type' => 'reported', 'at' => now, 'actor' => deep_copy(API_KEY_HISTORY_ACTOR),
                               'reviewId' => review['id'], 'note' => note, 'reporterId' => reporter })
        add_event('type' => 'asset.reported', 'severity' => 'low', 'assetId' => item['id'],
                  'facts' => [asset_name_fact(item), { 'key' => 'asset-type', 'value' => item['type'] },
                              { 'key' => 'review-id', 'value' => review['id'] }, { 'key' => 'note', 'value' => note },
                              { 'key' => 'reporter-id', 'value' => reporter }])
        return respond(200, deep_copy(waiting).merge('note' => note)) if waiting

        return respond(201, deep_copy(@early_reports[item['id']] = review)) if decision.nil?

        @pending_reviews[item['id']] = review
        item['classification']['moderation']['pendingReview'] = { 'requestedAt' => now, 'reason' => 'reported',
                                                                  'uncertainCategories' => [] }
        append_history(item, { 'type' => 'review-requested', 'at' => now, 'actor' => deep_copy(API_KEY_HISTORY_ACTOR),
                               'reviewId' => review['id'], 'reason' => 'reported', 'uncertainCategories' => [] })
        review_requested_event(item, review, [])
        respond(201, deep_copy(review))
      end

      # Refuses a report of a child asset, and of a decided one that is purged or whose content is
      # gone, with `asset/not-reviewable` and that `reason`.
      def check_reviewable(item, decision)
        reason = if item['parentId'] then 'child-asset'
                 elsif decision && (decision == 'purged' || item['content']['status'] == 'removed') then 'content-unavailable'
                 end
        fail!(ErrorCodes::ASSET_NOT_REVIEWABLE, details: { 'reason' => reason }) if reason
      end

      # A report's `reporterId` as the API's schema reads it: trimmed, 1 to 256 characters.
      def reporter_id(json)
        return unless json.key?('reporterId')

        reporter = json['reporterId']
        invalid!('validation/invalid-type', 'reporterId', reporter) unless reporter.is_a?(String)
        reporter = reporter.strip
        invalid!('validation/too-small', 'reporterId', reporter) if reporter.empty?
        invalid!('validation/too-big', 'reporterId', reporter) if reporter.length > MAX_REPORTER_ID_LENGTH
        reporter
      end

      # The `asset.trashed`, `asset.restored`, `asset.deleted`, `asset.replaced`,
      # `asset.content-removed` and `asset.retried` events the API records, with the `batch-id` fact
      # of the batch that caused them, if any, and for `asset.replaced` the asset that replaced it.
      def lifecycle_event(type, item, batch_id: nil, actor: API_KEY_ACTOR, replaced_by: nil)
        name = { 'key' => 'asset-name', 'value' => item['name'] }
        # A deleted asset has no portal page to link to.
        name['url'] = "https://calmlens.com/go/asset/#{item['id']}" unless type == 'asset.deleted'
        facts = [name, { 'key' => 'asset-type', 'value' => item['type'] }]
        facts << { 'key' => 'batch-id', 'value' => batch_id } if batch_id
        if replaced_by
          facts << { 'key' => 'replaced-by-asset-id', 'value' => replaced_by,
                     'url' => "https://calmlens.com/go/asset/#{replaced_by}" }
        end
        add_event('type' => type, 'severity' => 'low', 'assetId' => item['id'], 'actor' => deep_copy(actor), 'facts' => facts)
      end

      def fail!(code, message = nil, details: nil, status: nil) = raise(Failure.new(code, message, details: details, status: status))

      # `asset/duplicate-external-id`, naming the stored asset that holds the external ID in
      # `details['assetId']`, like the API.
      def duplicate_external_id!(holder) = fail!(ErrorCodes::ASSET_DUPLICATE_EXTERNAL_ID, details: { 'assetId' => holder['id'] })

      def route_not_found!(method, parts) = fail!(ErrorCodes::REQUEST_ROUTE_NOT_FOUND, "No route for #{method} /#{parts.join('/')}")

      # A request the API's schema refuses: `validation/invalid-request` with HTTP 400, listing the
      # field, its issue code (such as `validation/too-big`) and the API's message for the value sent
      # there (`value`, ABSENT for a missing field; `key` names an unknown field) in `details.issues`.
      def invalid!(code, path, value = MockValidation::ABSENT, key: nil, variant: nil)
        raise MockValidation.failure(@operation, path, code, value, key: key, variant: variant)
      end

      # A whole number above 0 in a field the API reads with `z.coerce.number()`, read as it does:
      # `sent` is the value as sent (query text, or a JSON value). Returns the number.
      def check_count(path, sent)
        count = MockJsNumber.read(sent)
        invalid!('validation/invalid-type', path, sent) unless whole_number?(count)
        invalid!('validation/too-small', path, sent) unless count.positive?
        count.to_i
      end

      # Reads each of `names` the query holds as a count ({#check_count}), in place.
      def read_counts(query, names)
        names.each { |name| query[name] = check_count(name, sent_query(name, nil)) if query.key?(name) }
      end

      # A name the API reads with saneStringField: trimmed, not empty and under 200 characters.
      def check_sane_name(path, name)
        invalid!('validation/invalid-type', path, name) unless name.is_a?(String)
        invalid!('validation/invalid-value', path, name) if name.strip.empty?
        invalid!('validation/invalid-value', path, name, variant: 'too-long') if name.strip.length >= 200
      end

      # A folder name as the API reads it: trimmed, 1 to 100 characters, not `.` or `..`, no `/`.
      def check_folder_name(name)
        invalid!('validation/invalid-type', 'name', name) unless name.is_a?(String)
        trimmed = name.strip
        invalid!('validation/too-small', 'name', trimmed) if trimmed.empty?
        invalid!('validation/too-big', 'name', trimmed) if trimmed.length > 100
        invalid!('validation/invalid-value', 'name', trimmed, variant: 'reserved') if %w[. ..].include?(trimmed)
        invalid!('validation/invalid-value', 'name', trimmed, variant: 'slash') if trimmed.include?('/')
      end

      def metadata_entries_hash(metadata)
        return metadata.dup if metadata.is_a?(Hash)
        return {} unless metadata.is_a?(Array)

        metadata.each_with_object({}) do |item, result|
          result[item['id']] = item['value'] if item.is_a?(Hash) && item['id'].is_a?(String)
        end
      end

      def check_metadata_item(item, index)
        invalid!('validation/invalid-type', "metadata.#{index}", item) unless item.is_a?(Hash)
        item_id = MockValidation.at(item, 'id')
        invalid!('validation/invalid-type', "metadata.#{index}.id", item_id) unless item_id.is_a?(String)
        invalid!('validation/invalid-value', "metadata.#{index}.id", item_id) if item_id.empty? || item_id.length >= 200
        invalid!('validation/invalid-value', "metadata.#{index}.value", MockValidation::ABSENT) unless item.key?('value')
      end

      # Like the API's schema (ASSET_METADATA_MAP_SCHEMA): metadata is nil, a `{ fieldId => value }` Hash,
      # or a legacy `[{ id, value }]` Array of at most 100 entries and 16 KiB as JSON.
      def check_metadata(metadata)
        return if metadata.nil?

        if metadata.is_a?(Array)
          metadata.each_with_index { |item, index| check_metadata_item(item, index) }
          check_metadata_size(metadata)
          return
        end

        invalid!('validation/invalid-value', 'metadata', metadata) unless metadata.is_a?(Hash)
        check_metadata_size(metadata)
      end

      def check_metadata_size(metadata)
        return unless metadata.size > 100 || JSON.generate(metadata).bytesize > MAX_METADATA_BYTES

        invalid!('validation/too-big', 'metadata', metadata)
      end

      def clean_metadata(metadata)
        return {} unless metadata.is_a?(Hash) || metadata.is_a?(Array)

        metadata_entries_hash(metadata).each_with_object({}) { |(key, value), kept| kept[key] = deep_copy(value) unless value.nil? }
      end

      def assert_valid_metadata(metadata)
        check_metadata(metadata)
        return unless (metadata.is_a?(Hash) || metadata.is_a?(Array)) && !@metadata_fields.empty?

        by_id = @metadata_fields.to_h { |field| [field['id'], field] }
        issues = clean_metadata(metadata).filter_map { |key, value| metadata_issue(key, value, by_id[key]) }
        return if issues.empty?

        message = if issues.size == 1
                    "#{issues[0]['path']}: #{issues[0]['message']}"
                  else
                    "The request has #{issues.size} problems; details.issues lists each."
                  end
        raise Failure.new(ErrorCodes::VALIDATION_INVALID_REQUEST, message, details: { 'issues' => issues }, status: 400)
      end

      def metadata_issue(key, value, field)
        return nil unless field

        path = "metadata.#{key}"
        case field['type']
        when 'string' then invalid_metadata_type(path, "Expected a string for #{key}") unless value.is_a?(String)
        when 'number' then invalid_metadata_type(path, "Expected a finite number for #{key}") unless finite_number?(value)
        when 'boolean' then invalid_metadata_type(path, "Expected a boolean for #{key}") unless boolean?(value)
        when 'date' then date_metadata_issue(key, path, value)
        when 'url' then url_metadata_issue(key, path, value)
        when 'select' then select_metadata_issue(key, path, value, field['allowedValues'])
        end
      end

      def select_metadata_issue(key, path, value, allowed)
        return invalid_metadata_type(path, "Expected a string for #{key}") unless value.is_a?(String)
        return nil if allowed.include?(value)

        invalid_metadata_value(path, "Expected one of the allowed values for #{key}: #{allowed.join(', ')}")
      end

      def finite_number?(value) = value.is_a?(Numeric) && !value.is_a?(Complex) && value.to_f.finite?
      def invalid_metadata_type(path, message) = { 'path' => path, 'message' => message, 'code' => 'validation/invalid-type' }
      def invalid_metadata_value(path, message) = { 'path' => path, 'message' => message, 'code' => 'validation/invalid-value' }

      def date_metadata_issue(key, path, value)
        return invalid_metadata_type(path, "Expected an ISO-8601 date string for #{key}") unless value.is_a?(String)
        return nil if value.match?(ISO_DATE_PATTERN) && valid_iso_date?(value)

        invalid_metadata_value(path, "Expected a valid ISO-8601 date for #{key}")
      end

      def valid_iso_date?(value)
        DateTime.parse(value)
        true
      rescue Date::Error
        false
      end

      def url_metadata_issue(key, path, value)
        return invalid_metadata_type(path, "Expected a URL string for #{key}") unless value.is_a?(String)

        uri = begin
          URI.parse(value)
        rescue URI::InvalidURIError
          nil
        end
        return nil if uri && %w[http https].include?(uri.scheme&.downcase) && uri.host && !uri.host.empty?

        invalid_metadata_value(path, "Expected an HTTP or HTTPS URL for #{key}")
      end

      def check_alt_text(object)
        return unless object.key?('altText') && !object['altText'].nil? && !object['altText'].is_a?(String)

        invalid!('validation/invalid-type', 'altText', object['altText'])
      end

      # Like the API's schema, checked before the asset is looked up: asset updates take no null
      # name, and a review request's note is 1 to 1499 characters once trimmed.
      def check_asset_body(method, action, json)
        return check_review_note(json) if method == 'POST' && action == 'review-requests'
        return unless method == 'PATCH' && action.nil?

        # Like the API's strict schema: a field the asset can't be updated with is refused.
        reject_unknown_keys(json, '', ASSET_UPDATE_KEYS)
        assert_valid_metadata(json['metadata'])
        check_alt_text(json)
        invalid!('validation/invalid-type', 'name', nil) if json.key?('name') && json['name'].nil?
      end

      def check_review_note(json)
        return unless json.key?('note')

        note = json['note']
        invalid!('validation/invalid-type', 'note', note) unless note.is_a?(String)
        invalid!('validation/too-small', 'note', note) if note.strip.empty?
        invalid!('validation/too-big', 'note', note) if note.strip.length > MAX_DECISION_NOTE_LENGTH
      end

      # Like the API: an upload's metadata is checked, then its MIME type, which must be one the
      # API can moderate (`upload/unsupported-type` with `details.mimeType` and `details.source`).
      def check_upload(options)
        assert_valid_metadata(options['metadata'])
        check_alt_text(options)
        type = options['contentType']
        return if type.nil? || Internal.accepted_upload_mime_type?(type)

        fail!(ErrorCodes::UPLOAD_UNSUPPORTED_TYPE, "#{type} is not a valid upload file type",
              details: { 'mimeType' => type, 'source' => 'calmlens' })
      end

      # Like the API's query schema: an integer from 1 to `max`. The message reads the text sent, as
      # the API puts a converted value back when the schema still refuses its type (and a coerced
      # field's text is read as a number again).
      def check_range(value, path, max)
        invalid!('validation/invalid-type', path, sent_query(path, value)) unless whole_number?(value)
        invalid!('validation/too-small', path, value) if value < 1
        invalid!('validation/too-big', path, value) if value > max
        value.to_i
      end

      # A number zod's `int()` accepts.
      def whole_number?(value) = value.is_a?(Integer) || (value.is_a?(Float) && value.finite? && (value % 1).zero?)

      # The text a query field was sent as, or `value` for a field the query didn't hold.
      def sent_query(path, value) = @raw_query.fetch(path, value)

      def api(method, relative, headers, body)
        uri = URI.parse(relative)
        parts = uri.path.split('/').reject(&:empty?).map { |part| URI.decode_www_form_component(part) }
        @raw_query = URI.decode_www_form(uri.query.to_s).to_h
        query = @raw_query.to_h { |key, value| [key, query_value(key, value)] }
        content_type = header(headers, 'Content-Type')
        upload = header(headers, 'X-CalmLens-Upload')
        # A raw upload's body is the file itself, whatever its type.
        json = content_type == 'application/json' && body && upload.nil? ? JSON.parse(body) : {}
        # HTTP stacks trim header values, so the API sees the key without surrounding whitespace.
        key = header(headers, 'Idempotency-Key')&.to_s&.gsub(/\A[ \t\r\n]+|[ \t\r\n]+\z/, '')
        request = { query: query, json: json, body: body, upload: upload, content_type: content_type }
        # The SDK operation this request is, for the API's validation messages.
        @operation = MockValidation.operation_for(method, parts)
        replay_only = header(headers, 'Idempotency-Replay-Only') == 'true'
        # Like the API, every write (POST, PUT, PATCH, DELETE) runs under its key; reads ignore it.
        return dispatch(method, parts, request) unless (key || replay_only) && !%w[GET HEAD].include?(method)

        fail!(ErrorCodes::IDEMPOTENCY_INVALID_KEY) unless key&.match?(IDEMPOTENCY_KEY)
        idempotent(method, relative, parts, request, key, replay_only:)
      end

      # Like the API: a successful response is saved and replayed for the same key and request; a
      # failed one frees the key. An upload form counts by its options and query (which declares its
      # size), not its file or boundary.
      def idempotent(method, relative, parts, request, key, replay_only:)
        form = request[:upload] && FakeAPI.upload_form(request[:body], request[:content_type])
        fingerprint = if form
                        [method, relative, 'multipart/form-data', form[0]]
                      else
                        [method, relative, request[:content_type], Digest::SHA256.hexdigest(request[:body].to_s)]
                      end
        check_replay_only(parts, request, form) if replay_only
        saved = @state.idempotency[key]
        if saved
          fail!(ErrorCodes::IDEMPOTENCY_KEY_REUSED) unless saved[:fingerprint] == fingerprint
          return current_upload(saved) if replay_only

          return Response.new(status: saved[:status], body: saved[:body],
                              headers: saved[:headers].merge('idempotent-replayed' => 'true', 'x-request-id' => request_id))
        end
        return no_upload if replay_only

        response = dispatch(method, parts, request)
        if response.success?
          @state.idempotency[key] = { fingerprint: fingerprint, status: response.status, body: response.body,
                                      headers: response.headers }
        end
        response
      end

      # A first part's replay-only check sends the original options with an empty file: it reads the
      # asset that key started, as it is now, and never starts an upload.
      def check_replay_only(parts, request, form)
        return if request[:upload] == 'part' && form && parts.last != 'parts' && request[:query]['partNumber'].to_s == '1'

        raise Failure.new(ErrorCodes::VALIDATION_INVALID_REQUEST, "A replay-only check must be an upload's first part")
      end

      # A replay-only check's answer: the asset the saved response's upload started, as it is now.
      def current_upload(saved)
        stored = @state.assets[JSON.parse(saved[:body])['id']]
        stored ? respond(200, deep_copy(stored), { 'idempotent-replayed' => 'true' }) : no_upload
      end

      # A replay-only check's answer when no upload has its key.
      def no_upload = Response.new(status: 204, body: '', headers: { 'x-request-id' => request_id })

      def header(headers, name) = headers.find { |key, _| key.to_s.casecmp?(name) }&.last

      # A query value as the API's schema reads it: numbers and booleans in the fields that take them,
      # anything else as the text sent.
      def query_value(key, value)
        return value unless JSON_QUERY.include?(key)

        parsed = JSON.parse(value)
        [Numeric, TrueClass, FalseClass].any? { |type| parsed.is_a?(type) } ? parsed : value
      rescue JSON::ParserError
        value
      end

      def dispatch(method, parts, request)
        query, json, body = request.values_at(:query, :json, :body)
        data = case parts.first
               when 'projects' then project(method, parts, request)
               when 'assets' then asset(method, parts, query, json, body)
               when 'folders' then folder(method, parts, json)
               when 'hash-lists' then hash_list(method, parts, query, json)
               when 'domains' then domain(method, parts, json)
               when 'shared-pages' then shared_page(method, parts, json)
               when 'threads' then discussion_thread(method, parts, json)
               when 'posts' then discussion_post(method, parts, json)
               when 'policies' then policies(method, parts, query, json)
               when 'lenses' then lens(method, parts, json)
               when 'uploaders' then uploader(method, parts, json)
               else route_not_found!(method, parts)
               end
        data.is_a?(Response) ? data : respond(200, deep_copy(data))
      end

      def deep_copy(value) = JSON.parse(JSON.generate(value))

      def project(method, parts, request)
        fail!(ErrorCodes::API_KEY_PROJECT_MISMATCH) unless parts[1] == @project_id
        query, json = request.values_at(:query, :json)
        case [method, parts[2..]]
        in ['GET', ['events']] then events(query)
        in ['PUT', ['lenses']] then lenses(json.fetch('lenses', []))
        in ['GET', ['lenses']] then page(@state.lenses.values, query, JSON.generate(['lenses', @project_id]))
        in ['POST', ['lenses']] then create_lens(json)
        in ['GET', ['folders']] then folder_page(query)
        in ['POST', ['folders']] then create_folder(json)
        in [_, ['authors', *] | ['domains' | 'shared-pages' | 'discussion-imports' | 'threads' | 'posts']]
          project_people(method, parts, query, json)
        in ['GET', ['hash-lists']] then page(project_hash_lists, query, JSON.generate([@project_id]))
        in ['POST', ['hash-lists']] then create_hash_list(json)
        in ['GET', ['policy']] then show_policy(find_policy(ensure_policies))
        in ['PUT', ['policy']] then show_policy(assign_policy(json))
        in ['GET', ['assets']] then list(query)
        in ['GET', ['assets', 'search']] then search(query)
        in ['GET', ['assets', 'by-external-id', String => external_id]] then by_external_id(external_id)
        in ['POST', ['assets', 'batch']] then batch(json)
        in ['POST', ['assets']] then create_upload(request)
        else configuration(method, parts, query, json)
        end
      end

      # Comments, authors, domains and shared pages.
      def project_people(method, parts, query, json)
        case [method, parts[2..]]
        in ['POST', ['discussion-imports']] then import_discussions(@project_id, json)
        in ['GET', ['threads']] then list_threads(@project_id, query)
        in ['POST', ['threads']] then create_thread(@project_id, json)
        in ['GET', ['posts']] then list_posts(@project_id, query)
        in ['GET', ['authors']] then list_authors(query)
        in [_, ['authors', String => author_id]] then author(method, author_id, json)
        in ['GET', ['authors', String => author_id, 'signals']] then author_signals(author_id, query)
        in ['GET', ['authors', String => author_id, 'export']] then export_author(author_id)
        # The mock keeps no pictures, so there is none to remove.
        in ['DELETE', ['authors', String => author_id, 'avatar']] then show_author(find_author(author_id))
        in ['PATCH', ['authors', String => author_id, 'profile']] then update_author_profile(author_id, json)
        # The mock keeps no comments sessions, so there is none to end.
        in ['DELETE', ['authors', String => author_id, 'sessions']] then find_author(author_id) && {}
        in ['GET', ['domains']] then list_domains(query)
        in ['POST', ['domains']] then create_domain(json)
        in ['GET', ['shared-pages']] then list_shared_pages(query)
        in ['POST', ['shared-pages']] then create_shared_page(json)
        else route_not_found!(method, parts)
        end
      end

      # `GET /projects/:projectId/assets/by-external-id/:externalId`: the asset outside the trash with
      # that external ID.
      def by_external_id(external_id)
        external_id_holder(external_id) || fail!(ErrorCodes::ASSET_NOT_FOUND)
      end

      # The project's asset outside the trash, other than `except_id`, that holds `external_id`, like
      # the API: a trashed asset keeps its externalId but no longer reserves it, and lookups by
      # external ID skip it.
      def external_id_holder(external_id, except_id = nil)
        return nil if external_id.to_s.empty?

        project_assets.find do |item|
          item['id'] != except_id && item['externalId'] == external_id && !item['trashedAt']
        end
      end

      # A project's uploaders, settings and metadata fields.
      def configuration(method, parts, query, json)
        case [method, parts[2..]]
        in ['GET', ['uploaders']] then uploader_page(query)
        in ['POST', ['uploaders']] then create_uploader(json)
        in ['PUT', ['uploaders']] then ensure_uploaders(json)
        in ['GET', ['settings']] then show_project_settings
        in ['PUT', ['settings']] then replace_project_settings(json)
        in ['PATCH', ['settings']] then update_project_settings(json)
        in ['GET', ['usage']] then show_project_usage(query)
        in ['GET', ['metadata-fields']] then show_metadata_fields
        in ['POST', ['metadata-fields']] then create_metadata_field(json)
        in ['PUT', ['metadata-fields']] then ensure_metadata_fields(json)
        in ['GET', ['metadata-fields', String => field_id]] then retrieve_metadata_field(field_id)
        in ['PATCH', ['metadata-fields', String => field_id]] then update_metadata_field(field_id, json)
        in ['DELETE', ['metadata-fields', String => field_id]] then delete_metadata_field(field_id, query)
        else route_not_found!(method, parts)
        end
      end

      def project_assets = @state.assets.values.select { |item| item['projectId'] == @project_id }

      # An asset ID as the API's schema accepts it: `asset_` and 20 base62 characters.
      ASSET_ID_PATTERN = /\Aasset_[0-9A-Za-z]{20}\z/
      private_constant :ASSET_ID_PATTERN

      # The fields `PATCH /assets/:assetId` takes (PATCH_ASSET_BODY_SCHEMA, which is strict).
      ASSET_UPDATE_KEYS = %w[name externalId externalUrl metadata tags autoTags altText visibility].freeze
      private_constant :ASSET_UPDATE_KEYS

      # The argument each batch operation needs (POST_ASSET_BATCH_OPERATION_BODY_SCHEMA).
      BATCH_ARGUMENTS = { 'add-tags' => 'tags', 'remove-tags' => 'tags', 'move' => 'folderId',
                          'set-visibility' => 'visibility', 'update-metadata' => 'metadata' }.freeze
      private_constant :BATCH_ARGUMENTS
      BATCH_OPERATIONS = %w[delete delete-permanently restore remove-content add-tags remove-tags move set-visibility
                            update-metadata auto-tag].freeze
      private_constant :BATCH_OPERATIONS

      # POST /projects/:id/assets/batch: like the API, every ID must be an asset ID
      # (`validation/invalid-format` at `assetIds.<index>`), each operation takes the one argument it
      # needs and no other, a `move` names a folder of the project (`folder/not-found`), every asset
      # must exist (`asset/not-found`; only `delete-permanently` and `restore` see assets in the
      # trash, each needing `assets:trash` in its folder), `delete`, `delete-permanently` and
      # `restore` can't name a child asset (`asset/child-not-deletable`) and `move` can't either
      # (`asset/child-not-movable`) before anything happens. The operation then runs at once, in
      # request order, rather than in the background: `delete` trashes or deletes each asset as
      # DELETE /assets/:id does, and `delete-permanently` deletes it for good as DELETE
      # /assets/:id?permanent=true does; `restore` restores each trashed asset; `auto-tag` has each
      # asset ask for automatic tagging and describes it in place ({#request_auto_tagging});
      # `remove-content` removes the content like DELETE /assets/:id/content; `add-tags`,
      # `remove-tags`, `move`, `set-visibility` and `update-metadata` edit each asset and record no
      # event. Each event carries the batch's `batch-id` fact. Mock assets carry no safety holds.
      def batch(json)
        ids = MockValidation.at(json, 'assetIds')
        check_batch_ids(ids)
        operation = json['operation']
        invalid!('validation/invalid-value', 'operation', MockValidation.at(json, 'operation')) unless BATCH_OPERATIONS.include?(operation)
        check_batch_arguments(json)
        # Like the API's schema, each operation takes the one argument it needs and no other.
        needed = BATCH_ARGUMENTS[operation]
        invalid!('validation/invalid-value', needed) if needed && !json.key?(needed)
        (%w[tags folderId visibility metadata] - [needed]).each do |field|
          invalid!('validation/invalid-value', field, json[field]) if json.key?(field)
        end
        assert_valid_metadata(json['metadata']) if operation == 'update-metadata'
        check_folder(json['folderId']) if operation == 'move' && json['folderId']
        # Like the API, only restoring and deleting for good see assets in the trash, and both need
        # `assets:trash`: deleting for good bypasses the trash, so wherever the asset is.
        include_trashed = %w[delete-permanently restore].include?(operation)
        items = ids.uniq.map do |id|
          item = find_own_asset!(id, include_trashed: include_trashed)
          require_grant!('assets:trash', item['folderId']) if include_trashed
          # A child is part of its parent's one decision: deleted and restored only with it.
          fail!(ErrorCodes::ASSET_CHILD_NOT_DELETABLE) if %w[delete delete-permanently restore].include?(operation) && item['parentId']
          fail!(ErrorCodes::ASSET_CHILD_NOT_MOVABLE) if operation == 'move' && item['parentId']
          item
        end
        batch_id = @create_id.call('batch')
        items.each { |item| batch_apply(item, operation, json, batch_id) }
        respond(202, { 'batchId' => batch_id, 'status' => 'queued', 'assetCount' => items.size })
      end

      def check_batch_ids(ids, max = 500)
        invalid!('validation/invalid-type', 'assetIds', ids) unless ids.is_a?(Array)
        invalid!('validation/too-small', 'assetIds', ids) if ids.empty?
        invalid!('validation/too-big', 'assetIds', ids) if ids.size > max
        ids.each_with_index do |id, index|
          invalid!('validation/invalid-type', "assetIds.#{index}", id) unless id.is_a?(String)
          invalid!('validation/invalid-format', "assetIds.#{index}", id) unless id.match?(ASSET_ID_PATTERN)
        end
      end

      def batch_apply(item, operation, json, batch_id)
        case operation
        when 'delete' then delete_or_trash(item, batch_id)
        when 'delete-permanently' then delete_or_trash(item, batch_id, permanent: true)
        when 'auto-tag' then request_auto_tagging(item)
        # Like the API, an asset whose externalId a live asset holds stays in the trash.
        when 'restore'
          restore_trashed(item, batch_id) if item['trashedAt'] && !external_id_holder(item['externalId'], item['id'])
        when 'remove-content' then remove_content(item, batch_id)
        # Its children move with it.
        when 'move' then move_with_children(item, json['folderId'])
        else
          edited = batch_edited_values(item, operation, json)
          touch(item.merge!(edited)) if edited
        end
      end

      # Checks a batch's `tags`, `folderId`, `visibility` and `metadata` as the API's schema does, when sent.
      def check_batch_arguments(json)
        check_batch_tags(json['tags']) if json.key?('tags')
        folder_id = json['folderId']
        unless folder_id.nil?
          invalid!('validation/invalid-type', 'folderId', folder_id) unless folder_id.is_a?(String)
          invalid!('validation/invalid-format', 'folderId', folder_id) unless folder_id.match?(/\Afldr_[0-9A-Za-z]{20}\z/)
        end
        if json.key?('visibility') && !%w[public private].include?(json['visibility'])
          invalid!('validation/invalid-value', 'visibility', json['visibility'])
        end
        return unless json.key?('metadata')

        metadata = json['metadata']
        invalid!('validation/invalid-value', 'metadata', metadata) if metadata.nil?
        check_metadata(metadata)
        invalid!('validation/too-small', 'metadata', metadata) if metadata_entries_hash(metadata).empty?
      end

      def check_batch_tags(tags)
        invalid!('validation/invalid-type', 'tags', tags) unless tags.is_a?(Array)
        tags.each_with_index do |tag, index|
          invalid!('validation/invalid-type', "tags.#{index}", tag) unless tag.is_a?(String)
          invalid!('validation/invalid-value', "tags.#{index}", tag) if tag.strip.length >= 200
        end
        invalid!('validation/too-small', 'tags', tags) if tags.empty?
        invalid!('validation/too-big', 'tags', tags) if tags.size > 50
      end

      # What a batch edit changes on an asset, as the API applies it (editedValues), or nil when it
      # changes nothing: tags added or removed keep the asset's others, and metadata keys are set in
      # the map, a null value removing one.
      def batch_edited_values(item, operation, json)
        tags = item['tags'] || []
        case operation
        when 'add-tags'
          added = (tags + json['tags'].map(&:strip)).uniq
          added.size == tags.size ? nil : { 'tags' => added }
        when 'remove-tags'
          removing = json['tags'].map(&:strip)
          kept = tags.reject { |tag| removing.include?(tag) }
          kept.size == tags.size ? nil : { 'tags' => kept }
        when 'set-visibility'
          item['visibility'] == json['visibility'] ? nil : { 'visibility' => json['visibility'] }
        when 'update-metadata'
          next_meta = (item['metadata'] || {}).dup
          metadata_entries_hash(json['metadata']).each do |key, value|
            value.nil? ? next_meta.delete(key) : next_meta[key] = deep_copy(value)
          end
          { 'metadata' => next_meta }
        end
      end

      # `DELETE /assets/:assetId`, like the API: an asset in the trash acts as deleted
      # (`asset/not-found`) unless `permanent=true`, which finds it and needs `assets:trash` in its
      # folder, since deleting for good bypasses the trash. A child asset is refused
      # (`asset/child-not-deletable`). `permanent` is `true` or `false`, else `validation/invalid-type`.
      def delete_asset(id, query)
        raw = query['permanent']
        invalid!('validation/invalid-type', 'permanent', raw) unless [nil, 'true', 'false'].include?(raw)
        permanent = raw == 'true'
        item = find_own_asset!(id, include_trashed: permanent)
        fail!(ErrorCodes::ASSET_CHILD_NOT_DELETABLE) if item['parentId']
        require_grant!('assets:trash', item['folderId']) if permanent
        { 'asset' => delete_or_trash(item, permanent: permanent) }
      end

      # Like the API (deleteOrTrashAsset): into the project's trash, with its child assets,
      # recording `asset.trashed`; or for good, recording `asset.deleted`, when `permanent` asks for
      # it or the project keeps no trash (`trashRetentionDays` 0). Returns the trashed asset, or nil
      # once it is deleted for good.
      def delete_or_trash(item, batch_id = nil, permanent: false)
        if permanent || show_project_settings['settings']['trashRetentionDays'].zero?
          delete_tree(item)
          unlink_deleted_version(item)
          lifecycle_event('asset.deleted', item, batch_id: batch_id)
          return nil
        end
        set_trashed_at(item, @now.call)
        lifecycle_event('asset.trashed', item, batch_id: batch_id)
        item
      end

      # `POST /assets/:assetId/restore`: brings a trashed asset back with its child assets, recording
      # `asset.restored`; `asset/not-trashed` for one that isn't in the trash.
      def restore_asset(item)
        fail!(ErrorCodes::ASSET_NOT_TRASHED) unless item['trashedAt']
        # Like the API: an asset whose externalId a live asset took while it was in the trash stays
        # there until that externalId is free again.
        holder = external_id_holder(item['externalId'], item['id'])
        fail!(ErrorCodes::ASSET_EXTERNAL_ID_TAKEN, details: { 'assetId' => holder['id'] }) if holder
        restore_trashed(item)
      end

      def restore_trashed(item, batch_id = nil)
        set_trashed_at(item, nil)
        lifecycle_event('asset.restored', item, batch_id: batch_id)
        item
      end

      # Sets `trashedAt` on the asset and its child assets, as the API's trash does.
      def set_trashed_at(item, trashed_at)
        now = @now.call
        tree_ids(item).each { |id| @state.assets[id].merge!('trashedAt' => trashed_at, 'updatedAt' => now) }
      end

      # Files the asset and every asset extracted from it, at any depth, in `folder_id`. Returns the asset.
      def move_with_children(item, folder_id)
        now = @now.call
        tree_ids(item).each { |id| @state.assets[id].merge!('folderId' => folder_id, 'updatedAt' => now) }
        item
      end

      # The IDs of an asset and its descendants: its child assets, theirs, and so on.
      def tree_ids(item)
        ids = [item['id']]
        loop do
          added = project_assets.select { |other| ids.include?(other['parentId']) && !ids.include?(other['id']) }
          break ids if added.empty?

          ids.concat(added.map { |other| other['id'] })
        end
      end

      # Deletes an asset, its stored child assets and their content.
      def delete_tree(item)
        tree_ids(item).each do |id|
          @state.assets.delete(id)
          @state.content.delete(id)
          @processing_options.delete(id)
          forget_reports(id)
        end
      end

      def check_return_existing(fields)
        value = fields['returnExisting']
        invalid!('validation/invalid-type', 'returnExisting', value) unless [nil, true, false].include?(value)
      end

      # The asset an upload with `returnExisting` returns instead of being stored, if there is one.
      # `whole` is false for a first part and a bundle, which can't ask for it.
      def existing_asset(fields, whole: true)
        check_return_existing(fields)
        # A bundle's sub-asset is refused for it by {#bundle_sub_asset?}.
        return if !fields['returnExisting'] || fields['parentId']

        external_id = fields['externalId']
        if external_id.to_s.empty? || fields['overwrite'] || !whole
          fail!(ErrorCodes::VALIDATION_INVALID_REQUEST,
                "returnExisting needs an externalId, and one whole upload that isn't an overwrite",
                details: { 'field' => 'returnExisting' })
        end
        external_id_holder(external_id)
      end

      # The `externalId` and `versionExternalId` an upload is stored with, as the API resolves them
      # (resolveOverwriteExternalId): without `overwrite`, an external ID another asset holds is
      # refused with `asset/duplicate-external-id`; with it, that external ID is only claimed, for
      # {#settle_version} to take over once the upload is approved.
      def resolve_overwrite_external_id(options)
        external_id = options['externalId']
        overwrite = options['overwrite']
        invalid!('validation/invalid-type', 'overwrite', overwrite) unless [nil, true, false].include?(overwrite)
        if overwrite && !external_id
          fail!(ErrorCodes::VALIDATION_INVALID_REQUEST, 'overwrite needs the externalId of the asset to replace',
                details: { 'field' => 'overwrite' })
        end
        return [nil, nil] unless external_id

        holder = external_id_holder(external_id)
        return [external_id, nil] unless holder

        duplicate_external_id!(holder) unless overwrite
        [nil, external_id]
      end

      # Like the API (settleAssetVersion), after every decision: an overwrite upload still claiming
      # its external ID takes it over once it is approved (allowed or limited, and not held for a
      # person to decide). The earlier holder gives it up, keeping `versionExternalId` and recording
      # `replacedByAssetId` and `asset.replaced`; the new asset records `previousAssetId`. A refused
      # upload keeps waiting, so a reviewer who later allows it moves the external ID then.
      def settle_version(item)
        moderation = item['classification']['moderation']
        claiming = item['versionExternalId'] && !item['externalId'] && !item['previousAssetId'] &&
                   !item['replacedByAssetId'] && !item['parentId'] && !item['trashedAt']
        approved = %w[allowed limited].include?(moderation['decision']) && !requirement_not_met?(item) &&
                   !%w[held uncertain].include?(moderation.dig('pendingReview', 'reason'))
        return item unless claiming && approved && item['content']['status'] != 'removed'

        external_id = item['versionExternalId']
        now = @now.call
        previous = external_id_holder(external_id, item['id'])
        if previous
          # Recorded first, so the event's resource still names the external ID it gives up.
          lifecycle_event('asset.replaced', previous, actor: AUTOMATED_ACTOR, replaced_by: item['id'])
          previous.merge!('externalId' => nil, 'versionExternalId' => external_id, 'replacedByAssetId' => item['id'],
                          'updatedAt' => now)
        end
        item.merge!('externalId' => external_id, 'previousAssetId' => previous&.fetch('id'), 'updatedAt' => now)
      end

      # `POST /assets/:assetId/rollback`, as the API makes an earlier version current again
      # (rollbackAssetVersion): the versions after it leave the chain as standalone assets without an
      # external ID, and it takes the external ID back. The current version is returned as it is.
      def rollback_version(item)
        return item if item['externalId'] && !item['replacedByAssetId']

        external_id = item['versionExternalId']
        not_restorable!('not-a-version') unless item['replacedByAssetId'] && external_id
        not_restorable!('content-removed') if item['content']['status'] == 'removed'
        moderation = item['classification']['moderation']
        approved = %w[allowed limited].include?(moderation['decision']) && !requirement_not_met?(item) &&
                   !%w[held uncertain].include?(moderation.dig('pendingReview', 'reason'))
        not_restorable!('not-approved') unless approved

        now = @now.call
        holder = nil
        seen = [item['id']]
        newer = @state.assets[item['replacedByAssetId']]
        while newer && !seen.include?(newer['id'])
          seen << newer['id']
          holder = newer if newer['externalId'] == external_id && !newer['trashedAt']
          following = newer['replacedByAssetId']
          newer.merge!('externalId' => nil, 'versionExternalId' => nil, 'previousAssetId' => nil,
                       'replacedByAssetId' => nil, 'updatedAt' => now)
          newer = following && @state.assets[following]
        end
        item.merge!('externalId' => external_id, 'versionExternalId' => nil, 'replacedByAssetId' => nil, 'updatedAt' => now)
        lifecycle_event('asset.replaced', holder, replaced_by: item['id']) if holder
        item
      end

      # `asset/version-not-restorable`, with why in `details['reason']`, like the API.
      def not_restorable!(reason) = fail!(ErrorCodes::ASSET_VERSION_NOT_RESTORABLE, details: { 'reason' => reason })

      # Keeps a version chain whole when a version is deleted for good, as the API does
      # (unlinkDeletedVersion): its newer version now replaces its older one.
      def unlink_deleted_version(item)
        now = @now.call
        older = item['previousAssetId'] && @state.assets[item['previousAssetId']]
        newer = item['replacedByAssetId'] && @state.assets[item['replacedByAssetId']]
        older&.merge!('replacedByAssetId' => item['replacedByAssetId'], 'updatedAt' => now)
        newer&.merge!('previousAssetId' => item['previousAssetId'], 'updatedAt' => now)
      end

      # `GET /assets/:assetId/versions`, as the API lists them (listAssetVersions): newest first,
      # from the version holding the external ID back through each one it replaced. `cursor` is the
      # ID of the next, older version, as `nextCursor` gave it.
      def list_versions(item, query)
        size = query.key?('pageSize') ? check_range(MockJsNumber.read(sent_query('pageSize', nil)), 'pageSize', 100) : DEFAULT_PAGE_SIZE
        in_project = ->(id) { id && own_asset(id) }
        nxt = nil
        if query['cursor']
          nxt = in_project.call(query['cursor'])
        else
          nxt = item
          seen = [item['id']]
          newer = in_project.call(item['replacedByAssetId'])
          while newer && !seen.include?(newer['id'])
            seen << newer['id']
            nxt = newer
            newer = in_project.call(newer['replacedByAssetId'])
          end
        end
        items = []
        seen = []
        while nxt && items.size < size && !seen.include?(nxt['id'])
          seen << nxt['id']
          items << nxt
          nxt = in_project.call(nxt['previousAssetId'])
        end
        cursor = nxt && !seen.include?(nxt['id']) ? nxt['id'] : nil
        { 'items' => items, 'nextCursor' => cursor, 'hasMore' => !cursor.nil? }
      end

      # Like the API (listedAssetCondition): the trash is left out unless `trashed=true` lists only
      # it, and previous versions, replaced by a newer upload with their external ID, are never listed.
      def list(query)
        raw = query['trashed']
        invalid!('validation/invalid-type', 'trashed', raw) unless [nil, 'true', 'false'].include?(raw)
        trashed = raw == 'true'
        # Like the API (trashListCondition): the trash lists only the folders where the key holds
        # `assets:trash`, and is refused when it holds it nowhere.
        if trashed && !@grants.empty? && @grants.none? { |grant| Array(grant['actions']).include?('assets:trash') }
          fail!(ErrorCodes::AUTH_PERMISSION_DENIED, details: { 'permission' => 'assets:trash' })
        end
        # Like the API: the query schema is checked before the filter.
        page_query(query)
        uploader_id = query['uploaderId']
        accept = parse_accept(query['accept'])
        listed = project_assets.select do |item|
          !item['trashedAt'] == !trashed && !item['replacedByAssetId'] && from_uploader?(item, query) &&
            accepts?(accept, item.dig('content', 'format')) &&
            (!trashed || @grants.empty? || permits?('assets:trash', item['folderId']))
        end
        scope = JSON.generate([@project_id, query['filter'], trashed, uploader_id, accept])
        page(RSQL.filter(listed, query['filter']), query, scope)
      end

      # Whether an asset came from the query's `projectId` and through its `uploaderId`, when it names them.
      def from_uploader?(item, query)
        !query['uploaderId'] || item['uploaderId'] == query['uploaderId']
      end

      # Like the API: one keyset page of a parent's child folders, optionally matching `search`, by
      # `name` ascending unless `sort` (one field, `name` or `createdAt`) says otherwise, with an
      # `id` tie-breaker, and the ancestors of the parent and the listed folders. Names compare by
      # code point, so case matters.
      def folder_page(query)
        found = project_folders.select do |f|
          f['parentId'] == query['parentId'] && (!query['search'] || f['name'].downcase.include?(query['search'].downcase))
        end
        scope = JSON.generate([@project_id, query['parentId'], query['search']])
        result = page(found, query, scope, fields: %w[name createdAt], max: 1, default: { 'field' => 'name', 'direction' => 'asc' })
        page = result['items']
        ids = ([query['parentId']] + page.map { |f| f['id'] }).compact.uniq
        queue = ids.dup
        until queue.empty?
          parent = @state.folders.dig(queue.pop, 'parentId')
          if parent && !ids.include?(parent)
            ids << parent
            queue << parent
          end
        end
        result.merge('ancestors' => project_folders.select { |f| ids.include?(f['id']) && !page.include?(f) })
      end

      def project_folders = @state.folders.values.select { |item| item['projectId'] == @project_id }

      # Like the API: omit `cursor` and `since` to list retained events from the beginning, or pass
      # `since` (milliseconds, not with a cursor) to start from a later time; `nextCursor` continues
      # from each page. `nextCursor` is never nil, and a cursor belongs to the filters it was issued
      # with. The mock's key holds every permission, so no event type is excluded.
      def events(query)
        size = check_range(query.fetch('pageSize', DEFAULT_PAGE_SIZE), 'pageSize', MAX_PAGE_SIZE)
        # Like the API, `types` is split at commas (so an empty value is one empty type).
        types = query.key?('types') ? query['types'].to_s.split(',', -1) : []
        types = [''] if query.key?('types') && types.empty?
        invalid!('validation/too-big', 'types', types) if types.size > MAX_EVENT_TYPES
        types.each_with_index do |type, index|
          invalid!('validation/invalid-value', "types.#{index}", type) unless type.match?(EVENT_TYPE_PATTERN)
        end
        asset_id = query['assetId']
        invalid!('validation/invalid-format', 'assetId', asset_id) if asset_id && !asset_id.match?(ASSET_ID_PATTERN)
        filter = [JSON.generate([types.uniq.sort, asset_id])].pack('m0')
        matches = lambda { |event|
          (types.empty? || types.include?(event['type'])) && (asset_id.nil? || event.dig('resource', 'id') == asset_id)
        }
        feed = @state.events
        position = feed_start(query, filter)

        taken = []
        following = position
        while following < feed.size && taken.size < size
          event = feed[following]
          following += 1
          taken << event if matches.call(event)
        end
        { 'items' => taken, 'nextCursor' => "mock_#{following}~#{filter}", 'hasMore' => feed.drop(following).any?(&matches),
          'excludedTypes' => [] }
      end

      # Where an events page starts: the first event created at `since` or later, the cursor's
      # position, or 0 (`since = 0`) when both are omitted.
      def feed_start(query, filter)
        feed = @state.events
        if query.key?('since')
          since = query['since']
          invalid!('validation/invalid-type', 'since', sent_query('since', since)) unless whole_number?(since)
          invalid!('validation/too-small', 'since', since) if since.negative?
          invalid!('validation/invalid-value', 'since', since) if query['cursor']
          since = since.to_i
          return feed.index { |event| event['createdAt'] >= since } || feed.size
        end
        return 0 unless query['cursor']

        match = query['cursor'].to_s.match(/\Amock_(\d+)~(.*)\z/)
        position = match && match[2] == filter ? Integer(match[1], 10) : nil
        fail!(ErrorCodes::CURSOR_INVALID) unless position && position <= feed.size
        position
      end

      # Saves lenses in order, like the API: a new identifier creates a lens, an unchanged
      # definition returns the stored lens and a changed one updates it in place.
      def lenses(definitions)
        definitions.each_with_index { |definition, index| check_lens_transform!(definition['transform'], "lenses.#{index}.transform") }
        { 'lenses' => definitions.map { |definition| save_lens(definition) } }
      end

      # Like the API, a lens's transform must be one the CDN can draw (TransformDrawing.issues):
      # each refused option is a `validation/invalid-value` issue under `path`.
      def check_lens_transform!(transform, path)
        issues = TransformDrawing.issues(transform).map do |field, message|
          { 'path' => "#{path}.#{field}", 'message' => message, 'code' => 'validation/invalid-value' }
        end
        return if issues.empty?

        raise Failure.new(ErrorCodes::VALIDATION_INVALID_REQUEST, "#{issues[0]['path']}: #{issues[0]['message']}",
                          details: { 'issues' => issues }, status: 400)
      end

      def save_lens(definition)
        old = @state.lenses[definition['identifier']]
        return new_lens(definition) unless old

        # Left out, the lens keeps its `renderOnUpload`.
        definition = { 'renderOnUpload' => old['renderOnUpload'] }.merge(active_by_default(definition))
        same = %w[name type active renderOnUpload].all? { |key| old[key] == definition[key] } &&
               old['description'] == definition['description'] && canonical(old['transform']) == canonical(definition['transform'])
        return old if same

        @state.lenses[old['identifier']] = old.merge(definition).merge('updatedAt' => @now.call)
      end

      def new_lens(definition)
        now = @now.call
        lens = { 'id' => @create_id.call('lens'), 'projectId' => @project_id, 'renderOnUpload' => false }
               .merge(active_by_default(definition))
        @state.lenses[definition['identifier']] = lens.merge('createdAt' => now, 'updatedAt' => now)
      end

      # Like the API, a lens is served unless its definition says otherwise.
      def active_by_default(definition) = definition['active'].nil? ? definition.merge('active' => true) : definition

      # POST /projects/:id/lenses: like the API, the identifier must be new to the project.
      def create_lens(json)
        identifier = json['identifier']
        invalid!('validation/invalid-type', 'identifier', MockValidation.at(json, 'identifier')) unless identifier.is_a?(String)
        invalid!('validation/too-small', 'identifier', identifier) if identifier.empty?
        fail!(ErrorCodes::LENS_IDENTIFIER_TAKEN, details: { 'identifier' => identifier }) if @state.lenses.key?(identifier)
        check_lens_transform!(json['transform'], 'transform')

        # Like the API, a new lens is 201 Created.
        respond(201, deep_copy(new_lens(json)))
      end

      # GET, PATCH and DELETE /lenses/:id. An update keeps the identifier and changes the rest of
      # the definition, as ensuring the changed definition would.
      def lens(method, parts, json)
        item = @state.lenses.values.find { |lens| lens['id'] == parts[1] && lens['projectId'] == @project_id }
        fail!(ErrorCodes::LENS_NOT_FOUND) unless item && parts.size == 2
        case method
        when 'GET' then item
        when 'PATCH'
          check_lens_transform!(json['transform'], 'transform')
          save_lens(item.merge(json.except('identifier', 'id', 'projectId', 'createdAt', 'updatedAt')))
        when 'DELETE'
          @state.lenses.delete(item['identifier'])
          {}
        else route_not_found!(method, parts)
        end
      end

      def canonical(value)
        case value
        when Hash then value.sort_by { |key, _| key }.to_h { |key, item| [key, canonical(item)] }
        when Array then value.map { |item| canonical(item) }
        else value
        end
      end

      # The project's uploaders, oldest first unless `sort` says otherwise.
      def uploader_page(query)
        items = @uploaders.values
        page(items, query, JSON.generate(['uploaders', @project_id]),
             default: { 'field' => 'createdAt', 'direction' => 'asc' })
      end

      def find_uploader_by_id(uploader_id)
        @uploaders.values.find { |item| item['id'] == uploader_id } || fail!(ErrorCodes::UPLOADER_NOT_FOUND)
      end

      UPLOADER_DEFINITION_KEYS = %w[
        key name access enabled allowedContentTypes maxSizeInBytes byType folderId policyId visibility
        processingOptions revealDecision allowOverwrite dailyUploadLimit
      ].freeze
      private_constant :UPLOADER_DEFINITION_KEYS

      def parse_uploader_definition(definition, path, allow_revision:)
        invalid!('validation/invalid-type', path, definition) unless definition.is_a?(Hash)
        allowed_keys = (allow_revision ? ['revision'] : []) + UPLOADER_DEFINITION_KEYS
        reject_unknown_keys(definition, path, allowed_keys)
        check_processing_options(definition['processingOptions'], path.empty? ? 'processingOptions' : "#{path}.processingOptions")
        check_uploader_by_type(definition['byType'], path.empty? ? 'byType' : "#{path}.byType")
        check_uploader_names(definition, path)
        values = uploader_values(definition)
        limited = ![nil, 0].include?(values['dailyUploadLimit'])
        fail!(ErrorCodes::UPLOADER_DAILY_LIMIT_REQUIRED) if values['access'] == 'anyone' && !limited
        values
      end

      def create_uploader(json)
        values = parse_uploader_definition(json, '', allow_revision: false)
        fail!(ErrorCodes::UPLOADER_KEY_TAKEN, details: { 'key' => values['key'] }) if @uploaders.key?(values['key'])

        respond(201, deep_copy(save_uploader(nil, values)))
      end

      def update_uploader(uploader_id, json)
        existing = find_uploader_by_id(uploader_id)
        reject_unknown_keys(json, '', ['revision'] + (UPLOADER_DEFINITION_KEYS - ['key']))
        if json.key?('revision') && json['revision'] != existing['revision']
          fail!(ErrorCodes::UPLOADER_REVISION_CONFLICT, details: { 'key' => existing['key'], 'revision' => existing['revision'] })
        end
        merged = existing.slice(*UPLOADER_DEFINITION_KEYS).merge(json.slice(*(UPLOADER_DEFINITION_KEYS - ['key'])))
        values = parse_uploader_definition(merged, '', allow_revision: false)
        save_uploader(existing, values)
      end

      # Like the API: every uploader's revision and settings are checked before any is saved, and the
      # stored uploaders come back in the order sent.
      def ensure_uploaders(json)
        definitions = json['uploaders']
        invalid!('validation/invalid-type', 'uploaders', MockValidation.at(json, 'uploaders')) unless definitions.is_a?(Array)
        invalid!('validation/too-small', 'uploaders', definitions) if definitions.empty?

        plans = definitions.each_with_index.map do |definition, index|
          values = parse_uploader_definition(definition, "uploaders.#{index}", allow_revision: true)
          existing = @uploaders[values['key']]
          stored = existing ? existing['revision'] : 0
          if definition.key?('revision') && definition['revision'] != stored
            fail!(ErrorCodes::UPLOADER_REVISION_CONFLICT, details: { 'key' => values['key'], 'revision' => stored })
          end
          [existing, values]
        end
        { 'uploaders' => plans.map { |existing, values| save_uploader(existing, values) } }
      end

      def check_uploader_by_type(by_type, path)
        return if by_type.nil?

        check_object(by_type, path).each do |type, settings|
          invalid!('validation/invalid-value', "#{path}.#{type}", settings) unless Internal::FileTypes.valid?(file_type(type))
          reject_unknown_keys(check_object(settings, "#{path}.#{type}"), "#{path}.#{type}", %w[maxSizeInBytes])
        end
      end

      # A file type as the API stores it.
      def file_type(value) = value.is_a?(String) ? value.strip.downcase : value

      # The stored values a definition sets: fields left out take their defaults, and file types
      # without settings are dropped.
      def uploader_values(definition)
        given = ->(field, default = nil) { definition[field].nil? ? default : definition[field] }
        allowed = Array(definition['allowedContentTypes']).map { |type| file_type(type) }.uniq
        by_type = (definition['byType'] || {}).reject { |_, settings| settings.empty? }.transform_keys { |type| file_type(type) }
        { 'key' => definition['key'], 'name' => definition['name'],
          'access' => given.call('access', 'token'),
          'enabled' => given.call('enabled', true), 'allowedContentTypes' => allowed.empty? ? nil : allowed,
          'maxSizeInBytes' => given.call('maxSizeInBytes'),
          'byType' => by_type.empty? ? nil : by_type, 'folderId' => given.call('folderId'),
          'policyId' => given.call('policyId'), 'visibility' => given.call('visibility', 'private'),
          'processingOptions' => given.call('processingOptions'), 'revealDecision' => given.call('revealDecision', false),
          'allowOverwrite' => given.call('allowOverwrite', false), 'dailyUploadLimit' => given.call('dailyUploadLimit') }
      end

      # Saves an uploader's values under its key; an unchanged uploader keeps its revision.
      def save_uploader(existing, values)
        return existing if existing && canonical(existing.slice(*values.keys)) == canonical(values)

        now = @now.call
        @uploaders[values['key']] =
          { 'id' => existing ? existing['id'] : @create_id.call('upl'), 'projectId' => @project_id, 'createdByUserId' => nil,
            **values, 'revision' => (existing ? existing['revision'] : 0) + 1,
            'createdAt' => existing ? existing['createdAt'] : now, 'updatedAt' => now }
      end

      # GET, PATCH and DELETE /uploaders/:id.
      def uploader(method, parts, json)
        route_not_found!(method, parts) unless parts.size == 2
        case method
        when 'GET' then find_uploader_by_id(parts[1])
        when 'PATCH' then update_uploader(parts[1], json)
        when 'DELETE'
          item = find_uploader_by_id(parts[1])
          @uploaders.delete(item['key'])
          {}
        else route_not_found!(method, parts)
        end
      end

      def show_project_settings
        settings = {
          'retainContent' => true, 'blockUnmoderatedAssets' => true, 'trashRetentionDays' => 30,
          'storeSensitiveMetadata' => false, 'streamingEnabled' => false, 'streamingMaxResolution' => '2160p',
          'autoTaggingEnabled' => false, 'aiMediaSearchEnabled' => false, 'remoteUrlRule' => nil, 'origins' => [],
          'defaultFolderId' => nil, 'humanCheck' => 'invisible', 'nativeApps' => false, 'allowUploadsFromAnyOrigin' => false
        }.merge(@project_settings)
        settings['discussions'] = resolve_discussion_settings(@project_settings['discussions'])
        settings['theme'] = resolve_site_theme(@project_settings['theme'])
        settings['humanReview'] = { 'allowedSamplePercent' => 0, 'restrictedSamplePercent' => 0, 'uncertaintyMarginPercent' => 0,
                                    'reviewMissingEvidence' => false }.merge(@project_settings['humanReview'] || {})
        # Like the API, which merges what is stored with the defaults member by member.
        settings['authorRules'] = merge_patch(DEFAULT_AUTHOR_RULES, @project_settings['authorRules'] || {})
        settings['authorSignals'] = merge_patch(DEFAULT_AUTHOR_SIGNALS, @project_settings['authorSignals'] || {})
        { 'projectId' => @project_id, 'revision' => @settings_revision, 'avatarUploaderId' => nil,
          'attachmentUploaderId' => nil, 'settings' => settings }
      end

      def show_project_usage(query)
        reject_unknown_keys(query, '', %w[period])
        period_kind = query['period'] || 'month'
        check_enum(period_kind, 'period', USAGE_PERIODS) if query.key?('period')
        now_ms = @now.call
        current = Time.at(0, now_ms, :millisecond).utc
        start_ms, end_ms = usage_period_bounds(period_kind, current, now_ms)
        today = current.strftime('%Y-%m-%d')
        counts = usage_counts
        meters = %w[
          asset_search asset_media_search_indexing asset_storage_mb_hours asset_read image_transformed
          website_ingestion text_classification_tokens image_classification ocr_classification stream_encoding_minutes
        ].map { |name| usage_meter(name, counts.fetch(name, 0), today) }
        { 'projectId' => @project_id, 'period' => { 'kind' => period_kind, 'start' => start_ms, 'end' => end_ms },
          'updatedAt' => now_ms, 'meters' => meters }
      end

      def usage_period_bounds(period_kind, current, now_ms)
        if period_kind == 'year'
          prev_year = current.year - 1
          day = [current.day, Date.new(prev_year, current.month, -1).day].min
          return [Time.utc(prev_year, current.month, day).to_i * 1000, now_ms]
        end

        next_year, next_month = current.month == 12 ? [current.year + 1, 1] : [current.year, current.month + 1]
        [Time.utc(current.year, current.month, 1).to_i * 1000, (Time.utc(next_year, next_month, 1).to_i * 1000) - 1]
      end

      def usage_counts
        assets = project_assets
        {
          'image_classification' => assets.count { |item| item['type'] == 'image' },
          'text_classification_tokens' => assets.count { |item| item['type'] == 'plaintext-document' }
        }
      end

      def usage_meter(name, quantity, today)
        { 'meter' => name, 'quantity' => quantity,
          'daily' => quantity.positive? ? [{ 'date' => today, 'quantity' => quantity }] : [] }
      end

      # A revision to check, from a body or the query; none refuses nothing.
      def check_settings_revision(revision)
        return if revision.nil? || revision.to_s == @settings_revision.to_s

        fail!(ErrorCodes::PROJECT_SETTINGS_REVISION_CONFLICT)
      end

      # Like the API's schema: an uploader's `key` is 1 or more characters and its `name` isn't empty.
      def check_uploader_names(definition, path)
        prefix = path.empty? ? '' : "#{path}."
        key = MockValidation.at(definition, 'key')
        invalid!('validation/invalid-type', "#{prefix}key", key) unless key.is_a?(String)
        invalid!('validation/too-small', "#{prefix}key", key) if key.empty?
        check_sane_name("#{prefix}name", MockValidation.at(definition, 'name'))
      end

      # Replaces the settings: those left out return to their defaults. A real change bumps the revision.
      def replace_project_settings(json)
        check_settings_revision(json['revision'])
        settings = check_object(MockValidation.at(json, 'settings'), 'settings').dup
        origins = settings.key?('origins') ? check_site_origins(settings['origins'], 'settings.origins') : nil
        check_project_folder_id(settings['defaultFolderId'], 'settings.defaultFolderId') if settings.key?('defaultFolderId')
        check_enum(settings['humanCheck'], 'settings.humanCheck', HUMAN_CHECK_MODES) if settings.key?('humanCheck')
        if settings.key?('streamingMaxResolution')
          check_enum(settings['streamingMaxResolution'], 'settings.streamingMaxResolution', STREAM_MAX_RESOLUTIONS)
        end
        check_native_apps(settings['nativeApps'], 'settings.nativeApps') if settings.key?('nativeApps')
        if settings.key?('allowUploadsFromAnyOrigin')
          check_native_apps(settings['allowUploadsFromAnyOrigin'],
                            'settings.allowUploadsFromAnyOrigin')
        end
        discussions = settings.key?('discussions') ? check_discussion_settings(settings['discussions'], 'settings.discussions') : nil
        theme = settings.key?('theme') ? check_site_theme(settings['theme'], 'settings.theme') : nil

        before = show_project_settings['settings']
        previous = @project_settings
        settings['origins'] = origins if origins
        settings['discussions'] = resolve_discussion_settings(discussions) if discussions
        settings['theme'] = resolve_site_theme(theme) if theme
        @project_settings = settings
        if show_project_settings['settings'] == before
          @project_settings = previous
        else
          @settings_revision += 1
        end
        show_project_settings
      end

      # Like the API: the merge patch applies to the current settings, defaults included, and `nil`
      # returns a setting to its default.
      def update_project_settings(json)
        check_settings_revision(json['revision'])
        settings = check_object(MockValidation.at(json, 'settings'), 'settings')
        check_site_origins(settings['origins'], 'settings.origins') unless settings['origins'].nil?
        check_project_folder_id(settings['defaultFolderId'], 'settings.defaultFolderId') if settings.key?('defaultFolderId')
        check_enum(settings['humanCheck'], 'settings.humanCheck', HUMAN_CHECK_MODES) unless settings['humanCheck'].nil?
        unless settings['streamingMaxResolution'].nil?
          check_enum(settings['streamingMaxResolution'], 'settings.streamingMaxResolution', STREAM_MAX_RESOLUTIONS)
        end
        check_native_apps(settings['nativeApps'], 'settings.nativeApps') unless settings['nativeApps'].nil?
        unless settings['allowUploadsFromAnyOrigin'].nil?
          check_native_apps(settings['allowUploadsFromAnyOrigin'],
                            'settings.allowUploadsFromAnyOrigin')
        end
        check_discussion_settings(settings['discussions'], 'settings.discussions') unless settings['discussions'].nil?
        check_site_theme(settings['theme'], 'settings.theme') unless settings['theme'].nil?

        merged = normalize_patched_project_settings(merge_patch(show_project_settings['settings'], settings))
        replace_project_settings(json.merge('settings' => merged))
      end

      def normalize_patched_project_settings(value)
        return value unless value.is_a?(Hash)

        copy = value.dup
        if copy['discussions'].is_a?(Hash)
          disc = copy['discussions']
          copy['discussions'] = disc.merge('closeAfterDays' => disc['closeAfterDays'])
        end
        if copy['theme'].is_a?(Hash)
          theme = copy['theme'].dup
          theme['radius'] = nil unless theme.key?('radius')
          theme['fontFamily'] = nil unless theme.key?('fontFamily')
          SITE_THEME_SCHEMES.each do |scheme|
            theme[scheme] = DEFAULT_SITE_THEME_PALETTE.merge(theme[scheme]) if theme[scheme].is_a?(Hash)
          end
          copy['theme'] = theme
        end
        copy
      end

      # `patch` applied to `target` as a JSON Merge Patch (RFC 7396): objects merge member by member
      # at every level, `nil` removes a member and anything else replaces it.
      def merge_patch(target, patch)
        return deep_copy(patch) unless patch.is_a?(Hash)

        merged = target.is_a?(Hash) ? deep_copy(target) : {}
        patch.each do |key, value|
          if value.nil?
            merged.delete(key)
          else
            merged[key] = merge_patch(merged[key], value)
          end
        end
        merged
      end

      def normalize_metadata_field(raw, path = '')
        prefix = path.empty? ? '' : "#{path}."
        id = check_text(MockValidation.at(raw, 'id'), "#{prefix}id", 1, 128)
        invalid!('validation/invalid-format', "#{prefix}id", id) unless id.match?(/\A[a-zA-Z][a-zA-Z0-9._-]*\z/)
        title = check_text(MockValidation.at(raw, 'title'), "#{prefix}title", 1, 100)
        description = raw['description'].nil? ? nil : check_text(raw['description'], "#{prefix}description", 0, 500)
        type = MockValidation.at(raw, 'type')
        check_enum(type, "#{prefix}type", METADATA_FIELD_TYPES)
        allowed = raw['allowedValues'].nil? ? nil : check_allowed_values(raw['allowedValues'], "#{prefix}allowedValues")
        icon = raw['icon'].nil? ? 'tag' : raw['icon']
        check_enum(icon, "#{prefix}icon", METADATA_FIELD_ICONS)
        color = raw['color'].nil? ? '#64748b' : raw['color']
        invalid!('validation/invalid-type', "#{prefix}color", color) unless color.is_a?(String)
        invalid!('validation/invalid-format', "#{prefix}color", color) unless color.match?(/\A#[0-9a-fA-F]{6}\z/)
        # Only a `select` field lists its allowed values, and it must.
        invalid!('validation/invalid-value', "#{prefix}allowedValues", allowed) if (type == 'select') == allowed.nil?
        { 'id' => id, 'title' => title, 'type' => type, 'icon' => icon, 'color' => color }
          .merge(description.nil? ? {} : { 'description' => description })
          .merge(allowed.nil? ? {} : { 'allowedValues' => allowed })
      end

      # The values a `select` metadata field takes: 1 to 100, each once.
      def check_allowed_values(value, path)
        invalid!('validation/invalid-type', path, value) unless value.is_a?(Array)
        values = value.each_with_index.map { |item, index| check_text(item, "#{path}.#{index}", 1, 100) }
        invalid!('validation/too-small', path, values) if values.empty?
        invalid!('validation/too-big', path, values) if values.size > 100
        invalid!('validation/invalid-value', path, values) if values.uniq.size != values.size
        values
      end

      def show_metadata_fields = { 'projectId' => @project_id, 'revision' => @settings_revision, 'fields' => @metadata_fields }

      def retrieve_metadata_field(field_id)
        @metadata_fields.find { |field| field['id'] == field_id } ||
          fail!(ErrorCodes::METADATA_FIELD_NOT_FOUND, details: { 'fieldId' => field_id })
      end

      def create_metadata_field(json)
        reject_unknown_keys(json, '', %w[revision id title description type allowedValues icon color])
        check_settings_revision(json['revision'])
        created = normalize_metadata_field(json)
        if @metadata_fields.any? { |field| field['id'] == created['id'] }
          fail!(ErrorCodes::METADATA_FIELD_ALREADY_EXISTS, details: { 'fieldId' => created['id'] })
        end
        @metadata_fields += [created]
        @settings_revision += 1
        respond(201, deep_copy(created))
      end

      def update_metadata_field(field_id, json)
        reject_unknown_keys(json, '', %w[revision title description type allowedValues icon color])
        index = @metadata_fields.index { |field| field['id'] == field_id }
        fail!(ErrorCodes::METADATA_FIELD_NOT_FOUND, details: { 'fieldId' => field_id }) unless index
        check_settings_revision(json['revision'])
        existing = @metadata_fields[index]
        description = json.key?('description') ? json['description'] : existing['description']
        # A field that stops being a `select` loses its list.
        kept = json.fetch('type', existing['type']) == 'select' ? existing : existing.except('allowedValues')
        merged = normalize_metadata_field(kept.merge(json.slice('title', 'type', 'allowedValues', 'icon', 'color'))
                                              .merge('description' => description))
        if canonical(merged) != canonical(existing)
          @metadata_fields = @metadata_fields.each_with_index.map { |entry, idx| idx == index ? merged : entry }
          @settings_revision += 1
        end
        merged
      end

      # Creates or replaces fields by ID, keeping the others in order. A real change bumps the revision.
      def ensure_metadata_fields(json)
        check_settings_revision(json['revision'])
        raw_fields = json['fields']
        invalid!('validation/invalid-type', 'fields', MockValidation.at(json, 'fields')) unless raw_fields.is_a?(Array)
        invalid!('validation/too-small', 'fields', raw_fields) if raw_fields.empty?

        fields = raw_fields.each_with_index.map { |field, index| normalize_metadata_field(field, "fields.#{index}") }
        by_id = fields.to_h { |field| [field['id'], field] }
        known = @metadata_fields.map { |field| field['id'] }
        merged = @metadata_fields.map { |field| by_id.fetch(field['id'], field) } + fields.reject { |field| known.include?(field['id']) }
        unless merged == @metadata_fields
          @metadata_fields = merged
          @settings_revision += 1
        end
        show_metadata_fields
      end

      def delete_metadata_field(field_id, query)
        check_count('revision', sent_query('revision', nil)) if query.key?('revision')
        kept = @metadata_fields.reject { |field| field['id'] == field_id }
        fail!(ErrorCodes::METADATA_FIELD_NOT_FOUND, details: { 'fieldId' => field_id }) if kept.size == @metadata_fields.size

        check_settings_revision(query['revision'])
        @metadata_fields = kept
        @settings_revision += 1
        show_metadata_fields
      end

      # Keyword search like the API: every whitespace-separated token (case-insensitive, at most 8
      # distinct) must match some field (name, tags, autoTags and altText at the start of a word,
      # the others anywhere), including the asset's own text while its content is stored. Results
      # rank by the API's score, then newest first.
      def search(query)
        text = check_search_query(query)
        size = query.key?('pageSize') ? MockJsNumber.read(sent_query('pageSize', nil)) : 10
        limit = check_range(size, 'pageSize', MAX_SEARCH_PAGE_SIZE)
        mode = query.fetch('mode', 'hybrid')
        invalid!('validation/invalid-value', 'mode', mode) unless %w[keyword semantic hybrid].include?(mode)
        subtree = search_folder_subtree(query['folderId'])
        accept = parse_accept(query['accept'])
        decision = query['decision']
        invalid!('validation/invalid-value', 'decision', decision) if query.key?('decision') && !MODERATION_STATUSES.include?(decision)
        cursor_filter = [text, mode, query['uploaderId'], query['folderId'], query['accept'], decision]
        offset = decode_search_cursor(query, cursor_filter)
        all_items = search_matching_assets(text, query, subtree, accept, decision)
        page_items = all_items.slice(offset, limit) || []
        has_more = offset + limit < all_items.length
        next_cursor = has_more ? encode_search_cursor([offset + limit, *cursor_filter]) : nil
        { 'query' => text, 'items' => page_items, 'semanticStatus' => 'disabled', 'nextCursor' => next_cursor,
          'hasMore' => has_more }
      end

      def check_search_query(query)
        text = MockValidation.at(query, 'query')
        invalid!('validation/invalid-type', 'query', text) unless text.is_a?(String)
        text = text.strip
        invalid!('validation/too-small', 'query', text) if text.empty?
        invalid!('validation/too-big', 'query', text) if text.length > MAX_SEARCH_QUERY_LENGTH
        text
      end

      def search_folder_subtree(folder_id)
        return nil unless folder_id && !folder_id.empty?

        check_folder(folder_id)
        ids = Set[folder_id]
        loop do
          added = project_folders.select { |folder| ids.include?(folder['parentId']) && !ids.include?(folder['id']) }
          break if added.empty?

          added.each { |folder| ids << folder['id'] }
        end
        ids
      end

      def parse_accept(raw_accept)
        return nil unless raw_accept && !raw_accept.empty?

        raw_accept.split(',').map { |part| part.strip.downcase }.reject(&:empty?)
      end

      # Whether a file of a MIME type is of any of the file types, or none were asked for.
      def accepts?(types, format)
        types.nil? || types.any? { |type| Internal::FileTypes.match?(type, format) }
      end

      def encode_search_cursor(parts)
        [JSON.generate(parts)].pack('m0').tr('+/', '-_').delete('=')
      end

      def decode_search_cursor(query, expected)
        return 0 unless query.key?('cursor')

        raw = query['cursor']
        fail!(ErrorCodes::CURSOR_INVALID) unless raw.is_a?(String) && !raw.empty? && raw.length <= 2048
        padded = raw.tr('-_', '+/') + ('=' * ((4 - (raw.length % 4)) % 4))
        parsed = JSON.parse(padded.unpack1('m0').force_encoding(Encoding::UTF_8))
        valid = parsed.is_a?(Array) && parsed.length == expected.length + 1 && parsed[0].is_a?(Integer) && parsed[0] >= 1 &&
                parsed[1..] == expected
        fail!(ErrorCodes::CURSOR_INVALID) unless valid
        parsed[0]
      rescue ArgumentError, JSON::ParserError, EncodingError
        fail!(ErrorCodes::CURSOR_INVALID)
      end

      def search_matching_assets(text, query, subtree, accept, decision)
        normalized = text.downcase
        tokens = normalized.split(/\s+/).uniq.first(MAX_SEARCH_TOKENS)
        items = project_assets.filter_map do |item|
          next unless search_candidate?(item, query, subtree, accept, decision)

          values = SEARCH_FIELDS.to_h do |field, path|
            value = item.dig(*path)
            value = 'pending' if value.nil? && field == 'classification.moderation.decision'
            [field, Array(value).join(' ').downcase]
          end
          values['content.extractedText'] = retained_text(item).downcase
          next unless tokens.all? { |token| values.any? { |field, value| search_match?(field, value, token) } }

          fields = values.filter_map { |field, value| field if tokens.any? { |token| search_match?(field, value, token) } }
          { 'asset' => item, 'score' => search_score(values, normalized), 'matchedFields' => fields }
        end
        items.each_with_index.sort_by { |result, index| [-result['score'], -result['asset']['createdAt'].to_i, index] }.map(&:first)
      end

      def search_candidate?(item, query, subtree, accept, decision)
        return false unless from_uploader?(item, query)
        return false if subtree && (!item['folderId'] || !subtree.include?(item['folderId']))
        return false unless accepts?(accept, item.dig('content', 'format'))

        decision.nil? || (item.dig('classification', 'moderation', 'decision') || 'pending') == decision
      end

      # The API's keyword score for the whole normalized query.
      def search_score(values, query)
        id, external_id, name = values.values_at('id', 'externalId', 'name')
        if id == query then 1000
        elsif external_id == query then 950
        elsif name == query then 900
        elsif id.start_with?(query) then 800
        elsif external_id.start_with?(query) then 750
        elsif name.start_with?(query) then 700
        elsif starts_word?(name, query) then 600
        elsif starts_word?(values['tags'], query) then 500
        elsif starts_word?(values['autoTags'], query) then 450
        else 100
        end
      end

      # Whether `token` matches the field: at the start of a word of a word field, anywhere in others.
      def search_match?(field, value, token)
        SEARCH_WORD_FIELDS.include?(field) ? starts_word?(value, token) : value.include?(token)
      end

      # Whether `token` starts a word of `value`: at its start, or after one of {SEARCH_WORD_BREAKS}.
      def starts_word?(value, token)
        index = value.index(token)
        while index
          return true if index.zero? || SEARCH_WORD_BREAKS.include?(value[index - 1])

          index = value.index(token, index + 1)
        end
        false
      end

      def kind(mime, url)
        return url_asset_type(url) if url

        mime = mime_type(mime)
        return 'website' if WEBSITE_TYPES.include?(mime)
        return mime.split('/').first if mime.start_with?('image/', 'video/', 'audio/')
        return 'plaintext-document' if mime.start_with?('text/')
        return 'multimedia-document' if mime.include?('pdf') || mime.include?('document')

        'file'
      end

      # A URL upload's type: the type of its path's file extension ({MOCK_URL_EXTENSION_TYPES}),
      # compared lower-case without the query or fragment, or `website` for any other extension or
      # none. The mock fetches only URLs {#serve_url} registered, so for any other URL the extension
      # stands in for the fetched content's type.
      def url_asset_type(url)
        path = begin
          URI.parse(url.to_s).path.to_s
        rescue URI::InvalidURIError
          url.to_s.split(/[?#]/, 2).first.to_s
        end
        segment = path.split('/', -1).last.to_s
        dot = segment.rindex('.')
        dot ? MOCK_URL_EXTENSION_TYPES.fetch(segment[(dot + 1)..].downcase, 'website') : 'website'
      end

      def create_asset(options, queue, url: nil, data: nil, open: false, type: nil)
        asset = new_asset(options, url: url, data: data, open: open, type: type)
        author = touch_author(asset)
        if data
          @state.content[asset['id']] = { 'type' => options['contentType'].to_s, 'parts' => { 1 => data } }
          asset['content'].merge!(rendering(asset, false)) unless open
        end
        response = open ? asset : upload_completed(asset, queue, data)
        author ? response.merge('author' => author) : response
      end

      # The asset an upload stores, before its content and moderation. A bundle's sub-asset takes its
      # bundle's folder, visibility and author ({#as_bundle_sub_asset}).
      def new_asset(options, url:, data:, open:, type:)
        options = as_bundle_sub_asset(options) if options['parentId']
        check_upload(options)
        if options['folder'] && !options['parentId']
          options = options.merge('folderId' => folder_at_path(options['folder']))
        elsif options['folderId']
          check_folder(options['folderId'])
        end
        external_id, version_external_id = resolve_overwrite_external_id(options)
        now = @now.call
        mime = options['contentType'].to_s
        processing = (options['processingOptions'] || {}).dup
        processing['retainContent'] = show_project_settings['settings']['retainContent'] if processing['retainContent'].nil?
        keep = processing.is_a?(Hash) && processing['retainContent'] == true
        context = used_context(options['context'])
        # Fields the API returns as null when they are not set.
        asset = { 'id' => @create_id.call('asset'), 'projectId' => @project_id, 'parentId' => options['parentId'], 'parentPages' => [],
                  'folderId' => options['folderId'], 'uploaderId' => options['uploaderId'], 'policyId' => options['policyId'],
                  'trashedAt' => nil, 'versionExternalId' => version_external_id, 'previousAssetId' => nil,
                  'replacedByAssetId' => nil, 'createdAt' => now, 'updatedAt' => now, 'name' => options['name'],
                  'externalId' => external_id, 'externalUrl' => url || options['externalUrl'],
                  'type' => type || kind(mime, url), 'metadata' => clean_metadata(options['metadata']), 'authorId' => options['authorId'],
                  # Like the API, only the posts CalmLens uses are kept, and only while the content is held.
                  'context' => context, 'tags' => options['tags'] || [],
                  # Like the API, automatic tags and alt text are empty until automatic tagging runs,
                  # which the mock does when the asset is decided ({#with_auto_tags}).
                  'autoTags' => [], 'altText' => normalized_alt_text(options['altText']),
                  'autoTaggingStatus' => asks_for_auto_tagging?(processing) ? 'pending' : nil,
                  'visibility' => options.fetch('visibility', 'private'),
                  # Set as the asset's events are added (add_event).
                  'sequence' => 0,
                  # Set for a bundle ({#create_bundle}).
                  'bundle' => nil,
                  **sections(now: now, open: open, keep: keep, format: mime, size: data&.bytesize) }
        @state.assets[asset['id']] = asset
        @processing_options[asset['id']] = processing
        asset
      end

      # The status an upload's own response (never the stored asset) reports for its author, like
      # the API's (UploadAuthor.ts, `statusOf`): `active` for an author not seen before, and once a
      # status's `statusUntil` has passed.
      def upload_author(author_id)
        stored = @state.authors[author_id]
        if stored.nil? || (stored['statusUntil'] && stored['statusUntil'] <= @now.call)
          return { 'status' => 'active', 'statusUntil' => nil }
        end

        { 'status' => stored['status'], 'statusUntil' => stored['statusUntil'] }
      end

      def sections(now:, open:, keep:, format:, size:)
        {
          'content' => { 'status' => keep ? 'stored' : 'temporary', 'removalReason' => nil, 'updatedAt' => now,
                         'safetyHold' => nil, 'format' => format.empty? ? nil : format, 'extension' => nil,
                         # The mock decodes nothing, so the file's own details are unknown, and like
                         # the API, the rendered file and preview come with processing.
                         'sizeInBytes' => size, 'checksums' => nil, 'width' => nil, 'height' => nil,
                         'durationSeconds' => nil, 'pageCount' => nil, 'perceptualHash' => nil,
                         'perceptualHashQuality' => nil, 'metadata' => nil, 'extractedText' => nil, 'maskedText' => nil, **NO_RENDERING },
          # Like the API, only an open upload counts the parts received.
          'upload' => { 'status' => open ? 'uploading' : 'completed', 'updatedAt' => now, 'partsReceived' => open ? 1 : nil,
                        'expiresAt' => open ? now + UPLOAD_EXPIRY_MS : nil },
          'classification' => { 'status' => open ? 'queued' : 'processing', 'failureReason' => nil, 'updatedAt' => now,
                                # The mock never reads test inputs.
                                'completedAt' => nil, 'progress' => nil, 'testInput' => false,
                                # Like the API, moderation's results are null until it decides, and a
                                # feature's result is null until it has run.
                                'moderation' => { 'decision' => nil, 'history' => [], 'decidedBy' => nil,
                                                  'flaggedCategories' => [], 'masked' => false, 'automated' => nil, 'review' => nil,
                                                  'pendingReview' => nil, 'regions' => [],
                                                  'raw' => nil, 'timeline' => nil },
                                'ocr' => nil, 'linkDetection' => nil }
        }
      end

      # A whole file in one request: its type, then its size within the type's one-request limit.
      def create_whole(fields, data, queue)
        existing = existing_asset(fields)
        return existing if existing

        check_upload(fields)
        MockUploadLimits.check(fields['contentType'], data.bytesize, in_parts: false)
        create_asset(fields, queue, data: data)
      end

      # Like the API: a declared `sizeInBytes` must be the size of the bytes sent.
      def check_declared_size(declared, data)
        return if declared.nil? || declared == data.to_s.bytesize

        fail!(ErrorCodes::UPLOAD_PAYLOAD_INVALID, 'sizeInBytes must match the upload payload size')
      end

      # Like the API: the parts may not overshoot a declared total, and must reach it at the end.
      def total_size_error(total, received, final)
        return if total.nil?

        ErrorCodes::UPLOAD_SIZE_MISMATCH if received > total || (final && received != total)
      end

      def check_part_size(size, final)
        return if final || size >= MIN_PART

        fail!(ErrorCodes::UPLOAD_PAYLOAD_INVALID, 'Multipart upload parts must be at least 5MiB except the final part.')
      end

      # `POST .../assets` as the API reads it. Asset fields in the query are refused; then the
      # `X-CalmLens-Upload` header picks the body: absent is JSON (text, a first text part or a URL),
      # `content` an upload form with a whole file and `part` one with a first part.
      def create_upload(request)
        query, json, body, upload = request.values_at(:query, :json, :body, :upload)
        in_query = Assets::UPLOAD_OPTION_KEYS.select { |key| query.key?(key) }
        unless in_query.empty?
          fail!(ErrorCodes::UPLOAD_OPTIONS_IN_QUERY, "Send the asset's fields in the request body, not in the query string",
                details: { 'fields' => in_query })
        end
        queue = query['wait'] == false
        if upload.nil?
          return create_bundle(json) if json.key?('type')

          # Like the API, a bundle's sub-assets are always queued: their bundle answers for them.
          queue = true if bundle_sub_asset?(json)
          return create_from_json(json, queue)
        end

        route_not_found!('POST', ['assets']) unless %w[content part].include?(upload)

        read_counts(query, %w[partNumber sizeInBytes totalSizeInBytes])
        options, bytes = form_fields(body, request[:content_type])
        queue = true if bundle_sub_asset?(options)
        fields = options.merge('contentType' => query['contentType'])
        if upload == 'content'
          check_declared_size(query['sizeInBytes'], bytes)
          check_sha256(sent_sha256(query, 'sha256'), 'part', bytes)
          return create_whole(apply_uploader(fields, bytes), bytes, queue)
        end

        start_multipart(apply_uploader(fields.merge(query.slice('isFinal', 'totalSizeInBytes')), bytes), bytes, queue,
                        number: query.fetch('partNumber', 1), declared: query['sizeInBytes'],
                        checksum: sent_sha256(query, 'sha256'), total_checksum: sent_sha256(query, 'totalSha256'),
                        parallel: query['parallelParts'] == true)
      end

      # The checksum the query sends as `name`, in lower case, or nil.
      def sent_sha256(query, name)
        sent = sent_query(name, nil) if query.key?(name)
        return if sent.nil?

        invalid!('validation/invalid-format', name, sent) unless sent.to_s.match?(/\A[0-9a-fA-F]{64}\z/)
        sent.downcase
      end

      # Refuses bytes that don't have the checksum sent with them, when one was. `scope` is `part` or `file`.
      def check_sha256(expected, scope, bytes)
        return if expected.nil?

        received = Digest::SHA256.hexdigest(bytes.to_s)
        return if received == expected

        fail!(ErrorCodes::UPLOAD_CHECKSUM_MISMATCH, details: { 'scope' => scope, 'expected' => expected, 'received' => received })
      end

      # `type: "bundle"` as the API creates one (privatePostUploadAsset.ts): an open bundle with no
      # content, queued until it is completed, that can't be a sub-asset of another.
      def create_bundle(json)
        invalid!('validation/invalid-value', 'type', json['type']) unless json['type'] == 'bundle'
        invalid!('validation/invalid-type', 'name', MockValidation.at(json, 'name')) unless json['name'].is_a?(String)
        fail!(ErrorCodes::BUNDLE_NESTED) unless json['parentId'].nil?

        fields = apply_uploader(json.except('type'))
        existing_asset(fields, whole: false)
        asset = new_asset(fields, url: nil, data: nil, open: false, type: 'bundle')
        asset['bundle'] = { 'status' => 'open', 'expiresAt' => asset['createdAt'] + BUNDLE_OPEN_MS }
        # An open bundle waits until it is completed.
        asset['classification']['status'] = 'queued'
        author = touch_author(asset)
        uploaded_event(asset)
        author ? asset.merge('author' => author) : asset
      end

      # Whether an upload joins a bundle as one of its sub-assets, raising the API's refusal when the
      # bundle can't take it. As the API takes a sub-asset (Bundles.ts, resolveBundleForSubAsset): the
      # project's bundle `parentId` names, still open, with room for another sub-asset; the fields the
      # upload sent (`sent`) may not set its external ID, overwrite, returnExisting, folder, visibility
      # or policy.
      def bundle_sub_asset?(sent)
        parent_id = sent['parentId']
        return false if parent_id.nil?

        check_return_existing(sent)
        invalid!('validation/invalid-type', 'parentId', parent_id) unless parent_id.is_a?(String)
        invalid!('validation/invalid-format', 'parentId', parent_id) if parent_id.empty?
        bundle = own_asset(parent_id)
        fail!(ErrorCodes::ASSET_NOT_FOUND, details: { 'assetId' => parent_id }) unless bundle && !bundle['trashedAt']
        fail!(ErrorCodes::BUNDLE_NOT_A_BUNDLE) unless bundle['type'] == 'bundle'
        status = bundle.dig('bundle', 'status')
        fail!(ErrorCodes::BUNDLE_CLOSED, details: { 'status' => status }) unless status == 'open'
        if bundle_sub_assets(bundle).size >= MAX_BUNDLE_SUB_ASSETS
          fail!(ErrorCodes::BUNDLE_TOO_MANY_SUB_ASSETS, details: { 'limit' => MAX_BUNDLE_SUB_ASSETS })
        end
        field = BUNDLE_SUB_ASSET_FIELDS_NOT_ALLOWED.find { |name| !sent[name].nil? && sent[name] != false }
        fail!(ErrorCodes::BUNDLE_SUB_ASSET_FIELD_NOT_ALLOWED, details: { 'field' => field }) if field
        true
      end

      def bundle_sub_assets(bundle) = project_assets.select { |item| item['parentId'] == bundle['id'] }

      # A sub-asset's fields as it is stored: the bundle's folder, visibility and policy, and its author
      # unless the sub-asset names its own.
      def as_bundle_sub_asset(options)
        bundle = own_asset(options['parentId'])
        options.merge('folderId' => bundle['folderId'], 'visibility' => bundle['visibility'],
                      'policyId' => bundle['policyId'], 'authorId' => options['authorId'] || bundle['authorId'])
      end

      # `POST /assets/:assetId/complete`, as the API completes a bundle (Bundles.ts, completeBundle):
      # one that is still open and has a sub-asset. It takes no more sub-assets and is `processing` until its
      # decision, which the mock makes as for any processing asset ({#complete_processing}).
      def complete_bundle(item)
        fail!(ErrorCodes::BUNDLE_NOT_A_BUNDLE) unless item['type'] == 'bundle'
        status = item.dig('bundle', 'status')
        fail!(ErrorCodes::BUNDLE_CLOSED, details: { 'status' => status }) unless status == 'open'
        fail!(ErrorCodes::BUNDLE_EMPTY) if bundle_sub_assets(item).empty?

        now = @now.call
        item['bundle'] = item['bundle'].merge('status' => 'completed')
        item['classification'].merge!('status' => 'processing', 'updatedAt' => now)
        touch(item)
        if @completes_processing
          complete_bundle_children(item)
          moderate_stored(item, 'complete')
        end
        item
      end

      # An API-key upload through an uploader, as the API applies it: the uploader gives the
      # folder (else the one the upload names, else the project's default) and visibility, which the
      # upload can't change, and the processing options unless the upload sets its own, and refuses
      # types and sizes it doesn't accept. A server upload without one may name one of the
      # project's projects.
      def apply_uploader(fields, data = nil)
        check_processing_options(fields['processingOptions'])
        check_upload_folder(fields)
        find_policy(fields['policyId']) if fields['policyId'] && !fields['parentId']
        return fields unless fields['uploaderId']

        uploader = @uploaders.values.find { |item| item['id'] == fields['uploaderId'] }
        fail!(ErrorCodes::UPLOADER_NOT_FOUND) unless uploader
        fail!(ErrorCodes::UPLOADER_DISABLED) unless uploader['enabled']
        check_uploader_fields(uploader, fields)
        check_uploader_limits(uploader, fields, data)
        overrides = merge_patch({}, fields['processingOptions'] || {})
        default_folder = show_project_settings['settings']['defaultFolderId']
        fields.merge('folderId' => uploader['folderId'] || fields['folderId'] || default_folder,
                     'visibility' => uploader['visibility'],
                     'processingOptions' => merge_patch(uploader['processingOptions'], overrides))
      end

      def check_uploader_fields(uploader, fields)
        if uploader['folderId'] && fields['folderId'] && fields['folderId'] != uploader['folderId']
          fail!(ErrorCodes::UPLOADER_FIELD_NOT_ALLOWED, details: { 'field' => 'folderId' })
        end
        fail!(ErrorCodes::UPLOADER_FIELD_NOT_ALLOWED, details: { 'field' => 'folder' }) if uploader['folderId'] && fields['folder']
        if fields['visibility'] && fields['visibility'] != uploader['visibility']
          fail!(ErrorCodes::UPLOADER_FIELD_NOT_ALLOWED, details: { 'field' => 'visibility' })
        end
        # Like the API, replacing an asset by external ID is the uploader's to allow.
        return unless fields['overwrite'] && !uploader['allowOverwrite']

        fail!(ErrorCodes::UPLOADER_FIELD_NOT_ALLOWED, details: { 'field' => 'overwrite' })
      end

      def check_uploader_limits(uploader, fields, data)
        allowed = uploader['allowedContentTypes']
        type = fields['contentType']
        if type && !accepts?(allowed, type)
          fail!(ErrorCodes::UPLOAD_UNSUPPORTED_TYPE,
                details: { 'source' => 'uploader', 'contentType' => type, 'allowedContentTypes' => allowed })
        end
        limits = (uploader['byType'] || {}).transform_values { |settings| settings['maxSizeInBytes'] }
        limit = Internal::FileTypes.largest(limits, type) || uploader['maxSizeInBytes']
        size = fields['totalSizeInBytes'] || data&.bytesize
        fail!(ErrorCodes::UPLOAD_TOO_LARGE, details: { 'limitBytes' => limit, 'source' => 'uploader' }) if limit && size && size > limit
      end

      # A JSON create: text as `content` or a first `part` (`{ plainText, type }`), or a URL.
      def create_from_json(json, queue)
        invalid!('validation/invalid-type', 'name', MockValidation.at(json, 'name')) unless json['name'].is_a?(String)
        key = %w[content part].find { |name| json.key?(name) }
        return create_from_url(apply_uploader(json), queue) unless key

        text = json[key]
        # As the API does, `content` text without a type is `text/plain`; a part needs its type.
        text = text.merge('type' => 'text/plain') if key == 'content' && text.is_a?(Hash) && !text.key?('type')
        check_plain_text(key, text)
        fields = json.except('content', 'part', 'sizeInBytes', 'totalSizeInBytes').merge('contentType' => text['type'])
        data = text['plainText'].encode(Encoding::UTF_8).b
        return create_whole(apply_uploader(fields, data), data, queue) if key == 'content'

        number = text.key?('partNumber') ? check_count('part.partNumber', text['partNumber']) : 1
        sizes = %w[sizeInBytes totalSizeInBytes].to_h { |name| [name, json.key?(name) ? check_count(name, json[name]) : nil] }
        part = fields.merge('isFinal' => text['isFinal'] == true, 'totalSizeInBytes' => sizes['totalSizeInBytes'])
        start_multipart(apply_uploader(part, data), data, queue, number: number, declared: sizes['sizeInBytes'])
      end

      # Like the API's schema: JSON content is `{ plainText, type }`, and `content` text must hold
      # more than whitespace.
      def check_plain_text(key, text)
        invalid!('validation/invalid-value', key, text) unless text.is_a?(Hash)
        plain = MockValidation.at(text, 'plainText')
        invalid!('validation/invalid-type', "#{key}.plainText", plain) unless plain.is_a?(String)
        invalid!('validation/invalid-format', "#{key}.plainText", plain) if key == 'content' && plain.match?(/\A[[:space:]]*\z/)
        invalid!('validation/invalid-type', "#{key}.type", MockValidation.at(text, 'type')) unless text['type'].is_a?(String)
      end

      # A URL upload: the mock fetches a URL {#serve_url} registered, storing its content and typing
      # it by its content type as an upload of those bytes would be, except that a web page is a
      # `website` and stores nothing. Any other URL is typed by its path's extension, without content.
      def create_from_url(fields, queue)
        existing = existing_asset(fields)
        return existing if existing

        url = fields['url']
        served = (key = FakeAPI.url_key(url)) && @served_urls[key]
        return create_asset(fields, queue, url: url) unless served

        type = kind(served[:type], nil)
        return create_asset(fields, queue, url: url, type: type) if type == 'website'

        create_asset(fields.merge('contentType' => served[:type]), queue, url: url, data: served[:bytes].dup, type: type)
      end

      # The asset fields in an upload form's options part, and the file's bytes. Like the API, a raw
      # upload must be `multipart/form-data` (`request/unsupported-content-type`, 415), holding an
      # `options` JSON object of known fields with a name, then a `file` part.
      def form_fields(body, content_type)
        mime = content_type.to_s.split(';').first.to_s.strip.downcase
        unless mime == 'multipart/form-data'
          fail!(ErrorCodes::REQUEST_UNSUPPORTED_CONTENT_TYPE,
                'Send a raw upload as multipart/form-data: an options part, then a file part.',
                details: { 'contentType' => mime.empty? ? nil : mime })
        end
        form = FakeAPI.upload_form(body, content_type)
        fail!(ErrorCodes::UPLOAD_PAYLOAD_INVALID, 'The upload form must hold an options part, then a file part') unless form

        options = begin
          JSON.parse(form[0])
        rescue JSON::ParserError
          nil
        end
        unless options.is_a?(Hash)
          fail!(ErrorCodes::UPLOAD_PAYLOAD_INVALID, "The options part must be a JSON object with the asset's fields")
        end
        unknown = options.keys.find { |name| !Assets::UPLOAD_OPTION_KEYS.include?(name) }
        invalid!('validation/unknown-field', '', options, key: unknown) if unknown
        invalid!('validation/invalid-type', 'name', MockValidation.at(options, 'name')) unless options['name'].is_a?(String)
        [options, form[1]]
      end

      # In the API's order: a declared total, then a single final part as the whole upload, then the
      # part itself. Whether to wait and the declared total are saved with an open upload.
      def start_multipart(fields, data, queue, number:, declared:, checksum: nil, total_checksum: nil, parallel: false)
        existing_asset(fields, whole: false)
        check_upload(fields)
        fail!(ErrorCodes::UPLOAD_USE_UPLOAD_PART, 'Send parts after the first to the upload part route') unless number == 1
        check_declared_size(declared, data)
        total = fields['totalSizeInBytes']
        mime = fields['contentType'].to_s
        final = fields['isFinal'] == true
        size = data.to_s.bytesize
        # A declared total over the limit for parts could never finish.
        MockUploadLimits.check(mime, total, in_parts: true) if total.is_a?(Integer)
        fail!(total_size_error(total, size, true)) if final && total_size_error(total, size, true)
        MockUploadLimits.check(mime, size, in_parts: true)
        check_part_size(size, final)
        fail!(total_size_error(total, size, false)) if !final && total_size_error(total, size, false)
        check_sha256(checksum, 'part', data)
        check_sha256(total_checksum, 'file', data) if final
        check_parallel_start(total, declared, size) if parallel && !final

        asset = create_asset(fields, queue, data: data, open: !final)
        unless final
          @state.uploads[asset['id']] = { 'queue' => queue, 'total' => total, 'totalSha256' => total_checksum,
                                          'partSize' => parallel ? size : nil, 'checksums' => { 1 => checksum } }
        end
        asset
      end

      # Like the API, parts in any order need the file's size and the first part's, and more than one part.
      def check_parallel_start(total, declared, size)
        fail!(ErrorCodes::UPLOAD_PAYLOAD_INVALID) if total.nil? || declared.nil?
        fail!(ErrorCodes::UPLOAD_SIZE_MISMATCH) if total <= size
      end

      # A completed upload of a processing asset: moderated for the `upload` trigger, with
      # `asset.uploaded` (the asset before moderation) and then the processing events.
      def upload_completed(asset, queue, bytes = :stored)
        decision = decision_for(asset, 'upload', queue, bytes)
        format = asset['content']['format']
        decided(asset, decision) unless decision.status == 'pending'
        uploaded_event(asset, format)
        record_processing_events(asset, decision)
        settle_version(asset)
      end

      # `asset.uploaded`, with the asset before moderation.
      def uploaded_event(asset, format = asset['content']['format'])
        add_event('type' => 'asset.uploaded', 'severity' => 'low', 'assetId' => asset['id'],
                  'facts' => [{ 'key' => 'asset-type', 'value' => asset['type'] }, asset_name_fact(asset),
                              { 'key' => 'file-format', 'value' => format }])
      end

      # Asks `moderate` how to decide `asset`, with its content: `bytes` when the caller has them,
      # otherwise the stored parts in order (none once the content is removed).
      def decision_for(asset, trigger, queued, bytes = :stored)
        # Like the API, an upload that is always moderated in the background is queued even when
        # the caller waits.
        queued ||= trigger == 'upload' && classifies_in_background?(asset)
        if bytes == :stored
          stored = asset['content']['status'] == 'removed' ? nil : @state.content[asset['id']]
          bytes = stored && stored['parts'].sort.map { |_, part| part.to_s.b }.join.b
        end
        return MockDecision.from(default_moderation(trigger, queued)) unless @moderate

        text = bytes && asset['type'] == 'plaintext-document' ? bytes.dup.force_encoding(Encoding::UTF_8).scrub : nil
        content = MockModerationInput::Content.new(bytes: bytes&.dup, text: text)
        MockDecision.from(@moderate.call(MockModerationInput.new(asset: CalmLens::Asset.new(deep_copy(asset)),
                                                                 content: content, trigger: trigger, queued: queued)))
      end

      # Like the API: audio, video, documents, websites and plain text over 4 MiB are always
      # moderated in the background, even when the caller waits.
      def classifies_in_background?(asset)
        %w[audio video multimedia-document website].include?(asset['type']) ||
          (asset['type'] == 'plaintext-document' && (asset['content']['sizeInBytes'] || 0) > 4 * 1024 * 1024)
      end

      # Without `moderate`, queued work stays pending until completed, which allows it.
      def default_moderation(trigger, queued) = queued && trigger != 'complete' ? 'pending' : 'allowed'

      # Applies `decision` to `asset` with its report. The mock reads nothing in an image,
      # so a decided image reports what the decision supplies ({MockDecision#with_ocr},
      # {MockDecision#with_link_detection}, {MockDecision#with_person_detection},
      # {MockDecision#with_face_detection}), and no people or faces without them, for the features
      # its upload ran: OCR and person and face detection when turned on, link detection unless
      # turned off. Like the API, a face has its `ageRange` only when the upload asked for age
      # estimation. A decided text asset (`plaintext-document`) reports the links in its text, read as
      # the API reads them, or the decision's links instead, and never QR codes, unless its upload
      # turned link detection off. An asset that asks for automatic tagging is then tagged
      # ({#with_auto_tags}).
      def decided(asset, decision) = with_auto_tags(decided_with_findings(asset, decision))

      # Whether an upload asks for automatic tagging: by its own option, else the project's setting.
      def asks_for_auto_tagging?(processing)
        features = processing['features'] if processing.is_a?(Hash)
        tagging = features['autoTagging'] if features.is_a?(Hash)
        own = tagging['enabled'] if tagging.is_a?(Hash)
        [true, false].include?(own) ? own : show_project_settings['settings']['autoTaggingEnabled'] == true
      end

      # Like the API's automatic tagging, at once instead of in a job: a decided asset that asks for it
      # gets fake tags (`mock` and its type) and alt text (`A mock description of <name>`) when it is
      # shown, is a type tagging describes and keeps its content; otherwise its tagging is `skipped`.
      def with_auto_tags(asset)
        return asset unless asset['autoTaggingStatus'] == 'pending' && asset['parentId'].nil?

        taggable = AUTO_TAGGED_TYPES.include?(asset['type']) &&
                   %w[allowed limited age-restricted].include?(asset['classification']['moderation']['decision']) &&
                   asset['content']['status'] == 'stored'
        unless taggable
          asset['autoTaggingStatus'] = 'skipped'
          return asset
        end
        asset.merge!('autoTags' => ['mock', asset['type']], 'altText' => asset['altText'] || "A mock description of #{asset['name']}",
                     'autoTaggingStatus' => 'done')
      end

      # The `auto-tag` batch operation, like the API's requestAutoTagging: an asset not described yet
      # asks for automatic tagging from now on and is tagged in place, as {#with_auto_tags} tags an
      # upload once it is decided; one still being processed stays `pending` until then. A child
      # asset, or one already described, is left as it is.
      def request_auto_tagging(asset)
        return if asset['parentId'] || asset['autoTaggingStatus'] == 'done' || !Array(asset['autoTags']).empty?

        options = @processing_options[asset['id']].is_a?(Hash) ? @processing_options[asset['id']] : {}
        features = options['features'].is_a?(Hash) ? options['features'] : {}
        @processing_options[asset['id']] = options.merge('features' => features.merge('autoTagging' => { 'enabled' => true }))
        asset['autoTaggingStatus'] = 'pending'
        with_auto_tags(asset) unless asset['classification']['moderation']['decision'].nil?
        touch(asset)
      end

      def decided_with_findings(asset, decision)
        # Read before the outcome removes content kept only for processing.
        image, text = decided_content(asset)
        apply_outcome(asset, decision.status, 'policy', decision.report(@now.call))
        classification = asset['classification']
        return asset unless classification['status'] == 'completed' && %w[image plaintext-document].include?(asset['type'])

        processing = @processing_options[asset['id']]
        features = processing.is_a?(Hash) && processing['features'].is_a?(Hash) ? processing['features'] : {}
        setting = ->(name) { features[name].is_a?(Hash) ? features[name]['enabled'] : nil }
        match_hash_lists(asset, image) if image
        classification['linkDetection'] = link_detection(asset, decision, text) unless setting.call('linkDetection') == false
        return asset if asset['type'] == 'plaintext-document'

        classification['ocr'] = ocr_result(asset, decision) if setting.call('ocr') == true
        classification['personDetection'] = person_detection_result(decision) if setting.call('personDetection') == true
        classification['faceDetection'] = face_detection_result(decision, features) if setting.call('faceDetection') == true
        asset
      end

      def ocr_result(asset, decision)
        if (reason = decision.feature_not_evaluated_reason('ocr'))
          return { 'status' => 'not-evaluated', 'reason' => reason }
        end

        ocr = decision.ocr_findings || { 'text' => nil, 'textRegions' => [] }
        if !ocr['text'].nil? && asset['content']['status'] == 'stored'
          asset['content']['extractedText'] = { 'type' => 'string', 'content' => ocr['text'] }
        end
        { 'status' => 'evaluated', 'textRegions' => ocr['textRegions'] }
      end

      def person_detection_result(decision)
        if (reason = decision.feature_not_evaluated_reason('personDetection'))
          return { 'status' => 'not-evaluated', 'reason' => reason }
        end

        { 'status' => 'evaluated', 'people' => decision.person_findings || [] }
      end

      def face_detection_result(decision, features)
        rule = features['faceDetection']['require']
        if (reason = decision.feature_not_evaluated_reason('faceDetection'))
          result = { 'status' => 'not-evaluated', 'reason' => reason }
          return result unless rule

          return result.merge(face_requirement(('not-evaluated' unless rule['ifNotEvaluated'] == 'accept')))
        end

        ages = features['faceDetection']['ageEstimation'] == true
        faces = (decision.face_findings || []).map { |face| ages ? face : face.except('ageRange') }
        result = { 'status' => 'evaluated', 'faces' => faces }
        rule ? result.merge(face_requirement(unmet_face_count(rule, faces))) : result
      end

      # A face counts towards an upload's rule from 0.9 confidence and a tenth of the image's width.
      def unmet_face_count(rule, faces)
        count = faces.count { |face| face['confidence'] >= 0.9 && face.dig('box', 'width') >= 0.1 }
        if count < (rule['min'] || 0) then 'too-few'
        elsif rule['max'] && count > rule['max'] then 'too-many'
        end
      end

      def face_requirement(unmet_reason)
        unmet_reason ? { 'requirement' => 'not-met', 'unmetReason' => unmet_reason } : { 'requirement' => 'met' }
      end

      def requirement_not_met?(item) = item.dig('classification', 'faceDetection', 'requirement') == 'not-met'

      # The type, severity and leading facts of the event a decision sends. Like the API, an image that
      # doesn't meet its upload's rule isn't reported as allowed.
      def decision_event(item, status)
        if requirement_not_met?(item) && !%w[blocked purged].include?(status)
          return ['asset.requirement-not-met', 'low',
                  [{ 'key' => 'feature', 'value' => 'face-detection' },
                   { 'key' => 'unmet-reason', 'value' => item.dig('classification', 'faceDetection', 'unmetReason') },
                   { 'key' => 'moderation-status', 'value' => status }]]
        end

        # Like the event catalog: only allowing and limiting are low severity.
        ["asset.#{status}", %w[allowed limited].include?(status) ? 'low' : 'high', []]
      end

      # What a decision reads of an asset's content: an image's bytes (else nil) and a text asset's
      # text (else empty).
      def decided_content(asset)
        [asset['type'] == 'image' ? stored_bytes(asset) : nil, asset['type'] == 'plaintext-document' ? asset_text(asset) : '']
      end

      # What link detection reports for a decided asset: the decision's findings, and in a text asset
      # no QR codes and, unless the decision supplies links, the links in `text` as the API reads them.
      def link_detection(asset, decision, text)
        if (reason = decision.feature_not_evaluated_reason('linkDetection'))
          return { 'status' => 'not-evaluated', 'reason' => reason }
        end

        found = decision.link_findings
        if asset['type'] == 'plaintext-document'
          links = found ? found['links'] : TextLinks.links(text).map { |url| { 'url' => url, 'source' => 'text' } }
          found = { 'qrCodes' => [], 'links' => links }
        end
        { 'status' => 'evaluated' }.merge(found || { 'qrCodes' => [], 'links' => [] })
      end

      # The context CalmLens uses from what an upload sent; nil when it sent none.
      def used_context(context)
        select_context(context.fetch('items', []), context['description']) if context.is_a?(Hash)
      end

      # Like the API, a reply's context references the project's own assets, each read for its text:
      # a text asset's own text or the text found in it. Only the references CalmLens uses are kept:
      # the most recent ones, newest first, while CONTEXT_USED_ITEMS posts and
      # CONTEXT_USED_CHARACTERS characters allow, returned oldest first. The newest is always kept. A
      # reference to an asset the project doesn't have counts for nothing and is listed in
      # `missingItems`; one to an asset whose content isn't retained is refused with
      # `context/content-not-retained`. nil when nothing was sent, or nothing sent counts.
      def select_context(items, description = nil)
        described = context_description(description)
        check_context_references(items)
        posts = []
        missing = []
        Array(items).each do |item|
          asset_id = item['assetId']
          asset = @state.assets[asset_id]
          next missing << { 'assetId' => asset_id } unless asset && asset['projectId'] == @project_id

          content = asset['content']
          if content['status'] == 'temporary' || (content['status'] == 'removed' && content['removalReason'] == 'retention')
            fail!(ErrorCodes::CONTEXT_CONTENT_NOT_RETAINED, details: { 'assetId' => asset_id })
          end
          posts << [{ 'assetId' => asset_id }, context_text(asset).length]
        end
        selected = []
        characters = 0
        posts.reverse_each do |item, length|
          break if selected.size == CONTEXT_USED_ITEMS || (!selected.empty? && characters + length > CONTEXT_USED_CHARACTERS)

          selected.unshift(item)
          characters += length
        end
        return if selected.empty? && missing.empty? && described.empty?

        used = described.merge('items' => selected)
        missing.empty? ? used : used.merge('missingItems' => missing)
      end

      # The trimmed description a context carries, or an empty hash when it has none.
      def context_description(description)
        return {} if description.nil?

        invalid!('validation/invalid-type', 'context.description', description) unless description.is_a?(String)
        trimmed = description.strip
        invalid!('validation/too-small', 'context.description', description) if trimmed.empty?
        # The API counts UTF-16 units.
        too_long = trimmed.encode('UTF-16LE').bytesize / 2 > CONTEXT_MAX_DESCRIPTION
        invalid!('validation/too-big', 'context.description', description) if too_long
        { 'description' => trimmed }
      end

      # Like the API's schema, a reference that isn't an asset ID is refused before any lookup.
      def check_context_references(items)
        Array(items).each_with_index do |item, index|
          asset_id = item.is_a?(Hash) ? item['assetId'] : nil
          next if asset_id.is_a?(String) && asset_id.match?(ASSET_ID_PATTERN)

          path = "context.items.#{index}"
          invalid!('validation/invalid-type', path, item) unless item.is_a?(Hash)
          invalid!('validation/invalid-type', "#{path}.assetId", MockValidation.at(item, 'assetId')) unless asset_id.is_a?(String)
          invalid!('validation/invalid-format', "#{path}.assetId", asset_id)
        end
      end

      # An earlier post's text, to the most CalmLens reads of one post; empty once its content is gone.
      def context_text(asset)
        asset_text(asset).strip[0, CONTEXT_MAX_ITEM_CHARACTERS]
      end

      # The text keyword search matches as `content.extractedText`: only while the content is stored.
      def retained_text(asset)
        asset['content']['status'] == 'stored' ? asset_text(asset) : ''
      end

      # A text asset's stored bytes as UTF-8, or else its inline extracted text (such as OCR); empty
      # once its content is gone.
      def asset_text(asset)
        bytes = asset['type'] == 'plaintext-document' ? stored_bytes(asset) : nil
        extracted = asset['content']['extractedText']
        if bytes && !bytes.empty?
          bytes.dup.force_encoding(Encoding::UTF_8).scrub
        elsif extracted.is_a?(Hash) && extracted['type'] == 'string'
          extracted['content'].to_s
        else
          ''
        end
      end

      # An asset's stored content, its parts in order, or nil once it is removed.
      def stored_bytes(asset)
        stored = asset['content']['status'] == 'removed' ? nil : @state.content[asset['id']]
        stored && stored['parts'].sort.map { |_, part| part.to_s.b }.join.b
      end

      # Gives a decided image its hash and the project's hash list matches, as the API records them
      # (AssetClassification.ts, HashMatching.ts and HashList.ts). The mock computes no PDQ hash: an
      # image's `content.perceptualHash` is the SHA-256 of its bytes in lowercase hex, with quality
      # 100, unless {#set_perceptual_hash} declared one for those bytes. An entry matches a hash up to
      # 31 bits away, so different images' SHA-256 stand-ins never match, and an entry taken from an
      # image matches the same bytes at distance 0. Hashes below quality 50 never match. A match takes
      # its list's action, except that a block list only flags matches more than 16 bits away;
      # blocking matches come first, then the closest. A block raises an allowed, limited or
      # age-restricted decision to `blocked`, with `source: "hash-list"`, and a flag only records
      # the match.
      def match_hash_lists(asset, bytes)
        hash, quality = @perceptual_hashes.fetch(bytes.b) { [Digest::SHA256.hexdigest(bytes), 100] }
        asset['content'].merge!('perceptualHash' => hash, 'perceptualHashQuality' => quality)
        matches = @state.hash_list_entries.values.filter_map do |entry|
          list = @state.hash_lists[entry['hashListId']]
          next unless list && quality >= HASH_MATCH_MIN_QUALITY && (entry['quality'].nil? || entry['quality'] >= HASH_MATCH_MIN_QUALITY)

          distance = (hash.to_i(16) ^ entry['hash'].to_i(16)).to_s(2).count('1')
          next if distance > HASH_MATCH_MAX_DISTANCE

          action = list['action'] == 'block' && distance <= HASH_BLOCK_MAX_DISTANCE ? 'block' : 'flag'
          { 'source' => 'hash-list', 'hashListId' => entry['hashListId'], 'hashListEntryId' => entry['id'],
            'distance' => distance, 'action' => action }
        end
        # A stable sort: blocking matches first, then the closest, then in the order the entries were added.
        matches = matches.each_with_index.sort_by { |match, index| [match['action'] == 'block' ? 0 : 1, match['distance'], index] }
                         .map(&:first).first(MAX_RECORDED_HASH_MATCHES)
        return if matches.empty?

        moderation = asset['classification']['moderation']
        if matches.any? { |match| match['action'] == 'block' } && %w[allowed limited age-restricted].include?(moderation['decision'])
          moderation['decision'] = 'blocked'
          moderation['automated']&.merge!('decision' => 'blocked', 'source' => 'hash-list')
        end
        moderation['raw'] = (moderation['raw'] || {}).merge('hashMatches' => matches)
      end

      # Asks `moderate` (unless `decision` is given) and settles a processing asset: a decision and
      # its events, or nothing for `pending`.
      BUNDLE_OUTCOME_RANK = {
        'purged' => 6,
        'blocked' => 5,
        'failed' => 4,
        'pending' => 3,
        'age-restricted' => 2,
        'limited' => 1,
        'allowed' => 0
      }.freeze
      private_constant :BUNDLE_OUTCOME_RANK

      def moderate_stored(asset, trigger, decision = nil)
        decision ||= asset['type'] == 'bundle' ? bundle_decision(asset, trigger) : decision_for(asset, trigger, true)
        return asset if decision.status == 'pending'

        decided(asset, decision)
        record_processing_events(asset, decision)
        settle_version(asset)
      end

      def complete_bundle_children(bundle)
        bundle_sub_assets(bundle).sort_by { |child| [child['createdAt'], child['id']] }.each do |child|
          next unless child['classification']['status'] == 'processing' && child['upload']['status'] == 'completed'

          moderate_stored(child, 'complete')
        end
      end

      def bundle_decision(bundle, trigger)
        children = bundle_sub_assets(bundle).sort_by { |child| [child['createdAt'], child['id']] }
        return decision_for(bundle, trigger, true) if children.empty?

        child_outcomes = children.map { |child| bundle_child_outcome(child) }
        winning = child_outcomes.max_by { |status| BUNDLE_OUTCOME_RANK.fetch(status, 0) } || 'allowed'
        return MockDecision.of(winning) if %w[pending failed].include?(winning)

        decision = MockDecision.of(winning)
        apply_bundle_flags(decision, children, child_outcomes, winning) unless winning == 'allowed'
        apply_bundle_regions(decision, children, winning)
        apply_bundle_pending_review(decision, children)
        decision
      end

      def bundle_child_outcome(child)
        cls_status = child['classification']['status']
        child_decision = child['classification'].dig('moderation', 'decision')
        return 'purged' if child_decision == 'purged'
        return 'blocked' if child_decision == 'blocked'
        return 'failed' if cls_status == 'failed'
        return child_decision if cls_status == 'completed' && child_decision && child_decision != 'pending'

        'pending'
      end

      def apply_bundle_flags(decision, children, child_outcomes, winning)
        flag_scores = {}
        children.each_with_index do |child, idx|
          next unless child_outcomes[idx] == winning

          mod = child['classification']['moderation']
          raw_cats = mod.dig('raw', 'categories') || {}
          (mod['flaggedCategories'] || []).each do |cat|
            raw_score = raw_cats.dig(cat, 'score')
            score = raw_score.is_a?(Numeric) && raw_score >= 0.5 ? raw_score : 1.0
            flag_scores[cat] = score if !flag_scores.key?(cat) || score > flag_scores[cat]
          end
        end
        flag_scores.each { |cat, score| decision.flag(cat, score) }
      end

      def apply_bundle_regions(decision, children, winning)
        best_regions = {}
        winning_rank = BUNDLE_OUTCOME_RANK.fetch(winning, 0)
        children.each do |child|
          (child['classification'].dig('moderation', 'regions') || []).each do |entry|
            reg = entry['region']
            rank = BUNDLE_OUTCOME_RANK.fetch(entry['status'], 0)
            next if reg.nil? || reg.empty? || rank <= winning_rank

            prev = best_regions[reg]
            best_regions[reg] = entry if prev.nil? || rank > BUNDLE_OUTCOME_RANK.fetch(prev['status'], 0)
          end
        end
        best_regions.keys.sort.each do |reg|
          entry = best_regions[reg]
          decision.region(entry['region'], entry['status'], entry['rule'], entry['category'])
        end
      end

      def apply_bundle_pending_review(decision, children)
        uncertain_categories = {}
        has_uncertain = false
        has_sampled = false
        children.each do |child|
          review = child['classification'].dig('moderation', 'pendingReview')
          next unless review

          if review['reason'] == 'uncertain'
            has_uncertain = true
            Array(review['uncertainCategories']).each { |cat| uncertain_categories[cat] = true }
          elsif review['reason'] == 'sampled'
            has_sampled = true
          end
        end
        if has_uncertain
          decision.pending_review('uncertain', MockClassification::CATEGORIES.select { |cat| uncertain_categories.key?(cat) })
        elsif has_sampled
          decision.pending_review('sampled')
        end
      end

      def asset_name_fact(item) = { 'key' => 'asset-name', 'value' => item['name'], 'url' => "https://calmlens.com/go/asset/#{item['id']}" }

      # The events the pipeline records when it settles an asset (AssetClassification.ts and
      # AssetErrorAlert.ts): `asset.classified` and the automated `asset.<status>`, or `asset.failed`.
      def record_processing_events(item, decision)
        return if decision.status == 'pending'

        if decision.status == 'failed'
          return add_event('type' => 'asset.failed', 'severity' => 'high', 'assetId' => item['id'],
                           'actor' => deep_copy(AUTOMATED_ACTOR),
                           'facts' => [asset_name_fact(item), { 'key' => 'asset-type', 'value' => item['type'] },
                                       { 'key' => 'previous-status', 'value' => 'processing' },
                                       { 'key' => 'failure-reason',
                                         'value' => item['classification']['failureReason'] || 'processing-error' }])
        end

        flagged = decision.report['automated']['flaggedCategories']
        # A hash list match can block what the decision allowed.
        status = item['classification']['moderation']['decision'] || decision.status
        add_event('type' => 'asset.classified', 'severity' => 'low', 'assetId' => item['id'],
                  'actor' => deep_copy(AUTOMATED_ACTOR),
                  'facts' => [{ 'key' => 'flagged-categories', 'value' => flagged },
                              { 'key' => 'moderation-status', 'value' => status },
                              { 'key' => 'asset-type', 'value' => item['type'] }, asset_name_fact(item)])
        type, severity, leading = decision_event(item, status)
        add_event('type' => type, 'severity' => severity, 'assetId' => item['id'], 'actor' => deep_copy(AUTOMATED_ACTOR),
                  'facts' => leading + [{ 'key' => 'flagged-categories', 'value' => flagged },
                                        { 'key' => 'asset-type', 'value' => item['type'] }, asset_name_fact(item)])
        record_hash_match(item)
        review_joined(item)
      end

      # Like AssetDecisionEvents.ts: `asset.hash-matched` for the closest match, after the decision.
      def record_hash_match(item)
        match = item.dig('classification', 'moderation', 'raw', 'hashMatches')&.first
        return unless match

        list_id = match['hashListId']
        add_event('type' => 'asset.hash-matched', 'severity' => 'high', 'assetId' => item['id'],
                  'actor' => deep_copy(AUTOMATED_ACTOR),
                  'facts' => [{ 'key' => 'hash-list-id', 'value' => list_id },
                              { 'key' => 'hash-list-name', 'value' => @state.hash_lists.dig(list_id, 'name') || '',
                                'url' => "https://calmlens.com/go/hash-list/#{Internal.component(list_id)}" },
                              { 'key' => 'distance', 'value' => match['distance'] },
                              { 'key' => 'match-action', 'value' => match['action'] },
                              { 'key' => 'asset-type', 'value' => item['type'] }, asset_name_fact(item)])
      end

      # Moves an asset to an outcome like the pipeline would: a decision finishes processing, `purged`
      # deletes the content (with `purge_reason`, `policy` for the pipeline), and finished processing
      # removes content kept only temporarily. A decided asset gets its rendered file and preview
      # (with a ThumbHash for its placeholder), which go with its content. `report` is a decision's
      # categories, score and policy.
      def apply_outcome(asset, outcome, purge_reason = 'policy', report = nil)
        processing, moderation = AssetRecord.statuses(outcome)
        now = @now.call
        decided = processing == 'completed'
        purge = moderation == 'purged' && asset['content']['status'] != 'removed'
        remove = purge || (decided && asset['content']['status'] == 'temporary')
        # Like the API, an asset whose content is held has its rendered file and preview, completed by
        # its decision, and removing content (when processing finishes or by purging) removes them
        # with it, so no placeholder outlives the content. A safety hold withholds them.
        content = asset['content']
        held = content['status'] != 'removed' && !purge && !content['safetyHold']
        content.merge!(held ? rendering(asset, decided) : NO_RENDERING)
        if remove
          forget_content(asset)
          content.merge!('status' => 'removed', 'removalReason' => purge ? purge_reason : 'retention', 'updatedAt' => now,
                         'extractedText' => nil, 'maskedText' => nil, 'metadata' => nil, **NO_RENDERING)
        end
        asset['upload'].merge!('status' => 'completed', 'updatedAt' => now)
        update_classification(asset['classification'], processing, moderation, now)
        if report
          asset['classification']['moderation'].merge!(deep_copy(report))
          record_automated(asset, report, now)
        elsif processing != 'processing'
          # Processing failed, or a reviewer decided first: a report made before then queues nothing.
          @early_reports.delete(asset['id'])
        end
        asset['updatedAt'] = now
        asset
      end

      # Like the API, a failed asset says why (the mock has only `processing-error`).
      def update_classification(classification, processing, moderation, now)
        classification.merge!('status' => processing, 'failureReason' => processing == 'failed' ? 'processing-error' : nil,
                              'updatedAt' => now, 'completedAt' => processing == 'completed' ? now : nil)
        classification['moderation']['decision'] = moderation == 'pending' ? nil : moderation
      end

      # Like the API, the earlier posts CalmLens used go with the stored content.
      def forget_content(item)
        @state.content.delete(item['id'])
        item['context'] = nil
      end

      # Whether browsers play an audio or video upload's format as it is, so it is served as stored.
      def browser_safe_media?(format) = BROWSER_SAFE_MEDIA_FORMATS.include?(mime_type(format))

      # A MIME type without parameters, in lower case.
      def mime_type(format) = format.to_s.downcase.split(';', 2).first.to_s.strip

      # The rendered file and preview the API reports for an asset with its content held (Asset.ts,
      # getAssetRendered and getAssetPreview). Once uploaded, an image renders as itself with a preview
      # that has no ThumbHash yet, and a PDF and browser-safe audio and video render as uploaded. Once
      # processed, a website renders as its screenshot; a document or presentation as a PDF, with its
      # first page as the preview; video and audio as a browser-safe file (MP4 or M4A unless browsers
      # play the upload), audio with a waveform preview and video with no poster; and every preview has
      # its ThumbHash. Text, spreadsheets and other files have neither. The mock decodes nothing, so
      # sizes are unknown, audio has no peaks, and audio and video never get an adaptive stream; it
      # transcribes nothing, so they never get captions.
      def rendering(asset, processed) = { **rendered_file(asset, processed), 'hls' => nil, 'captions' => nil }

      # The rendered file and preview of {#rendering}.
      def rendered_file(asset, processed)
        format = asset['content']['format']
        mime = mime_type(format)
        safe = browser_safe_media?(format)
        media = %w[video audio].include?(asset['type'])
        return NO_RENDERING.dup unless processed || asset['type'] == 'image' || mime == 'application/pdf' || (media && safe)

        unsized = { 'width' => nil, 'height' => nil }
        preview = lambda do |size = unsized|
          size.merge('thumbhash' => processed ? THUMBHASH : nil, 'averageColor' => processed ? '#7f7f7f' : nil)
        end
        case asset['type']
        when 'image' then { 'rendered' => { 'kind' => 'image', 'format' => format || 'image/png', **unsized }, 'preview' => preview.call }
        when 'website' then { 'rendered' => { 'kind' => 'image', 'format' => 'image/png', **unsized }, 'preview' => preview.call }
        when 'multimedia-document'
          return NO_RENDERING.dup if SPREADSHEET_MIME_TYPES.include?(mime)

          { 'rendered' => { 'kind' => 'pdf', 'format' => 'application/pdf', **unsized }, 'preview' => processed ? preview.call : nil }
        when 'video' then { 'rendered' => { 'kind' => 'video', 'format' => safe ? format : 'video/mp4', **unsized }, 'preview' => nil }
        when 'audio'
          rendered = { 'kind' => 'audio', 'format' => safe ? format : 'audio/mp4', **unsized }
          rendered['peaks'] = [] if processed
          { 'rendered' => rendered, 'preview' => processed ? preview.call(WAVEFORM_SIZE.dup) : nil }
        else NO_RENDERING.dup
        end
      end

      def classify_features(item, json)
        result = item['classification']
        features = json['features']
        fail!(ErrorCodes::VALIDATION_INVALID_REQUEST) unless item['type'] == 'image' && result['status'] == 'completed' &&
                                                             features && !features.empty?
        fail!(ErrorCodes::ASSET_CONTENT_UNAVAILABLE) unless item['content']['status'] == 'stored'
        { 'personDetection' => 'people', 'faceDetection' => 'faces' }.each do |key, field|
          next unless features.dig(key, 'enabled') && result.dig(key, 'status') != 'evaluated'

          result[key] = { 'status' => 'evaluated', field => [] }
        end
        item
      end

      def asset(method, parts, query, json, body)
        id = parts[1]
        check_asset_body(method, parts[2], json)
        item = route_asset(method, parts[2], id, query)
        case [method, parts[2]]
        in ['GET', nil] then wait_for_decision(item, query)
        in ['PATCH', nil] then update(item, json)
        in ['DELETE', nil] then delete_asset(id, query)
        in ['POST', 'restore'] then restore_asset(item)
        in ['POST', 'rollback'] then rollback_version(item)
        in ['GET', 'versions'] then list_versions(item, query)
        in ['GET', 'timeline'] then timeline(id, query)
        in ['DELETE', 'content'] then remove_content(item)
        in ['GET', 'children'] then page(project_assets.select { |child| child['parentId'] == id }, query, id)
        in ['GET', 'similar'] then find_similar(query)
        in ['POST', 'classify-features'] then classify_features(item, json)
        in ['POST', 'retry'] then retry_asset(item)
        in ['POST', 'complete'] then complete_bundle(item)
        in ['POST', 'decisions'] then decide_request(item, json)
        in ['POST', 'review-requests'] then request_review(item, json)
        in ['POST', 'move'] then move_asset(item, json)
        in ['POST', 'parts'] then part(item, query, body)
        in ['GET', 'parts'] then list_parts(item)
        else route_not_found!(method, parts)
        end
      end

      def normalized_alt_text(value)
        return nil unless value.is_a?(String)

        trimmed = value.strip
        trimmed.empty? ? nil : trimmed
      end

      def move_asset(item, json)
        # Like the API, a child asset stays in its parent's folder, moving only with it.
        fail!(ErrorCodes::ASSET_CHILD_NOT_MOVABLE) if item['parentId']
        folder, folder_id = json.values_at('folder', 'folderId')
        if folder ? folder_id : !json.key?('folderId')
          fail!(ErrorCodes::VALIDATION_INVALID_REQUEST, 'Send either folderId or folder', details: { 'field' => 'folderId' })
        end
        if folder
          check_upload_folder('folder' => folder)
          folder_id = folder_at_path(folder)
        elsif folder_id
          check_folder(folder_id)
        end
        move_with_children(item, folder_id)
      end

      # `GET /assets/:assetId` with `waitFor=decision`: the API holds the answer until the decision is
      # made or `waitTimeout` (1 to 30 seconds, default 30) passes. The mock decides nothing while it
      # waits, so an unsettled asset moves the client's clock on by the wait, takes no real time, and
      # is returned as it is.
      # The asset an `/assets/:assetId` route works on. Only the trash's own operations see an asset
      # in the trash, each with `assets:trash` in its folder: retrieving with `includeTrashed`
      # (whether or not the asset is in the trash) and restoring. DELETE finds its own asset
      # ({#delete_asset}), as only `permanent=true` sees the trash.
      def route_asset(method, action, id, query)
        return nil if method == 'DELETE' && action.nil?

        if ((method == 'GET' && action.nil?) || (method == 'POST' && action == 'decisions')) && !id.match?(ASSET_ID_PATTERN)
          invalid!('validation/invalid-format', 'assetId', id)
        end
        retrieve_trashed = method == 'GET' && action.nil? && include_trashed?(query)
        restore = method == 'POST' && action == 'restore'
        item = find_own_asset!(id, include_trashed: retrieve_trashed || restore)
        require_grant!('assets:trash', item['folderId']) if retrieve_trashed || restore
        item
      end

      def wait_for_decision(item, query)
        invalid!('validation/invalid-value', 'waitFor', query['waitFor']) if query.key?('waitFor') && query['waitFor'] != 'decision'
        wait = query.key?('waitTimeout') ? check_range(query['waitTimeout'], 'waitTimeout', 30) : 30
        @advance&.call(wait) if query.key?('waitFor') && !%w[completed failed].include?(item['classification']['status'])
        item
      end

      def touch(item)
        item['updatedAt'] = @now.call
        item
      end

      # `GET /assets/:assetId/similar`: the mock keeps no search index or perceptual hashes, so it finds
      # no similar assets and says so with `status: "unavailable"`, as the API does where similarity
      # search isn't available.
      def find_similar(query)
        mode = query.fetch('mode', 'similar')
        invalid!('validation/invalid-value', 'mode', mode) unless %w[similar duplicates].include?(mode)
        # The page size is coerced, as JavaScript's Number reads it.
        check_range(MockJsNumber.read(sent_query('pageSize', nil)), 'pageSize', 20) if query.key?('pageSize')
        { 'mode' => mode, 'items' => [], 'status' => 'unavailable' }
      end

      # Like the API: an externalId stays unique in the project; null clears a field.
      def update(item, json)
        if json['externalId']
          holder = external_id_holder(json['externalId'], item['id'])
          duplicate_external_id!(holder) if holder
        end
        # Like the API, null automatic tags are an empty list, and null metadata is an empty map.
        json = json.merge('autoTags' => []) if json.key?('autoTags') && json['autoTags'].nil?
        if json.key?('metadata')
          json = json.merge('metadata' => json['metadata'].nil? ? {} : clean_metadata(json['metadata']))
        end
        touch(item.merge!(json.except('id', 'projectId', 'upload', 'classification', 'content', 'sequence')))
      end

      # Like the API: the record and report stay; stored content, extracted text, metadata, the
      # rendered file and the preview go. Content already removed keeps its reason, and an `asset.content-removed` event is
      # recorded either way, with the `batch-id` fact of the batch that removed it, if any.
      def remove_content(item, batch_id = nil)
        forget_content(item)
        content = item['content']
        if content['status'] == 'removed'
          content.merge!(NO_RENDERING)
        else
          now = @now.call
          content.merge!('status' => 'removed', 'removalReason' => 'requested', 'updatedAt' => now, 'extractedText' => nil,
                         'maskedText' => nil, 'metadata' => nil, **NO_RENDERING)
          item['updatedAt'] = now
        end
        lifecycle_event('asset.content-removed', item, batch_id: batch_id)
        item
      end

      # Like the API: back to processing, to be moderated again, with an `asset.retried` event.
      def retry_asset(item)
        unless item['classification']['status'] == 'failed' && item['classification']['moderation']['decision'].nil?
          fail!(ErrorCodes::ASSET_NOT_RETRYABLE)
        end
        fail!(ErrorCodes::ASSET_CONTENT_UNAVAILABLE) if item['content']['status'] == 'removed'

        apply_outcome(item, 'pending')
        lifecycle_event('asset.retried', item)
        moderate_stored(item, 'retry')
      end

      # What an unfinished multipart upload has received.
      def list_parts(item)
        upload = @state.uploads[item['id']] || fail!(ErrorCodes::UPLOAD_NOT_OPEN)
        parts = @state.content[item['id']]['parts'].sort
        { 'assetId' => item['id'], 'parallel' => !upload['partSize'].nil?, 'partSizeInBytes' => parts.first.last.bytesize,
          'totalSizeInBytes' => upload['total'], 'expiresAt' => item['upload']['expiresAt'],
          'parts' => parts.map do |number, bytes|
            { 'partNumber' => number, 'sizeInBytes' => bytes.bytesize, 'sha256' => upload['checksums'][number] }
          end }
      end

      # Checks a part of an upload started with `parallelParts`, whose parts come in any order: whether
      # the upload has it already, and whether it is the last one missing.
      def parallel_part(upload, parts, number, size, checksum)
        part_size, total = upload.values_at('partSize', 'total')
        count = (total + part_size - 1) / part_size
        fail!(ErrorCodes::UPLOAD_PART_INVALID_NUMBER, details: { 'partCount' => count, 'receivedPartNumber' => number }) if number > count
        expected = number == count ? total - ((count - 1) * part_size) : part_size
        unless size == expected
          fail!(ErrorCodes::UPLOAD_SIZE_MISMATCH, details: { 'expectedSizeInBytes' => expected, 'receivedSizeInBytes' => size })
        end
        return parts.size + 1 == count ? :last : :more unless parts.key?(number)

        stored = upload['checksums'][number]
        fail!(ErrorCodes::UPLOAD_PART_CONFLICT, details: { 'partNumber' => number }) if checksum && stored && checksum != stored
        :received
      end

      def check_part_number(item, number)
        expected = item['upload']['partsReceived'].to_i + 1
        return if number == expected && number <= MAX_PARTS

        fail!(ErrorCodes::UPLOAD_PART_INVALID_NUMBER, "Expected part #{expected}",
              details: { 'expectedPartNumber' => expected, 'receivedPartNumber' => number })
      end

      def check_received(item, upload, received, final)
        MockUploadLimits.check(item['content']['format'], received, in_parts: true)
        size_error = total_size_error(upload['total'], received, final)
        fail!(size_error) if size_error
      end

      # Whether a part is the upload's last, or nil when the upload has it already.
      def final_part?(item, upload, parts, query, size, checksum)
        number = query['partNumber']
        if upload['partSize']
          state = parallel_part(upload, parts, number, size, checksum)
          return state == :received ? nil : state == :last
        end
        check_part_number(item, number)
        query['isFinal'] == true
      end

      # Like the API, a file that isn't the one declared is removed.
      def check_whole_file(item, upload, parts)
        check_sha256(upload['totalSha256'], 'file', parts.sort.map(&:last).join.b)
      rescue Failure
        [@state.uploads, @state.content, @state.assets].each { |stored| stored.delete(item['id']) }
        raise
      end

      # In the API's order: the upload must be open, parts arrive in order (in any order for an upload
      # started with `parallelParts`), image totals and the declared total are checked, then the part
      # itself (5 MiB unless it is the last).
      def part(item, query, body)
        read_counts(query, %w[partNumber sizeInBytes])
        fail!(ErrorCodes::UPLOAD_NOT_OPEN) unless item['upload']['status'] == 'uploading'
        number = query['partNumber']
        checksum = sent_sha256(query, 'sha256')
        size = body.to_s.bytesize
        upload = @state.uploads[item['id']] || {}
        stored = (@state.content[item['id']] ||= { 'type' => item['content']['format'].to_s, 'parts' => {} })
        final = final_part?(item, upload, stored['parts'], query, size, checksum)
        return item if final.nil?

        check_sha256(checksum, 'part', body)
        check_declared_size(query['sizeInBytes'], body)
        received = item['content']['sizeInBytes'].to_i + size
        check_received(item, upload, received, final)
        check_part_size(size, final || !upload['partSize'].nil?)

        stored['parts'][number] = body.to_s
        (upload['checksums'] ||= {})[number] = checksum
        check_whole_file(item, upload, stored['parts']) if final
        record_part(item, received, final ? nil : stored['parts'].size)
        return item unless final

        @state.uploads.delete(item['id'])
        # `wait=false` queues the final part; without `wait`, the upload's saved choice applies.
        queue = query.key?('wait') ? query['wait'] == false : upload.fetch('queue', false)
        apply_outcome(item, 'pending')
        upload_completed(item, queue)
      end

      # Like the API, a completed upload (nil `parts`) no longer counts parts or expires.
      def record_part(item, received, parts)
        now = @now.call
        item['content']['sizeInBytes'] = received
        item['upload'].merge!('updatedAt' => now, 'partsReceived' => parts)
        item['upload']['expiresAt'] = nil if parts.nil?
        item['updatedAt'] = now
      end

      def folder(method, parts, json)
        id = parts[1]
        item = check_folder(id)
        case [method, parts[2]]
        in ['GET', nil] then item
        in ['PATCH', nil]
          check_folder_name(json['name']) if json.key?('name')
          unique_name(json['name'], item['parentId'], id) if json.key?('name') && json['name'] != item['name']
          touch(item.merge!(json.slice('name')))
        in ['POST', 'move'] then move_folder(item, json['parentId'])
        in ['DELETE', nil]
          assets = project_assets.any? { |asset| asset['folderId'] == id }
          children = project_folders.any? { |other| other['parentId'] == id }
          fail!(ErrorCodes::FOLDER_NOT_EMPTY, details: { 'hasAssets' => assets, 'hasChildren' => children }) if assets || children

          @state.folders.delete(id)
          nil
        else fail!(ErrorCodes::FOLDER_NOT_FOUND, 'Not found')
        end
      end

      # An upload's `folder` as the API reads it: up to 10 folder names separated by slashes, sent
      # instead of `folderId`.
      def check_upload_folder(fields)
        folder = fields['folder']
        return if folder.nil?

        invalid!('validation/invalid-type', 'folder', folder) unless folder.is_a?(Hash)
        path = MockValidation.at(folder, 'path')
        invalid!('validation/invalid-type', 'folder.path', path) unless path.is_a?(String)
        create = folder.fetch('createIfMissing', false)
        invalid!('validation/invalid-type', 'folder.createIfMissing', create) unless [true, false].include?(create)
        names = folder_names(path)
        if names.length > MAX_FOLDER_PATH_DEPTH || names.any? { |name| name.empty? || name.length > 100 || %w[. ..].include?(name) }
          invalid!('validation/invalid-value', 'folder.path', path)
        end
        fail!(ErrorCodes::VALIDATION_INVALID_REQUEST, 'Send either folderId or folder') if fields['folderId']
      end

      # An empty path is one empty name, which String#split leaves out.
      def folder_names(path) = path.empty? ? [''] : path.split('/', -1).map(&:strip)

      # The ID of the folder at a checked path from the root, made with those above it when
      # `createIfMissing` says so.
      def folder_at_path(folder)
        folder_names(folder['path']).reduce(nil) do |parent_id, name|
          found = project_folders.find { |item| item['parentId'] == parent_id && item['name'] == name }
          fail!(ErrorCodes::FOLDER_NOT_FOUND) unless found || folder['createIfMissing']
          (found || store_folder(name, parent_id))['id']
        end
      end

      def check_folder(id)
        item = @state.folders[id]
        fail!(ErrorCodes::FOLDER_NOT_FOUND) unless item && item['projectId'] == @project_id
        item
      end

      def unique_name(name, parent_id, exclude = nil)
        return unless project_folders.any? { |other| other['id'] != exclude && other['name'] == name && other['parentId'] == parent_id }

        fail!(ErrorCodes::FOLDER_DUPLICATE_NAME, "A folder named \"#{name}\" already exists in this location.")
      end

      def create_folder(json)
        check_folder_name(MockValidation.at(json, 'name'))
        check_folder(json['parentId']) if json['parentId']
        unique_name(json['name'], json['parentId'])
        # Like the API, a new folder is 201 Created.
        respond(201, deep_copy(store_folder(json['name'], json['parentId'])))
      end

      def store_folder(name, parent_id)
        now = @now.call
        item = { 'id' => @create_id.call('fldr'), 'projectId' => @project_id, 'parentId' => parent_id, 'name' => name,
                 'createdAt' => now, 'updatedAt' => now }
        @state.folders[item['id']] = item
      end

      def move_folder(item, parent_id)
        current = parent_id
        visited = [item['id']]
        while current
          fail!(ErrorCodes::FOLDER_PARENT_CYCLE) if visited.include?(current)

          visited << current
          current = check_folder(current)['parentId']
        end
        unique_name(item['name'], parent_id, item['id']) unless parent_id == item['parentId']
        touch(item.merge!('parentId' => parent_id))
      end

      # Policies: the project starts on the organisation's own General preset policy, following
      # automatic updates (mode `live`). The mock's presets have one release, version 1, with
      # PRESET_SETTINGS. A stored policy is the API's shape without `projectIds`, with its preset's
      # `id`, `version` and `own`, whether it follows its preset (`followsPreset`) and its reset
      # `baseline`.
      def new_policy(name, settings, description: '', follows_preset: false, preset: nil)
        now = @now.call
        item = { 'id' => @create_id.call('pol'), 'name' => name, 'description' => description, 'settings' => settings,
                 'revision' => 1, 'followsPreset' => follows_preset, 'preset' => preset,
                 'baseline' => deep_copy(settings), 'createdAt' => now, 'updatedAt' => now }
        @policies[item['id']] = item
      end

      # The project's policy, after creating the organisation's own General policy on first use.
      def ensure_policies
        return @project_policy_id if @project_policy_id

        preset = { 'id' => 'general-community', 'version' => 1, 'own' => true }
        @project_policy_id = new_policy(PRESET_NAMES['general-community'], deep_copy(PRESET_SETTINGS),
                                        follows_preset: true, preset: preset)['id']
      end

      # A stored policy as the API shows it: an own preset policy is `live` while it follows its
      # preset and `pinned` otherwise; any other preset policy is a `copy`.
      def show_policy(item)
        shown = item.except('baseline', 'followsPreset')
        if (preset = item['preset'])
          mode = if preset['own'] then item['followsPreset'] ? 'live' : 'pinned'
                 else 'copy'
                 end
          shown['preset'] = { 'id' => preset['id'], 'version' => preset['version'], 'latestVersion' => 1, 'mode' => mode }
        end
        shown.merge('projectIds' => item['id'] == @project_policy_id ? [@project_id] : [])
      end

      def find_policy(id)
        ensure_policies
        @policies[id] || fail!(ErrorCodes::POLICY_NOT_FOUND)
      end

      # `/policies` and `/policies/:id[/action]`, the API key's organisation's policies.
      def policies(method, parts, query, json)
        _, id, *rest = parts
        if id.nil?
          return policy_page(query) if method == 'GET'
          return create_policy(json) if method == 'POST'

          route_not_found!(method, parts)
        end
        policy(method, id, rest, json)
      end

      # A page of the organisation's policies, oldest first unless `sort` says otherwise.
      def policy_page(query)
        ensure_policies
        page(@policies.values.map { |item| show_policy(item) }, query, JSON.generate(['policies', @project_id]),
             default: { 'field' => 'createdAt', 'direction' => 'asc' })
      end

      # Refuses settings the API refuses (MODERATION_POLICY_SETTINGS_SCHEMA): every category, each
      # with an `action` and its `allowances` and `restrictions` lists, and no other category.
      def check_policy_settings(settings)
        categories = settings.is_a?(Hash) ? settings['categorySettings'] : nil
        invalid!('validation/invalid-type', 'settings', settings) unless settings.is_a?(Hash)
        unless categories.is_a?(Hash)
          invalid!('validation/invalid-type', 'settings.categorySettings', MockValidation.at(settings, 'categorySettings'))
        end
        # Like the API, settings without `ai-safety` allow it.
        categories['ai-safety'] = { 'action' => 'allow', 'allowances' => [], 'restrictions' => [] } unless categories.key?('ai-safety')
        MockClassification::CATEGORIES.each do |category|
          path = "settings.categorySettings.#{category}"
          value = MockValidation.at(categories, category)
          invalid!('validation/invalid-type', path, value) unless value.is_a?(Hash)
          %w[allowances restrictions].each do |key|
            invalid!('validation/invalid-type', "#{path}.#{key}", MockValidation.at(value, key)) unless value[key].is_a?(Array)
          end
          action = MockValidation.at(value, 'action')
          invalid!('validation/invalid-value', "#{path}.action", action) unless POLICY_ACTIONS.include?(action)
        end
        unknown = categories.keys.find { |key| !MockClassification::CATEGORIES.include?(key) }
        invalid!('validation/unknown-field', 'settings.categorySettings', categories, key: unknown) if unknown
      end

      def create_policy(json)
        ensure_policies
        name, preset_id, settings = json.values_at('name', 'presetId', 'settings')
        check_policy_name(json)
        invalid!('validation/invalid-value', 'presetId', preset_id) if json.key?('presetId') && !PRESET_NAMES.key?(preset_id)
        check_policy_settings(settings) if json.key?('settings')
        # The API's refinements: settings or presetId, and a name with settings.
        if json.key?('settings') == json.key?('presetId')
          invalid!('validation/invalid-value', 'settings', MockValidation.at(json, 'settings'))
        end
        invalid!('validation/invalid-value', 'name') unless preset_id || json.key?('name')
        named = json.key?('name')
        description = json['description'].is_a?(String) ? json['description'] : ''
        item = if preset_id
                 origin = { 'id' => preset_id, 'version' => 1, 'own' => false }
                 new_policy(named ? name.strip : PRESET_NAMES[preset_id], deep_copy(PRESET_SETTINGS),
                            description: description, preset: origin)
               else
                 new_policy(name.strip, settings, description: description)
               end
        # Like the API, a new policy is 201 Created.
        respond(201, deep_copy(show_policy(item)))
      end

      def assign_policy(json)
        item = find_policy(json['policyId'].to_s)
        @project_policy_id = item['id']
        item
      end

      # Saves new values under the next revision, once `revision` is the current one.
      def save_policy(item, revision, values)
        fail!(ErrorCodes::POLICY_REVISION_CONFLICT) unless revision.is_a?(Integer) && revision == item['revision']

        item.merge!(values, 'revision' => item['revision'] + 1, 'updatedAt' => @now.call)
        show_policy(item)
      end

      def policy(method, id, rest, json)
        item = find_policy(id)
        case [method, rest]
        in ['GET', []] then show_policy(item)
        in ['PATCH', []] then update_policy(item, json)
        in ['DELETE', []]
          fail!(ErrorCodes::POLICY_IN_USE) if item['id'] == @project_policy_id
          @policies.delete(id)
          {}
        in ['POST', ['reset']] then restore_policy(item, 'reset', json)
        in ['POST', ['upgrade']] then restore_policy(item, 'upgrade', json)
        in ['PUT', ['automatic-updates']] then set_policy_automatic_updates(item, json)
        else route_not_found!(method, ['policies', id, *rest])
        end
      end

      # Like the API's schema: a policy's name is 1 to 80 characters once trimmed.
      def check_policy_name(json)
        return unless json.key?('name')

        name = json['name']
        invalid!('validation/invalid-type', 'name', name) unless name.is_a?(String)
        invalid!('validation/too-small', 'name', name.strip) if name.strip.empty?
        invalid!('validation/too-big', 'name', name.strip) if name.strip.length > 80
      end

      def update_policy(item, json)
        check_policy_name(json)
        check_policy_settings(json['settings']) if json.key?('settings')
        values = %w[name description].select { |key| json[key].is_a?(String) }
                                     .to_h { |key| [key, key == 'name' ? json[key].strip : json[key]] }
        values['settings'] = json['settings'] if json.key?('settings')
        # Saving a `live` policy pins it.
        save_policy(item, json['revision'], values.merge('followsPreset' => false))
      end

      # Resets a `pinned` or `copy` policy to its preset release, or upgrades it to the latest.
      def restore_policy(item, operation, json)
        preset = item['preset']
        fail!(ErrorCodes::POLICY_NO_PRESET) if preset.nil? || item['followsPreset']
        fail!(ErrorCodes::POLICY_PRESET_VERSION_CONFLICT) unless json['presetVersion'] == preset['version']
        # The mock's presets have one release, so an upgrade never has a newer one to apply.
        fail!(ErrorCodes::POLICY_PRESET_UPDATE_UNAVAILABLE) if operation == 'upgrade'

        save_policy(item, json['revision'], 'settings' => deep_copy(item['baseline']))
      end

      def set_policy_automatic_updates(item, json)
        enabled = json['enabled'] == true
        preset = item['preset']
        fail!(ErrorCodes::POLICY_AUTOMATIC_UPDATES_UNAVAILABLE) if preset.nil? || !preset['own'] || item['followsPreset'] == enabled
        fail!(ErrorCodes::POLICY_REVISION_CONFLICT) unless json['revision'] == item['revision']
        fail!(ErrorCodes::POLICY_PRESET_VERSION_CONFLICT) unless json['presetVersion'] == 1

        values = { 'followsPreset' => enabled }
        values.merge!('name' => PRESET_NAMES[preset['id']], 'description' => '', 'settings' => deep_copy(item['baseline'])) if enabled
        save_policy(item, json['revision'], values)
      end

      # Authors, like AuthorModel.ts: an upload naming an `authorId` creates or touches its author,
      # and the author's strikes are their uploads whose current decision blocks or purges them. The
      # mock counts strikes when it reads an author, from the uploads since the author's record
      # began, so a deleted author's earlier uploads don't count again; `lastStrikeAt` is the latest
      # such upload's `updatedAt`. The mock has no author rule, and a watched author's uploads aren't held.

      # Records the author an upload names, or that it was seen again, and returns their status as
      # the upload arrived ({#upload_author}), read before recording them, or nil without an author.
      def touch_author(asset)
        author_id, seen_at = asset.values_at('authorId', 'createdAt')
        return unless author_id

        upload_author(author_id).tap { record_author(author_id, seen_at) }
      end

      # Records an author first seen at `seen_at`, or that one was seen again then.
      def record_author(author_id, seen_at)
        stored = @state.authors[author_id]
        return stored['lastSeenAt'] = [stored['lastSeenAt'], seen_at].max if stored

        @state.authors[author_id] = { 'id' => author_id, 'authorId' => author_id, 'status' => 'active', 'statusUntil' => nil,
                                      'statusReason' => nil, 'statusActor' => nil, 'statusChangedAt' => nil, 'strikes' => 0,
                                      'lastStrikeAt' => nil, 'createdAt' => seen_at, 'lastSeenAt' => seen_at, 'revision' => 1,
                                      'subject' => nil, 'name' => nil, 'email' => nil, 'replyEmails' => true }
      end

      def find_author(author_id) = @state.authors[author_id] || fail!(ErrorCodes::AUTHOR_NOT_FOUND)

      # Counts every author's strikes from the project's uploads, as the API keeps them.
      def count_strikes
        @state.authors.each_value { |stored| stored.merge!('strikes' => 0, 'lastStrikeAt' => nil) }
        project_assets.each do |item|
          stored = item['authorId'] && @state.authors[item['authorId']]
          next unless stored && item['parentId'].nil? && item['createdAt'] >= stored['createdAt']
          next unless %w[blocked purged].include?(item.dig('classification', 'moderation', 'decision'))

          # A reviewer's reason alone, except a fake, is about the content rather than the author.
          review = item.dig('classification', 'moderation', 'review')
          next if review && ![nil, 'fake'].include?(review['reason']) && review['categories'].empty?

          stored['strikes'] += 1
          stored['lastStrikeAt'] = [stored['lastStrikeAt'] || 0, item['updatedAt'] || item['createdAt']].max
        end
      end

      # The author as the API returns it: a status whose `statusUntil` has passed has ended.
      def show_author(stored, counted: false)
        count_strikes unless counted
        until_time = stored['statusUntil']
        ended = !until_time.nil? && until_time <= @now.call
        { 'authorId' => stored['authorId'], 'status' => ended ? 'active' : stored['status'],
          'statusUntil' => ended ? nil : until_time, 'statusReason' => ended ? nil : stored['statusReason'],
          'statusActor' => ended ? nil : stored['statusActor'],
          'statusChangedAt' => ended ? until_time : stored['statusChangedAt'],
          'strikes' => stored['strikes'], 'lastStrikeAt' => stored['lastStrikeAt'], 'firstSeenAt' => stored['createdAt'],
          'lastSeenAt' => stored['lastSeenAt'], 'revision' => stored['revision'], 'profile' => author_profile(stored) }
      end

      # The Discussions profile stored on an author who signed in or was imported, or nil for an
      # author only uploads name. The mock imports and moderates no pictures.
      def author_profile(stored)
        return nil if stored['name'].nil?

        published = @state.posts.each_value.count { |post| post['authorId'] == stored['authorId'] && visible_post?(post) }
        { 'name' => stored['name'], 'avatar' => nil, 'email' => stored['email'],
          'replyEmails' => stored['replyEmails'], 'publishedPosts' => published, 'createdAt' => stored['createdAt'] }
      end

      # `GET /projects/:projectId/authors/:authorId/export`: the author, and their discussion posts
      # other than deleted ones, oldest first. The mock records no likes.
      def export_author(author_id)
        author = show_author(find_author(author_id))
        posts = @state.posts.values.select { |post| post['authorId'] == author_id && post['status'] != 'deleted' }
        posts = posts.sort_by { |post| [post['createdAt'], post['id']] }
        { 'author' => author,
          'posts' => posts.map do |post|
            thread = @state.threads[post['threadId']]
            { 'id' => post['id'], 'threadNamespace' => thread ? thread['namespace'] : 'default',
              'threadKey' => thread ? thread['key'] : '', 'threadUrl' => thread&.fetch('url'),
              'parentId' => post['parentId'], 'body' => post['body'], 'attachments' => [],
              'status' => post['status'], 'createdAt' => post['createdAt'], 'editedAt' => post['editedAt'],
              'revision' => post['revision'] }
          end,
          'likes' => [] }
      end

      # `DELETE /projects/:projectId/authors/:authorId`: the author goes, and their discussion posts
      # become deleted placeholders with no text.
      def delete_author(author_id)
        find_author(author_id)
        @state.authors.delete(author_id)
        now = @now.call
        @state.posts.each_value do |post|
          next if post['authorId'] != author_id || post['status'] == 'deleted'

          post.merge!('status' => 'deleted', 'body' => '', 'removedBy' => nil, 'removal' => nil, 'updatedAt' => now)
        end
        {}
      end

      # `GET /projects/:projectId/authors`: most recently seen first unless `sort` says otherwise,
      # filtered by stored `status` and/or `email`.
      def list_authors(query)
        status = query['status']
        invalid!('validation/invalid-value', 'status', status) unless status.nil? || AUTHOR_STATUSES.include?(status)
        email = author_email_filter(query)
        count_strikes
        items = @state.authors.values.select do |stored|
          (status.nil? || stored['status'] == status) && author_matches?(stored, email)
        end
        result = page(items, query, "authors:#{@project_id}:#{status}:#{email}",
                      fields: %w[lastSeenAt createdAt strikes id], default: { 'field' => 'lastSeenAt', 'direction' => 'desc' })
        result.merge('items' => result['items'].map do |row|
          show_author(@state.authors[row['authorId']], counted: true)
        end)
      end

      # The list's `email` filter, checked as the API's query schema does; trimmed and lowercased.
      def author_email_filter(query)
        email = query['email']&.strip&.downcase
        invalid!('validation/invalid-format', 'email', email) if email && !email.match?(/\A[^\s@]+@[^\s@]+\.[^\s@]+\z/)
        invalid!('validation/too-big', 'email', email) if email && js_length(email) > 320
        email
      end

      def author_matches?(stored, email)
        return true if email.nil?

        !stored['name'].nil? && stored['email'] == email
      end

      # `PATCH /projects/:projectId/authors/:authorId/profile`: sets an author's `replyEmails`. An
      # author without a profile (one only uploads name) is `author/not-found`.
      def update_author_profile(author_id, json)
        json = {} unless json.is_a?(Hash)
        unknown = json.keys.find { |key| key != 'replyEmails' }
        invalid!('validation/unknown-field', '', json, key: unknown) if unknown
        reply_emails = json.fetch('replyEmails', MockValidation::ABSENT)
        invalid!('validation/invalid-type', 'replyEmails', reply_emails) unless [true, false].include?(reply_emails)
        stored = find_author(author_id)
        fail!(ErrorCodes::AUTHOR_NOT_FOUND) if stored['name'].nil?

        stored['replyEmails'] = reply_emails
        show_author(stored)
      end

      def author(method, author_id, json)
        case method
        when 'GET' then show_author(find_author(author_id))
        when 'PATCH' then update_author(author_id, json)
        when 'DELETE' then delete_author(author_id)
        else route_not_found!(method, ['projects', @project_id, 'authors', author_id])
        end
      end

      # `GET /projects/:projectId/authors/:authorId/signals`: the mock gives no bot or spam signals,
      # so an author it knows has none.
      def author_signals(author_id, query)
        check_range(query.fetch('pageSize', 50), 'pageSize', 100)
        find_author(author_id)
        { 'items' => [] }
      end

      # Like AuthorApi.ts's schema: a strict body with a known `status`, whole-number `statusUntil`
      # and `revision`, and a `reason` of at most AUTHOR_REASON_MAX_LENGTH characters once trimmed.
      def check_author_update(json)
        unknown = json.keys.find { |key| !AUTHOR_UPDATE_KEYS.include?(key) }
        invalid!('validation/unknown-field', '', json, key: unknown) if unknown
        status = MockValidation.at(json, 'status')
        invalid!('validation/invalid-value', 'status', status) unless AUTHOR_STATUSES.include?(status)
        until_time, reason = json.values_at('statusUntil', 'reason')
        invalid!('validation/invalid-type', 'statusUntil', until_time) unless until_time.nil? || whole_number?(until_time)
        invalid!('validation/invalid-type', 'reason', reason) unless reason.nil? || reason.is_a?(String)
        invalid!('validation/too-big', 'reason', reason) if reason.is_a?(String) && reason.strip.length > AUTHOR_REASON_MAX_LENGTH
        invalid!('validation/invalid-type', 'revision', json['revision']) if json.key?('revision') && !whole_number?(json['revision'])
      end

      # Whether `until_time` suits `status`: a future time for `suspended`, none or a future time for
      # `watched`, and none for `active` and `banned`.
      def status_until_valid?(status, until_time, now)
        case status
        when 'suspended' then !until_time.nil? && until_time > now
        when 'watched' then until_time.nil? || until_time > now
        else until_time.nil?
        end
      end

      # `PATCH /projects/:projectId/authors/:authorId`, like AuthorApi.ts: the body is checked first,
      # then a `revision` other than the author's is `author/changed`, then `statusUntil` must suit
      # the status. A change of status or `statusUntil` records `author.status-changed`.
      def update_author(author_id, json)
        json = {} unless json.is_a?(Hash)
        check_author_update(json)
        now = @now.call
        stored = @state.authors[author_id]
        unless stored
          fail!(ErrorCodes::AUTHOR_NOT_FOUND) if author_id.match?(/\Aathr_[A-Za-z0-9]+\z/)

          record_author(author_id, now)
          stored = @state.authors[author_id]
        end
        fail!(ErrorCodes::AUTHOR_CHANGED) if json.key?('revision') && json['revision'] != stored['revision']
        status = json['status']
        until_time = json['statusUntil']&.to_i
        fail!(ErrorCodes::AUTHOR_STATUS_UNTIL_INVALID) unless status_until_valid?(status, until_time, now)

        previous = show_author(stored)['status']
        changed = previous != status || stored['statusUntil'] != until_time
        reason = json['reason'].is_a?(String) ? json['reason'].strip : ''
        stored.merge!('status' => status, 'statusUntil' => until_time, 'statusReason' => reason.empty? ? nil : reason,
                      'statusActor' => deep_copy(API_KEY_ACTOR), 'statusChangedAt' => now, 'revision' => stored['revision'] + 1)
        author_status_changed(stored, previous) if changed
        show_author(stored, counted: true)
      end

      def author_status_changed(stored, previous)
        record_event({ 'type' => 'author.status-changed', 'severity' => 'high',
                       'facts' => [{ 'key' => 'author-id', 'value' => stored['authorId'] },
                                   { 'key' => 'status', 'value' => stored['status'] },
                                   { 'key' => 'previous-status', 'value' => previous },
                                   { 'key' => 'status-until', 'value' => stored['statusUntil'] },
                                   { 'key' => 'reason', 'value' => stored['statusReason'] },
                                   { 'key' => 'strikes', 'value' => stored['strikes'] },
                                   { 'key' => 'revision', 'value' => stored['revision'] }] },
                     { 'kind' => 'author', 'id' => stored['authorId'], 'sequence' => stored['revision'] })
      end

      # Platform settings and discussions, like DiscussionModel.ts. Threads, posts and authors live
      # in memory; posts come only from imports, as the mock has no widget. Counts
      # (`postCount`, `replyCount`, `publishedPosts`) are counted when read: a post counts
      # when readers can see it (`published` or `limited`). Imports ignore `classify`, keep each
      # line's status and record no likes.

      def find_thread(thread_id) = @state.threads[thread_id] || fail!(ErrorCodes::THREAD_NOT_FOUND)
      def find_post(post_id) = @state.posts[post_id] || fail!(ErrorCodes::POST_NOT_FOUND)

      def boolean?(value) = [true, false].include?(value)

      def check_boolean(value, path)
        invalid!('validation/invalid-type', path, value) unless boolean?(value)
        value
      end

      # Whether readers can see a post with this status, so it counts.
      def visible_post?(post) = %w[published limited].include?(post['status'])

      # A strict schema's check: the first key it doesn't take is `validation/unknown-field`.
      def reject_unknown_keys(object, path, keys)
        unknown = object.keys.find { |key| !keys.include?(key) }
        invalid!('validation/unknown-field', path, object, key: unknown) if unknown
      end

      def check_processing_options(value, path = 'processingOptions')
        return if value.nil?

        check_object(value, path)
        reject_unknown_keys(value, path, %w[retainContent storeSensitiveMetadata detectRepeats features])
      end

      def check_object(value, path)
        invalid!('validation/invalid-type', path, value) unless value.is_a?(Hash)
        value
      end

      def check_enum(value, path, values)
        invalid!('validation/invalid-value', path, value) unless value.is_a?(String) && values.include?(value)
      end

      # A string the schema trims, of `min` to `max` characters (UTF-16 code units, as the API counts).
      def check_text(value, path, min, max)
        invalid!('validation/invalid-type', path, value) unless value.is_a?(String)
        trimmed = value.strip
        invalid!('validation/too-small', path, trimmed) if js_length(trimmed) < min
        invalid!('validation/too-big', path, trimmed) if js_length(trimmed) > max
        trimmed
      end

      # The ID of an asset or folder: `prefix` and 20 base62 characters.
      def check_id(value, prefix, path)
        invalid!('validation/invalid-type', path, value) unless value.is_a?(String)
        invalid!('validation/invalid-format', path, value) unless value.match?(/\A#{prefix}_[0-9A-Za-z]{20}\z/)
        value
      end

      def check_integer(value, path, min, max)
        invalid!('validation/invalid-type', path, value) unless whole_number?(value)
        invalid!('validation/too-small', path, value) if value < min
        invalid!('validation/too-big', path, value) if value > max
        value.to_i
      end

      def js_length(text) = text.encode(Encoding::UTF_16LE).bytesize / 2

      def check_site_origins(origins, base_path = 'settings.origins')
        invalid!('validation/invalid-type', base_path, origins) unless origins.is_a?(Array)
        checked = origins.each_with_index.map do |origin, index|
          path = "#{base_path}.#{index}"
          invalid!('validation/invalid-type', path, origin) unless origin.is_a?(String)
          normalized = origin.strip.downcase
          invalid!('validation/too-big', path, normalized) if normalized.length > SITE_ORIGIN_MAX_LENGTH
          invalid!('validation/invalid-format', path, normalized) unless normalized.match?(SITE_ORIGIN_PATTERN)
          normalized
        end
        invalid!('validation/too-big', base_path, origins) if checked.size > SITE_ORIGINS_MAX
        checked
      end

      # An http or https URL of up to HTTP_URL_MAX_LENGTH characters, or nil.
      def check_http_url(url, path)
        return nil if url.nil?

        invalid!('validation/invalid-type', path, url) unless url.is_a?(String)
        trimmed = url.strip
        invalid!('validation/too-big', path, trimmed) if js_length(trimmed) > HTTP_URL_MAX_LENGTH
        invalid!('validation/invalid-format', path, trimmed) unless trimmed.match?(%r{\Ahttps?://})
        trimmed
      end

      # A thread title of up to THREAD_TITLE_MAX_LENGTH characters, or nil.
      def check_thread_title(title, path) = title.nil? ? nil : check_text(title, path, 0, THREAD_TITLE_MAX_LENGTH)

      # An author ID, kept as given.
      def check_author_id(value, path)
        invalid!('validation/invalid-type', path, value) unless value.is_a?(String)
        invalid!('validation/too-small', path, value) if value.empty?
        invalid!('validation/too-big', path, value) if js_length(value) > AUTHOR_ID_MAX_LENGTH
        value
      end

      # A private thread's members: up to 100 author IDs, each listed once, and at least `min`.
      def check_thread_members(members, min)
        invalid!('validation/invalid-type', 'members', members) unless members.is_a?(Array)
        members.each_with_index { |member, index| check_author_id(member, "members.#{index}") }
        invalid!('validation/too-small', 'members', members) if members.size < min
        invalid!('validation/too-big', 'members', members) if members.size > PRIVATE_THREAD_MAX_MEMBERS
        invalid!('validation/invalid-value', 'members', members) if members.uniq.size != members.size
        members
      end

      # Discussions settings to change, as DISCUSSION_SETTINGS_UPDATE_SCHEMA reads them: every key optional,
      # `signIn` a whole object of its own.
      def check_discussion_settings(value, path)
        settings = check_object(value, path)
        reject_unknown_keys(settings, path, DEFAULT_DISCUSSION_SETTINGS.keys)
        DISCUSSION_SETTING_BOOLEANS.each do |key|
          invalid!('validation/invalid-type', "#{path}.#{key}", settings[key]) if settings.key?(key) && !boolean?(settings[key])
        end
        check_sign_in(settings, "#{path}.signIn") if settings.key?('signIn')
        check_enum(settings['premoderation'], "#{path}.premoderation", DISCUSSION_PREMODERATIONS) if settings.key?('premoderation')
        check_integer(settings['newAuthorPosts'], "#{path}.newAuthorPosts", 1, 50) if settings.key?('newAuthorPosts')
        check_enum(settings['sort'], "#{path}.sort", DISCUSSION_SORTS) if settings.key?('sort')
        check_integer(settings['closeAfterDays'], "#{path}.closeAfterDays", 1, 3650) unless settings['closeAfterDays'].nil?
        settings
      end

      def check_sign_in(settings, path)
        sign_in = check_object(settings['signIn'], path)
        reject_unknown_keys(sign_in, path, %w[sso email])
        %w[sso email].each do |key|
          invalid!('validation/invalid-type', "#{path}.#{key}", MockValidation.at(sign_in, key)) unless [true, false].include?(sign_in[key])
        end
      end

      # Theme values to change, as SITE_THEME_UPDATE_SCHEMA reads them: every key optional, a palette
      # given is a whole palette, colours `#rrggbb` or nil, trimmed.
      def check_site_theme(value, path)
        theme = check_object(value, path).dup
        reject_unknown_keys(theme, path, DEFAULT_SITE_THEME.keys)
        check_enum(theme['colorScheme'], "#{path}.colorScheme", %w[auto light dark]) if theme.key?('colorScheme')
        SITE_THEME_SCHEMES.each do |scheme|
          next unless theme.key?(scheme)

          theme[scheme] = check_site_theme_palette(theme[scheme], "#{path}.#{scheme}")
        end
        check_integer(theme['radius'], "#{path}.radius", 0, 24) unless theme['radius'].nil?
        unless theme['fontFamily'].nil?
          # The API also refuses a family missing from Google Fonts; the mock takes any name.
          theme['fontFamily'] = check_text(theme['fontFamily'], "#{path}.fontFamily", 1, 100)
        end
        theme
      end

      # A whole palette: both colours, each `#rrggbb` (trimmed) or nil.
      def check_site_theme_palette(value, path)
        palette = check_object(value, path).dup
        reject_unknown_keys(palette, path, SITE_THEME_COLORS)
        SITE_THEME_COLORS.each do |key|
          color = MockValidation.at(palette, key)
          next if color.nil?

          invalid!('validation/invalid-type', "#{path}.#{key}", color) unless color.is_a?(String)
          invalid!('validation/invalid-format', "#{path}.#{key}", color.strip) unless color.strip.match?(/\A#\h{6}\z/)
          palette[key] = color.strip
        end
        palette
      end

      # Settings merged over `base`, `signIn` included (resolveDiscussionSettings).
      def resolve_discussion_settings(settings, base = DEFAULT_DISCUSSION_SETTINGS)
        settings ||= {}
        deep_copy(base.merge(settings).merge('signIn' => base['signIn'].merge(settings['signIn'] || {})))
      end

      def resolve_site_theme(theme)
        theme ? deep_copy(DEFAULT_SITE_THEME.merge(theme)) : deep_copy(DEFAULT_SITE_THEME)
      end

      # A cursor list that takes only `cursor`, `pageSize` and `filters` in its query.
      def check_list_query(query, filters = [])
        unknown = query.keys.find { |key| !%w[cursor pageSize].include?(key) && !filters.include?(key) }
        invalid!('validation/unknown-field', '', {}, key: unknown) if unknown
      end

      def check_native_apps(value, path = 'settings.nativeApps')
        invalid!('validation/invalid-type', path, value) unless boolean?(value)
      end

      # A project's default folder: nil (the project's root) or one of the project's folders.
      def check_project_folder_id(folder_id, path = 'settings.defaultFolderId')
        return nil if folder_id.nil?

        invalid!('validation/invalid-type', path, folder_id) unless folder_id.is_a?(String)
        invalid!('validation/invalid-format', path, folder_id) unless folder_id.match?(/\Afldr_[0-9A-Za-z]{20}\z/)
        check_folder(folder_id)['id']
      end

      # Custom domains, like CustomDomains.ts. They live in memory; the mock has no edge provider, so
      # a new domain waits for its DNS record (`pending-dns`) and stays there.

      def find_domain(domain_id) = @state.domains[domain_id] || fail!(ErrorCodes::CUSTOM_DOMAIN_NOT_FOUND)

      # A domain's hostname, trimmed and lowercased: a subdomain other than CalmLens's own.
      def check_domain_hostname(hostname)
        invalid!('validation/invalid-type', 'hostname', hostname) unless hostname.is_a?(String)
        normalized = hostname.strip.downcase
        invalid!('validation/too-big', 'hostname', normalized) if normalized.length > DOMAIN_HOSTNAME_MAX_LENGTH
        invalid!('validation/invalid-format', 'hostname', normalized) unless normalized.match?(DOMAIN_HOSTNAME_PATTERN)
        if normalized == 'calmlens.com' || normalized.end_with?('.calmlens.com')
          invalid!('validation/invalid-value', 'hostname', normalized)
        end
        normalized
      end

      # What a domain serves, of the options the body holds.
      def check_domain_options(json)
        options = json.slice('cloudinaryPaths', 'sharedPages')
        options.each { |key, value| check_boolean(value, key) }
      end

      # `GET /projects/:projectId/domains`: newest first.
      def list_domains(query)
        check_list_query(query)
        domains = @state.domains.values.select do |domain|
          domain['projectId'] == @project_id
        end
        page(domains, query, "domains:#{@project_id}")
      end

      # `POST /projects/:projectId/domains`: the 11th domain is
      # `custom-domain/limit-reached` and a hostname already added is `custom-domain/hostname-taken`.
      def create_domain(json)
        invalid!('validation/invalid-type', '', json) unless json.is_a?(Hash)
        reject_unknown_keys(json, '', DOMAIN_CREATE_KEYS)
        hostname = check_domain_hostname(MockValidation.at(json, 'hostname'))
        options = check_domain_options(json)
        if @state.domains.values.count { |domain| domain['projectId'] == @project_id } >= CUSTOM_DOMAINS_MAX_PER_PROJECT
          fail!(ErrorCodes::CUSTOM_DOMAIN_LIMIT_REACHED, details: { 'limit' => CUSTOM_DOMAINS_MAX_PER_PROJECT })
        end
        if @state.domains.values.any? { |domain| domain['hostname'] == hostname }
          fail!(ErrorCodes::CUSTOM_DOMAIN_HOSTNAME_TAKEN, details: { 'hostname' => hostname })
        end
        now = @now.call
        domain_id = @create_id.call('dom')
        domain = { 'id' => domain_id, 'projectId' => @project_id, 'hostname' => hostname,
                   'status' => 'pending-dns',
                   'verificationRecord' => { 'type' => 'TXT', 'name' => "_calmlens-verification.#{hostname}",
                                             'value' => "calmlens-verification=#{domain_id}" },
                   'dnsRecord' => { 'type' => 'CNAME', 'name' => hostname, 'value' => DOMAIN_CNAME_TARGET },
                   'problems' => [], 'cloudinaryPaths' => false, 'sharedPages' => false, 'checkedAt' => nil,
                   'createdAt' => now, 'updatedAt' => now, **options }
        @state.domains[domain['id']] = domain
        respond(201, deep_copy(domain))
      end

      def domain(method, parts, json)
        domain_id = parts[1]
        case [method, parts[2..]]
        in ['GET', []] then find_domain(domain_id)
        in ['PATCH', []] then update_domain(domain_id, json)
        in ['DELETE', []] then delete_domain(domain_id)
        else route_not_found!(method, parts)
        end
      end

      # `PATCH /domains/:domainId`: changes only what the body holds.
      def update_domain(domain_id, json)
        invalid!('validation/invalid-type', '', json) unless json.is_a?(Hash)
        reject_unknown_keys(json, '', DOMAIN_UPDATE_KEYS)
        options = check_domain_options(json)
        domain = find_domain(domain_id)
        domain.merge!(options, 'updatedAt' => @now.call)
      end

      # `DELETE /domains/:domainId`: the domain stops serving; its assets stay.
      def delete_domain(domain_id)
        find_domain(domain_id)
        @state.domains.delete(domain_id)
        {}
      end

      # Shared pages, like SharedPages.ts. They live in memory; the mock serves none of them, so `url` is
      # a link of the API's shape that opens nothing, and no files arrive through it.

      def find_shared_page(id) = @state.shared_pages[id] || fail!(ErrorCodes::SHARED_PAGE_NOT_FOUND)

      def show_shared_page(page)
        expired = page['expiresAt'] && page['expiresAt'] <= @now.call
        page.merge('url' => "https://mock.calmlens.page/#{page['slug'] || page['id'].delete_prefix('shr_')}",
                   'status' => expired ? 'expired' : 'active')
      end

      # The settings a body holds, as a page keeps them. Only an update takes null for what it can remove.
      def check_shared_page_body(json, update:)
        invalid!('validation/invalid-type', '', json) unless json.is_a?(Hash)
        reject_unknown_keys(json, '', SHARED_PAGE_KEYS)
        clearable = SHARED_PAGE_NULLABLE_KEYS + (update ? SHARED_PAGE_CLEARABLE_KEYS : [])
        settings = json.to_h do |field, value|
          [field, value.nil? && clearable.include?(field) ? nil : check_shared_page_field(field, value)]
        end
        settings['passwordProtected'] = !settings.delete('password').nil? if settings.key?('password')
        # Checked but not kept: an API key has nobody to email.
        settings.except('notifyCreator')
      end

      def check_shared_page_field(field, value)
        case field
        when 'sections' then check_shared_page_sections(value)
        when 'collect' then check_shared_page_collection(value)
        when 'title' then check_text(value, field, 1, 120)
        when 'message' then check_text(value, field, 1, 1000)
        when 'slug' then check_shared_page_slug(value)
        when 'coverAssetId' then check_id(value, 'asset', field)
        when 'maxDownloads' then check_integer(value, field, 1, SHARED_PAGE_MAX_DOWNLOAD_LIMIT)
        when 'allowedEmails' then check_shared_page_emails(value)
        when 'password' then check_shared_page_password(value)
        when 'expiresAt' then check_integer(value, field, 1, (2**53) - 1)
        else check_boolean(value, field)
        end
      end

      def check_shared_page_sections(sections)
        invalid!('validation/invalid-type', 'sections', sections) unless sections.is_a?(Array)
        invalid!('validation/too-big', 'sections', sections) if sections.length > SHARED_PAGE_MAX_SECTIONS
        sections.each_with_index.map { |section, index| check_shared_page_section(section, "sections.#{index}") }
      end

      # A section shows a folder or assets, never both or neither.
      def check_shared_page_section(section, path)
        check_object(section, path)
        title, folder_id, include_subfolders, asset_ids = section.values_at(*SHARED_PAGE_SECTION_KEYS)
        title = check_text(title, "#{path}.title", 1, 120) unless title.nil?
        check_id(folder_id, 'fldr', "#{path}.folderId") unless folder_id.nil?
        check_boolean(include_subfolders, "#{path}.includeSubfolders") if section.key?('includeSubfolders')
        check_shared_page_assets(asset_ids, "#{path}.assetIds") unless asset_ids.nil?
        reject_unknown_keys(section, path, SHARED_PAGE_SECTION_KEYS)
        invalid!('validation/invalid-value', path, section) if folder_id.nil? == asset_ids.nil?
        { 'title' => title, 'folderId' => folder_id,
          'includeSubfolders' => !folder_id.nil? && include_subfolders != false, 'assetIds' => asset_ids&.uniq }
      end

      def check_shared_page_assets(asset_ids, path)
        invalid!('validation/invalid-type', path, asset_ids) unless asset_ids.is_a?(Array)
        invalid!('validation/too-small', path, asset_ids) if asset_ids.empty?
        invalid!('validation/too-big', path, asset_ids) if asset_ids.length > SHARED_PAGE_SECTION_MAX_ASSETS
        asset_ids.each_with_index { |id, index| check_id(id, 'asset', "#{path}.#{index}") }
      end

      def check_shared_page_collection(collect)
        check_object(collect, 'collect')
        check_id(collect['folderId'], 'fldr', 'collect.folderId') unless collect['folderId'].nil?
        reject_unknown_keys(collect, 'collect', %w[folderId])
        { 'folderId' => collect['folderId'] }
      end

      def check_shared_page_slug(value)
        invalid!('validation/invalid-type', 'slug', value) unless value.is_a?(String)
        slug = value.strip.downcase
        valid = slug.length.between?(3, 60) && slug.match?(SHARED_PAGE_SLUG_PATTERN) && !SHARED_PAGE_RESERVED_SLUGS.include?(slug)
        invalid!('validation/invalid-value', 'slug', slug) unless valid
        slug
      end

      def check_shared_page_emails(emails)
        invalid!('validation/invalid-type', 'allowedEmails', emails) unless emails.is_a?(Array)
        invalid!('validation/too-big', 'allowedEmails', emails) if emails.length > SHARED_PAGE_MAX_ALLOWED_EMAILS
        emails.each_with_index.map do |email, index|
          path = "allowedEmails.#{index}"
          invalid!('validation/invalid-type', path, email) unless email.is_a?(String)
          entry = email.strip.downcase
          valid = js_length(entry) <= 254 && entry.match?(SHARED_PAGE_ALLOWED_EMAIL_PATTERN)
          invalid!('validation/invalid-value', path, entry) unless valid
          entry
        end.uniq
      end

      def check_shared_page_password(password)
        invalid!('validation/invalid-type', 'password', password) unless password.is_a?(String)
        invalid!('validation/too-small', 'password', password) if js_length(password) < 6
        invalid!('validation/too-big', 'password', password) if js_length(password) > 128
        password
      end

      # The folders and assets of new sections must exist, unless `kept` showed them already.
      def check_shared_page_content(sections, kept)
        (sections.filter_map { |section| section['folderId'] } - kept.map { |section| section['folderId'] })
          .each { |id| check_folder(id) }
        named = sections.flat_map { |section| section['assetIds'] || [] }.uniq
        missing = (named - kept.flat_map { |section| section['assetIds'] || [] }).reject { |id| shared_asset(id) }
        fail!(ErrorCodes::ASSET_NOT_FOUND, details: { 'assetIds' => missing }) if missing.any?
      end

      # One of the project's assets that a page can show: not a child asset, nor in the trash.
      def shared_asset(id)
        project_assets.find { |item| item['id'] == id && !item['trashedAt'] && !item['parentId'] }
      end

      def check_shared_page_cover(id)
        return if id.nil? || shared_asset(id)&.fetch('type', nil) == 'image'

        fail!(ErrorCodes::ASSET_NOT_FOUND, details: { 'assetIds' => [id] })
      end

      # Keeps `page` with `settings`, in the order the API checks them.
      def put_shared_page(page, settings)
        id = page['id']
        check_shared_page_content(settings['sections'] || [], page['sections'])
        check_shared_page_cover(settings['coverAssetId']) unless settings['coverAssetId'] == page['coverAssetId']
        fail!(ErrorCodes::SHARED_PAGE_EXPIRY_INVALID) if settings['expiresAt'] && settings['expiresAt'] <= @now.call
        updated = page.merge(settings)
        fail!(ErrorCodes::SHARED_PAGE_EMPTY) if updated['sections'].empty? && updated['collect'].nil?
        check_shared_page_limit unless @state.shared_pages.key?(id)
        check_shared_page_slug_free(settings['slug'], id)
        if settings['collect']
          updated['collect'] = { 'fileCount' => 0, 'lastFileAt' => nil, **(page['collect'] || {}), **settings['collect'] }
          check_shared_page_collect_folder(settings['collect']['folderId'])
        end
        show_shared_page(@state.shared_pages[id] = updated)
      end

      def check_shared_page_limit
        return if @state.shared_pages.size < SHARED_PAGES_MAX_PER_PROJECT

        fail!(ErrorCodes::SHARED_PAGE_LIMIT_REACHED, details: { 'limit' => SHARED_PAGES_MAX_PER_PROJECT })
      end

      def check_shared_page_slug_free(slug, id)
        return if slug.nil? || @state.shared_pages.values.none? { |page| page['slug'] == slug && page['id'] != id }

        fail!(ErrorCodes::SHARED_PAGE_SLUG_TAKEN, details: { 'slug' => slug })
      end

      # Files come through an uploader, which refuses a folder the project doesn't have.
      def check_shared_page_collect_folder(folder_id)
        return if folder_id.nil? || @state.folders[folder_id]&.fetch('projectId') == @project_id

        fail!(ErrorCodes::UPLOADER_INVALID_FOLDER)
      end

      # `GET /projects/:projectId/shared-pages`: newest first, or only those showing `folderId`.
      def list_shared_pages(query)
        check_list_query(query, %w[folderId])
        folder_id = check_project_folder_id(query['folderId'], 'folderId')
        pages = @state.shared_pages.values.select do |page|
          folder_id.nil? || page['sections'].any? { |section| section['folderId'] == folder_id }
        end
        page(pages.map { |page| show_shared_page(page) }, query, "shared-pages:#{@project_id}:#{folder_id}")
      end

      # `POST /projects/:projectId/shared-pages`: a page that shows folders and assets, collects files,
      # or both, for seven days unless `expiresAt` says otherwise.
      def create_shared_page(json)
        settings = check_shared_page_body(json, update: false)
        now = @now.call
        page = { 'id' => @create_id.call('shr'), 'projectId' => @project_id, 'slug' => nil, 'title' => nil,
                 'message' => nil, 'coverAssetId' => nil, 'sections' => [], 'collect' => nil, 'allowDownload' => true,
                 'maxDownloads' => nil, 'notifyCreator' => false, 'excludeAiSafetyFlagged' => false,
                 'allowedEmails' => nil, 'allowAccessRequests' => false, 'viewCount' => 0, 'downloadCount' => 0,
                 'lastViewedAt' => nil, 'passwordProtected' => false,
                 'expiresAt' => now + SHARED_PAGE_DEFAULT_LIFETIME_MS, 'createdAt' => now, 'updatedAt' => now }
        respond(201, deep_copy(put_shared_page(page, settings)))
      end

      def shared_page(method, parts, json)
        case [method, parts[2..]]
        in ['GET', []] then show_shared_page(find_shared_page(parts[1]))
        in ['PATCH', []] then update_shared_page(parts[1], json)
        in ['DELETE', []] then delete_shared_page(parts[1])
        else route_not_found!(method, parts)
        end
      end

      # `PATCH /shared-pages/:sharedPageId`: changes only what the body holds.
      def update_shared_page(id, json)
        settings = check_shared_page_body(json, update: true)
        put_shared_page(find_shared_page(id).merge('updatedAt' => @now.call), settings)
      end

      # `DELETE /shared-pages/:sharedPageId`: the page stops opening; its assets stay.
      def delete_shared_page(id)
        find_shared_page(id)
        @state.shared_pages.delete(id)
        {}
      end

      # An optional source ID: a string of 1 to IMPORT_ID_MAX_LENGTH characters, or nil or left out.
      def check_source_id(value, path)
        invalid!('validation/invalid-type', path, value) unless value.is_a?(String)
        invalid!('validation/too-small', path, value) if value.empty?
        invalid!('validation/too-big', path, value) if js_length(value) > IMPORT_ID_MAX_LENGTH
        value
      end

      # An import's lines, as DISCUSSION_IMPORT_BODY_SCHEMA reads them: 1 to DISCUSSION_IMPORT_MAX_LINES.
      def check_import_lines(lines, now)
        invalid!('validation/invalid-type', 'posts', lines) unless lines.is_a?(Array)
        invalid!('validation/too-small', 'posts', lines) if lines.empty?
        invalid!('validation/too-big', 'posts', lines) if lines.size > DISCUSSION_IMPORT_MAX_LINES
        lines.each_with_index.map { |value, index| check_import_line(value, "posts.#{index}", now) }
      end

      # A line with no text is a deleted placeholder, whatever its status.
      def check_import_line(value, path, now)
        line = check_object(value, path)
        reject_unknown_keys(line, path, %w[id parentId thread author body title rating verified attachments createdAt status])
        id = check_source_id(MockValidation.at(line, 'id'), "#{path}.id")
        check_import_attachments(line['attachments'], "#{path}.attachments") if line.key?('attachments')
        parent_id = line['parentId'].nil? ? nil : check_source_id(line['parentId'], "#{path}.parentId")
        thread = check_import_thread(MockValidation.at(line, 'thread'), "#{path}.thread")
        author = check_import_author(MockValidation.at(line, 'author'), "#{path}.author")
        body = MockValidation.at(line, 'body')
        invalid!('validation/invalid-type', "#{path}.body", body) unless body.is_a?(String)
        invalid!('validation/too-big', "#{path}.body", body) if js_length(body) > POST_BODY_MAX_LENGTH
        post_title = nil
        post_title = check_text(line['title'], "#{path}.title", 1, 140) if line.key?('title') && !line['title'].nil?
        rating = line.key?('rating') ? check_import_rating(line['rating'], "#{path}.rating") : nil
        verified = line.key?('verified') ? check_import_verified(line['verified'], "#{path}.verified") : false
        created_at = check_import_created_at(MockValidation.at(line, 'createdAt'), "#{path}.createdAt", now)
        status = line.fetch('status', 'published')
        check_enum(status, "#{path}.status", %w[published removed deleted])
        status = 'deleted' if body.match?(/\A[[:space:]\uFEFF]*\z/)
        { 'id' => id, 'parentId' => parent_id, 'thread' => thread, 'author' => author, 'body' => body,
          'title' => post_title, 'rating' => rating, 'verified' => verified,
          'createdAt' => created_at.to_i, 'status' => status }
      end

      # The mock fetches and moderates no attachments, so it only checks them.
      def check_import_attachments(attachments, path)
        invalid!('validation/invalid-type', path, attachments) unless attachments.is_a?(Array)
        invalid!('validation/too-big', path, attachments) if attachments.size > POST_ATTACHMENTS_MAX
        attachments.each_with_index do |attachment, at|
          entry = check_object(attachment, "#{path}.#{at}")
          reject_unknown_keys(entry, "#{path}.#{at}", %w[url])
          url = MockValidation.at(entry, 'url')
          invalid!('validation/invalid-type', "#{path}.#{at}.url", url) if url.nil? || url.equal?(MockValidation::ABSENT)
          check_http_url(url, "#{path}.#{at}.url")
        end
      end

      def check_import_rating(rating, path)
        invalid!('validation/invalid-type', path, rating) unless whole_number?(rating)
        invalid!('validation/too-small', path, rating) if rating < 1
        invalid!('validation/too-big', path, rating) if rating > 5
        rating.to_i
      end

      def check_import_verified(verified, path)
        invalid!('validation/invalid-type', path, verified) unless [true, false].include?(verified)
        verified
      end

      def check_import_created_at(created_at, path, now)
        invalid!('validation/invalid-type', path, created_at) unless whole_number?(created_at)
        invalid!('validation/too-small', path, created_at) if created_at < DISCUSSION_IMPORT_EARLIEST_CREATED_AT
        invalid!('validation/invalid-value', path, created_at) if created_at > now + DISCUSSION_IMPORT_CLOCK_SKEW_MS
        created_at
      end

      def check_import_thread(value, path)
        thread = check_object(value, path)
        reject_unknown_keys(thread, path, %w[key url title namespace status])
        status = thread['status']
        check_enum(status, "#{path}.status", %w[open closed]) unless status.nil?
        { 'namespace' => check_text(thread.fetch('namespace', 'default'), "#{path}.namespace", 1, 64),
          'key' => check_text(MockValidation.at(thread, 'key'), "#{path}.key", 1, THREAD_KEY_MAX_LENGTH),
          'url' => check_http_url(thread['url'], "#{path}.url"), 'title' => check_thread_title(thread['title'], "#{path}.title"),
          'status' => status }
      end

      def check_import_author(value, path)
        author = check_object(value, path)
        reject_unknown_keys(author, path, %w[id name email])
        id = author['id'].nil? ? nil : check_source_id(author['id'], "#{path}.id")
        name = check_text(MockValidation.at(author, 'name'), "#{path}.name", 0, AUTHOR_NAME_MAX_LENGTH)
        email = nil
        unless author['email'].nil?
          email = check_text(author['email'], "#{path}.email", 0, 320).downcase
          invalid!('validation/invalid-format', "#{path}.email", email) unless email.match?(/\A[^\s@]+@[^\s@]+\.[^\s@]+\z/)
        end
        # A guest known only by their email address belongs to whoever signs in with it.
        invalid!('validation/invalid-value', "#{path}.id", MockValidation.at(author, 'id')) if id.nil? && email.nil?
        { 'id' => id, 'name' => name, 'email' => email }
      end

      # `POST /projects/:projectId/discussion-imports`, line by line in order, like DiscussionServerApi.ts:
      # a line imported before is skipped, or with `update` corrected; a line with no
      # text is a deleted placeholder; otherwise its thread is found by key (or created), and a reply
      # whose parent isn't imported in that thread fails with `post/parent-not-found`.
      def import_discussions(project_id, json)
        invalid!('validation/invalid-type', '', json) unless json.is_a?(Hash)
        reject_unknown_keys(json, '', %w[posts classify update])
        lines = check_import_lines(MockValidation.at(json, 'posts'), @now.call)
        %w[classify update].each do |flag|
          invalid!('validation/invalid-type', flag, json[flag]) if json.key?(flag) && !boolean?(json[flag])
        end
        result = { 'imported' => 0, 'updated' => 0, 'skipped' => 0, 'failed' => [] }
        seen = Set.new
        lines.each do |line|
          first = seen.add?(line['id'])
          existing = imported_post(project_id, line['id'])
          if existing
            changed = json['update'] == true && first && update_imported_post(existing, line)
            result[changed ? 'updated' : 'skipped'] += 1
            next
          end

          thread = import_thread(project_id, line['thread'], line['createdAt'])
          parent = line['parentId'] && imported_post(project_id, line['parentId'])
          if line['parentId'] && parent&.fetch('threadId') != thread['id']
            result['failed'] << { 'id' => line['id'], 'code' => ErrorCodes::POST_PARENT_NOT_FOUND }
            next
          end
          import_post(project_id, line, thread, parent)
          result['imported'] += 1
        end
        result
      end

      # Corrects a post imported before from its line again: the post when it changed, else nil.
      # An import takes a post down or deletes it but never brings one back, and a deleted post
      # stays as it is.
      def update_imported_post(post, line)
        current = post['status']
        return nil if current == 'deleted'

        status = %w[deleted removed].include?(line['status']) ? line['status'] : current
        text = status == 'deleted' ? '' : line['body']
        return nil if status == current && text == post['body']

        case status
        when 'removed' then post['removedBy'] ||= 'moderator'
        when 'deleted' then post.merge!('removedBy' => nil, 'removal' => nil)
        end
        post.merge!('status' => status, 'body' => text, 'revision' => post['revision'] + 1, 'updatedAt' => @now.call)
      end

      def import_post(project_id, line, thread, parent)
        author = import_discussion_author(line['author'], line['createdAt'])
        deleted = line['status'] == 'deleted'
        post = { 'id' => @create_id.call('post'), 'projectId' => project_id, 'threadId' => thread['id'],
                 'parentId' => parent&.fetch('id'), 'depth' => parent ? parent['depth'] + 1 : 0,
                 'authorId' => author['authorId'], 'body' => deleted ? '' : line['body'],
                 'title' => deleted ? nil : line['title'], 'rating' => line['rating'],
                 'verified' => !deleted && line['verified'],
                 'status' => line['status'],
                 'removedBy' => line['status'] == 'removed' ? 'moderator' : nil, 'removal' => nil, 'featured' => false, 'likes' => 0,
                 'source' => 'imported', 'importId' => line['id'], 'createdAt' => line['createdAt'], 'editedAt' => nil,
                 'revision' => 1, 'updatedAt' => @now.call }
        @state.posts[post['id']] = post
        thread['lastPostAt'] = [thread['lastPostAt'] || 0, post['createdAt']].max if visible_post?(post)
      end

      def imported_post(project_id, import_id)
        @state.posts.each_value.find { |post| post['projectId'] == project_id && post['importId'] == import_id }
      end

      # The project's thread for `key`, created at `created_at` on first use; a line's URL and title,
      # when it has them, replace the thread's.
      def import_thread(project_id, line_thread, created_at)
        thread = @state.threads.each_value.find do |item|
          item['projectId'] == project_id && item['namespace'] == line_thread['namespace'] && item['key'] == line_thread['key']
        end
        if thread
          thread['status'] = line_thread['status'] if line_thread['status']
        else
          thread = { 'id' => @create_id.call('thr'), 'projectId' => @project_id, 'namespace' => line_thread['namespace'],
                     'key' => line_thread['key'],
                     'url' => nil, 'title' => nil, 'status' => line_thread['status'] || 'open',
                     'visibility' => 'public', 'members' => [], 'premoderation' => nil,
                     'createdAt' => created_at, 'lastPostAt' => nil, 'revision' => 1 }
          @state.threads[thread['id']] = thread
        end
        thread['url'] = line_thread['url'] unless line_thread['url'].to_s.empty?
        thread['title'] = line_thread['title'] unless line_thread['title'].to_s.empty?
        thread
      end

      # Finds or creates the unified `Author` for an imported post's author. SSO users share their
      # project `authorId`; email-only guests get a generated `athr_` ID keyed by `subject`.
      def import_discussion_author(author, seen_at)
        subject = author['id'] ? "sso:#{author['id']}" : "email:#{author['email']}"
        name = author['name'].empty? ? 'Reader' : author['name']
        existing = author['id'] ? @state.authors[author['id']] : @state.authors.each_value.find { |item| item['subject'] == subject }
        if existing
          existing.merge!('subject' => subject, 'name' => name, 'lastSeenAt' => [existing['lastSeenAt'], seen_at].max)
          existing['email'] = author['email'] if author['email']
          return existing
        end

        author_id = author['id'] || @create_id.call('athr')
        record_author(author_id, seen_at)
        created = @state.authors[author_id]
        created.merge!('subject' => subject, 'name' => name, 'email' => author['email'])
        created
      end

      # A thread as the API returns it, with its visible posts counted. `lastPostAt` is stored:
      # imports raise it, and it never goes back.
      def show_thread(thread)
        count = 0
        buckets = [0, 0, 0, 0, 0]
        rating_total = 0
        rating_sum = 0
        @state.posts.each_value do |post|
          next unless post['threadId'] == thread['id'] && visible_post?(post)

          count += 1
          rating = post['rating']
          next unless post['parentId'].nil? && rating.is_a?(Integer) && rating.between?(1, 5)

          buckets[rating - 1] += 1
          rating_total += 1
          rating_sum += rating
        end
        average = rating_total.positive? ? (rating_sum.to_f / rating_total).round(1) : 0
        thread.merge(
          'postCount' => count,
          'ratingSummary' => {
            'count' => rating_total,
            'average' => average,
            'counts' => { '1' => buckets[0], '2' => buckets[1], '3' => buckets[2], '4' => buckets[3], '5' => buckets[4] }
          }
        )
      end

      # `GET /projects/:projectId/threads`: newest first, by `status` and `key`.
      def parse_thread_keys(query)
        return nil unless query.key?('keys')

        raw_keys = query['keys']
        keys = raw_keys.is_a?(String) ? raw_keys.split(',', -1) : Array(raw_keys)
        invalid!('validation/too-small', 'keys', keys) if keys.empty?
        invalid!('validation/too-big', 'keys', keys) if keys.size > 50
        keys.each_with_index.map do |entry, index|
          check_text(entry.is_a?(String) ? entry.strip : entry, "keys.#{index}", 1, THREAD_KEY_MAX_LENGTH)
        end
      end

      # The `visibility` and `memberId` filters of a threads list, nil for one left out.
      def check_thread_audience(query)
        visibility = query['visibility']
        check_enum(visibility, 'visibility', THREAD_VISIBILITIES) unless visibility.nil?
        [visibility, query.key?('memberId') ? check_author_id(query['memberId'], 'memberId') : nil]
      end

      def thread_for?(thread, visibility, member_id)
        (visibility.nil? || thread['visibility'] == visibility) && (member_id.nil? || thread['members'].include?(member_id))
      end

      def list_threads(project_id, query)
        check_list_query(query, %w[status key keys namespace visibility memberId])
        status = query['status']
        invalid!('validation/invalid-value', 'status', status) unless status.nil? || %w[open closed].include?(status)
        key = query['key']&.strip
        invalid!('validation/too-small', 'key', key) if key && key.empty?
        keys = parse_thread_keys(query)
        namespace = check_text(query['namespace'], 'namespace', 1, 64) if query.key?('namespace')
        visibility, member_id = check_thread_audience(query)
        threads = @state.threads.values.select do |thread|
          thread['projectId'] == project_id && (namespace.nil? || namespace == thread['namespace']) &&
            (status.nil? || thread['status'] == status) && (key.nil? || thread['key'] == key) &&
            (keys.nil? || keys.include?(thread['key'])) && thread_for?(thread, visibility, member_id)
        end
        sorted_keys = (keys || []).sort.join(',')
        result = page(threads, query, "threads:#{project_id}:#{namespace}:#{status}:#{key}:#{sorted_keys}:#{visibility}:#{member_id}")
        result.merge('items' => result['items'].map { |thread| show_thread(thread) })
      end

      # `POST /projects/:projectId/threads`: a thread with no posts yet, public unless `visibility`
      # says `private`, which needs `members`.
      def create_thread(project_id, json)
        values = check_new_thread(json)
        holder = @state.threads.each_value.find do |item|
          item['projectId'] == project_id && item['namespace'] == values['namespace'] && item['key'] == values['key']
        end
        fail!(ErrorCodes::THREAD_ALREADY_EXISTS, details: { 'threadId' => holder['id'] }) if holder
        thread = { 'id' => @create_id.call('thr'), 'projectId' => project_id, **values, 'status' => 'open',
                   'createdAt' => @now.call, 'lastPostAt' => nil, 'revision' => 1 }
        @state.threads[thread['id']] = thread
        # Like the API, a new thread is 201 Created.
        respond(201, deep_copy(show_thread(thread)))
      end

      # A new thread's fields, checked as the API's schema checks them, with its defaults.
      def check_new_thread(json)
        invalid!('validation/invalid-type', '', json) unless json.is_a?(Hash)
        values = { 'namespace' => check_text(json.fetch('namespace', 'default'), 'namespace', 1, 64),
                   'key' => check_text(json.fetch('key', MockValidation::ABSENT), 'key', 1, THREAD_KEY_MAX_LENGTH),
                   'visibility' => json.fetch('visibility', 'public') }
        check_enum(values['visibility'], 'visibility', THREAD_VISIBILITIES)
        values['members'] = json.key?('members') ? check_thread_members(json['members'], 1) : []
        values['title'] = check_thread_title(json['title'], 'title')
        values['url'] = check_http_url(json['url'], 'url')
        values['premoderation'] = json['premoderation']
        check_enum(values['premoderation'], 'premoderation', DISCUSSION_PREMODERATIONS) unless values['premoderation'].nil?
        reject_unknown_keys(json, '', values.keys)
        return values if (values['visibility'] == 'private') == json.key?('members')

        invalid!('validation/invalid-value', 'members', json.fetch('members', MockValidation::ABSENT))
      end

      def discussion_thread(method, parts, json)
        route_not_found!(method, parts) unless parts.size == 2
        case method
        when 'GET' then show_thread(find_thread(parts[1]))
        when 'PATCH' then update_thread(parts[1], json)
        when 'DELETE' then delete_thread(parts[1])
        else route_not_found!(method, parts)
        end
      end

      def check_positive_revision(json)
        return nil unless json.key?('revision')

        revision = json['revision']
        invalid!('validation/invalid-type', 'revision', revision) unless whole_number?(revision)
        invalid!('validation/too-small', 'revision', revision) if revision < 1
        revision.to_i
      end

      # `PATCH /threads/:threadId`: each field given changes, and the revision moves on.
      def update_thread(thread_id, json)
        invalid!('validation/invalid-type', '', json) unless json.is_a?(Hash)
        reject_unknown_keys(json, '', %w[status premoderation title url members revision])
        members = check_thread_members(json['members'], 0) if json.key?('members')
        invalid!('validation/invalid-value', 'status', json['status']) if json.key?('status') && !%w[open closed].include?(json['status'])
        check_enum(json['premoderation'], 'premoderation', DISCUSSION_PREMODERATIONS) unless json['premoderation'].nil?
        changes = json.slice('status', 'premoderation')
        changes['title'] = check_thread_title(json['title'], 'title') if json.key?('title')
        changes['url'] = check_http_url(json['url'], 'url') if json.key?('url')
        changes['members'] = members if members
        revision = check_positive_revision(json)
        thread = find_thread(thread_id)
        fail!(ErrorCodes::THREAD_NOT_PRIVATE) if members && thread['visibility'] != 'private'
        fail!(ErrorCodes::THREAD_CHANGED) if revision && revision != thread['revision']
        thread.merge!(changes, 'revision' => thread['revision'] + 1) unless changes.empty?
        show_thread(thread)
      end

      # `DELETE /threads/:threadId`: the thread goes, and its posts with it.
      def delete_thread(thread_id)
        find_thread(thread_id)
        @state.threads.delete(thread_id)
        @state.posts.delete_if { |_, post| post['threadId'] == thread_id }
        {}
      end

      # A post as the API returns it: its author and its visible replies counted.
      def show_post(post)
        author = @state.authors[post['authorId']]
        replies = @state.posts.each_value.count { |reply| reply['parentId'] == post['id'] && visible_post?(reply) }
        { 'id' => post['id'], 'projectId' => post['projectId'], 'threadId' => post['threadId'],
          'parentId' => post['parentId'], 'depth' => post['depth'],
          'author' => { 'authorId' => post['authorId'],
                        'name' => author && !author['name'].nil? ? author['name'] : '',
                        'avatarUrl' => nil },
          'body' => post['body'], 'title' => post['title'], 'rating' => post['rating'],
          'verified' => post['verified'] ? true : false, 'attachments' => [], 'status' => post['status'],
          'removedBy' => post['removedBy'], 'removal' => deep_copy(post['removal']), 'assetId' => nil,
          # The mock masks no words.
          'maskedBody' => nil, 'maskedTitle' => nil,
          'featured' => post['featured'], 'likes' => post['likes'], 'replyCount' => replies,
          'source' => post['source'], 'createdAt' => post['createdAt'], 'editedAt' => post['editedAt'],
          'revision' => post['revision'] }
      end

      # `GET /projects/:projectId/posts`: newest first, in any status, by thread, author or status.
      def list_posts(project_id, query)
        check_list_query(query, %w[threadId authorId status])
        thread_id, author_id, status = query.values_at('threadId', 'authorId', 'status')
        invalid!('validation/invalid-format', 'threadId', thread_id) unless thread_id.nil? || thread_id.match?(/\Athr_[0-9A-Za-z]{20}\z/)
        check_text(author_id, 'authorId', 1, 256) unless author_id.nil?
        check_enum(status, 'status', POST_STATUSES) unless status.nil?
        posts = @state.posts.values.select do |post|
          post['projectId'] == project_id && (thread_id.nil? || post['threadId'] == thread_id) &&
            (author_id.nil? || post['authorId'] == author_id) && (status.nil? || post['status'] == status)
        end
        result = page(posts, query, "posts:#{project_id}:#{thread_id}:#{author_id}:#{status}")
        result.merge('items' => result['items'].map { |post| show_post(post) })
      end

      def discussion_post(method, parts, json)
        return decide_post(parts[1], json) if method == 'POST' && parts.size == 3 && parts[2] == 'decisions'

        route_not_found!(method, parts) unless parts.size == 2
        case method
        when 'GET' then show_post(find_post(parts[1]))
        when 'PATCH' then update_post(parts[1], json)
        else route_not_found!(method, parts)
        end
      end

      # `PATCH /posts/:postId`: `featured` features it.
      def update_post(post_id, json)
        invalid!('validation/invalid-type', '', json) unless json.is_a?(Hash)
        reject_unknown_keys(json, '', %w[featured revision])
        invalid!('validation/invalid-type', 'featured', json['featured']) if json.key?('featured') && !boolean?(json['featured'])
        revision = check_positive_revision(json)
        post = find_post(post_id)
        fail!(ErrorCodes::POST_CHANGED) if revision && revision != post['revision']
        apply_post_update(post, json)
        show_post(post)
      end

      def apply_post_update(post, json)
        fail!(ErrorCodes::POST_NOT_VISIBLE) if json['featured'] == true && !visible_post?(post)

        was_featured = post['featured']
        post.merge!('featured' => json['featured'], 'revision' => post['revision'] + 1, 'updatedAt' => @now.call) if json.key?('featured')
        record_post_feature_event(post) if post['featured'] != was_featured
      end

      # `POST /posts/:postId/decisions`: the mock's posts are imported without an asset, so the
      # decision is kept on the post itself.
      def decide_post(post_id, json)
        decision, note, categories, reason = read_decision(json, REVIEW_DECISIONS - ['purged'])
        post = find_post(post_id)
        fail!(ErrorCodes::POST_NOT_FOUND) if post['status'] == 'deleted'
        status = { 'allowed' => 'published', 'limited' => 'limited' }.fetch(decision, 'removed')
        fail!(ErrorCodes::ASSET_DECISION_UNCHANGED) if status == post['status']
        removed = status == 'removed'
        post.merge!('status' => status, 'removedBy' => removed ? 'moderator' : nil,
                    'removal' => removed ? { 'reason' => reason, 'categories' => categories, 'note' => note } : nil,
                    'revision' => post['revision'] + 1, 'updatedAt' => @now.call)
        show_post(post)
      end

      def record_post_feature_event(post)
        thread = @state.threads[post['threadId']]
        type = post['featured'] ? 'post.featured' : 'post.unfeatured'
        facts = [
          { 'key' => 'thread-namespace', 'value' => thread ? thread['namespace'] : 'default' },
          { 'key' => 'thread-id', 'value' => post['threadId'] },
          { 'key' => 'thread-key', 'value' => thread ? thread['key'] : '' },
          { 'key' => 'post-id', 'value' => post['id'] },
          { 'key' => 'author-id', 'value' => post['authorId'] }
        ]
        add_event('type' => type, 'facts' => facts)
      end

      # Hash lists and their entries. Uploads are not compared with them.
      def project_hash_lists = @state.hash_lists.values.select { |item| item['projectId'] == @project_id }

      def check_hash_list(id)
        item = @state.hash_lists[id]
        fail!(ErrorCodes::HASH_LIST_NOT_FOUND) unless item && item['projectId'] == @project_id
        item
      end

      def hash_list_action?(action) = %w[flag block].include?(action)

      def create_hash_list(json)
        name = MockValidation.at(json, 'name')
        check_sane_name('name', name)
        invalid!('validation/invalid-value', 'action', MockValidation.at(json, 'action')) unless hash_list_action?(json['action'])
        now = @now.call
        item = { 'id' => @create_id.call('hl'), 'projectId' => @project_id, 'name' => name.strip,
                 'description' => json['description'].is_a?(String) ? json['description'] : nil,
                 'action' => json['action'], 'createdAt' => now, 'updatedAt' => now }
        @state.hash_lists[item['id']] = item
        # Like the API, a new hash list is 201 Created.
        respond(201, deep_copy(item))
      end

      def hash_list(method, parts, query, json)
        id = parts[1]
        item = check_hash_list(id)
        case [method, parts[2..]]
        in ['GET', []] then item
        in ['PATCH', []] then update_hash_list(item, json)
        in ['DELETE', []]
          @state.hash_lists.delete(id)
          @state.hash_list_entries.delete_if { |_, entry| entry['hashListId'] == id }
          {}
        in ['GET', ['entries']] then page(@state.hash_list_entries.values.select { |entry| entry['hashListId'] == id }, query, id)
        in ['POST', ['entries']] then add_hash_list_entry(item, json)
        in ['DELETE', ['entries', String => entry_id]] then remove_hash_list_entry(id, entry_id)
        else fail!(ErrorCodes::HASH_LIST_NOT_FOUND, 'Not found')
        end
      end

      def update_hash_list(item, json)
        check_sane_name('name', json['name']) if json.key?('name')
        item['name'] = json['name'].strip if json['name'].is_a?(String)
        item['description'] = json['description'].is_a?(String) ? json['description'] : nil if json.key?('description')
        item['action'] = json['action'] if hash_list_action?(json['action'])
        touch(item)
      end

      # Like the API's schema: a String `hash` of 64 hexadecimal characters or an asset ID, not both.
      def check_hash_list_entry(json, hash, asset_id)
        invalid!('validation/invalid-type', 'hash', json['hash']) if json.key?('hash') && hash.nil?
        invalid!('validation/invalid-type', 'assetId', json['assetId']) if json.key?('assetId') && asset_id.nil?
        invalid!('validation/invalid-format', 'hash', json['hash']) if hash && !hash.match?(/\A\h{64}\z/)
        invalid!('validation/invalid-format', 'assetId', asset_id) if asset_id && !asset_id.match?(ASSET_ID_PATTERN)
        invalid!('validation/invalid-value', '', json) if hash.nil? == asset_id.nil?
      end

      # Like the API: a hash or an image asset's hash; a hash already in the list returns its entry (200).
      def add_hash_list_entry(list, json)
        hash = json['hash'].is_a?(String) ? json['hash'].strip.downcase : nil
        quality = json['quality'].is_a?(Numeric) ? json['quality'] : nil
        asset_id = json['assetId'].is_a?(String) ? json['assetId'] : nil
        check_hash_list_entry(json, hash, asset_id)
        if asset_id
          asset = find_own_asset!(asset_id)
          content = asset['content']
          fail!(ErrorCodes::HASH_LIST_ASSET_NOT_HASHED) unless content['perceptualHash']
          hash = content['perceptualHash']
          quality = content['perceptualHashQuality']
        end

        existing = @state.hash_list_entries.values.find { |entry| entry['hashListId'] == list['id'] && entry['hash'] == hash }
        return existing if existing

        entry = { 'id' => @create_id.call('hle'), 'projectId' => @project_id, 'hashListId' => list['id'], 'hash' => hash,
                  'quality' => quality, 'label' => json['label'].is_a?(String) ? json['label'] : nil,
                  'assetId' => asset_id, 'createdAt' => @now.call }
        @state.hash_list_entries[entry['id']] = entry
        respond(201, deep_copy(entry))
      end

      def remove_hash_list_entry(hash_list_id, entry_id)
        entry = @state.hash_list_entries[entry_id]
        found = entry && entry['projectId'] == @project_id && entry['hashListId'] == hash_list_id
        fail!(ErrorCodes::HASH_LIST_ENTRY_NOT_FOUND) unless found

        @state.hash_list_entries.delete(entry_id)
        {}
      end

      # An asset's findings timeline, as the API lists it (publicGetAssetTimeline.ts): refused while a
      # safety hold is on. The mock analyses no audio or video, so it keeps no segments: every
      # timeline is empty, and no cursor continues one.
      def timeline(id, query)
        item = find_own_asset!(id)
        check_range(query.fetch('pageSize', DEFAULT_PAGE_SIZE), 'pageSize', MAX_PAGE_SIZE)
        fail!(ErrorCodes::ASSET_HELD, details: { 'hold' => 'safety' }) if item['content']['safetyHold']
        fail!(ErrorCodes::CURSOR_INVALID) if query.key?('cursor')

        { 'items' => [], 'nextCursor' => nil, 'hasMore' => false }
      end

      # The page size and sort, refused like the API's query schema: `sort` is comma-separated
      # fields from `fields`, each descending when prefixed with `-`, none repeated and at most `max`
      # (`validation/invalid-value` at `sort` otherwise). Without one, `default` applies.
      def page_query(query, fields = %w[createdAt id], default = { 'field' => 'createdAt', 'direction' => 'desc' }, max: 2)
        size = check_range(query.fetch('pageSize', DEFAULT_PAGE_SIZE), 'pageSize', MAX_PAGE_SIZE)
        [size, query.key?('sort') ? parse_sort(query['sort'], fields, max) : [default.dup]]
      end

      def parse_sort(value, fields, max)
        sort = value.to_s.split(',', -1).map(&:strip).map do |part|
          field = part.delete_prefix('-')
          invalid!('validation/invalid-value', 'sort', value) unless part.match?(/\A-?[A-Za-z][A-Za-z0-9.]*\z/) && fields.include?(field)
          { 'field' => field, 'direction' => part.start_with?('-') ? 'desc' : 'asc' }
        end
        invalid!('validation/invalid-value', 'sort', value) if sort.empty?
        fields_sent = sort.map { |rule| rule['field'] }
        repeated = fields_sent.find { |field| fields_sent.count(field) > 1 }
        invalid!('validation/invalid-value', 'sort', value, key: repeated, variant: 'duplicate') if repeated
        invalid!('validation/invalid-value', 'sort', value, variant: 'too-many') if sort.size > max
        sort
      end

      # One keyset page like the API's: sorted by `sort` (`createdAt` descending by default; an `id`
      # tie-breaker is added), starting after the cursor's values. The cursor is tied to `scope` (the
      # filter, folder or parent) and the sort, so it only continues the query it came from.
      def page(items, query, scope, fields: %w[createdAt id], max: 2, default: { 'field' => 'createdAt', 'direction' => 'desc' })
        size, ordering = page_query(query, fields, default, max: max)
        ordering << { 'field' => 'id', 'direction' => ordering.first['direction'] } unless ordering.any? { |o| o['field'] == 'id' }
        signature = JSON.generate([scope, ordering])
        sorted = items.sort { |a, b| compare_items(a, b, ordering) }
        if query['cursor']
          values = cursor_values(query['cursor'], signature, ordering)
          sorted = sorted.select { |item| after_cursor?(item, values, ordering) }
        end
        selected = sorted.first(size)
        more = sorted.size > size
        cursor = ([JSON.generate({ 'scope' => signature, 'values' => ordering.map { |o| selected.last[o['field']] } })].pack('m0') if more)
        { 'items' => selected, 'hasMore' => more, 'nextCursor' => cursor }
      end

      def cursor_values(cursor, signature, ordering)
        text_fields = %w[id name]
        parsed = JSON.parse(cursor.unpack1('m0').force_encoding(Encoding::UTF_8))
        values = parsed.is_a?(Hash) ? parsed['values'] : nil
        valid = parsed.is_a?(Hash) && parsed['scope'] == signature && values.is_a?(Array) && values.size == ordering.size &&
                values.zip(ordering).all? { |value, o| text_fields.include?(o['field']) ? value.is_a?(String) : value.is_a?(Numeric) }
        fail!(ErrorCodes::CURSOR_INVALID) unless valid
        values
      rescue ArgumentError, JSON::ParserError, EncodingError
        fail!(ErrorCodes::CURSOR_INVALID)
      end

      def after_cursor?(item, values, ordering)
        ordering.each_with_index do |rule, index|
          result = compare_values(item[rule['field']], values[index])
          return rule['direction'] == 'desc' ? result.negative? : result.positive? unless result.zero?
        end
        false
      end

      def compare_items(left, right, ordering)
        ordering.each do |rule|
          result = compare_values(left[rule['field']], right[rule['field']])
          return rule['direction'] == 'desc' ? -result : result unless result.zero?
        end
        0
      end

      # Like the API: missing values first, numbers by value, everything else as text.
      def compare_values(left, right)
        return 0 if left == right
        return -1 if left.nil?
        return 1 if right.nil?
        return left <=> right if left.is_a?(Numeric) && right.is_a?(Numeric)

        left.to_s <=> right.to_s
      end

      # Answers like the CDN (serveAssetResource.ts): `original` is the upload; `rendered` the image,
      # PDF, video or audio file `content.rendered` describes; `preview` the still `content.preview`
      # describes; `hls` the adaptive stream's files, which the mock never prepares; `captions` (at
      # `captions.vtt`) the captions, which it never makes; `embed` a small
      # page standing in for the embed page of any asset; and `placeholder` the preview's ThumbHash as a PNG.
      # A safety hold refuses every resource. Other resources pass delivery checks first,
      # which refuse everyone (content still uploading, blocked or purged, failed processing, still
      # being moderated while `blockUnmoderatedAssets` is on, removed content), then the decision's
      # regional outcomes for the viewer's `region` claim (an asset whose outcome depends on the region
      # needs one), then an age-restricted asset needs `viewerClaims.ageConfirmed=true` whatever the
      # key, and a private asset needs an API key with `assets:download` for its folder. The mock converts
      # nothing: an upload stands in for its rendered file, an image for its own preview, and the
      # placeholder PNG for a screenshot, page or waveform.
      def serve(method, relative, headers)
        path, query = relative.split('#', 2).first.split('?', 2)
        raw_segments = path.split('/').reject(&:empty?)
        root, project, _, resource = raw_segments.map { |part| URI.decode_www_form_component(part) }
        resource = RESOURCE_SEGMENTS.fetch(resource, resource)
        selected, options, lens = selector(resource, raw_segments.drop(4))
        return invalid_transform if selected.nil?
        return asset_not_found unless root == 'assets' && project == @project_id && raw_segments[2]

        grant, item = resolve_asset(raw_segments[2])
        return grant if grant.is_a?(Response)
        return asset_not_found unless delivered?(item) && RESOURCES.include?(resource)
        # Like the CDN, a grant works only while its key may share the asset's folder. The mock's
        # default key has no grants and may share every asset, as a server integration's key can.
        if grant && !@grants.empty? && !permits?('assets:share', item['folderId'])
          return error(ErrorCodes::SIGNED_URL_SIGNER_CANNOT_SHARE, "The API key that signed this URL can't share the asset", status: 403)
        end

        refused = refuse_viewer(item, resource, grant, headers, lens, options, raw_segments.drop(4).join('/'))
        return refused if refused

        params = URI.decode_www_form(query.to_s).to_h
        # A grant authorises a private asset without the API key.
        authorised = !grant.nil? || can_download?(item['folderId'], headers)
        return info(method, item, authorised, params) if resource == 'info'
        return not_available if item['content']['safetyHold']
        return placeholder(method, item, authorised) if resource == 'placeholder'

        deliver(method, item, resource, params, selected ? options || {} : nil, authorised, grant)
      end

      # What a grant doesn't cover, or, like the CDN, removed content for anyone (isAssetContentNotKept)
      # and a private asset for anyone without a grant or the project's API key: each answers as an
      # unknown asset does, whatever its state, except for its info, which has its own rule. An error
      # response, or nil.
      def refuse_viewer(item, resource, grant, headers, lens, options, selector_string)
        # Like the CDN (isGrantScopeCovering): the original only with an original grant, a
        # transform grant only that resource with matching normalized options, and under a lens's
        # grant only that lens's rendered and preview images, without overlays of the URL's own.
        if grant && !grant_covers?(grant[:scope], resource, selector_string, lens, options)
          return error(ErrorCodes::SIGNED_URL_NOT_GRANTED, "This signed asset URL doesn't grant this resource", status: 403)
        end
        return asset_not_found if resource != 'info' && item['content']['status'] == 'removed'
        return if grant || item['visibility'] == 'public' || header(headers, 'X-Api-Key') == @api_key

        asset_not_found unless resource == 'info'
      end

      # Whether the path after the resource selects a lens or transform, its options and its lens; nil when the
      # CDN refuses it. Like the CDN, the adaptive stream's files sit beneath `/hls/` (its master
      # playlist is `/hls/index.m3u8`). Otherwise the selector after the resource is read
      # (AssetTransformParser.ts); the original, the captions, the embed page and the info take none.
      def selector(resource, path)
        lens, options = TransformRules.parse_selector(resource == 'hls' ? '' : path.join('/'))
        selected = !(lens || options).nil?
        %w[original captions embed info].include?(resource) && selected ? nil : [selected, options, lens]
      rescue ArgumentError
        nil
      end

      # Whether a grant's scope (as its payload carries it) serves the resource and selector asked for,
      # as the CDN decides: `o` serves everything, nothing everything but the original, a `t:` scope
      # only that resource with matching normalized transform options, and a lens's scope only that
      # lens's `rendered` and `preview` images, with no overlays of the URL's own; the info stays
      # readable.
      def grant_covers?(scope, resource, selector_string, lens, options)
        return true if scope == 'o'
        return resource != 'original' if scope.empty?
        return true if resource == 'info'
        if scope.start_with?('t:')
          return resource != 'original' &&
                 !selector_string.empty? &&
                 !CDN::AssetGrant.signed_transform_selector(selector_string).empty? &&
                 CDN::AssetGrant.transform_hash(resource, selector_string) == scope.delete_prefix('t:')
        end

        %w[rendered preview].include?(resource) && lens == scope.delete_prefix('@') && (options || {})['overlays'].nil?
      end

      # Like the CDN (CdnUtils.ts), the asset segment is `ext:` and the URL-encoded external ID, a
      # grant (`sig_…`) or the asset ID. Returns `[grant, asset]`, or an error response for a grant
      # the mock's API key didn't sign for this project, one outliving the longest a URL may last, or
      # one that has expired.
      def resolve_asset(segment)
        if segment.start_with?('sig_')
          grant = MockGrant.read(@api_key, @project_id, segment)
          return error(ErrorCodes::SIGNED_URL_INVALID, "The signed asset URL's grant is invalid", status: 403) unless grant
          if grant[:expires_at] > @now.call + (MAX_SIGNED_URL_EXPIRES_IN * 1000) + GRANT_CLOCK_SKEW_MS
            return error(ErrorCodes::SIGNED_URL_INVALID, 'The signed URL lasts longer than a signed URL may last',
                         details: { 'maxExpiresInSeconds' => MAX_SIGNED_URL_EXPIRES_IN }, status: 403)
          end
          return error(ErrorCodes::SIGNED_URL_EXPIRED, 'The signed URL has expired', status: 403) if grant[:expires_at] <= @now.call

          asset = grant[:asset]
          [grant, project_assets.find do |item|
            # Lookups by external ID skip the trash, as the API's do.
            asset.key?('assetId') ? item['id'] == asset['assetId'] : item['externalId'] == asset['externalId'] && !item['trashedAt']
          end]
        elsif segment.start_with?(CDN::EXTERNAL_ID_PREFIX)
          external = MockGrant.percent_decode(segment.delete_prefix(CDN::EXTERNAL_ID_PREFIX))
          [nil, external && !external.empty? ? external_id_holder(external) : nil]
        else
          id = MockGrant.percent_decode(segment)
          [nil, project_assets.find { |asset| asset['id'] == id }]
        end
      end

      def asset_not_found = error(ErrorCodes::ASSET_NOT_FOUND, 'Asset not found', status: 404)

      # Like the CDN: an asset in the trash is not delivered.
      def delivered?(item) = item && !item['trashedAt']

      # The display info at `/info`, like the CDN's (AssetInfo.ts): the allowlisted fields and whether
      # the viewer the claims describe can see the content, decided as the other resources decide it.
      # A private asset's info needs a grant or an API key with `assets:download`.
      def info(method, item, authorised, params)
        restricted = item['visibility'] != 'public'
        return asset_not_found if restricted && !authorised

        restricted ||= %w[blocked purged].include?(item['classification']['moderation']['decision'])
        return not_available if restricted && !authorised

        claims = MockViewerClaims.parse(params['viewerClaims'])
        available = availability(item, claims)
        body = { 'id' => item['id'], 'projectId' => item['projectId'], 'type' => item['type'], 'externalUrl' => item['externalUrl'],
                 'content' => item['content'].slice(*%w[format width height durationSeconds pageCount rendered preview hls captions]),
                 'availability' => available, 'moderationPending' => available == 'unavailable' && awaits_moderation?(item) }
        cdn_response(method, JSON.generate(body), { 'content-type' => 'application/json',
                                                    'cache-control' => restricted ? 'private, no-store' : 'public, no-cache',
                                                    'cache-tag' => "asset-#{item['id']}" })
      end

      # Whether a viewer can see an asset's content now, decided as the other resources decide it.
      def availability(item, claims)
        moderation = item['classification']['moderation']['decision']
        if item['content']['safetyHold'] || item['upload']['status'] == 'uploading' || %w[blocked purged].include?(moderation) ||
           item['classification']['status'] == 'failed' || moderation_pending?(item) || requirement_not_met?(item) ||
           item['content']['status'] == 'removed'
          return 'unavailable'
        end

        status = regional_status(item, claims)
        if status == :region_required || %w[blocked purged].include?(status) then 'unavailable'
        elsif status == 'age-restricted' && claims['ageConfirmed'] != true then 'age-restricted'
        else 'available'
        end
      end

      # Like the CDN (AssetAvailability.ts), an asset still being moderated is withheld while the
      # project's `blockUnmoderatedAssets` is on.
      def moderation_pending?(item)
        %w[queued processing].include?(item['classification']['status']) &&
          show_project_settings['settings']['blockUnmoderatedAssets'] == true
      end

      # Whether an unavailable asset is so only until its moderation finishes. One whose moderation
      # failed waits for nothing.
      def awaits_moderation?(item)
        item['upload']['status'] != 'uploading' && !item['content']['safetyHold'] && moderation_pending?(item)
      end

      # The moderation status that applies to the viewer the claims describe (Jurisdiction.ts,
      # resolveRegionalDecision): the asset's own, or the strictest stricter regional outcome for the
      # viewer's `region`, or `:region_required` when a stricter outcome applies somewhere but the
      # claims have no region.
      def regional_status(item, claims)
        moderation = item['classification']['moderation']
        own = REGIONAL_RANK.fetch(moderation['decision'], 0)
        stricter = Array(moderation['regions']).select do |entry|
          MockJurisdictions::ALL.include?(entry['region']) && REGIONAL_RANK.fetch(entry['status'], 0) > own
        end
        return moderation['decision'] if stricter.empty?

        region = claims['region']
        return :region_required unless region.is_a?(String)

        applicable = stricter.select { |entry| entry['region'] == region }
        applicable.max_by { |entry| REGIONAL_RANK[entry['status']] }&.fetch('status') || moderation['decision']
      end

      # Serves a found asset's resource after the delivery, age and access checks, then whether it
      # has the resource and takes the selector, then the transform options' schema check.
      # `selector` is the selector's options (empty for a lens alone), or nil without one.
      def deliver(method, item, resource, params, selector, authorised, grant)
        stored = @state.content[item['id']]
        refused = refuse_delivery(item, resource, stored, params, authorised)
        return refused if refused

        restricted = item['visibility'] != 'public'
        return embed(method, item) if resource == 'embed'

        # Then whether the asset has the resource, and whether it is a still image that takes a lens
        # or transform: the preview always is, the rendered file only when it is an image.
        rendered, preview = item['content'].values_at('rendered', 'preview')
        rendered_plaintext = item['type'] == 'plaintext-document' && !stored.nil?
        return no_rendered_version if (resource == 'rendered' && !rendered && !rendered_plaintext) || (resource == 'preview' && !preview)
        # The mock prepares no stream and transcribes nothing, so it has no HLS files or captions.
        return no_rendered_version if %w[hls captions].include?(resource)

        still = resource == 'preview' || (resource == 'rendered' && rendered&.dig('kind') == 'image')
        return invalid_transform if !still && selector

        refused = selector ? TransformRules.check(selector).flatten : []
        return error(ErrorCodes::TRANSFORM_OPTIONS_INVALID, "Invalid transform options: #{refused.join(', ')}", status: 400) if refused.any?

        bytes, type = resource_body(item, resource, stored)
        return not_available unless bytes

        image_response = still || (resource == 'original' && item['type'] == 'image')
        cache = delivery_cache_control(restricted, grant, params)
        cdn_response(method, bytes, delivery_headers(item, type, image_response, cache))
      end

      # The delivery checks, which refuse everyone, then regional outcomes, age and access, as an error
      # response, or nil.
      # Only the original needs the upload still stored.
      def refuse_delivery(item, resource, stored, params, authorised)
        moderation = item['classification']['moderation']['decision']
        if (resource == 'original' && stored.nil?) || item['upload']['status'] == 'uploading' ||
           %w[blocked purged].include?(moderation) || item['classification']['status'] == 'failed' || moderation_pending?(item) ||
           requirement_not_met?(item)
          return not_available
        end

        claims = viewer_claims(params)
        status = regional_status(item, claims)
        return error(ErrorCodes::VIEWER_REGION_REQUIRED, 'Viewer region required', status: 403) if status == :region_required
        return not_available if %w[blocked purged].include?(status)

        if status == 'age-restricted' && claims['ageConfirmed'] != true
          return error('viewer/age-confirmation-required', 'Age confirmation required', status: 403)
        end
        return if item['visibility'] == 'public' || authorised

        error(ErrorCodes::AUTH_PERMISSION_DENIED, 'This API key needs assets:download permission for this asset’s folder.', status: 403)
      end

      # A resource's bytes and Content-Type: the upload, which stands in for its own rendered file
      # and an image's preview, or the placeholder PNG for a still the mock doesn't make. Nil bytes
      # when the upload is no longer stored.
      def resource_body(item, resource, stored)
        rendered = item['content']['rendered']
        serves_upload = resource == 'original' || (resource == 'rendered' && rendered&.dig('kind') != 'image') || item['type'] == 'image'
        return [Placeholder.png(item.dig('content', 'preview', 'thumbhash') || THUMBHASH), 'image/png'] unless serves_upload
        return [nil, nil] unless stored

        type = if resource == 'rendered' && item['type'] == 'plaintext-document'
                 mime = mime_type(stored['type'])
                 "#{mime.empty? ? 'text/plain' : mime}; charset=utf-8"
               elsif resource == 'rendered'
                 rendered['format']
               elsif stored['type'].to_s.empty?
                 'application/octet-stream'
               else
                 stored['type']
               end
        [stored['parts'].sort.map(&:last).join.b, type]
      end

      def viewer_claims(params) = MockViewerClaims.parse(params['viewerClaims'])

      def delivery_cache_control(restricted, grant, params)
        return 'private, no-store' if params.key?('viewerClaims')
        return 'private, no-cache' if restricted && !grant

        max_age = grant ? ((grant[:expires_at] - @now.call) / 1000).clamp(0, 86_400) : 86_400
        "#{restricted ? 'private' : 'public'}, max-age=#{max_age}, must-revalidate"
      end

      def embed(method, item)
        cdn_response(method, EMBED_HTML, { 'content-type' => 'text/html; charset=utf-8',
                                           'cache-control' => 'private, no-store',
                                           'cache-tag' => "asset-#{item['id']}", 'x-content-type-options' => 'nosniff' })
      end

      def invalid_transform = error(ErrorCodes::TRANSFORM_INVALID, 'Invalid transform selector', status: 400)

      def no_rendered_version = error('asset/no-rendered-version', 'This asset has no such resource', status: 404)

      def not_available = error('asset/not-available', 'Asset is not available', status: 403)

      # Like the CDN (uzeServeAssetPlaceholder), a public asset's placeholder stands in for it whatever
      # its decision, a block included; a private one needs a grant or download access. It
      # disappears with the content.
      def placeholder(method, item, authorised)
        private_asset = item['visibility'] != 'public'
        return asset_not_found if private_asset && !authorised

        thumbhash = item.dig('content', 'preview', 'thumbhash')
        return not_available if thumbhash.nil? || item['classification']['moderation']['decision'] == 'purged'

        cdn_response(method, Placeholder.png(thumbhash),
                     'content-type' => 'image/png', 'cache-control' => private_asset ? 'private, no-store' : 'public, no-cache',
                     'cache-tag' => "asset-#{item['id']}", 'etag' => "\"#{thumbhash}\"")
      end

      # Active content is served as a download.
      def delivery_headers(item, type, image_response, cache)
        headers = { 'content-type' => type, 'cache-control' => cache, 'cache-tag' => "asset-#{item['id']}" }
        headers['etag'] = "\"#{item['id']}\"" if image_response
        headers.merge!('x-content-type-options' => 'nosniff', 'content-security-policy' => "sandbox; default-src 'none'")
        mime = type.downcase.split(';', 2).first.to_s.strip
        headers['content-disposition'] = 'attachment' if ACTIVE_TYPES.include?(mime) || mime.end_with?('+xml')
        headers
      end

      def cdn_response(method, bytes, headers)
        Response.new(status: 200, body: method == 'HEAD' ? '' : bytes,
                     headers: headers.merge('content-length' => bytes.bytesize.to_s, 'x-request-id' => request_id))
      end

      # Whether the request carries the mock API key and its grants give `assets:download` for
      # `folder_id`.
      def can_download?(folder_id, headers)
        header(headers, 'X-Api-Key') == @api_key && permits?('assets:download', folder_id)
      end

      # Whether the mock API key's grants give `action` for `folder_id`.
      def permits?(action, folder_id)
        @grants.any? do |grant|
          next false unless Array(grant['actions']).include?(action)
          next true if grant['folderId'].nil?

          covers?(grant, folder_id)
        end
      end

      def covers?(grant, folder_id)
        current = folder_id
        seen = []
        while current && !seen.include?(current)
          return true if current == grant['folderId']
          return false unless grant['includeSubfolders']

          seen << current
          current = @state.folders.dig(current, 'parentId')
        end
        false
      end
    end

    # Reads the grants {CDN#sign_asset_url} signs (`sig_…`), checked as the CDN checks them.
    # @api private
    module MockGrant
      PAYLOAD = /\Ak1\.([0-9A-Za-z_-]+)\.([0-9a-z]+)\.(o?|@[a-z0-9-]{1,50}|t:[0-9A-Za-z_-]{16})\.(.+)\z/m
      ASSET_ID = /\Aasset_[0-9A-Za-z]{20}\z/

      module_function

      # `{asset:, scope:, expires_at:}` (the scope as {CDN::AssetGrant.scope} writes it) for a grant
      # `api_key` signed for `project_id`, or nil for any other: one naming another key or project,
      # or a changed one.
      def read(api_key, project_id, segment)
        encoded = segment.delete_prefix('sig_')
        return unless encoded.match?(/\A[A-Za-z0-9_-]+\z/)

        signed = "#{encoded.tr('-_', '+/')}#{'=' * (-encoded.size % 4)}".unpack1('m0')
        payload = signed.byteslice(0, signed.bytesize - 16).force_encoding(Encoding::UTF_8)
        match = signed.bytesize > 16 && payload.valid_encoding? && PAYLOAD.match(payload)
        return unless match

        reference = match[4]
        asset = if reference.start_with?(CDN::EXTERNAL_ID_PREFIX) && reference.size > CDN::EXTERNAL_ID_PREFIX.size
                  { 'externalId' => reference.delete_prefix(CDN::EXTERNAL_ID_PREFIX) }
                elsif reference.match?(ASSET_ID)
                  { 'assetId' => reference }
                end
        return unless asset

        expires_at = match[2].to_i(36) * 1000
        expected = CDN::AssetGrant.sign(api_key, project_id, asset, match[3], expires_at)
        return unless OpenSSL.fixed_length_secure_compare(expected, segment)

        { asset: asset, scope: match[3], expires_at: expires_at }
      rescue ArgumentError
        nil
      end

      # Percent-decodes a path segment like decodeURIComponent; nil when it isn't valid UTF-8.
      def percent_decode(text)
        decoded = text.b.gsub(/%(\h\h)/) { Regexp.last_match(1).hex.chr }.force_encoding(Encoding::UTF_8)
        decoded if decoded.valid_encoding?
      end
    end

    # The processing and moderation status of each outcome.
    # @api private
    module AssetRecord
      module_function

      # Processing and moderation status for each outcome.
      OUTCOMES = { 'pending' => %w[processing pending], 'allowed' => %w[completed allowed],
                   'limited' => %w[completed limited],
                   'age-restricted' => %w[completed age-restricted], 'blocked' => %w[completed blocked],
                   'purged' => %w[completed purged], 'failed' => %w[failed pending] }.freeze

      def statuses(outcome)
        OUTCOMES.fetch(outcome) do
          raise InvalidArgumentError.new(SdkErrorCodes::INVALID_ARGUMENT,
                                         "MockServerClient outcomes are #{OUTCOMES.keys.join(', ')} (got #{outcome.inspect})")
        end
      end
    end
  end
end
