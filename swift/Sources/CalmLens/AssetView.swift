import Foundation

/// What an asset view shows for an asset URL and its CDN display info: an image at responsive
/// widths, a website's screenshot and link, video with its stream, poster and captions, audio with
/// its waveform, a document's first page, text, a spreadsheet, a file icon, the age notice or the
/// unavailable notice. The iOS, Android and JavaScript asset views choose the same resources: the SDK
/// contract's `asset-views.json` checks each against JavaScript's.
public struct AssetView: Sendable, Equatable {
  /// An image at one width.
  public struct Source: Sendable, Equatable {
    public let src: String
    public let width: Int
  }

  /// A video's captions (WebVTT).
  public struct Captions: Sendable, Equatable {
    public let src: String
    public let language: String?
  }

  /// How a view shows an asset.
  public struct Options: Sendable, Equatable {
    /// `full` (the default) or `preview` (its still).
    public var display: String
    /// The viewer's claims; nil uses any the asset URL carries.
    public var viewerClaims: ViewerClaims?
    /// A lens for images, which then have one size.
    public var lens: String?
    /// A transform for images; each width is added to it.
    public var transform: CdnTransform?
    /// The widths to offer, or nil for the defaults below the image's own width.
    public var widths: [Int]?
    /// Whether video and audio play their adaptive stream once it is ready.
    public var stream: Bool

    public init(display: String = "full", viewerClaims: ViewerClaims? = nil, lens: String? = nil, transform: CdnTransform? = nil,
      widths: [Int]? = nil, stream: Bool = true)
    {
      self.display = display
      self.viewerClaims = viewerClaims
      self.lens = lens
      self.transform = transform
      self.widths = widths
      self.stream = stream
    }
  }

  /// `pending`, `unavailable`, `age-restricted`, `image`, `website`, `video`, `audio`, `document`,
  /// `text`, `spreadsheet` or `file`.
  public var kind: String
  public var src: String?
  public var sources: [Source]?
  public var width: Int?
  public var height: Int?
  public var placeholderURL: String?
  public var link: String?
  public var stream: String?
  public var poster: String?
  public var captions: Captions?
  public var waveformURL: String?
  public var peaks: [Double]?
  public var still: String?
  public var icon: String?

  /// A view of this kind with nothing else set, such as `unavailable`.
  public init(kind: String) { self.kind = kind }

  /// Built-in lens widths offered for responsive images without signing URLs.
  public static let defaultImageWidths = [640, 768, 1024, 1280, 1536]

  private static let builtInWidthLenses = [
    128: "thumbnail", 640: "sm", 768: "md", 1024: "lg", 1280: "xl", 1536: "2xl",
  ]

  /// Returns the built-in width lens (`sm`..`2xl`) for `width`, if any.
  public static func builtInWidthLens(for width: Int) -> String? { builtInWidthLenses[width] }

  private static let fileIcons = [
    "image": "images", "video": "video", "audio": "audio", "plaintext-document": "documents",
    "multimedia-document": "documents", "website": "documents",
  ]

  private static let spreadsheetFormats: Set<String> = [
    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "application/vnd.ms-excel.sheet.macroenabled.12",
    "application/vnd.ms-excel", "application/vnd.oasis.opendocument.spreadsheet",
  ]

  /// What to show for an asset URL, its info (`{src}/info`, nil while it loads) and whether the CDN
  /// refused the asset.
  public static func resolve(src: String?, info: JSONValue?, unavailable: Bool, options: Options = Options()) throws -> AssetView {
    if unavailable { return AssetView(kind: "unavailable") }
    guard let src, !src.isEmpty, let info = info?.object else { return AssetView(kind: "pending") }
    let base = assetURL(of: src)
    let claims = options.viewerClaims ?? claimsOf(src)
    let content = info.object("content") ?? [:]
    let rendered = content.object("rendered")
    let preview = content.object("preview")
    let url = { (resource: String, claims: ViewerClaims?) in try CdnUrls.appendAssetLocation(base, resource: resource, viewerClaims: claims) }
    var view = AssetView(kind: "pending")
    let placeholder = preview != nil || rendered?.string("kind") == "image" ? try url("placeholder", claims?.regionOnly) : nil
    switch info.string("availability") {
    case "unavailable": return AssetView(kind: "unavailable")
    case "age-restricted":
      view.kind = "age-restricted"
      view.placeholderURL = placeholder
      return view
    default: break
    }
    let type = info.string("type") ?? ""
    var icon = AssetView(kind: "file")
    icon.icon = fileIcons[type] ?? "unknown"
    let still = { (kind: String, resource: String, size: [String: JSONValue]?, link: String?) throws -> AssetView in
      try Self.still(kind: kind, base: base, resource: resource, size: size, options: options, claims: claims, placeholder: placeholder, link: link)
    }
    if options.display == "preview" {
      if preview != nil { return try still("image", "preview", preview, nil) }
      if rendered?.string("kind") == "image" { return try still("image", "rendered", rendered, nil) }
      return icon
    }
    let renderedKind = rendered?.string("kind")
    if type == "website" { return rendered != nil ? try still("website", "rendered", rendered, pageLink(info.string("externalUrl"))) : icon }
    if renderedKind == "video" || renderedKind == "audio" {
      let streams = options.stream && content.object("hls")?.string("status") == "ready"
      view.src = try url("rendered", claims)
      view.stream = streams ? try url("hls", claims) : nil
      if renderedKind == "audio" {
        view.kind = "audio"
        view.waveformURL = preview != nil ? try url("preview", claims) : nil
        let peaks = rendered?.array("peaks").compactMap(\.double) ?? []
        view.peaks = peaks.isEmpty ? nil : peaks
        return view
      }
      view.kind = "video"
      view.poster = preview != nil ? try url("preview", claims) : nil
      if let captions = content.object("captions") { view.captions = Captions(src: try url("captions", claims), language: captions.string("language")) }
      view.width = rendered?.number("width").map { Int($0) }
      view.height = rendered?.number("height").map { Int($0) }
      view.placeholderURL = preview != nil ? nil : placeholder
      return view
    }
    if renderedKind == "pdf" {
      view.kind = "document"
      view.src = try url("rendered", claims)
      view.still = preview != nil ? try url("preview", claims) : nil
      return view
    }
    if renderedKind == "image" { return try still("image", "rendered", rendered, nil) }
    if type == "multimedia-document", let format = content.string("format"),
      spreadsheetFormats.contains(format.split(separator: ";").first.map { $0.trimmingCharacters(in: .whitespaces).lowercased() } ?? "")
    {
      return AssetView(kind: "spreadsheet")
    }
    if type == "plaintext-document" { return AssetView(kind: "text") }
    return preview != nil ? try still("image", "preview", preview, nil) : icon
  }

  private static func still(kind: String, base: String, resource: String, size: [String: JSONValue]?, options: Options, claims: ViewerClaims?,
    placeholder: String?, link: String?) throws -> AssetView
  {
    let maxWidth = size?.number("width").map { Int($0) }
    let build = { (lens: String?, transform: CdnTransform?) in
      try CdnUrls.appendAssetLocation(base, resource: resource, lens: lens, transform: transform, viewerClaims: claims)
    }
    var sources: [Source] = []
    if let widths = options.widths {
      for width in Set(widths).sorted() where width > 0 {
        let builtIn = options.lens == nil ? builtInWidthLenses[width] : nil
        sources.append(Source(
          src: try build(builtIn ?? options.lens, builtIn != nil ? options.transform : withWidth(options.transform, width)),
          width: width))
      }
    } else if resource == "rendered" && options.lens == nil && !hasExplicitSize(options.transform) {
      for width in defaultImageWidths where maxWidth == nil || maxWidth == 0 || width < maxWidth! {
        let builtIn = builtInWidthLenses[width]
        sources.append(Source(
          src: try build(builtIn, builtIn != nil ? options.transform : withWidth(options.transform, width)),
          width: width))
      }
      if let maxWidth, maxWidth > 0, !sources.isEmpty, maxWidth <= defaultImageWidths.last! {
        sources.append(Source(src: try build(nil, options.transform), width: maxWidth))
      }
    }
    let plain = try build(options.lens, options.transform)
    var view = AssetView(kind: kind)
    view.src = options.widths != nil ? (sources.last?.src ?? plain) : plain
    view.sources = sources.isEmpty ? nil : sources
    view.width = maxWidth
    view.height = size?.number("height").map { Int($0) }
    view.placeholderURL = placeholder
    view.link = link
    return view
  }

  private static func hasExplicitSize(_ transform: CdnTransform?) -> Bool {
    switch transform {
    case .selector(let text)?: text.range(of: "(?i)(?:^|,)\\s*(?:width|height)=", options: .regularExpression) != nil
    case .options(let options)?: options["width"] != nil || options["height"] != nil
    case nil: false
    }
  }

  /// A width added to a transform: a structured transform's own width is replaced.
  private static func withWidth(_ transform: CdnTransform?, _ width: Int) -> CdnTransform {
    switch transform {
    case .selector(let text)?:
      return .selector(text.isEmpty ? "width=\(width)" : text + ",width=\(width)")
    case .options(var options)?:
      options["width"] = .number(Double(width))
      return .options(options)
    case nil:
      return .options(["width": .number(Double(width))])
    }
  }

  /// The asset URL beneath which its resources are: any resource, selector and query removed.
  static func assetURL(of url: String) -> String {
    var path = String(url.split(separator: "?", maxSplits: 1, omittingEmptySubsequences: false).first ?? "")
    while path.hasSuffix("/") { path.removeLast() }
    let parts = path.split(separator: "/", omittingEmptySubsequences: false)
    guard let assets = parts.lastIndex(of: "assets"), assets >= 3, parts.count > assets + 3 else { return path }
    return parts[0..<(assets + 3)].joined(separator: "/")
  }

  /// The viewer claims an asset URL carries in its query, or nil. Invalid claims are left out.
  static func claimsOf(_ src: String) -> ViewerClaims? {
    guard let query = URLComponents(string: src)?.queryItems, let raw = query.first(where: { $0.name == "viewerClaims" })?.value,
      let claims = JSONValue.parse(Data(raw.utf8))?.object
    else { return nil }
    let parsed = ViewerClaims(region: claims.string("region"), ageConfirmed: claims["ageConfirmed"]?.bool ?? false)
    return parsed.json == nil ? nil : parsed
  }

  private static func pageLink(_ address: String?) -> String? {
    guard let address, let url = URL(string: address), let scheme = url.scheme?.lowercased(), scheme == "https" || scheme == "http", url.host != nil
    else { return nil }
    return address
  }

  /// Reads an asset's display info: `{src}/info`, with the viewer's claims (else the URL's).
  public static func fetchInfo(src: String, viewerClaims: ViewerClaims? = nil, transport: (any CalmLensTransport)? = nil) async throws -> JSONValue {
    let claims = viewerClaims ?? claimsOf(src)
    let connection = try Connection(baseURL: assetURL(of: src), transport: transport, timeout: 30, maxRetries: 2, retryBaseDelay: 0.5)
    let info = try await connection.json("GET", "/info" + CdnUrls.viewerClaimsQuery(claims), retryable: true)
    if info["availability"] == nil { throw CalmLensError.invalidResponse("The CDN's asset info has no availability") }
    return .object(info)
  }

  /// Reads a plain text asset's original file with the same viewer claims as its display info.
  public static func fetchText(src: String, viewerClaims: ViewerClaims? = nil, transport: (any CalmLensTransport)? = nil) async throws -> String {
    let connection = try Connection(baseURL: assetURL(of: src), transport: transport, timeout: 30, maxRetries: 0, retryBaseDelay: 0)
    let address = try CdnUrls.appendAssetLocation(connection.baseURL, resource: "original", viewerClaims: viewerClaims ?? claimsOf(src))
    guard let url = URL(string: address) else { throw CalmLensError.argument("Invalid text URL") }
    let response = try await connection.transport.send(HTTPRequest(method: "GET", url: url,
      headers: ["User-Agent": Connection.userAgent], body: nil, timeout: 30))
    guard response.status == 200, response.body.count <= Connection.maxResponseBytes else {
      throw CalmLensError.invalidResponse("Could not load text", status: response.status)
    }
    return String(decoding: response.body, as: UTF8.self)
  }

  /// The view as the SDK contract writes it, for tests.
  public var json: JSONValue {
    var o: [String: JSONValue] = ["kind": .string(kind)]
    func put(_ key: String, _ value: String?) { if let value { o[key] = .string(value) } }
    func put(_ key: String, _ value: Int?) { if let value { o[key] = .number(Double(value)) } }
    put("src", src)
    if let sources { o["sources"] = .array(sources.map { ["src": .string($0.src), "width": .number(Double($0.width))] }) }
    put("width", width)
    put("height", height)
    put("placeholderUrl", placeholderURL)
    put("link", link)
    put("stream", stream)
    put("poster", poster)
    if let captions {
      var c: [String: JSONValue] = ["src": .string(captions.src)]
      if let language = captions.language { c["language"] = .string(language) }
      o["captions"] = .object(c)
    }
    put("waveformUrl", waveformURL)
    if let peaks { o["peaks"] = .array(peaks.map { .number($0) }) }
    put("still", still)
    put("icon", icon)
    return .object(o)
  }
}
