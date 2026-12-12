import CalmLensServer
import Foundation

/// The API's upload size limits, by type, for the mock to refuse uploads over them as the API does
/// (`upload/too-large`, its limit in `details.limitBytes`).
enum MockUploadLimits {
  static let mib = 1024 * 1024
  /// Images: 10 MiB in one request, 20 MiB in parts.
  static let maxDirectImage = 10 * mib
  static let maxMultipartImage = 20 * mib
  /// Audio and video: 50 MiB in one request, 2 GiB in parts.
  static let maxMedia = 50 * mib
  static let maxLongMedia = 2 * 1024 * mib
  /// However they are sent: PDFs up to 2,000 MiB, other documents up to 50 MiB, other files up to 5,000 MiB.
  static let maxPdf = 2000 * mib
  static let maxOtherDocument = 50 * mib
  static let maxFile = 5000 * mib

  /// The most bytes an upload of MIME type `mime` may hold, in one request or `inParts`.
  static func limit(_ mime: String?, inParts: Bool) -> Int {
    let mime = (mime ?? "").split(separator: ";", omittingEmptySubsequences: false).first.map(String.init)?
      .trimmingCharacters(in: .whitespacesAndNewlines).lowercased() ?? ""
    if mime == "application/pdf" { return maxPdf }
    if UploadMimeTypes.documents.contains(mime) { return maxOtherDocument }
    if mime.hasPrefix("image/") { return inParts ? maxMultipartImage : maxDirectImage }
    if mime.hasPrefix("audio/") || mime.hasPrefix("video/") { return inParts ? maxLongMedia : maxMedia }
    return maxFile
  }

  /// `upload/too-large` when `size` bytes are over the limit, as the API answers it.
  static func check(_ mime: String?, _ size: Int?, inParts: Bool) throws {
    let allowed = limit(mime, inParts: inParts)
    guard let size, size > allowed else { return }
    throw Failure(
      ErrorCodes.uploadTooLarge, "The upload can be at most \(allowed) bytes", details: ["limitBytes": J(allowed), "source": "plan"])
  }
}
