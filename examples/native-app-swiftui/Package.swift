// swift-tools-version: 6.0
// A SwiftUI app with the CalmLens uploader, media picker, asset view and comments, built on this
// repository's Swift SDK. `swift run` opens it on macOS; NativeApp.xcodeproj runs it on iOS.
import PackageDescription

let package = Package(
  name: "NativeApp",
  platforms: [.macOS(.v14), .iOS(.v17)],
  dependencies: [.package(name: "sdks", path: "../..")],
  targets: [
    .executableTarget(
      name: "NativeApp",
      dependencies: [
        .product(name: "CalmLens", package: "sdks"),
        .product(name: "CalmLensUI", package: "sdks"),
      ]
    )
  ]
)
