import CalmLens
import CalmLensUI
import Foundation
import SwiftUI

/// Where the app finds its site, thread and uploader, and the server that signs its tokens.
struct ExampleConfig {
  let siteId: String
  let thread: String
  let uploaderId: String?
  /// Your server's endpoint that signs tokens for the signed-in user: `GET <tokenURL>/commenter` and
  /// `GET <tokenURL>/upload` answer `{ "token": "…" }`. Without it the thread is read-only.
  let tokenURL: URL?

  static let current: ExampleConfig = {
    let env = ProcessInfo.processInfo.environment
    return ExampleConfig(
      siteId: env["CALMLENS_SITE_ID"] ?? "site_example",
      thread: env["CALMLENS_THREAD"] ?? "native-example",
      uploaderId: env["CALMLENS_UPLOADER_ID"],
      tokenURL: env["CALMLENS_TOKEN_URL"].flatMap(URL.init(string:))
    )
  }()

  /// A token from your server. Never sign tokens in the app: that needs your API key.
  func token(_ kind: String) async throws -> String {
    guard let tokenURL else { throw URLError(.userAuthenticationRequired) }
    let (data, _) = try await URLSession.shared.data(from: tokenURL.appending(path: kind))
    struct Response: Decodable { let token: String }
    return try JSONDecoder().decode(Response.self, from: data).token
  }
}

@main
struct NativeCommentsApp: App {
  var body: some Scene {
    WindowGroup { ContentView(config: .current) }
  }
}

struct ContentView: View {
  let config: ExampleConfig
  @State private var commenterToken: String?
  @State private var uploaded: [String] = []

  var body: some View {
    ScrollView {
      VStack(alignment: .leading, spacing: 24) {
        if let uploaderId = config.uploaderId {
          CalmLensUploader(
            uploaderId: uploaderId,
            uploadTokens: { [config] in try await config.token("upload") },
            accept: [.image],
            onUploaded: { result in uploaded.append(result.assetId) }
          )
        }
        CalmLensComments(siteId: config.siteId, thread: config.thread, commenterToken: commenterToken)
          .id(commenterToken)
      }
      .padding()
    }
    .frame(minWidth: 420, minHeight: 560)
    .task {
      // Signed in when your server signs a commenter token; read-only otherwise.
      commenterToken = try? await config.token("commenter")
    }
  }
}
