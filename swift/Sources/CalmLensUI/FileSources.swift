#if canImport(SwiftUI)
// SwiftUI views, for Apple platforms only: the package builds on Linux for its server products.
#if canImport(CalmLens)
  import CalmLens
#endif
import PhotosUI
import SwiftUI
import UniformTypeIdentifiers

#if os(iOS)
  import UIKit
#endif

/// What a comma-separated list of file types lets the reader add: asset types (`image`), MIME types
/// (`video/mp4`) and extensions (`.pdf`), matched as the API matches them (`FileTypes`).
struct AcceptedTypes {
  /// The file types, lowercased; none accepts everything.
  let patterns: [String]

  init(_ accept: String?) {
    patterns = (accept ?? "").split(separator: ",").map { $0.trimmingCharacters(in: .whitespaces).lowercased() }
      .filter { !$0.isEmpty }
  }

  private func accepts(_ top: String) -> Bool {
    patterns.isEmpty || patterns.contains { $0 == "*/*" || FileTypes.identity($0).hasPrefix(top + "/") }
  }

  var images: Bool { accepts("image") }
  var videos: Bool { accepts("video") }

  /// The document picker's types.
  var contentTypes: [UTType] {
    if patterns.isEmpty { return [.item] }
    var types: [UTType] = []
    for type in patterns.flatMap(Self.systemTypes) where !types.contains(type) { types.append(type) }
    return types.isEmpty ? [.item] : types
  }

  /// The system's types for a file type.
  private static func systemTypes(_ pattern: String) -> [UTType] {
    let identity = FileTypes.identity(pattern)
    switch identity {
    case "*/*": return [.item]
    case "image/*": return [.image]
    case "video/*": return [.movie]
    case "audio/*": return [.audio]
    case "text/*": return [.text]
    default: break
    }
    // An extension CalmLens doesn't know can still be one the system does.
    if identity.hasPrefix(".") { return [UTType(filenameExtension: String(identity.dropFirst()))].compactMap { $0 } }
    let known = FileTypes.extensions.filter { FileTypes.matches(pattern, $0.value) }.keys.sorted()
      .compactMap { UTType(filenameExtension: String($0.dropFirst())) }
    if pattern == "plaintext-document" { return [.text] + known }
    return known.isEmpty && !identity.hasSuffix("/*") ? [UTType(mimeType: identity)].compactMap { $0 } : known
  }

  /// The photo library's filter, or nil when it holds nothing these types accept.
  var photosFilter: PHPickerFilter? {
    switch (images, videos) {
    case (true, true): .any(of: [.images, .videos])
    case (true, false): .images
    case (false, true): .videos
    case (false, false): nil
    }
  }

  /// The sources among `sources` that can add one of these types on this device.
  @MainActor func available(_ sources: [CalmLensFileSource]) -> [CalmLensFileSource] {
    sources.filter { source in
      switch source {
      case .files: true
      case .photos: photosFilter != nil
      case .camera:
        #if os(iOS) && !targetEnvironment(simulator)
          (images || videos) && UIImagePickerController.isSourceTypeAvailable(.camera)
        #else
          false
        #endif
      }
    }
  }
}

/// A photo or video from the photo library, copied out of the library into a file of its own.
struct LibraryFile: Transferable {
  let url: URL

  static var transferRepresentation: some TransferRepresentation {
    FileRepresentation(importedContentType: .image) { try Self(copying: $0.file) }
    FileRepresentation(importedContentType: .movie) { try Self(copying: $0.file) }
    FileRepresentation(importedContentType: .item) { try Self(copying: $0.file) }
  }

  /// The system removes the file it hands over, so keep a copy for the upload.
  init(copying file: URL) throws {
    let folder = FileManager.default.temporaryDirectory.appendingPathComponent("calmlens-\(UUID().uuidString)")
    try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
    url = folder.appendingPathComponent(file.lastPathComponent)
    try FileManager.default.copyItem(at: file, to: url)
  }
}

func cleanupTemporaryUploadURL(_ url: URL) {
  let parent = url.deletingLastPathComponent()
  let tempRoot = FileManager.default.temporaryDirectory.resolvingSymlinksInPath()
  if parent.resolvingSymlinksInPath().deletingLastPathComponent() == tempRoot,
    parent.lastPathComponent.hasPrefix("calmlens-")
  {
    try? FileManager.default.removeItem(at: parent)
  }
}

#if os(iOS)
  /// The camera, through the system's capture screen: a photo, or a video when the types allow one.
  struct CameraCapture: UIViewControllerRepresentable {
    let types: AcceptedTypes
    let done: ([PickedFile]) -> Void

    func makeUIViewController(context: Context) -> UIImagePickerController {
      let controller = UIImagePickerController()
      controller.sourceType = .camera
      controller.mediaTypes = (types.images ? [UTType.image.identifier] : []) + (types.videos ? [UTType.movie.identifier] : [])
      controller.delegate = context.coordinator
      return controller
    }

    func updateUIViewController(_ controller: UIImagePickerController, context: Context) {}

    func makeCoordinator() -> Coordinator { Coordinator(done) }

    final class Coordinator: NSObject, UIImagePickerControllerDelegate, UINavigationControllerDelegate {
      let done: ([PickedFile]) -> Void

      init(_ done: @escaping ([PickedFile]) -> Void) { self.done = done }

      func imagePickerController(_ picker: UIImagePickerController, didFinishPickingMediaWithInfo info: [UIImagePickerController.InfoKey: Any]) {
        let stamp = Int(Date().timeIntervalSince1970)
        if let video = info[.mediaURL] as? URL, let copy = try? LibraryFile(copying: video) {
          done([PickedFile(url: copy.url, name: "Video \(stamp).\(video.pathExtension.isEmpty ? "mov" : video.pathExtension)")])
        } else if let image = info[.originalImage] as? UIImage, let data = image.jpegData(compressionQuality: 0.9) {
          done([PickedFile(name: "Photo \(stamp).jpg", contentType: "image/jpeg", data: data)])
        } else {
          done([])
        }
      }

      func imagePickerControllerDidCancel(_ picker: UIImagePickerController) { done([]) }
    }
  }
#endif

/// Presents the system's picker for a source and hands back the files the reader added.
struct FileSourcePresenter: ViewModifier {
  @Binding var source: CalmLensFileSource?
  let multiple: Bool
  let maxCount: Int?
  let types: AcceptedTypes
  let add: ([PickedFile]) -> Void

  @State private var photos: [PhotosPickerItem] = []

  private func presented(_ wanted: CalmLensFileSource) -> Binding<Bool> {
    Binding(get: { source == wanted }, set: { if !$0, source == wanted { source = nil } })
  }

  func body(content: Content) -> some View {
    // Each picker has a view of its own: SwiftUI presents only one of the pickers on a single view.
    content
      .background(
        Color.clear.fileImporter(isPresented: presented(.files), allowedContentTypes: types.contentTypes,
          allowsMultipleSelection: multiple) { result in
          if case .success(let urls) = result { add(urls.map { PickedFile(url: $0) }) }
        }
      )
      .background(
        Color.clear.photosPicker(isPresented: presented(.photos), selection: $photos, maxSelectionCount: multiple ? maxCount : 1,
          matching: types.photosFilter ?? .images)
      )
      .onChange(of: photos) { items in
        guard !items.isEmpty else { return }
        photos = []
        Task {
          var files: [PickedFile] = []
          for item in items {
            if let file = try? await item.loadTransferable(type: LibraryFile.self) { files.append(PickedFile(url: file.url)) }
          }
          add(files)
        }
      }
      #if os(iOS)
        .fullScreenCover(isPresented: presented(.camera)) {
          CameraCapture(types: types) { files in
            source = nil
            add(files)
          }
          .ignoresSafeArea()
        }
      #endif
  }
}

extension View {
  /// Presents the system's picker for `source` while it is set.
  func fileSources(_ source: Binding<CalmLensFileSource?>, multiple: Bool, maxCount: Int?, types: AcceptedTypes,
    add: @escaping ([PickedFile]) -> Void) -> some View
  {
    modifier(FileSourcePresenter(source: source, multiple: multiple, maxCount: maxCount, types: types, add: add))
  }
}
#endif
