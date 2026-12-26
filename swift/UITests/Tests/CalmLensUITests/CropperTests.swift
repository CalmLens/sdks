#if canImport(SwiftUI)
import Foundation
import SwiftUI
import Testing
import ViewInspector
@testable import CalmLens
@testable import CalmLensUI

@MainActor @Suite struct CropperTests {
  private let image = CGSize(width: 400, height: 300)

  private func state(_ image: CGSize = CGSize(width: 400, height: 300), aspectRatio: CGFloat? = nil,
    shapes: [CalmLensImageCrop.Shape] = [.rectangle], crop: CalmLensImageCrop? = nil) -> CropState
  {
    var state = CropState(image: image, choices: CropChoice.all(shapes, aspectRatio: aspectRatio, .uploader, image), crop: crop)
    // One point to a pixel.
    state.fit(CGSize(width: image.width + 40, height: image.height + 40))
    return state
  }

  @Test func makesATransformOfACrop() throws {
    #expect(cropTransform(CalmLensImageCrop(x: 10, y: 20, width: 300, height: 200))
      == .options(["trim": ["left": 10, "top": 20, "width": 300, "height": 200]]))
    #expect(cropTransform(CalmLensImageCrop(x: 0, y: 0, width: 90, height: 90, rotate: 270, flip: .horizontal, shape: .circle))
      == .options(["trim": ["left": 0, "top": 0, "width": 90, "height": 90], "rotate": 270, "flip": "h", "radius": "max"]))
  }

  @Test(arguments: [0, 90, 180, 270], [nil, CalmLensImageCrop.Flip.horizontal])
  func aCropOfATurnedImageComesBackTheSame(rotate: Int, flip: CalmLensImageCrop.Flip?) {
    let crop = CalmLensImageCrop(x: 10, y: 20, width: 100, height: 60, rotate: rotate, flip: flip)
    let chosen = CropArea.area(crop, of: image)
    #expect(CropArea.crop(chosen.area, of: image, chosen.turn, .rectangle) == crop)
    #expect(state(crop: crop).crop == crop)
  }

  @Test func movesResizesTurnsAndResets() {
    var state = state()
    #expect(state.isUnchanged)
    state.grow(-1, 0)
    let crop = CalmLensImageCrop(x: 0, y: 0, width: 392, height: 300)
    #expect(state.crop == crop)
    state.rotate()
    #expect(state.crop == CalmLensImageCrop(x: 0, y: 0, width: 392, height: 300, rotate: 90))
    state.mirror()
    #expect(state.crop == CalmLensImageCrop(x: 0, y: 0, width: 392, height: 300, rotate: 270, flip: .horizontal))
    #expect(!state.isUnchanged)
    state.reset()
    #expect(state.crop == CalmLensImageCrop(x: 0, y: 0, width: 400, height: 300))
    #expect(state.isUnchanged)
  }

  @Test func cropsTheFullSizeOfASmallerCopy() {
    var state = state(CGSize(width: 4000, height: 3000), crop: CalmLensImageCrop(x: 1000, y: 500, width: 800, height: 600))
    state.step(1, 0)
    #expect(state.crop == CalmLensImageCrop(x: 1080, y: 500, width: 800, height: 600))
  }

  @Test func dragsCornersEdgesAndTheSelection() throws {
    let state = state(crop: CalmLensImageCrop(x: 100, y: 100, width: 200, height: 100))
    let box = state.selection
    #expect(box == CGRect(x: 120, y: 120, width: 200, height: 100))
    #expect(state.drag(from: CGPoint(x: 118, y: 118)) == .resize(.nw))
    #expect(state.drag(from: CGPoint(x: 322, y: 170)) == .resize(.e))
    #expect(state.drag(from: CGPoint(x: 220, y: 170)) == .move)
    // Nothing to do outside, until it's zoomed.
    #expect(state.drag(from: CGPoint(x: 40, y: 40)) == nil)
    #expect(state.dragged(.resize(.nw), by: CGSize(width: -30, height: 10)).crop == CalmLensImageCrop(x: 70, y: 110, width: 230, height: 90))
    #expect(state.dragged(.resize(.e), by: CGSize(width: 500, height: 50)).crop == CalmLensImageCrop(x: 100, y: 100, width: 300, height: 100))
    #expect(state.dragged(.move, by: CGSize(width: -500, height: 20)).crop == CalmLensImageCrop(x: 0, y: 120, width: 200, height: 100))
    // It never gets too small to pick up again.
    #expect(state.dragged(.resize(.se), by: CGSize(width: -500, height: -500)).crop == CalmLensImageCrop(x: 100, y: 100, width: 15, height: 15))
  }

  @Test func keepsARatio() throws {
    var state = state(aspectRatio: 2)
    #expect(state.choices.count == 1)
    #expect(state.crop == CalmLensImageCrop(x: 0, y: 50, width: 400, height: 200))
    // The edges have no ratio to keep.
    #expect(state.drag(from: CGPoint(x: 419, y: 170)) == .move)
    let smaller = state.dragged(.resize(.se), by: CGSize(width: -100, height: -100)).crop
    #expect(smaller == CalmLensImageCrop(x: 0, y: 50, width: 300, height: 150))
    state.rotate()
    #expect(state.area == CGRect(x: 0, y: 125, width: 300, height: 150))
  }

  @Test func offersShapesAndKeepsTheOneThatFits() {
    let messages = CalmLensMessages.uploader
    #expect(CropChoice.all([], aspectRatio: nil, messages, image).map(\.label) == ["Free", "Square", "4:3", "16:9"])
    #expect(CropChoice.all([.rectangle], aspectRatio: nil, messages, CGSize(width: 3, height: 4)).map(\.label) == ["Free", "Square", "3:4", "9:16"])
    #expect(CropChoice.all([.rectangle, .circle], aspectRatio: 2, messages, image).map(\.label) == [messages["cropRectangle"], messages["cropCircle"]])
    var state = state(shapes: [.rectangle, .circle])
    state.set(CalmLensImageCrop(x: 0, y: 0, width: 90, height: 90, shape: .circle))
    #expect(state.choice.shape == .circle)
    state.set(CalmLensImageCrop(x: 0, y: 0, width: 90, height: 90))
    #expect(state.choice.ratio == nil)
    state.start(state.choices[1])
    state.set(CalmLensImageCrop(x: 5, y: 0, width: 90, height: 90))
    #expect(state.choice.ratio == 1)
  }

  @Test func zoomsAndPans() throws {
    var state = state()
    state.zoom(to: 9)
    #expect(state.zoom == CropState.maxZoom)
    #expect(state.crop == CalmLensImageCrop(x: 0, y: 0, width: 400, height: 300))
    #expect(state.dragged(.pan, by: CGSize(width: -100, height: 0)).center.x == 220)
    state.reset()
    // The point between the fingers stays under them.
    let place = CGPoint(x: 120, y: 120)
    let pinched = state.pinched(by: 2, from: place, to: CGPoint(x: 130, y: 120))
    #expect(pinched.zoom == 2)
    let before = state.point(at: place)
    let after = pinched.point(at: CGPoint(x: 130, y: 120))
    #expect(abs(before.x - after.x) < 0.001 && abs(before.y - after.y) < 0.001)
  }

  @Test func offersEveryStepWithoutDragging() {
    #expect(CropStep.all(ratio: false).count == 8)
    #expect(CropStep.all(ratio: true).map(\.message).suffix(2) == ["cropLarger", "cropSmaller"])
    for step in CropStep.all(ratio: false) + CropStep.all(ratio: true) {
      #expect(CalmLensMessages.uploader.has(step.message))
      var changed = state(crop: CalmLensImageCrop(x: 100, y: 100, width: 100, height: 100))
      let before = changed.crop
      step.apply(&changed)
      #expect(changed.crop != before)
    }
  }

  @Test func readsTheSizeAPhotoIsSeenAt() throws {
    #if os(macOS)
      let bitmap = try #require(NSBitmapImageRep(bitmapDataPlanes: nil, pixelsWide: 60, pixelsHigh: 40, bitsPerSample: 8, samplesPerPixel: 4,
        hasAlpha: true, isPlanar: false, colorSpaceName: .deviceRGB, bytesPerRow: 0, bitsPerPixel: 0))
      let data = NSMutableData()
      let turned = try #require(CGImageDestinationCreateWithData(data, "public.jpeg" as CFString, 1, nil))
      CGImageDestinationAddImage(turned, try #require(bitmap.cgImage), [kCGImagePropertyOrientation: 6] as CFDictionary)
      #expect(CGImageDestinationFinalize(turned))
      #expect(CropImage.pixelSize(data as Data) == CGSize(width: 40, height: 60))
    #endif
    #expect(CropImage.pixelSize(Data("no".utf8)) == nil)
  }

  @Test func saysWhenTheImageCannotBeShown() throws {
    let view = try CalmLensCropper(src: "javascript:alert(1)").inspect()
    #expect(try view.find(viewWithAccessibilityIdentifier: "calmlens.cropper.failed").text().string() == "This image can't be shown.")
  }

  @Test func namesItsControls() throws {
    let view = try CalmLensCropper(src: "https://example.com/a.jpg", label: "Avatar").inspect()
    #expect(try view.find(viewWithAccessibilityIdentifier: "calmlens.cropper").accessibilityLabel().string() == "Avatar")
    #expect(try view.find(viewWithAccessibilityIdentifier: "calmlens.cropper.rotate").accessibilityLabel().string() == "Rotate")
    #expect(try view.find(viewWithAccessibilityIdentifier: "calmlens.cropper.zoom").accessibilityValue().string() == "100%")
    // Until the image has loaded there's nothing to change.
    #expect(throws: (any Error).self) { try view.find(viewWithAccessibilityIdentifier: "calmlens.cropper.rotate").button().tap() }
  }
}
#endif
