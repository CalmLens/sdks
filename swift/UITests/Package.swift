// swift-tools-version: 6.0
import PackageDescription

let applePlatforms: [Platform] = [.iOS, .macOS, .macCatalyst, .tvOS, .visionOS, .watchOS]

let package = Package(
  name: "CalmLensUITests",
  platforms: [.iOS(.v16), .macOS(.v13)],
  dependencies: [
    .package(path: "../.."),
    .package(url: "https://github.com/nalexn/ViewInspector", exact: "0.10.5"),
  ],
  targets: [
    .testTarget(
      name: "CalmLensUITests",
      dependencies: [
        .product(name: "CalmLens", package: "sdks"),
        .product(name: "CalmLensUI", package: "sdks"),
        .product(name: "ViewInspector", package: "ViewInspector", condition: .when(platforms: applePlatforms)),
      ],
      path: "Tests/CalmLensUITests",
      resources: [.copy("Resources")]
    ),
  ]
)
