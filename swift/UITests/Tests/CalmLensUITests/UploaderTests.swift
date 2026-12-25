#if canImport(SwiftUI)
// SwiftUI views, for Apple platforms only: the package builds on Linux for its server products.
import CalmLens
import Foundation
import Testing
import UniformTypeIdentifiers
import ViewInspector

@testable import CalmLensUI

/// The uploader tells the app about each file it couldn't upload.
@MainActor @Suite struct UploaderTests {
  struct DummyFilePicker: CalmLensFilePicker {
    func pick(from source: CalmLensFileSource, multiple: Bool, accept: [UTType]) async -> [PickedFile] { [] }
  }

  struct Refusing: CalmLensTransport {
    func send(_ request: HTTPRequest) async throws -> HTTPResponse {
      HTTPResponse(status: 413, headers: ["Content-Type": "application/json"],
        body: Data(#"{"code":"upload/too-large","message":"Too large","details":{"limitBytes":2}}"#.utf8))
    }
  }

  @Test func aFileTheAPIRefusesCallsOnFailedWithItsCode() async throws {
    let client = try CalmLensAppClient(uploaderId: "upl_1", transport: Refusing(), maxRetries: 0)
    var failures: [UploadFailure] = []
    var outcomes: [UploadResult] = []
    let model = UploaderModel(client: client, onUploaded: { outcomes.append($0) }, onRejected: { outcomes.append($0) },
      onFailed: { failures.append($0) })
    model.add([PickedFile(name: "photo.jpg", contentType: "image/jpeg", data: Data([1, 2, 3, 4]))])
    for _ in 0..<200 where failures.isEmpty { try await Task.sleep(nanoseconds: 10_000_000) }
    #expect(failures.map(\.errorCode) == ["upload/too-large"])
    #expect(failures.first?.file.name == "photo.jpg")
    #expect(failures.first?.assetId == nil)
    #expect(outcomes.isEmpty)
    #expect(model.items.first?.stage == .failed)
  }

  @Test func acceptTakesAssetTypesMimeTypesAndExtensions() {
    func sources(_ accept: String) -> [CalmLensFileSource] { AcceptedTypes(accept).available([.photos, .files]) }
    for accept in ["image", "image/*", ".jpg", "video,.pdf", ".mp4"] { #expect(sources(accept) == [.photos, .files], "\(accept)") }
    for accept in [".pdf", "audio", "multimedia-document,text/*"] { #expect(sources(accept) == [.files], "\(accept)") }
    let video = AcceptedTypes(".MOV, .pdf")
    #expect(video.videos && !video.images)
  }

  @Test func theFileImporterGetsSystemTypesForEveryFileType() throws {
    func types(_ accept: String?) -> [UTType] { AcceptedTypes(accept).contentTypes }
    #expect(types("image,image/*") == [.image])
    #expect(types("video, audio") == [.movie, .audio])
    #expect(types(".pdf,application/pdf") == [.pdf])
    #expect(types("image/jpg,.jpeg") == [.jpeg])
    let documents = types("multimedia-document")
    let docx = try #require(UTType(filenameExtension: "docx"))
    #expect(documents.contains(.pdf) && documents.contains(docx))
    #expect(!documents.contains { $0.conforms(to: .image) || $0 == .item })
    let text = types("plaintext-document")
    for type in [UTType.plainText, .commaSeparatedText, .json, .xml] {
      #expect(text.contains { type.conforms(to: $0) }, "\(type)")
    }
    for accept in [nil, "", "*/*"] { #expect(types(accept) == [.item]) }
  }

  @Test func mediaPickerFiltersSourcesEvenWithCustomFilePickerAndHidesCameraOnSimulatorOrMac() throws {
    let available = AcceptedTypes("image/*,video/*").available(CalmLensFileSource.allCases)
    #if !os(iOS) || targetEnvironment(simulator)
      #expect(!available.contains(.camera))
    #endif
    #expect(available.contains(.photos))
    #expect(available.contains(.files))

    let pdfPicker = CalmLensMediaPicker(
      projectId: "proj_1",
      token: "clct_1",
      accept: "application/pdf",
      uploaderId: "upl_1",
      sources: CalmLensFileSource.allCases,
      filePicker: DummyFilePicker(),
      onSelect: { _ in }
    )
    _ = try pdfPicker.inspect().find(viewWithAccessibilityIdentifier: "picker.add.files")
    #expect((try? pdfPicker.inspect().find(viewWithAccessibilityIdentifier: "picker.add.photos")) == nil)
    #expect((try? pdfPicker.inspect().find(viewWithAccessibilityIdentifier: "picker.add.camera")) == nil)
  }
}
#endif
