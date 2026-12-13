import CalmLens
import CalmLensUI
import Foundation
import SwiftUI

/// Where the app finds CalmLens and the server that signs its tokens. Without a project it runs
/// against the examples' local demo server (`examples/native-app-server`); with one, against
/// CalmLens and your server.
struct ExampleConfig: Sendable {
  let projectId: String
  let uploaderId: String
  let thread: String
  /// Your server's endpoint that signs tokens for the signed-in user: `GET <tokenURL>/commenter`,
  /// `/upload` and `/picker` answer `{ "token": "…" }`.
  let tokenURL: URL
  /// The API and CDN; nil for CalmLens's own.
  let baseURL: String?
  let cdnBaseURL: String?
  /// The asset shown before one is picked.
  let assetURL: String?
  /// Whether this is the local demo, which has no comments.
  let demo: Bool

  static let current: ExampleConfig = {
    let env = ProcessInfo.processInfo.environment
    if let projectId = env["CALMLENS_PROJECT_ID"], let tokenURL = env["CALMLENS_TOKEN_URL"].flatMap(URL.init(string:)) {
      return ExampleConfig(
        projectId: projectId, uploaderId: env["CALMLENS_UPLOADER_ID"] ?? "", thread: env["CALMLENS_THREAD"] ?? "native-example",
        tokenURL: tokenURL, baseURL: nil, cdnBaseURL: nil, assetURL: env["CALMLENS_ASSET_URL"], demo: false)
    }
    // The iOS simulator and macOS reach the demo server on this Mac at localhost.
    let demo = env["CALMLENS_DEMO_SERVER"] ?? "http://localhost:6480"
    return ExampleConfig(
      projectId: "proj_demo", uploaderId: "upl_demo", thread: "native-example", tokenURL: URL(string: demo + "/tokens")!,
      baseURL: demo + "/v1", cdnBaseURL: demo + "/cdn/v1", assetURL: demo + "/cdn/v1/assets/proj_demo/asset_demo002", demo: true)
  }()

  /// A token from your server. Never sign tokens in the app: that needs your API key.
  func token(_ kind: String) async throws -> String {
    let (data, _) = try await URLSession.shared.data(from: tokenURL.appending(path: kind))
    struct Response: Decodable { let token: String }
    return try JSONDecoder().decode(Response.self, from: data).token
  }

  /// Fetches a new token of `kind` each time a view asks for one.
  func tokens(_ kind: String) -> @Sendable () async throws -> String {
    let config = self
    return { try await config.token(kind) }
  }
}

@main
struct NativeApp: App {
  var body: some Scene {
    WindowGroup { ContentView(config: .current) }
  }
}

struct ContentView: View {
  let config: ExampleConfig

  var body: some View {
    TabView {
      UploadsTab(config: config).tabItem { Label("Upload", systemImage: "square.and.arrow.up") }
      LibraryTab(config: config).tabItem { Label("Library", systemImage: "photo.on.rectangle") }
      if !config.demo {
        CommentsTab(config: config).tabItem { Label("Comments", systemImage: "bubble.left.and.bubble.right") }
      }
    }
    #if os(macOS)
      .frame(minWidth: 480, minHeight: 640)
    #endif
  }
}

/// The uploader, and each upload it finished shown with the asset view.
struct UploadsTab: View {
  let config: ExampleConfig
  @State private var uploaded: [UploadResult] = []

  var body: some View {
    NavigationStack {
      ScrollView {
        VStack(alignment: .leading, spacing: 16) {
          CalmLensUploader(
            uploaderId: config.uploaderId, uploadTokens: config.tokens("upload"), multiple: true, accept: [.image, .movie, .pdf],
            baseURL: config.baseURL, cdnBaseURL: config.cdnBaseURL ?? WebViewHumanCheck.defaultCDNBaseURL,
            onUploaded: { uploaded.insert($0, at: 0) })
          if config.demo {
            Text("Uploads go to the demo server's Uploads folder, so the Library tab lists them too.")
              .font(.footnote)
              .foregroundStyle(.secondary)
              .padding(.horizontal)
          }
        }
      }
      .navigationTitle("Upload")
    }
  }
}

/// The media picker in a sheet, and the assets chosen with it shown with the asset view.
struct LibraryTab: View {
  let config: ExampleConfig
  @State private var picking = false
  @State private var chosen: [PickedAsset] = []

  var body: some View {
    NavigationStack {
      ScrollView {
        VStack(alignment: .leading, spacing: 16) {
          Button {
            picking = true
          } label: {
            Label("Choose from the library", systemImage: "photo.stack")
              .frame(maxWidth: .infinity)
          }
          .buttonStyle(.borderedProminent)
          if chosen.isEmpty, let assetURL = config.assetURL {
            CalmLensAsset(src: assetURL).frame(height: 260)
          }
          ForEach(chosen) { asset in
            VStack(alignment: .leading, spacing: 6) {
              CalmLensAsset(src: asset.url, alt: asset.altText).frame(height: 260)
              Text(asset.name).font(.caption).foregroundStyle(.secondary)
            }
          }
        }
        .padding()
      }
      .navigationTitle("Library")
      .sheet(isPresented: $picking) {
        CalmLensMediaPicker(
          projectId: config.projectId, pickerTokens: config.tokens("picker"), multiple: true, maxSelected: 4,
          // New photos and files upload through the uploader, and the picker chooses them once they're allowed.
          uploaderId: config.uploaderId, uploadTokens: config.tokens("upload"), baseURL: config.baseURL,
          cdnBaseURL: config.cdnBaseURL ?? WebViewHumanCheck.defaultCDNBaseURL,
          onSelect: { assets in
            chosen = assets
            picking = false
          },
          onCancel: { picking = false }
        )
        #if os(macOS)
          .frame(minWidth: 520, minHeight: 560)
        #endif
      }
    }
  }
}

/// A comment thread, signed in when your server signs a commenter token.
struct CommentsTab: View {
  let config: ExampleConfig
  @State private var commenterToken: String?

  var body: some View {
    NavigationStack {
      ScrollView {
        CalmLensComments(projectId: config.projectId, thread: config.thread, commenterToken: commenterToken)
          .id(commenterToken)
      }
      .navigationTitle("Comments")
      .task { commenterToken = try? await config.token("commenter") }
    }
  }
}
