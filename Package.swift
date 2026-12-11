// swift-tools-version: 6.0
// CalmLens for iOS and macOS: the app client (uploads through uploaders, comments, CDN URLs) and its
// SwiftUI views. The package lives at the repository root so Swift Package Manager can use the
// SDKs' release tags; its sources are in swift/.
import PackageDescription

let package = Package(
  name: "CalmLens",
  platforms: [.iOS(.v16), .macOS(.v13)],
  products: [
    .library(name: "CalmLens", targets: ["CalmLens"]),
    .library(name: "CalmLensUI", targets: ["CalmLensUI"]),
  ],
  dependencies: [
    // Only the UI tests use it.
    .package(url: "https://github.com/nalexn/ViewInspector", exact: "0.10.5"),
  ],
  targets: [
    .target(name: "CalmLens", path: "swift/Sources/CalmLens"),
    .target(name: "CalmLensUI", dependencies: ["CalmLens"], path: "swift/Sources/CalmLensUI", resources: [.copy("Resources/ui-messages.json")]),
    .testTarget(name: "CalmLensTests", dependencies: ["CalmLens"], path: "swift/Tests/CalmLensTests", resources: [.copy("Resources")]),
    .testTarget(
      name: "CalmLensUITests", dependencies: ["CalmLensUI", .product(name: "ViewInspector", package: "ViewInspector")],
      path: "swift/Tests/CalmLensUITests", resources: [.copy("Resources")]),
  ]
)
