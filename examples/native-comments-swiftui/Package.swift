// swift-tools-version: 6.0
// A SwiftUI app with CalmLens comments, uploads and an asset, built on this repository's Swift SDK.
// `swift run` opens it on macOS; add Sources/NativeComments to an iOS app target to run it on iOS.
import PackageDescription

let package = Package(
  name: "NativeComments",
  platforms: [.macOS(.v13), .iOS(.v16)],
  dependencies: [.package(name: "sdks", path: "../..")],
  targets: [
    .executableTarget(
      name: "NativeComments",
      dependencies: [
        .product(name: "CalmLens", package: "sdks"),
        .product(name: "CalmLensUI", package: "sdks"),
      ]
    )
  ]
)
