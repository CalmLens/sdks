# frozen_string_literal: true

require 'digest'
require 'openssl'

module CalmLens
  # Asset URLs, signed asset URLs, asset info and authenticated content delivery. Reach it through
  # {ServerClient#cdn}.
  #
  # Every asset has one URL, `{cdn_base_url}/assets/{project_id}/{asset}`, where `{asset}` is the asset
  # ID or `ext:` and the URL-encoded external ID. Each resource is a path beneath it, such as
  # `/rendered` or `/preview/@thumbnail,width=320`. A signed asset URL ({#sign_asset_url}) replaces
  # `{asset}` with a grant, and the same resources are paths beneath it.
  class CDN < Resource
    # The prefix of this resource's operations in Internal::OPTION_KEYS.
    OPERATIONS = 'cdn'

    # Where each resource is served beneath an asset URL. The adaptive stream is its HLS master
    # playlist; its media playlists and segments are the other files beneath `hls/`.
    RESOURCE_PATHS = {
      'original' => 'original', 'rendered' => 'rendered', 'preview' => 'preview',
      'hls' => 'hls/index.m3u8', 'dash' => 'dash/manifest.mpd', 'captions' => 'captions.vtt', 'embed' => 'embed',
      'placeholder' => 'placeholder', 'info' => 'info'
    }.freeze
    private_constant :RESOURCE_PATHS

    # Every CDN resource beneath an asset URL, as {#get_asset_url} and {#sign_asset_url} accept them.
    RESOURCES = RESOURCE_PATHS.keys.freeze

    # A signed asset URL's lifetime in seconds when `expires_in` is omitted: 15 minutes.
    DEFAULT_SIGNED_URL_EXPIRES_IN = 15 * 60
    # The longest signed asset URL lifetime the API accepts, in seconds: 24 hours.
    MAX_SIGNED_URL_EXPIRES_IN = 24 * 60 * 60

    # The start of the asset segment of a URL that names the asset by its external ID.
    EXTERNAL_ID_PREFIX = 'ext:'

    # Asset URL grants signed with an API key, as the CDN checks them: `sig_` and, base64url-encoded,
    # the payload `k1.{key ID}.{expiry}.{scope}.{asset}` followed by the first 16 bytes of its
    # HMAC-SHA256 under the key's signing secret, keyed to the project.
    # @api private
    module AssetGrant
      KEY_ID_CONTEXT = 'calmlens-asset-grant-key-id:v1:'
      MAC_CONTEXT = 'calmlens-asset-grant-key:v1'
      TRANSFORM_GRANT_CONTEXT = 'calmlens-asset-grant-transform:v1'
      TRANSFORM_GRANT_HASH_BYTES = 12

      module_function

      # Keeps every transform entry except `format=...` and integer `dpr=1|2|3` variants that
      # viewers may choose without re-signing.
      def signed_transform_selector(selector)
        selector.split(',', -1).reject do |entry|
          entry.start_with?('format=') || %w[dpr=1 dpr=2 dpr=3].include?(entry)
        end.join(',')
      end

      # Hash of `(resource, signed_transform_selector(selector))`, 16 base64url chars, for `t:` grants.
      def transform_hash(resource, selector)
        message = "#{TRANSFORM_GRANT_CONTEXT}\n#{resource}\n#{signed_transform_selector(selector)}"
        base64url(Digest::SHA256.digest(message)[0, TRANSFORM_GRANT_HASH_BYTES])
      end

      # A grant's scope as its payload carries it: `@{lens}` for only that lens's `rendered` and
      # `preview` images, `o` for every resource including the original, `t:<hash>` when bound to
      # a resource and normalized transform selector, else nothing for every resource but the
      # original.
      def scope(resource, lens, selector = '', has_transform: true)
        return "@#{lens}" if lens
        return 'o' if resource == 'original'
        return "t:#{transform_hash(resource, selector)}" if has_transform && !selector.empty? && !signed_transform_selector(selector).empty?

        ''
      end

      # The grant for `asset` (`{'assetId' => …}` or `{'externalId' => …}`) until `expires_at`
      # (milliseconds, rounded up to the second), for the resources `scope` (as {.scope} writes it)
      # covers.
      def sign(api_key, project_id, asset, scope, expires_at)
        secret = Digest::SHA256.hexdigest(api_key)
        key_id = base64url(Digest::SHA256.digest(KEY_ID_CONTEXT + secret)[0, 9])
        reference = asset.key?('assetId') ? asset['assetId'] : "#{EXTERNAL_ID_PREFIX}#{asset['externalId']}"
        payload = ['k1', key_id, (-(-expires_at / 1000)).to_s(36), scope, reference].join('.')
        mac = OpenSSL::HMAC.digest('SHA256', secret, "#{MAC_CONTEXT}\n#{project_id}\n#{payload}")[0, 16]
        "sig_#{base64url(payload.b + mac)}"
      end

      # A grant's expiry as it carries it: rounded up to the second, in milliseconds.
      def expiry(expires_at) = -(-expires_at / 1000) * 1000

      TRANSFORM_MAC_CONTEXT = 'calmlens-transform:v1'
      # The query parameter that carries a transform's signature.
      TRANSFORM_SIGNATURE_PARAM = 's'

      # A transform's signature: the key's ID, then the first 12 bytes of an HMAC-SHA256 under its
      # signing secret over the project, asset segment, resource and filtered selector, each as the URL's
      # path writes it, base64url-encoded: 28 characters. It never expires.
      def sign_transform(api_key, project_id, asset_segment, resource, selector)
        secret = Digest::SHA256.hexdigest(api_key)
        key_id = base64url(Digest::SHA256.digest(KEY_ID_CONTEXT + secret)[0, 9])
        message = [TRANSFORM_MAC_CONTEXT, project_id, asset_segment, resource, signed_transform_selector(selector)].join("\n")
        key_id + base64url(OpenSSL::HMAC.digest('SHA256', secret, message)[0, 12])
      end

      # `url` with its transform signed (the `s` query parameter): the asset segment, resource and
      # filtered selector after `/assets/{project}/`. A URL without a selector is returned as it is.
      def sign_transformed_url(url, project, project_id, api_key)
        path, query = url.split('?', 2)
        prefix = "/assets/#{project}/"
        at = path.index(prefix)
        return url unless at

        parts = path[(at + prefix.length)..].split('/', -1)
        return url if parts.length < 3

        param = "#{TRANSFORM_SIGNATURE_PARAM}=#{sign_transform(api_key, project_id, parts[0], parts[1], parts[2..].join('/'))}"
        "#{path}?#{[query, param].reject { |part| part.nil? || part.empty? }.join('&')}"
      end

      def base64url(bytes) = [bytes].pack('m0').tr('+/', '-_').delete('=')
    end

    def initialize(session, api_key)
      super(session)
      @api_key = api_key
    end

    # Builds an asset's CDN URL without a request: the URL of `resource` (`rendered` unless one is
    # given) beneath the asset URL, with its lens or transform and the viewer claims, ready to fetch.
    # Use it for public assets; private ones need {#sign_asset_url} (or the API key, through
    # {#serve}).
    # @option options [String] :asset_id the asset ID; give it or `external_id`, not both
    # @option options [String] :external_id the external ID the asset was uploaded with, written as
    #   `ext:` and the URL-encoded ID
    # @option options [String] :project_id the asset's project; the client's by default
    # @option options [String] :resource `rendered` (the displayable file: an image in the best format the
    #   client accepts, a PDF, or browser-safe video or audio), `original` (the exact upload), `preview` (a
    #   still image for the asset), `hls` (the HLS master playlist of audio or video, at `hls/index.m3u8`,
    #   once `content.hls.status` is `ready`), `captions` (WebVTT captions of the speech in audio or video, at
    #   `captions.vtt`, once `content.captions` is set), `embed` (an HTML page that shows the asset, a viewer for its type, for an
    #   iframe), `placeholder` (a small blurred PNG, without age confirmation: a public asset's whatever its
    #   decision, a private asset's with a signed URL or download permission, and `asset/not-available`
    #   until the preview is made, shortly after upload) or `info` (the asset's display info, as
    #   {#get_asset_info} reads it); `rendered` by default. Lenses and transforms apply to `preview`, and
    #   to `rendered` when it is an image; the CDN refuses them on rendered PDFs, video and audio, and
    #   on the other resources, with `transform/invalid`.
    # @option options [String] :lens a lens identifier
    # @option options [String, Hash] :transform options applied in one pass: a selector such as
    #   `width=200,fit=cover`, or structured options such as `{width: 200, fit: 'cover'}`. With a lens,
    #   they replace the lens's options of the same name
    # @option options [Hash] :viewer_claims `{region:, age_confirmed:}`, sent as a JSON `viewerClaims` query
    #   parameter, leaving out the defaults (no region, age not confirmed). `region` is an ISO 3166-1
    #   alpha-2 country. The CDN serves an asset whose moderation status is `age-restricted` only with
    #   `age_confirmed: true`, even with a signed URL or the API key. Set it only where your app has
    #   already decided the viewer may see age-restricted content. Your platform confirms the viewer's
    #   age; viewer claims are assertions from your app, and CalmLens doesn't verify them.
    # @return [String]
    def get_asset_url(**options)
      call(options, __method__) { |api, _request| asset_url(api) }
    end

    # Signs a transform locally with your API key. You can change format and dpr (1, 2 or 3)
    # without signing again. The signature works while the key is active. Sign on your server.
    # @option options (see #get_asset_url)
    # @return [String]
    def sign_transform_url(**options)
      call(options, __method__) do |api, _request|
        project_id = api.fetch('projectId', @session.project_id)
        AssetGrant.sign_transformed_url(asset_url(api), Internal.segment(project_id), project_id, @api_key)
      end
    end

    # Signs a private asset's URL with the client's API key, so browsers and apps can load it without
    # an API key until it expires. It makes no request. The CDN serves it while the key is active and
    # may share the asset (`assets:share` on its folder); revoking the key stops every URL it signed.
    # It is signed for `resource` (`rendered` unless one is given) and ends in it;
    # only a URL signed for `original` serves the exact upload, and any other serves every other resource beneath
    # its grant. With a `lens`, the grant serves only that lens's `rendered` and `preview` files and its
    # stream, with its overlays drawn: not the clean image, another lens or the original. `transform` is bound
    # to the grant when set (`sign_transform_url` signs a separate transform URL), whereas
    # `viewer_claims` stay outside the grant and are appended like {#get_asset_url} so viewers
    # can change without re-signing.
    # @option options [String] :asset_id give it or `external_id`, not both
    # @option options [String] :external_id
    # @option options [String] :project_id the client's by default
    # @option options [Integer] :expires_in whole seconds from 1 to 86400; 900 by default
    # @option options [String] :resource the resource the URL is signed for and ends in, `rendered` by
    #   default; see {#get_asset_url}
    # @option options [String] :lens only with `resource` `rendered` or `preview`; anything else
    #   raises `sdk/invalid-argument`
    # @option options [String, Hash] :transform
    # @option options [Hash] :viewer_claims
    # @return [SignedAssetUrl] `url` and `expires_at`, in milliseconds since the Unix epoch
    def sign_asset_url(**options)
      call(options, __method__) do |api, _request|
        check_signing(api)
        project_id = api.fetch('projectId', @session.project_id)
        resource = api.fetch('resource', 'rendered')
        expires_at = AssetGrant.expiry(now_ms + (api.fetch('expiresIn', DEFAULT_SIGNED_URL_EXPIRES_IN) * 1000))
        resource_path = append_location('', api)
        transform = api['transform']
        has_transform = !transform.nil? && transform != ''
        selector = has_transform ? resource_path.split('?', 2).first.split('/', -1).drop(2).join('/') : ''
        # The grant signs the project ID itself; the URL carries it encoded.
        lens = api['lens'].nil? ? nil : normalize_lens(api['lens'])
        scope = AssetGrant.scope(resource, lens, selector, has_transform: has_transform)
        token = AssetGrant.sign(@api_key, project_id, api.slice('assetId', 'externalId'), scope, expires_at)
        url = "#{@session.cdn_base_url}/assets/#{Internal.segment(project_id)}/#{token}#{resource_path}"
        url = AssetGrant.sign_transformed_url(url, Internal.segment(project_id), project_id, @api_key) if has_transform
        build(SignedAssetUrl, { 'url' => url, 'expiresAt' => expires_at })
      end
    end

    # Reads the display info of an asset URL, public or signed: `{url}/info`, with the asset's type,
    # size, rendered file, preview and stream, and whether the viewer its claims describe can see it
    # now (`availability`: `available`, `age-restricted` or `unavailable`). It sends no API key, as a
    # browser would, so a private asset's info needs a signed URL.
    # @param url [String] an asset URL from {#get_asset_url} or {#sign_asset_url}, or a resource URL beneath one
    # @param viewer_claims [Hash, nil] the viewer's claims, as for {#get_asset_url}; the URL's own
    #   `viewerClaims` when omitted
    # @return [AssetInfo]
    # @raise [APIError] with the CDN's code, such as `signed-url/expired` or `asset/not-available`
    def get_asset_info(url, viewer_claims: nil)
      info_url = begin
        base, claims = split_asset_url(url)
        claims = Internal.normalize(viewer_claims) unless viewer_claims.nil?
        "#{base}/info#{viewer_claims_query(claims)}"
      rescue TypeError, ArgumentError, JSON::GeneratorError, EncodingError, URI::Error => e
        raise InvalidArgumentError.new(SdkErrorCodes::INVALID_ARGUMENT, e.message), cause: e
      end
      info = as_operation('cdn.getAssetInfo') { @session.cdn_json(info_url) }
      return AssetInfo.new(info) if asset_info?(info)

      raise InvalidResponseError.new(SdkErrorCodes::INVALID_RESPONSE, 'The CDN returned no asset info')
    end

    # Fetches content from the CDN with the client's API key.
    #
    # With a block, yields a {Response} whose body streams: call {Response#each_chunk} to write
    # it somewhere without holding it in memory. The method returns the block's value. Without a
    # block, returns the {Response} with its body read into memory. Error statuses are returned,
    # not raised; check {Response#status}.
    #
    # @option options [String] :asset_id see {#get_asset_url}
    # @option options [String] :external_id
    # @option options [String] :project_id
    # @option options [String] :resource see {#get_asset_url}; `rendered` by default
    # @option options [String] :lens
    # @option options [String, Hash] :transform
    # @option options [Hash] :viewer_claims see {#get_asset_url}
    # @option options [Hash] :init `{method: 'GET' | 'HEAD', headers: {...}}`
    # @yieldparam response [Response]
    # @return [Response, Object]
    # @example Save content to a file
    #   File.open('photo.jpg', 'wb') do |file|
    #     client.cdn.serve(asset_id: id) do |response|
    #       raise "CDN returned #{response.status}" unless response.success?
    #       response.each_chunk { |chunk| file.write(chunk) }
    #     end
    #   end
    def serve(**options, &block)
      method, url, headers, request = call(options, __method__) do |api, request_options|
        init = api.fetch('init', {})
        raise Internal.invalid('init must be a Hash') unless init.is_a?(Hash)

        verb = init.fetch('method', 'GET').to_s.upcase
        raise Internal.invalid('init.method must be GET or HEAD') unless %w[GET HEAD].include?(verb)

        [verb, asset_url(api), Internal.headers(init.fetch('headers', {})), request_options]
      end
      # Sent outside `call`, which would turn an error from the caller's block into an argument
      # error, but still named cdn.serve for `on_request` and the logger.
      as_operation('cdn.serve') { @session.cdn(method, url, headers, request, &block) }
    end

    private

    # Milliseconds since the Unix epoch that signed asset URLs expire from. {MockServerClient} sets
    # `@clock` to its own clock.
    def now_ms = @clock ? @clock.call : (Time.now.to_f * 1000).to_i

    def asset_url(api)
      project = Internal.segment(api.fetch('projectId', @session.project_id))
      append_location("#{@session.cdn_base_url}/assets/#{project}/#{asset_segment(api)}", api)
    end

    # The asset segment of a URL: the asset ID, or `ext:` and the URL-encoded external ID.
    def asset_segment(api)
      raise Internal.invalid('Pass either asset_id or external_id') if api.key?('assetId') == api.key?('externalId')
      return Internal.segment(api['assetId']) if api.key?('assetId')

      external = api['externalId']
      raise Internal.invalid('external_id must be a non-empty String') unless external.is_a?(String) && !external.empty?

      EXTERNAL_ID_PREFIX + Internal.component(external)
    end

    # Appends a resource (`rendered` unless one is given), its `@lens` and transform selector, and the
    # viewer claims to an asset URL (public or signed).
    def append_location(url, api)
      resource = api.fetch('resource', 'rendered')
      path = resource_path(resource)
      transform = api['transform']
      lens = "@#{Internal.segment(normalize_lens(api['lens']))}" unless api['lens'].nil?
      # A lens's stream has files of its own, so its name comes before the playlist or manifest.
      if lens && %w[hls dash].include?(resource)
        path = path.sub('/') { "/#{lens}/" }
        lens = nil
      end
      url = "#{url}/#{path}"
      selector = [lens,
                  (Transforms.path(transform) unless transform.nil? || transform == '')].compact.join(',')
      url += "/#{selector}" unless selector.empty?
      "#{url}#{viewer_claims_query(api['viewerClaims'])}"
    end

    # The path of a resource beneath its asset URL: a known resource's path (`hls` is its master
    # playlist), and any other name as one encoded segment, for the CDN to answer.
    def resource_path(resource)
      raise Internal.invalid('resource must be a String') unless resource.is_a?(String)

      RESOURCE_PATHS.fetch(resource) { Internal.segment(resource) }
    end

    # Checks sign_asset_url's own options, then the location, before signing.
    def check_signing(api)
      expires = api.fetch('expiresIn', DEFAULT_SIGNED_URL_EXPIRES_IN)
      raise Internal.invalid('expires_in must be a whole number of seconds, 1 or more') unless expires.is_a?(Integer) && expires >= 1

      asset_segment(api)
      if !api['lens'].nil? && !%w[rendered preview hls dash].include?(api.fetch('resource', 'rendered'))
        raise Internal.invalid('A URL signed for a lens serves only its rendered or preview file, or its stream')
      end

      append_location('', api)
    end

    # The `?viewerClaims=` query of a URL with these claims: the region, and `ageConfirmed` only when
    # true. The defaults are left out, so default URLs stay cacheable.
    def viewer_claims_query(claims)
      return '' if claims.nil?

      unless claims.is_a?(Hash) && (claims.keys - %w[region ageConfirmed]).empty? &&
             (!claims.key?('region') || claims['region'].is_a?(String)) &&
             (!claims.key?('ageConfirmed') || [true, false].include?(claims['ageConfirmed']))
        raise Internal.invalid('Invalid viewer_claims: region is a String, such as "DE", and age_confirmed a boolean')
      end

      sent = {}
      sent['region'] = claims['region'] if claims.key?('region')
      sent['ageConfirmed'] = true if claims['ageConfirmed'] == true
      sent.empty? ? '' : "?viewerClaims=#{URI.encode_www_form_component(JSON.generate(sent))}"
    end

    # An asset URL without its query, and the viewer claims it carried, if any.
    def split_asset_url(url)
      raise Internal.invalid('url must be an absolute asset URL') unless url.is_a?(String) && url.match?(%r{\Ahttps?://[^/?#]+/}i)

      path, query = url.split('#', 2).first.split('?', 2)
      raw = URI.decode_www_form(query.to_s).to_h['viewerClaims']
      claims = begin
        raw && JSON.parse(raw)
      rescue JSON::ParserError
        raise Internal.invalid("The asset URL's viewerClaims are not JSON")
      end
      [asset_url_of(path), claims]
    end

    # The asset URL of a path: an asset URL (`…/assets/{projectId}/{asset}`) as it is, and a resource
    # URL beneath one, such as a URL signed for `original`, cut back to the asset URL its resources
    # are paths beneath.
    def asset_url_of(path)
      path = path.sub(%r{/+\z}, '')
      parts = path.split('/', -1)
      assets = parts.rindex('assets')
      assets && assets >= 3 && parts.length > assets + 3 ? parts[0, assets + 3].join('/') : path
    end

    def asset_info?(info)
      info.is_a?(Hash) && info['id'].is_a?(String) && info['projectId'].is_a?(String) && info['type'].is_a?(String) &&
        info['content'].is_a?(Hash) && %w[available age-restricted unavailable].include?(info['availability'])
    end

    def normalize_lens(lens)
      raise Internal.invalid('A lens must be a non-empty String') unless lens.is_a?(String)

      normalized = lens.delete_prefix('@')
      raise Internal.invalid('A lens must be a non-empty String') if normalized.empty?

      normalized
    end
  end

  # The display info of an asset URL, from {CDN#get_asset_info}: the asset's type, its content's
  # size and files, and whether the viewer its claims describe can see it now (`availability`:
  # `available`, `age-restricted` or `unavailable`).
  class AssetInfo < Model
    # The content's format, size, page count and files.
    class Content < Model
      declare(format: ['format', nil], width: ['width', nil], height: ['height', nil],
              duration_seconds: ['durationSeconds', nil], page_count: ['pageCount', nil],
              rendered: ['rendered', [:model, 'CalmLens::Asset::Content::Rendered']],
              preview: ['preview', [:model, 'CalmLens::Asset::Content::Preview']],
              hls: ['hls', [:model, 'CalmLens::Asset::Content::Hls']],
              captions: ['captions', [:model, 'CalmLens::Asset::Content::Captions']])
    end

    # Whether the content is unavailable only until its moderation finishes. Its blurred placeholder
    # is served meanwhile. `false` when an older response lacks it.
    def moderation_pending = self[:moderation_pending] || false

    declare(id: ['id', nil], project_id: ['projectId', nil], type: ['type', nil], external_url: ['externalUrl', nil],
            content: ['content', [:model, 'CalmLens::AssetInfo::Content']], availability: ['availability', nil],
            moderation_pending: ['moderationPending', nil])
  end
end
