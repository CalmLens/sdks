#if canImport(SwiftUI)
#if canImport(CalmLens)
  import CalmLens
#endif
import SwiftUI
import UniformTypeIdentifiers

#if canImport(UIKit)
  import UIKit
#endif

// What the React Native and Flutter packages, which build these sources themselves, both need to show
// the views: their options read from JSON, and what the views tell the app as JSON to send back.

enum AppBridge {
  static func json(_ text: String?) -> JSONValue { text.map(JSONValue.string) ?? .null }
  static func json(_ number: Int?) -> JSONValue { number.map { .number(Double($0)) } ?? .null }

  static func json(comment: Comment) -> JSONValue {
    .object(["id": .string(comment.id), "status": .string(comment.status), "parentId": json(comment.parentId)])
  }

  static func json(review: Comment) -> JSONValue {
    .object([
      "id": .string(review.id), "status": .string(review.status), "parentId": json(review.parentId), "rating": json(review.rating),
      "title": json(review.title), "verified": .bool(review.verified),
    ])
  }

  static func json(_ submission: ComposerSubmission) -> JSONValue {
    .object([
      "text": .string(submission.text), "assetIds": .array(submission.assetIds.map(JSONValue.string)),
      "files": .array(submission.files.map { .object(["name": .string($0.name), "contentType": .string($0.contentType)]) }),
    ])
  }

  static func json(_ upload: UploadResult) -> JSONValue {
    .object([
      "assetId": .string(upload.assetId), "decision": json(upload.decision), "name": .string(upload.file.name),
      "contentType": .string(upload.file.contentType), "unmetFaceRequirement": json(upload.unmetFaceRequirement),
    ])
  }

  static func json(_ failure: UploadFailure) -> JSONValue {
    .object([
      "errorCode": json(failure.errorCode), "assetId": json(failure.assetId), "name": .string(failure.file.name),
      "contentType": .string(failure.file.contentType),
    ])
  }

  static func json(_ asset: PickedAsset) -> JSONValue {
    .object([
      "id": .string(asset.id), "name": .string(asset.name), "mimeType": .string(asset.mimeType), "kind": .string(asset.kind),
      "size": .number(Double(asset.size)), "width": json(asset.width), "height": json(asset.height), "folderId": json(asset.folderId),
      "createdAt": .number(Double(asset.createdAt)), "url": .string(asset.url), "previewUrl": json(asset.previewURL),
      "altText": json(asset.altText),
    ])
  }

  static func json(_ crop: CalmLensImageCrop) -> JSONValue {
    .object([
      "x": .number(crop.x), "y": .number(crop.y), "width": .number(crop.width), "height": .number(crop.height),
      "rotate": .number(Double(crop.rotate)), "flip": json(crop.flip?.rawValue), "shape": .string(crop.shape.rawValue),
    ])
  }

  /// The part of a recording that plays, or nil without both ends in order.
  static func timelineRange(_ start: Double?, _ end: Double?) -> ClosedRange<TimeInterval>? {
    guard let start, let end, start <= end else { return nil }
    return start...end
  }

  static func json(_ range: ClosedRange<TimeInterval>, moved: CalmLensRangeEdge) -> JSONValue {
    .object(["start": .number(range.lowerBound), "end": .number(range.upperBound), "moved": .string(moved.rawValue)])
  }

  /// A source for the app's own player.
  static func json(_ source: CalmLensMediaSource) -> JSONValue {
    .object([
      "kind": .string(source.kind), "src": .string(source.url.absoluteString), "streaming": .bool(source.streaming),
      "alt": .string(source.alt), "poster": json(source.poster?.absoluteString),
      "peaks": source.peaks.map { .array($0.map { .number(Double($0)) }) } ?? .null,
      "captions": source.captions.map { .object(["src": .string($0.src), "language": json($0.language)]) } ?? .null,
      "resumeFrom": source.resumeFrom.map { .object(["position": .number($0.position), "playing": .bool($0.playing)]) } ?? .null,
    ])
  }

  /// Maps MIME accept strings including wildcards (`*/*`, `image/*`, `video/*`, `audio/*`, `text/*`) to UTTypes.
  static func utTypes(for accept: [String]) -> [UTType] {
    var result: [UTType] = []
    for raw in accept {
      let trimmed = raw.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
      guard !trimmed.isEmpty else { continue }
      let type: UTType? = switch trimmed {
      case "*/*", "*": .item
      case "image/*": .image
      case "video/*": .movie
      case "audio/*": .audio
      case "text/*": .text
      default: UTType(mimeType: trimmed)
      }
      if let type, !result.contains(type) { result.append(type) }
    }
    return result.isEmpty ? [.item] : result
  }
}

#if canImport(UIKit)
  extension AppBridge {
    /// The app's icons, by the names of SF Symbols or its own images.
    @MainActor static func icons(_ names: JSONValue) -> CalmLensIcons {
      var icons = CalmLensIcons()
      let entries: [(String, WritableKeyPath<CalmLensIcons, Image>)] = [
        ("play", \.play), ("pause", \.pause), ("star", \.star), ("starFilled", \.starFilled), ("react", \.react), ("report", \.report),
        ("more", \.more), ("attach", \.attach), ("send", \.send), ("add", \.add), ("remove", \.remove), ("check", \.check),
        ("success", \.success), ("warning", \.warning), ("error", \.error), ("camera", \.camera), ("folder", \.folder), ("image", \.image),
        ("video", \.video), ("audio", \.audio), ("document", \.document), ("file", \.file), ("previousPage", \.previousPage),
        ("nextPage", \.nextPage), ("captions", \.captions), ("captionsOff", \.captionsOff), ("rotate", \.rotate),
        ("mirror", \.mirror), ("zoomIn", \.zoomIn), ("zoomOut", \.zoomOut), ("grip", \.grip),
      ]
      for (key, entry) in entries {
        guard let name = names[key]?.string else { continue }
        if UIImage(systemName: name) != nil { icons[keyPath: entry] = Image(systemName: name) }
        else if UIImage(named: name) != nil { icons[keyPath: entry] = Image(name) }
      }
      return icons
    }
  }
#endif

extension CalmLensImageCrop {
  init?(json crop: JSONValue) {
    guard let x = crop["x"]?.double, let y = crop["y"]?.double, let width = crop["width"]?.double, let height = crop["height"]?.double
    else { return nil }
    self.init(
      x: x, y: y, width: width, height: height, rotate: crop["rotate"]?.int ?? 0,
      flip: crop["flip"]?.string.flatMap(Flip.init(rawValue:)), shape: crop["shape"]?.string.flatMap(Shape.init(rawValue:)) ?? .rectangle)
  }
}

extension JSONValue {
  /// The value as Foundation's own types.
  var plain: Any {
    switch self {
    case .null: NSNull()
    case .bool(let value): value
    case .number(let value): value
    case .string(let value): value
    case .array(let values): values.map(\.plain)
    case .object(let values): values.mapValues(\.plain)
    }
  }
}

extension CalmLensStyle {
  /// A theme: colours as `#rgb`, `#rrggbb`, `#rrggbbaa`, `rgb()` or `rgba()`, and the radius.
  init(json theme: JSONValue?) {
    func color(_ key: String) -> Color? { theme?[key]?.string.flatMap(parseColor) }
    self.init(
      accent: color("accent"), accentText: color("accentText"), text: color("text"), muted: color("muted"), border: color("border"),
      surface: color("surface"), background: color("background"), success: color("success"), warning: color("warning"),
      danger: color("danger"), radius: theme?["radius"]?.double.map { CGFloat($0) })
  }
}

extension ChatComposerOptions {
  init(json options: JSONValue, messages: [String: String], getToken: (@Sendable () async throws -> String)?) {
    self.init(messages: CalmLensMessages.composer.with(messages))
    defaultValue = options["defaultValue"]?.string ?? defaultValue
    placeholder = options["placeholder"]?.string
    maxLength = options["maxLength"]?.int
    attachments = options["attachments"]?.bool ?? attachments
    accept = options["accept"]?.array.map { $0.compactMap(\.string).joined(separator: ",") } ?? accept
    multiple = options["multiple"]?.bool ?? multiple
    maxFiles = options["maxFiles"]?.int ?? maxFiles
    uploaderId = options["uploaderId"]?.string
    projectId = options["projectId"]?.string
    token = getToken == nil ? options["token"]?.string : nil
    self.getToken = getToken
  }
}

#if canImport(UIKit)
  extension UIView {
    /// The field being typed in, in this view.
    var focusedField: UIView? { isFirstResponder ? self : subviews.lazy.compactMap(\.focusedField).first }
  }
#endif

private func parseColor(_ value: String) -> Color? {
  let text = value.trimmingCharacters(in: .whitespaces).lowercased()
  if text == "transparent" { return .clear }
  if text.hasPrefix("#") {
    var hex = String(text.dropFirst())
    if hex.count == 3 || hex.count == 4 { hex = hex.map { "\($0)\($0)" }.joined() }
    guard hex.count == 6 || hex.count == 8, let number = UInt64(hex, radix: 16) else { return nil }
    let alpha = hex.count == 8 ? Double(number & 0xFF) / 255 : 1
    let rgb = hex.count == 8 ? number >> 8 : number
    return Color(.sRGB, red: Double((rgb >> 16) & 0xFF) / 255, green: Double((rgb >> 8) & 0xFF) / 255, blue: Double(rgb & 0xFF) / 255, opacity: alpha)
  }
  guard text.hasPrefix("rgb"), let open = text.firstIndex(of: "("), let close = text.lastIndex(of: ")") else { return nil }
  let parts = text[text.index(after: open)..<close].split(whereSeparator: { $0 == "," || $0 == " " || $0 == "/" }).compactMap { Double($0) }
  guard parts.count >= 3 else { return nil }
  return Color(.sRGB, red: parts[0] / 255, green: parts[1] / 255, blue: parts[2] / 255, opacity: parts.count > 3 ? parts[3] : 1)
}
#endif
