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
