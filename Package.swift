// swift-tools-version: 6.0
// CalmLens for Swift. `CalmLensServer` is the server client (an API key; macOS and Linux, such as
// Vapor or Hummingbird apps) and `CalmLensTesting` its in-memory mock. `CalmLens` is the app client
// (uploads through uploaders, comments, CDN URLs) and `CalmLensUI` its SwiftUI views (iOS and
// macOS). The package lives at the repository root so Swift Package Manager can use the SDKs'
// release tags; its sources are in swift/.
import PackageDescription

let applePlatforms: [Platform] = [.iOS, .macOS, .macCatalyst, .tvOS, .visionOS, .watchOS]

let package = Package(
  name: "CalmLens",
  // Minimums for Apple platforms; Linux needs no entry.
  platforms: [.iOS(.v16), .macOS(.v13)],
  products: [
    .library(name: "CalmLens", targets: ["CalmLens"]),
    .library(name: "CalmLensUI", targets: ["CalmLensUI"]),
    .library(name: "CalmLensServer", targets: ["CalmLensServer"]),
    .library(name: "CalmLensTesting", targets: ["CalmLensTesting"]),
  ],
  dependencies: [
    // HMAC and SHA-256 on Linux; on Apple platforms it uses CryptoKit.
    .package(url: "https://github.com/apple/swift-crypto", "3.0.0"..<"5.0.0"),
    // Only the UI tests use it.
    .package(url: "https://github.com/nalexn/ViewInspector", exact: "0.10.5"),
  ],
  targets: [
    .target(name: "CalmLens", path: "swift/Sources/CalmLens"),
    .target(name: "CalmLensUI", dependencies: ["CalmLens"], path: "swift/Sources/CalmLensUI", resources: [.copy("Resources/ui-messages.json")]),
    .target(
      name: "CalmLensServer", dependencies: ["CalmLens", .product(name: "Crypto", package: "swift-crypto")],
      path: "swift/Sources/CalmLensServer"),
    .target(
      name: "CalmLensTesting", dependencies: ["CalmLensServer", .product(name: "Crypto", package: "swift-crypto")],
      path: "swift/Sources/CalmLensTesting"),
    .testTarget(
      name: "CalmLensTests", dependencies: ["CalmLens", .product(name: "Crypto", package: "swift-crypto")], path: "swift/Tests/CalmLensTests",
      resources: [.copy("Resources")]),
    .testTarget(
      name: "CalmLensServerTests",
      dependencies: ["CalmLensServer", "CalmLensTesting", .product(name: "Crypto", package: "swift-crypto")],
      path: "swift/Tests/CalmLensServerTests"),
    .testTarget(
      name: "CalmLensUITests",
      dependencies: [
        "CalmLensUI", .product(name: "ViewInspector", package: "ViewInspector", condition: .when(platforms: applePlatforms)),
      ],
      path: "swift/Tests/CalmLensUITests", resources: [.copy("Resources")]),
  ]
)
