#if canImport(SwiftUI)
// SwiftUI views, for Apple platforms only: the package builds on Linux for its server products.
import ImageIO
import SwiftUI

#if os(macOS)
  import AppKit
  typealias PlatformImage = NSImage
#else
  import UIKit
  typealias PlatformImage = UIImage
#endif

/// Loads an image from a URL. The asset view loads with cached `URLSessionImageLoader` by default.
public protocol CalmLensImageLoader: Sendable {
  /// The image, or nil when it couldn't be loaded.
  func load(_ url: URL) async -> Image?
}

private final class ImageCacheBox: @unchecked Sendable {
  let cache = NSCache<NSURL, PlatformImage>()

  init(countLimit: Int = 200, totalCostLimit: Int = 64 * 1024 * 1024) {
    cache.countLimit = countLimit
    cache.totalCostLimit = totalCostLimit
  }
}

private actor ImageLoadDeduplicator {
  private var inFlight: [URL: Task<PlatformImage?, Never>] = [:]

  func load(url: URL, operation: @escaping @Sendable () async -> PlatformImage?) async -> PlatformImage? {
    if let existing = inFlight[url] { return await existing.value }
    let task = Task { await operation() }
    inFlight[url] = task
    defer { inFlight[url] = nil }
    return await task.value
  }
}

/// Loads images with `URLSession`, downsamples large bitmaps with ImageIO, and caches them in memory.
public struct URLSessionImageLoader: CalmLensImageLoader {
  public static let shared = URLSessionImageLoader()
  private static let cacheBox = ImageCacheBox()
  private static let deduplicator = ImageLoadDeduplicator()

  private let maxPixelSize: Int

  public init(maxPixelSize: Int = 2048) {
    self.maxPixelSize = max(128, maxPixelSize)
  }

  public func load(_ url: URL) async -> Image? {
    if let cached = Self.cacheBox.cache.object(forKey: url as NSURL) {
      return toSwiftUIImage(cached)
    }
    let pixelLimit = maxPixelSize
    let loaded = await Self.deduplicator.load(url: url) {
      if let cached = Self.cacheBox.cache.object(forKey: url as NSURL) { return cached }
      guard let (data, response) = try? await URLSession.shared.data(from: url),
        (response as? HTTPURLResponse)?.statusCode ?? 0 < 300,
        let image = Self.decodeImage(from: data, maxPixelSize: pixelLimit)
      else { return nil }
      Self.cacheBox.cache.setObject(image, forKey: url as NSURL, cost: data.count)
      return image
    }
    return loaded.map(toSwiftUIImage)
  }

  private nonisolated static func decodeImage(from data: Data, maxPixelSize: Int) -> PlatformImage? {
    if let source = CGImageSourceCreateWithData(data as CFData, nil) {
      let options: [CFString: Any] = [
        kCGImageSourceCreateThumbnailFromImageAlways: true,
        kCGImageSourceShouldCacheImmediately: true,
        kCGImageSourceCreateThumbnailWithTransform: true,
        kCGImageSourceThumbnailMaxPixelSize: maxPixelSize,
      ]
      if let cgImage = CGImageSourceCreateThumbnailAtIndex(source, 0, options as CFDictionary) {
        #if os(macOS)
          return NSImage(cgImage: cgImage, size: NSSize(width: cgImage.width, height: cgImage.height))
        #else
          return UIImage(cgImage: cgImage)
        #endif
      }
    }
    #if os(macOS)
      return NSImage(data: data)
    #else
      return UIImage(data: data)
    #endif
  }

  private nonisolated func toSwiftUIImage(_ image: PlatformImage) -> Image {
    #if os(macOS)
      Image(nsImage: image)
    #else
      Image(uiImage: image)
    #endif
  }
}
#endif
