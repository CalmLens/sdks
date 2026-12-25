import CalmLensServer
import Testing

@testable import CalmLensTesting

/// upload-mime-types.json (packages/sdk-contract/uploadMimeTypes.ts): the mock accepts each upload
/// type the API accepts and refuses each one it refuses.
@Suite struct MockUploadTypesTests {
  static let types = fixture("upload-mime-types")

  @Test(arguments: types["accepted"]!.array!.map { $0.string! }) func accepted(_ type: String) {
    #expect(UploadMimeTypes.accepted(type))
  }

  @Test(arguments: types["refused"]!.array!.map { $0.string! }) func refused(_ type: String) {
    #expect(!UploadMimeTypes.accepted(type))
  }
}

/// upload-mime-types.json's `fileTypes`: the SDK matches file types as the API does.
@Suite struct FileTypesTests {
  static let cases = fixture("upload-mime-types")["fileTypes"]!
  static let limits = cases["limitByContentType"]!.object!

  static func strings(_ value: JSONValue?) -> [String] { value!.array!.map { $0.string! } }

  @Test func theAppsTablesAreTheGeneratedOnes() {
    #expect(FileTypes.extensions == UploadMimeTypes.extensions)
    #expect(FileTypes.aliases == UploadMimeTypes.aliases)
    #expect(FileTypes.documents == UploadMimeTypes.documents)
    #expect(Set(FileTypes.plaintextApplications) == Set(UploadMimeTypes.types).subtracting(UploadMimeTypes.documents))
  }

  @Test(arguments: Array(cases["matches"]!.array!.indices)) func matching(_ index: Int) {
    let entry = Self.cases["matches"]![index]!
    let type = entry["type"]!.string!
    #expect(FileTypes.isFileType(type))
    let matched = Self.strings(Self.cases["contentTypes"]).filter { FileTypes.matches(type, $0) }
    #expect(matched == Self.strings(entry["contentTypes"]), "\(type)")
  }

  @Test(arguments: strings(cases["invalid"])) func invalid(_ type: String) { #expect(!FileTypes.isFileType(type)) }

  @Test(arguments: limits.keys.sorted()) func limit(_ contentType: String) {
    var values = Self.cases["limits"]!.object!.mapValues { $0.int }
    values["video/mp4"] = .some(nil)
    #expect(FileTypes.largest(values, contentType) == Self.limits[contentType]!.int)
  }
}
