// swift-tools-version: 6.0
import PackageDescription

// The CalmLens Swift package's sources (CalmLens and CalmLensUI) are copied into Vendor by
// scripts/vendor-swift.mjs, so an app builds them as part of this plugin.
let package = Package(
  name: "calmlens",
  platforms: [.iOS("16.4")],
  products: [.library(name: "calmlens", targets: ["calmlens"])],
  dependencies: [.package(name: "FlutterFramework", path: "../FlutterFramework")],
  targets: [
    .target(
      name: "calmlens",
      dependencies: [.product(name: "FlutterFramework", package: "FlutterFramework")],
      resources: [.copy("Vendor/CalmLensUI/Resources/ui-messages.json")]
    )
  ]
)
