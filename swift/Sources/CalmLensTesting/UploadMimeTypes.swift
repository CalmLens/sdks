import Foundation

extension UploadMimeTypes {
  /// Whether the API accepts an upload of this MIME type: after lower-casing and dropping
  /// parameters, one not in `rejected` that starts with a `prefixes` entry, ends with a `suffixes`
  /// entry or is in `types`.
  static func accepted(_ type: String) -> Bool {
    let mime = String(type.split(separator: ";", maxSplits: 1, omittingEmptySubsequences: false).first ?? "")
      .trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
    if rejected.contains(mime) { return false }
    return prefixes.contains { mime.hasPrefix($0) } || suffixes.contains { mime.hasSuffix($0) } || types.contains(mime)
  }
}
