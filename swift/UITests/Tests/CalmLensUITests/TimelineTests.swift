#if canImport(SwiftUI)
import Foundation
import SwiftUI
import Testing
import ViewInspector
@testable import CalmLensUI

@MainActor @Suite struct TimelineTests {
  private final class Heard {
    var playing: [Bool] = []
  }

  @Test func segmentsKeepTheirWidthAndTakeTheirHeightFromTheLoudness() {
    #expect(WaveformShape.count(180) == 20)
    #expect(WaveformShape.count(360) == 40)
    #expect(WaveformShape.heights([], 2) == [0, 0])
    #expect(WaveformShape.heights([0.01, 0.005], 2) == [0, 0])
    // Two peaks a segment: 0.6 of their average and 0.4 of the loudest, then the loudest is 1.
    let heights = WaveformShape.heights([0.2, 0.4, 0.8, 0.8], 2)
    #expect(abs(heights[0] - pow(0.34 / 0.8, 1.4)) < 1e-9)
    #expect(abs(heights[1] - 1) < 1e-9)
    #expect(WaveformShape.heights([0, 1], 3).count == 3)
    // The segments stay inside the track, and a silence is a dot.
    let silent = WaveformShape.path([], in: CGSize(width: 9, height: 64), inset: 1).boundingRect
    #expect(abs(silent.width - 5) < 0.01)
    #expect(abs(silent.height - 5) < 0.01)
  }

  @Test func timesStepsAndTrims() {
    #expect(Timeline.clock(31.9) == "0:31")
    #expect(Timeline.clock(3723) == "1:02:03")
    #expect(Timeline.clock(4.26, tenths: true) == "0:04.3")
    #expect([64, 30, 4].map { Timeline.step($0) } == [5, 1, 0.1])
    #expect(Timeline.trim(2...5, .start, to: -3, minRange: 0.1, duration: 10) == 0...5)
    #expect(Timeline.trim(2...5, .end, to: 1, minRange: 0.5, duration: 10) == 2...2.5)
    #expect(Timeline.seek(9, 2...5, 10) == 5)
    // Each handle stands just outside its end.
    #expect(Timeline.edge(at: 14, 2...8, width: 100, duration: 10, reach: 14) == .start)
    #expect(Timeline.edge(at: 86, 2...8, width: 100, duration: 10, reach: 14) == .end)
    #expect(Timeline.edge(at: 50, 2...8, width: 100, duration: 10, reach: 14) == nil)
  }

  @Test func playsAndSpeaksItsPosition() throws {
    let heard = Heard()
    let view = try CalmLensWaveform(peaks: [0.2, 0.8], currentTime: 31, duration: 64, label: "Interview",
      onPlayingChange: { heard.playing.append($0) }).inspect()
    #expect(try view.find(viewWithAccessibilityIdentifier: "calmlens.waveform").accessibilityLabel().string() == "Interview")
    let play = try view.find(viewWithAccessibilityIdentifier: "calmlens.waveform.play")
    #expect(try play.accessibilityLabel().string() == "Play")
    try play.button().tap()
    #expect(heard.playing == [true])
    let position = try view.find(viewWithAccessibilityIdentifier: "calmlens.waveform.position")
    #expect(try position.accessibilityLabel().string() == "Position")
    #expect(try position.accessibilityValue().string() == "0:31 of 1:04")
  }

  @Test func handlesShowOnlyWhenTheRangeCanChange() throws {
    let view = try CalmLensFilmstrip(src: "", duration: 10, range: 2...3, trackOnly: true, onRangeChange: { _, _ in }).inspect()
    let start = try view.find(viewWithAccessibilityIdentifier: "calmlens.filmstrip.start")
    #expect(try start.accessibilityLabel().string() == "Clip start")
    #expect(try start.accessibilityValue().string() == "0:02.0")
    #expect(throws: (any Error).self) { try view.find(viewWithAccessibilityIdentifier: "calmlens.filmstrip.play") }
    let fixed = try CalmLensFilmstrip(src: "", duration: 10, range: 2...3).inspect()
    #expect(throws: (any Error).self) { try fixed.find(viewWithAccessibilityIdentifier: "calmlens.filmstrip.start") }
  }

  @Test func iconsAreNamedForWhatTheyMean() {
    let own = CalmLensIcons(play: Image(systemName: "play.circle"))
    #expect(own.play == Image(systemName: "play.circle"))
    #expect(own.pause == CalmLensIcons().pause)
    #expect(own.kind("archive") == own.file)
    #expect(own.source(.photos) == own.image)
  }
}
#endif
