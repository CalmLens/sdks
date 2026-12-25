import CalmLensServer
import Crypto
import Foundation

// The mock CDN, from Ruby `fake_api.rb` (`serve` to the end, with `MockGrant` and `AssetRecord`).
extension FakeAPI {
  /// An asset a CDN path names, or the response refusing its grant.
  enum ResolvedAsset {
    case found(MockGrant.Grant?, J?)
    case refused(HTTPResponse)
  }

  /// The moderation status that applies to a viewer, or that the claims need a region.
  enum RegionalStatus: Equatable {
    case status(String?)
    case regionRequired
  }

  /// Answers like the CDN (serveAssetResource.ts): `original` is the upload; `rendered` the image,
  /// PDF, video or audio file `content.rendered` describes; `preview` the still `content.preview`
  /// describes; `hls` the adaptive stream's files, which the mock never prepares; `captions` (at
  /// `captions.vtt`) the captions, which it never makes; `embed` a small page standing in for the
  /// embed page of any asset; and `placeholder` the preview's ThumbHash as a PNG.
  /// A safety hold refuses every resource. Other resources pass delivery checks first, which refuse
  /// everyone (content still uploading, blocked or purged, failed processing, still being moderated
  /// while `blockUnmoderatedAssets` is on, removed content), then the decision's regional outcomes
  /// for the viewer's `region` claim (an asset whose outcome depends on the region needs one), then
  /// an age-restricted asset needs `viewerClaims.ageConfirmed=true` whatever the key, and a private
  /// asset needs an API key with `assets:download` for its folder. The mock converts nothing: an
  /// upload stands in for its rendered file, an image for its own preview, and the placeholder PNG
  /// for a screenshot, page or waveform.
  func serve(_ method: String, _ relative: String, _ headers: [String: String]) throws -> HTTPResponse {
    let beforeFragment = relative.split(separator: "#", maxSplits: 1, omittingEmptySubsequences: false).first.map(String.init) ?? ""
    let split = beforeFragment.split(separator: "?", maxSplits: 1, omittingEmptySubsequences: false).map(String.init)
    let path = split.first ?? ""
    let query = split.count > 1 ? split[1] : ""
    let rawSegments = path.split(separator: "/").map(String.init)
    let decoded = rawSegments.prefix(4).map(cdnFormDecode)
    let root = decoded.count > 0 ? decoded[0] : nil
    let project = decoded.count > 1 ? decoded[1] : nil
    var resource = decoded.count > 3 ? decoded[3] : nil
    if let name = resource { resource = FakeAPI.resourceSegments[name] ?? name }
    let selectorSegments = Array(rawSegments.dropFirst(4))
    guard case let (selected, options, lens)? = selector(resource, selectorSegments) else { return invalidTransform() }
    guard root == "assets", project == projectId, rawSegments.count > 2 else { return assetNotFound() }

    let grant: MockGrant.Grant?
    let found: J?
    switch try resolveAsset(rawSegments[2]) {
    case .refused(let response): return response
    case .found(let resolvedGrant, let resolvedItem):
      grant = resolvedGrant
      found = resolvedItem
    }
    guard let item = found, delivered(item), let resource, FakeAPI.resources.contains(resource) else { return assetNotFound() }
    // Like the CDN, a grant works only while its key may share the asset's folder. The mock's
    // default key has no grants and may share every asset, as a server integration's key can.
    if grant != nil && !grants.isEmpty && !permits("assets:share", item["folderId"].string) {
      return error(ErrorCodes.signedUrlSignerCannotShare, "The API key that signed this URL can't share the asset", status: 403)
    }

    if let refused = refuseViewer(item, resource, grant, headers, lens, options, selectorSegments.joined(separator: "/")) { return refused }

    let params = cdnQueryParams(query)
    // A grant authorises a private asset without the API key.
    let authorised = grant != nil || canDownload(item["folderId"].string, headers)
    if resource == "info" { return try info(method, item, authorised, params) }
    if item["content"]["safetyHold"].truthy { return notAvailable() }
    if resource == "placeholder" { return placeholder(method, item, authorised) }

    return try deliver(method, item, resource, params, selected ? options ?? J.object() : nil, authorised, grant)
  }

  /// What a grant doesn't cover, or, like the CDN, removed content for anyone (isAssetContentNotKept)
  /// and a private asset for anyone without a grant or the project's API key: each answers as an
  /// unknown asset does, whatever its state, except for its info, which has its own rule. An error
  /// response, or nil.
  func refuseViewer(_ item: J, _ resource: String, _ grant: MockGrant.Grant?, _ headers: [String: String], _ lens: String?, _ options: J?,
    _ selectorString: String) -> HTTPResponse?
  {
    // Like the CDN (isGrantScopeCovering): the original only with an original grant, a transform
    // grant only with matching normalized transform options on that resource, and under a lens's
    // grant only that lens's rendered and preview images, without overlays of the URL's own.
    if let grant, !grantCovers(grant.scope, resource, lens, options, selectorString) {
      return error(ErrorCodes.signedUrlNotGranted, "This signed asset URL doesn't grant this resource", status: 403)
    }
    if resource != "info" && item["content"]["status"].string == "removed" { return assetNotFound() }
    if grant != nil || item["visibility"].string == "public" || header(headers, "X-Api-Key") == apiKey { return nil }

    return resource == "info" ? nil : assetNotFound()
  }

  /// Whether the path after the resource selects a lens or transform, its options and its lens; nil
  /// when the CDN refuses it. Like the CDN, the adaptive stream's files sit beneath `/hls/` (its
  /// master playlist is `/hls/index.m3u8`). Otherwise the selector after the resource is read
  /// (AssetTransformParser.ts); the original, the captions, the embed page and the info take none.
  func selector(_ resource: String?, _ path: [String]) -> (selected: Bool, options: J?, lens: String?)? {
    guard case let (lens, options)? = try? TransformRules.parseSelector(resource == "hls" ? "" : path.joined(separator: "/")) else { return nil }
    let selected = lens != nil || options != nil
    if ["original", "captions", "embed", "info"].contains(resource ?? "") && selected { return nil }
    return (selected, options, lens)
  }

  /// Whether a grant's scope (as its payload carries it) serves the resource and selector asked for,
  /// as the CDN decides: `o` serves everything, nothing everything but the original, `t:<hash>` only
  /// that resource with matching normalized transform options, and a lens's scope only that lens's
  /// `rendered` and `preview` images, with no overlays of the URL's own; the info stays readable.
  func grantCovers(_ scope: String, _ resource: String, _ lens: String?, _ options: J?, _ selectorString: String) -> Bool {
    if scope == "o" { return true }
    if scope.isEmpty { return resource != "original" }
    if resource == "info" { return true }
    if scope.hasPrefix("t:") {
      return resource != "original"
        && !selectorString.isEmpty
        && !Signing.signedTransformSelector(selectorString).isEmpty
        && Signing.transformGrantHash(resource: resource, selector: selectorString) == String(scope.dropFirst(2))
    }

    let scopeLens = scope.hasPrefix("@") ? String(scope.dropFirst()) : scope
    return ["rendered", "preview"].contains(resource) && lens == scopeLens && (options?["overlays"].isNull ?? true)
  }

  /// Like the CDN (CdnUtils.ts), the asset segment is `ext:` and the URL-encoded external ID, a
  /// grant (`sig_…`) or the asset ID. The grant and asset, or an error response for a grant the
  /// mock's API key didn't sign for this project, one outliving the longest a URL may last, or one
  /// that has expired.
  func resolveAsset(_ segment: String) throws -> ResolvedAsset {
    if segment.hasPrefix("sig_") {
      guard let grant = MockGrant.read(apiKey, projectId, segment) else {
        return .refused(error(ErrorCodes.signedUrlInvalid, "The signed asset URL's grant is invalid", status: 403))
      }
      if grant.expiresAt > now() + FakeAPI.maxSignedUrlExpiresIn * 1000 + FakeAPI.grantClockSkewMs {
        return .refused(
          error(
            ErrorCodes.signedUrlInvalid, "The signed URL lasts longer than a signed URL may last",
            details: J([("maxExpiresInSeconds", J(FakeAPI.maxSignedUrlExpiresIn))]), status: 403))
      }
      if grant.expiresAt <= now() { return .refused(error(ErrorCodes.signedUrlExpired, "The signed URL has expired", status: 403)) }

      let asset = grant.asset
      let item = projectAssets().first { item in
        // Lookups by external ID skip the trash, as the API's do.
        asset.has("assetId")
          ? item["id"].string == asset["assetId"].string
          : item["externalId"].string == asset["externalId"].string && !item["trashedAt"].truthy
      }
      return .found(grant, item)
    } else if segment.hasPrefix(MockGrant.externalIdPrefix) {
      let external = MockGrant.percentDecode(String(segment.dropFirst(MockGrant.externalIdPrefix.count)))
      guard let external, !external.isEmpty else { return .found(nil, nil) }
      let holder: J? = externalIdHolder(external)
      return .found(nil, holder.flatMap { $0.isNull ? nil : $0 })
    } else {
      let id = MockGrant.percentDecode(segment)
      return .found(nil, projectAssets().first { $0["id"].string != nil && $0["id"].string == id })
    }
  }

  func assetNotFound() -> HTTPResponse { error(ErrorCodes.assetNotFound, "Asset not found", status: 404) }

  /// Like the CDN: an asset in the trash is not delivered.
  func delivered(_ item: J?) -> Bool {
    guard let item, !item.isNull else { return false }
    return !item["trashedAt"].truthy
  }

  /// The display info at `/info`, like the CDN's (AssetInfo.ts): the allowlisted fields and whether
  /// the viewer the claims describe can see the content, decided as the other resources decide it.
  /// A private asset's info needs a grant or an API key with `assets:download`.
  func info(_ method: String, _ item: J, _ authorised: Bool, _ params: [String: String]) throws -> HTTPResponse {
    var restricted = item["visibility"].string != "public"
    if restricted && !authorised { return assetNotFound() }

    restricted = restricted || ["blocked", "purged"].contains(item["classification"]["moderation"]["decision"].string ?? "")
    if restricted && !authorised { return notAvailable() }

    let claims = try MockViewerClaims.parse(params["viewerClaims"])
    let availability = try availability(item, claims)
    let waits = item["upload"]["status"].string != "uploading" && !item["content"]["safetyHold"].truthy
    let pending = try availability == "unavailable" && waits && moderationPending(item)
    let body = J([
      ("id", item["id"].copy()), ("projectId", item["projectId"].copy()), ("type", item["type"].copy()),
      ("externalUrl", item["externalUrl"].copy()),
      (
        "content",
        item["content"].slice(["format", "width", "height", "durationSeconds", "pageCount", "rendered", "preview", "hls", "captions"]).copy()
      ),
      ("availability", J(availability)), ("moderationPending", J(pending)),
    ])
    return cdnResponse(
      method, body.jsonData,
      [
        "content-type": "application/json", "cache-control": restricted ? "private, no-store" : "public, no-cache",
        "cache-tag": "asset-\(item["id"].string ?? "")",
      ])
  }

  /// Whether a viewer can see an asset's content now, decided as the other resources decide it.
  func availability(_ item: J, _ claims: J) throws -> String {
    let moderation = item["classification"]["moderation"]["decision"].string ?? ""
    if try item["content"]["safetyHold"].truthy || item["upload"]["status"].string == "uploading" || ["blocked", "purged"].contains(moderation)
      || item["classification"]["status"].string == "failed" || moderationPending(item) || item["content"]["status"].string == "removed"
      || requirementUnmet(item)
    {
      return "unavailable"
    }

    switch regionalStatus(item, claims) {
    case .regionRequired: return "unavailable"
    case .status(let status) where ["blocked", "purged"].contains(status ?? ""): return "unavailable"
    case .status(.some("age-restricted")) where claims["ageConfirmed"].bool != true: return "age-restricted"
    default: return "available"
    }
  }

  /// Like the CDN (AssetAvailability.ts), an asset still being moderated is withheld while the
  /// project's `blockUnmoderatedAssets` is on.
  func moderationPending(_ item: J) throws -> Bool {
    guard ["queued", "processing"].contains(item["classification"]["status"].string ?? "") else { return false }
    return showProjectSettings()["settings"]["blockUnmoderatedAssets"].bool == true
  }

  /// The moderation status that applies to the viewer the claims describe (Jurisdiction.ts,
  /// resolveRegionalDecision): the asset's own, or the strictest stricter regional outcome for the
  /// viewer's `region`, or `.regionRequired` when a stricter outcome applies somewhere but the
  /// claims have no region.
  func regionalStatus(_ item: J, _ claims: J) -> RegionalStatus {
    let moderation = item["classification"]["moderation"]
    let decision = moderation["decision"].string
    let own = FakeAPI.regionalRank[decision ?? ""] ?? 0
    let stricter = moderation["regions"].items.filter { entry in
      MockJurisdictions.all.contains(entry["region"].string ?? "") && (FakeAPI.regionalRank[entry["status"].string ?? ""] ?? 0) > own
    }
    if stricter.isEmpty { return .status(decision) }

    guard let region = claims["region"].string else { return .regionRequired }

    var strictest: J?
    for entry in stricter where entry["region"].string == region {
      let rank = FakeAPI.regionalRank[entry["status"].string ?? ""] ?? 0
      if strictest.map({ rank > (FakeAPI.regionalRank[$0["status"].string ?? ""] ?? 0) }) ?? true { strictest = entry }
    }
    return .status(strictest?["status"].string ?? decision)
  }

  /// Serves a found asset's resource after the delivery, age and access checks, then whether it
  /// has the resource and takes the selector, then the transform options' schema check.
  /// `selector` is the selector's options (empty for a lens alone), or nil without one.
  func deliver(_ method: String, _ item: J, _ resource: String, _ params: [String: String], _ selector: J?, _ authorised: Bool,
    _ grant: MockGrant.Grant?) throws -> HTTPResponse
  {
    let stored = state.content[item["id"].string ?? ""]
    if let refused = try refuseDelivery(item, resource, stored, params, authorised) { return refused }

    let restricted = item["visibility"].string != "public"
    if resource == "embed" { return embed(method, item) }

    // Then whether the asset has the resource, and whether it is a still image that takes a lens
    // or transform: the preview always is, the rendered file only when it is an image.
    let rendered = item["content"]["rendered"]
    let preview = item["content"]["preview"]
    let plaintextRendered = resource == "rendered" && item["type"].string == "plaintext-document" && stored != nil
    if (resource == "rendered" && !rendered.truthy && !plaintextRendered) || (resource == "preview" && !preview.truthy) {
      return noRenderedVersion()
    }
    // The mock prepares no stream and transcribes nothing, so it has no HLS files or captions.
    if ["hls", "captions"].contains(resource) { return noRenderedVersion() }

    let still = resource == "preview" || (resource == "rendered" && rendered["kind"].string == "image")
    if !still && selector != nil { return invalidTransform() }

    let refused = selector.map { options -> [String] in
      let found = TransformRules.check(options)
      return found.unknown + found.invalid
    } ?? []
    if !refused.isEmpty {
      return error(ErrorCodes.transformOptionsInvalid, "Invalid transform options: \(refused.joined(separator: ", "))", status: 400)
    }

    guard case let (bytes, type)? = resourceBody(item, resource, stored) else { return notAvailable() }

    let imageResponse = still || (resource == "original" && item["type"].string == "image")
    let cache = deliveryCacheControl(restricted, grant, params)
    return cdnResponse(method, bytes, deliveryHeaders(item, type, imageResponse, cache))
  }

  /// The delivery checks, which refuse everyone, then regional outcomes, age and access, as an error
  /// response, or nil. Only the original needs the upload still stored.
  func refuseDelivery(_ item: J, _ resource: String, _ stored: StoredContent?, _ params: [String: String], _ authorised: Bool) throws
    -> HTTPResponse?
  {
    let moderation = item["classification"]["moderation"]["decision"].string ?? ""
    if try (resource == "original" && stored == nil) || item["upload"]["status"].string == "uploading"
      || ["blocked", "purged"].contains(moderation) || item["classification"]["status"].string == "failed" || moderationPending(item)
      || requirementUnmet(item)
    {
      return notAvailable()
    }

    let claims = try viewerClaims(params)
    let status = regionalStatus(item, claims)
    if status == .regionRequired { return error(ErrorCodes.viewerRegionRequired, "Viewer region required", status: 403) }
    if case .status(let value) = status, ["blocked", "purged"].contains(value ?? "") { return notAvailable() }

    if status == .status("age-restricted") && claims["ageConfirmed"].bool != true {
      return error("viewer/age-confirmation-required", "Age confirmation required", status: 403)
    }
    if item["visibility"].string == "public" || authorised { return nil }

    return error(ErrorCodes.authPermissionDenied, "This API key needs assets:download permission for this asset’s folder.", status: 403)
  }

  /// A resource's bytes and Content-Type: the upload, which stands in for its own rendered file
  /// and an image's preview, or the placeholder PNG for a still the mock doesn't make. Nil when the
  /// upload is no longer stored.
  func resourceBody(_ item: J, _ resource: String, _ stored: StoredContent?) -> (Data, String)? {
    let rendered = item["content"]["rendered"]
    let plaintextRendered = resource == "rendered" && item["type"].string == "plaintext-document"
    let servesUpload =
      resource == "original" || plaintextRendered || (resource == "rendered" && rendered["kind"].string != "image")
        || item["type"].string == "image"
    if !servesUpload {
      return (Placeholder.png(item.dig("content", "preview", "thumbhash").string ?? FakeAPI.thumbhash), "image/png")
    }
    guard let stored else { return nil }

    let type: String =
      if plaintextRendered {
        {
          let base = stored.type.split(separator: ";").first.map { $0.trimmingCharacters(in: .whitespaces) } ?? ""
          return "\(base.isEmpty ? "text/plain" : base); charset=utf-8"
        }()
      } else if resource == "rendered" { rendered["format"].string ?? "application/octet-stream" }
      else if stored.type.isEmpty { "application/octet-stream" }
      else { stored.type }
    return (stored.parts.sorted { $0.key < $1.key }.reduce(into: Data()) { $0.append($1.value) }, type)
  }

  func viewerClaims(_ params: [String: String]) throws -> J { try MockViewerClaims.parse(params["viewerClaims"]) }

  func deliveryCacheControl(_ restricted: Bool, _ grant: MockGrant.Grant?, _ params: [String: String]) -> String {
    if params["viewerClaims"] != nil { return "private, no-store" }
    if restricted && grant == nil { return "private, no-cache" }

    let maxAge = grant.map { Swift.min(Swift.max(($0.expiresAt - now()) / 1000, 0), 86_400) } ?? 86_400
    return "\(restricted ? "private" : "public"), max-age=\(maxAge), must-revalidate"
  }

  func embed(_ method: String, _ item: J) -> HTTPResponse {
    cdnResponse(
      method, Data(FakeAPI.embedHTML.utf8),
      [
        "content-type": "text/html; charset=utf-8", "cache-control": "private, no-store", "cache-tag": "asset-\(item["id"].string ?? "")",
        "x-content-type-options": "nosniff",
      ])
  }

  func invalidTransform() -> HTTPResponse { error(ErrorCodes.transformInvalid, "Invalid transform selector", status: 400) }

  func noRenderedVersion() -> HTTPResponse { error("asset/no-rendered-version", "This asset has no such resource", status: 404) }

  func notAvailable() -> HTTPResponse { error("asset/not-available", "Asset is not available", status: 403) }

  /// Like the CDN (uzeServeAssetPlaceholder), a public asset's placeholder stands in for it whatever
  /// its decision, a block included; a private one needs a grant or download access. It disappears
  /// with the content.
  func placeholder(_ method: String, _ item: J, _ authorised: Bool) -> HTTPResponse {
    let privateAsset = item["visibility"].string != "public"
    if privateAsset && !authorised { return assetNotFound() }

    guard let thumbhash = item.dig("content", "preview", "thumbhash").string,
      item["classification"]["moderation"]["decision"].string != "purged"
    else { return notAvailable() }

    return cdnResponse(
      method, Placeholder.png(thumbhash),
      [
        "content-type": "image/png", "cache-control": privateAsset ? "private, no-store" : "public, no-cache",
        "cache-tag": "asset-\(item["id"].string ?? "")", "etag": "\"\(thumbhash)\"",
      ])
  }

  /// Active content is served as a download.
  func deliveryHeaders(_ item: J, _ type: String, _ imageResponse: Bool, _ cache: String) -> [String: String] {
    var headers = ["content-type": type, "cache-control": cache, "cache-tag": "asset-\(item["id"].string ?? "")"]
    if imageResponse { headers["etag"] = "\"\(item["id"].string ?? "")\"" }
    headers["x-content-type-options"] = "nosniff"
    headers["content-security-policy"] = "sandbox; default-src 'none'"
    let mime = (type.lowercased().split(separator: ";", maxSplits: 1, omittingEmptySubsequences: false).first.map(String.init) ?? "")
      .trimmingCharacters(in: .whitespaces)
    if FakeAPI.activeTypes.contains(mime) || mime.hasSuffix("+xml") { headers["content-disposition"] = "attachment" }
    return headers
  }

  func cdnResponse(_ method: String, _ bytes: Data, _ headers: [String: String]) -> HTTPResponse {
    var all = headers
    all["content-length"] = String(bytes.count)
    all["x-request-id"] = requestId()
    return HTTPResponse(status: 200, headers: all, body: method == "HEAD" ? Data() : bytes)
  }

  /// Whether the request carries the mock API key and its grants give `assets:download` for `folderId`.
  func canDownload(_ folderId: String?, _ headers: [String: String]) -> Bool {
    header(headers, "X-Api-Key") == apiKey && permits("assets:download", folderId)
  }

  /// Whether the mock API key's grants give `action` for `folderId`.
  func permits(_ action: String, _ folderId: String?) -> Bool {
    grants.items.contains { grant in
      guard grant["actions"].items.contains(where: { $0.string == action }) else { return false }
      if grant["folderId"].isNull { return true }

      return covers(grant, folderId)
    }
  }

  func covers(_ grant: J, _ folderId: String?) -> Bool {
    var current = folderId
    var seen: [String] = []
    while let folder = current, !seen.contains(folder) {
      if folder == grant["folderId"].string { return true }
      if !grant["includeSubfolders"].truthy { return false }

      seen.append(folder)
      current = state.folders[folder]["parentId"].string
    }
    return false
  }
}

/// Decodes a path segment as Ruby's `URI.decode_www_form_component` does: `+` is a space and `%XX`
/// a byte (other `%` kept as sent).
private func cdnFormDecode(_ text: String) -> String {
  var bytes: [UInt8] = []
  let source = Array(text.utf8)
  var index = 0
  while index < source.count {
    let byte = source[index]
    if byte == UInt8(ascii: "+") {
      bytes.append(UInt8(ascii: " "))
    } else if byte == UInt8(ascii: "%"), index + 2 < source.count, let high = hexValue(source[index + 1]), let low = hexValue(source[index + 2]) {
      bytes.append(high << 4 | low)
      index += 2
    } else {
      bytes.append(byte)
    }
    index += 1
  }
  return String(decoding: bytes, as: UTF8.self)
}

/// A hexadecimal digit's value.
private func hexValue(_ byte: UInt8) -> UInt8? {
  switch byte {
  case UInt8(ascii: "0")...UInt8(ascii: "9"): byte - UInt8(ascii: "0")
  case UInt8(ascii: "a")...UInt8(ascii: "f"): byte - UInt8(ascii: "a") + 10
  case UInt8(ascii: "A")...UInt8(ascii: "F"): byte - UInt8(ascii: "A") + 10
  default: nil
  }
}

/// A query string's parameters as Ruby's `URI.decode_www_form(query).to_h` reads them: the last of
/// a repeated name wins.
private func cdnQueryParams(_ query: String) -> [String: String] {
  var params: [String: String] = [:]
  for pair in query.split(separator: "&") where !pair.isEmpty {
    let parts = pair.split(separator: "=", maxSplits: 1, omittingEmptySubsequences: false).map(String.init)
    params[cdnFormDecode(parts[0])] = parts.count > 1 ? cdnFormDecode(parts[1]) : ""
  }
  return params
}

/// Reads the grants `cdn.signAssetUrl` signs (`sig_…`), checked as the CDN checks them.
enum MockGrant {
  /// The start of the asset segment of a URL that names the asset by its external ID.
  static let externalIdPrefix = "ext:"
  static let payload = try! NSRegularExpression(
    pattern: #"\Ak1\.([0-9A-Za-z_-]+)\.([0-9a-z]+)\.(o?|@[a-z0-9-]{1,50}|t:[0-9A-Za-z_-]{16})\.(.+)\z"#, options: [.dotMatchesLineSeparators])
  static let assetId = try! NSRegularExpression(pattern: #"\Aasset_[0-9A-Za-z]{20}\z"#)
  static let encoded = try! NSRegularExpression(pattern: #"\A[A-Za-z0-9_-]+\z"#)
  static let keyIdContext = "calmlens-asset-grant-key-id:v1:"
  static let macContext = "calmlens-asset-grant-key:v1"

  /// A grant's asset (`{assetId}` or `{externalId}`), its scope as the payload carries it and its
  /// expiry in milliseconds.
  struct Grant {
    let asset: J
    let scope: String
    let expiresAt: Int
  }

  /// The grant `apiKey` signed for `projectId`, or nil for any other: one naming another key or
  /// project, or a changed one.
  static func read(_ apiKey: String, _ projectId: String, _ segment: String) -> Grant? {
    let encodedText = String(segment.dropFirst(segment.hasPrefix("sig_") ? 4 : 0))
    guard whole(encoded, encodedText) != nil else { return nil }

    let padded = encodedText.replacingOccurrences(of: "-", with: "+").replacingOccurrences(of: "_", with: "/")
      + String(repeating: "=", count: (4 - encodedText.count % 4) % 4)
    guard let signed = Data(base64Encoded: padded), signed.count > 16,
      let payloadText = String(data: signed.prefix(signed.count - 16), encoding: .utf8),
      let match = whole(payload, payloadText)
    else { return nil }
    let group = { (index: Int) in String(payloadText[Range(match.range(at: index), in: payloadText)!]) }

    let reference = group(4)
    let asset: J
    if reference.hasPrefix(externalIdPrefix) && reference.count > externalIdPrefix.count {
      asset = J([("externalId", J(String(reference.dropFirst(externalIdPrefix.count))))])
    } else if whole(assetId, reference) != nil {
      asset = J([("assetId", J(reference))])
    } else {
      return nil
    }

    guard let seconds = Int(group(2), radix: 36), seconds <= Int.max / 1000 else { return nil }
    let expiresAt = seconds * 1000
    let expected = sign(apiKey, projectId, asset, group(3), expiresAt)
    guard secureEqual(Array(expected.utf8), Array(segment.utf8)) else { return nil }

    return Grant(asset: asset, scope: group(3), expiresAt: expiresAt)
  }

  /// The grant for `asset` until `expiresAt` (milliseconds, rounded up to the second), for the
  /// resources `scope` covers, as the client signs it.
  static func sign(_ apiKey: String, _ projectId: String, _ asset: J, _ scope: String, _ expiresAt: Int) -> String {
    let secret = SHA256.hash(data: Data(apiKey.utf8)).map { String(format: "%02x", $0) }.joined()
    let keyId = base64url(Data(SHA256.hash(data: Data((keyIdContext + secret).utf8))).prefix(9))
    let reference = asset.has("assetId") ? asset["assetId"].string ?? "" : externalIdPrefix + (asset["externalId"].string ?? "")
    let seconds = expiresAt >= 0 ? (expiresAt + 999) / 1000 : expiresAt / 1000
    let payloadText = ["k1", keyId, String(seconds, radix: 36), scope, reference].joined(separator: ".")
    let mac = HMAC<SHA256>.authenticationCode(
      for: Data("\(macContext)\n\(projectId)\n\(payloadText)".utf8), using: SymmetricKey(data: Data(secret.utf8)))
    return "sig_" + base64url(Data(payloadText.utf8) + Data(mac).prefix(16))
  }

  /// Percent-decodes a path segment like decodeURIComponent; nil when it isn't valid UTF-8.
  static func percentDecode(_ text: String) -> String? {
    var bytes: [UInt8] = []
    let source = Array(text.utf8)
    var index = 0
    while index < source.count {
      if source[index] == UInt8(ascii: "%"), index + 2 < source.count, let high = hexValue(source[index + 1]),
        let low = hexValue(source[index + 2])
      {
        bytes.append(high << 4 | low)
        index += 3
      } else {
        bytes.append(source[index])
        index += 1
      }
    }
    return String(data: Data(bytes), encoding: .utf8)
  }

  static func base64url(_ data: Data) -> String {
    data.base64EncodedString().replacingOccurrences(of: "+", with: "-").replacingOccurrences(of: "/", with: "_")
      .replacingOccurrences(of: "=", with: "")
  }

  private static func whole(_ regex: NSRegularExpression, _ text: String) -> NSTextCheckingResult? {
    regex.firstMatch(in: text, range: NSRange(text.startIndex..., in: text))
  }

  private static func secureEqual(_ left: [UInt8], _ right: [UInt8]) -> Bool {
    guard left.count == right.count else { return false }
    return zip(left, right).reduce(0) { $0 | ($1.0 ^ $1.1) } == 0
  }
}

/// The processing and moderation status of each outcome.
enum AssetRecord {
  /// Processing and moderation status for each outcome.
  static let outcomes: [(outcome: String, processing: String, moderation: String)] = [
    ("pending", "processing", "pending"), ("allowed", "completed", "allowed"), ("limited", "completed", "limited"),
    ("age-restricted", "completed", "age-restricted"), ("blocked", "completed", "blocked"), ("purged", "completed", "purged"),
    ("failed", "failed", "pending"),
  ]

  static func statuses(_ outcome: String) throws -> (processing: String, moderation: String) {
    guard let found = outcomes.first(where: { $0.outcome == outcome }) else {
      throw CalmLensError(
        code: CalmLensError.invalidArgument,
        message: "MockServerClient outcomes are \(outcomes.map(\.outcome).joined(separator: ", ")) (got \(JSONValue.quoted(outcome)))")
    }
    return (found.processing, found.moderation)
  }
}
