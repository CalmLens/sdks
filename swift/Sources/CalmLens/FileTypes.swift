import Foundation

/// File types as the API matches them (packages/shared/src/FileTypes.ts): an asset type (`image`), a
/// MIME type (`image/png`, `image/*`) or a file extension (`.pdf`).
package enum FileTypes {
  private static let media = ["image", "video", "audio"]
  private static let plaintext = "plaintext-document"
  private static let document = "multimedia-document"
  private static let maxAcceptTypes = 20
  /// The longest `accept` list, in UTF-16 units.
  package static let maxAcceptLength = 500

  /// Whether `value`, lower-cased, names a file type.
  package static func isFileType(_ value: String) -> Bool {
    if isAssetType(value) || extensions[value] != nil { return true }
    let mimeType = #"\A[a-z0-9][a-z0-9!#$&^_.+-]*/(\*|[a-z0-9][a-z0-9!#$&^_.+-]*)\z"#
    return value.range(of: mimeType, options: .regularExpression) != nil
  }

  /// Whether a file of this MIME type is of the file type.
  package static func matches(_ type: String, _ mimeType: String) -> Bool {
    let type = normalize(type)
    let mime = canonical(mimeType)
    if isAssetType(type) { return assetType(mime) == type }
    if type.hasSuffix("/*") { return mime.hasPrefix(type.dropLast()) }
    return identity(type) == mime
  }

  /// The setting that applies to a file of this MIME type, among settings by file type: that of the
  /// closest type with one (an extension or MIME type, then `image/*`, then `image`), and the
  /// largest where two are as close.
  package static func largest(_ values: [String: Int?], _ mimeType: String) -> Int? {
    let applying = values.compactMap { type, value in
      value.flatMap { matches(type, mimeType) ? (specificity(normalize(type)), $0) : nil }
    }
    return applying.max { $0 < $1 }?.1
  }

  /// The types of an `accept` list such as `image,video/mp4,.pdf`, lower-cased and without repeats,
  /// or nil unless it is 1 to 20 file types in at most 500 characters.
  package static func parseAccept(_ accept: String) -> [String]? {
    guard accept.utf16.count <= maxAcceptLength else { return nil }
    var types: [String] = []
    for part in accept.split(separator: ",") {
      let type = normalize(String(part))
      if !type.isEmpty && !types.contains(type) { types.append(type) }
    }
    return (1...maxAcceptTypes).contains(types.count) && types.allSatisfy(isFileType) ? types : nil
  }

  /// What a file type covers, equal for two names of one: `.jpg`, `.jpeg` and `image/jpeg`.
  package static func identity(_ type: String) -> String {
    media.contains(type) ? "\(type)/*" : extensions[type] ?? canonical(type)
  }

  private static func isAssetType(_ type: String) -> Bool { media.contains(type) || type == plaintext || type == document }

  private static func normalize(_ value: String) -> String { value.trimmingCharacters(in: .whitespacesAndNewlines).lowercased() }

  /// A MIME type lower-cased, without parameters, by its usual name.
  private static func canonical(_ mimeType: String) -> String {
    let type = normalize(String(mimeType.prefix { $0 != ";" }))
    return aliases[type] ?? type
  }

  /// The asset type of a canonical MIME type, or nil for a website or a file CalmLens can't process.
  private static func assetType(_ mime: String) -> String? {
    if mime.hasPrefix("text/html") { return nil }
    if let type = media.first(where: { mime.hasPrefix("\($0)/") }) { return type }
    if documents.contains(mime) { return document }
    let text = mime.hasPrefix("text/") || mime.hasSuffix("+json") || mime.hasSuffix("+xml") || plaintextApplications.contains(mime)
    return text ? plaintext : nil
  }

  /// How closely a file type names a file: an extension or MIME type, then `image/*`, then `image`.
  private static func specificity(_ type: String) -> Int { isAssetType(type) ? 0 : type.hasSuffix("/*") ? 1 : 2 }

  // The tables below are the generated ones of CalmLensTesting (UploadMimeTypes in MockTables.swift),
  // which apps don't include; MockUploadTypesTests checks that they are the same.

  /// `application/` types that are plain text.
  package static let plaintextApplications: [String] = [
    "application/javascript",
    "application/json",
    "application/x-javascript",
    "application/x-yaml",
    "application/xml",
    "application/yaml",
  ]
  package static let documents: [String] = [
    "application/pdf",
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    "application/vnd.ms-word.document.macroenabled.12",
    "application/msword",
    "application/rtf",
    "application/vnd.oasis.opendocument.text",
    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    "application/vnd.ms-excel.sheet.macroenabled.12",
    "application/vnd.ms-excel",
    "application/vnd.oasis.opendocument.spreadsheet",
    "application/vnd.openxmlformats-officedocument.presentationml.presentation",
    "application/vnd.ms-powerpoint.presentation.macroenabled.12",
    "application/vnd.ms-powerpoint",
    "application/vnd.oasis.opendocument.presentation",
  ]
  package static let extensions: [String: String] = [
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".png": "image/png",
    ".gif": "image/gif",
    ".webp": "image/webp",
    ".avif": "image/avif",
    ".heic": "image/heic",
    ".heif": "image/heif",
    ".svg": "image/svg+xml",
    ".bmp": "image/bmp",
    ".tif": "image/tiff",
    ".tiff": "image/tiff",
    ".mp4": "video/mp4",
    ".mov": "video/quicktime",
    ".webm": "video/webm",
    ".mkv": "video/x-matroska",
    ".avi": "video/x-msvideo",
    ".ogv": "video/ogg",
    ".mp3": "audio/mpeg",
    ".m4a": "audio/mp4",
    ".wav": "audio/wav",
    ".ogg": "audio/ogg",
    ".flac": "audio/flac",
    ".aac": "audio/aac",
    ".txt": "text/plain",
    ".md": "text/markdown",
    ".csv": "text/csv",
    ".json": "application/json",
    ".xml": "application/xml",
    ".yaml": "application/yaml",
    ".yml": "application/yaml",
    ".html": "text/html",
    ".pdf": "application/pdf",
    ".rtf": "application/rtf",
    ".doc": "application/msword",
    ".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    ".docm": "application/vnd.ms-word.document.macroenabled.12",
    ".odt": "application/vnd.oasis.opendocument.text",
    ".xls": "application/vnd.ms-excel",
    ".xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    ".xlsm": "application/vnd.ms-excel.sheet.macroenabled.12",
    ".ods": "application/vnd.oasis.opendocument.spreadsheet",
    ".ppt": "application/vnd.ms-powerpoint",
    ".pptx": "application/vnd.openxmlformats-officedocument.presentationml.presentation",
    ".pptm": "application/vnd.ms-powerpoint.presentation.macroenabled.12",
    ".odp": "application/vnd.oasis.opendocument.presentation",
  ]
  package static let aliases: [String: String] = [
    "image/jpg": "image/jpeg",
    "image/pjpeg": "image/jpeg",
    "image/x-ms-bmp": "image/bmp",
    "video/avi": "video/x-msvideo",
    "video/msvideo": "video/x-msvideo",
    "audio/mp3": "audio/mpeg",
    "audio/m4a": "audio/mp4",
    "audio/x-m4a": "audio/mp4",
    "audio/x-wav": "audio/wav",
    "audio/wave": "audio/wav",
    "audio/vnd.wave": "audio/wav",
    "audio/x-flac": "audio/flac",
    "audio/x-aac": "audio/aac",
    "text/xml": "application/xml",
    "text/yaml": "application/yaml",
    "text/x-yaml": "application/yaml",
    "application/x-yaml": "application/yaml",
  ]
}
