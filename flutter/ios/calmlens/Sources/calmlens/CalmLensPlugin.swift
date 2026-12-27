@preconcurrency import Flutter
import SwiftUI
import UIKit

/// Shows the CalmLens SwiftUI views in Flutter: every widget is one kind of platform view, whose
/// widget and options come from Dart.
public final class CalmLensPlugin: NSObject, FlutterPlugin {
  public static func register(with registrar: any FlutterPluginRegistrar) {
    registrar.register(
      HostViewFactory(messenger: registrar.messenger()), withId: "com.calmlens/view",
      // A drag that's still being decided reaches the view, so its buttons and lists feel native.
      gestureRecognizersBlockingPolicy: FlutterPlatformViewGestureRecognizersBlockingPolicyWaitUntilTouchesEnded)
  }
}

private final class HostViewFactory: NSObject, FlutterPlatformViewFactory {
  let messenger: any FlutterBinaryMessenger

  init(messenger: any FlutterBinaryMessenger) { self.messenger = messenger }

  func create(withFrame frame: CGRect, viewIdentifier id: Int64, arguments: Any?) -> any FlutterPlatformView {
    // Flutter calls this on the main thread.
    nonisolated(unsafe) let messenger = messenger
    return MainActor.assumeIsolated { HostView(frame: frame, app: AppLink(messenger: messenger, id: id)) }
  }
}

@MainActor private final class HostView: NSObject, @preconcurrency FlutterPlatformView {
  private let container: HostContainer

  init(frame: CGRect, app: AppLink) {
    container = HostContainer(frame: frame, app: app)
    super.init()
  }

  func view() -> UIView { container }
}

/// Holds the SwiftUI view, whose controller joins the screen's own so sheets and pickers can open.
private final class HostContainer: UIView {
  private let app: AppLink
  private let controller: UIHostingController<AppView>

  init(frame: CGRect, app: AppLink) {
    self.app = app
    controller = UIHostingController(rootView: AppView(app: app))
    super.init(frame: frame)
    // Flutter lays the app out within the safe area itself.
    controller.safeAreaRegions = []
    controller.view.backgroundColor = .clear
    controller.view.frame = bounds
    controller.view.autoresizingMask = [.flexibleWidth, .flexibleHeight]
    addSubview(controller.view)
    app.watchFields(in: self)
  }

  @available(*, unavailable)
  required init?(coder: NSCoder) { fatalError("init(coder:) has not been implemented") }

  override func didMoveToWindow() {
    super.didMoveToWindow()
    guard window != nil else {
      controller.willMove(toParent: nil)
      controller.removeFromParent()
      return
    }
    guard controller.parent == nil,
      let parent = sequence(first: self as UIResponder, next: \.next).lazy.compactMap({ $0 as? UIViewController }).first
    else { return }
    parent.addChild(controller)
    controller.didMove(toParent: parent)
  }
}

/// A view's options from Dart, and its way back to the app's callbacks.
@MainActor final class AppLink: ObservableObject {
  /// The widget to show, once Dart has said.
  @Published private(set) var widget: String?
  @Published private(set) var options: JSONValue = .null
  /// The player an asset's source is with, for what Dart says about it.
  var media: CalmLensMediaSource?

  private let channel: FlutterMethodChannel

  init(messenger: any FlutterBinaryMessenger, id: Int64) {
    channel = FlutterMethodChannel(name: "com.calmlens/view_\(id)", binaryMessenger: messenger)
    channel.setMethodCallHandler { [weak self] call, result in
      let arguments = call.arguments as? [String: Any]
      let method = call.method
      let text = arguments?["options"] as? String
      let widget = arguments?["widget"] as? String
      let playback = MediaPlayback(position: arguments?["position"] as? Double ?? 0, playing: arguments?["playing"] as? Bool ?? false)
      let known = MainActor.assumeIsolated { () -> Bool in
        switch method {
        case "update":
          self?.options = text.flatMap { JSONValue.parse($0) } ?? .null
          self?.widget = widget
        case "mediaFailed": self?.media?.failed(playback)
        case "mediaLoaded": self?.media?.loaded()
        default: return false
        }
        return true
      }
      result(known ? nil : FlutterMethodNotImplemented)
    }
  }

  func has(_ callback: String) -> Bool { options["callbacks"]?.array?.contains(.string(callback)) ?? false }

  /// Runs one of the app's callbacks, and waits for what it resolves to.
  @discardableResult func call(_ name: String, _ payload: JSONValue = .object([:]), timeoutSeconds: UInt64 = 600) async throws -> JSONValue {
    let answer = Answer()
    channel.invokeMethod("call", arguments: ["name": name, "payload": payload.jsonText]) { reply in
      if let error = reply as? FlutterError {
        answer.finish(.failure(CallFailed(errorDescription: error.message)))
      } else if let text = reply as? String, let value = JSONValue.parse(text) {
        answer.finish(.success(value))
      } else {
        answer.finish(.failure(CallFailed(errorDescription: nil)))
      }
    }
    let timeout = Task {
      try await Task.sleep(nanoseconds: timeoutSeconds * 1_000_000_000)
      answer.finish(.failure(CalmLensError(code: CalmLensError.timeout, message: "The app did not respond in time")))
    }
    defer { timeout.cancel() }
    return try await withTaskCancellationHandler {
      try await answer.value()
    } onCancel: {
      answer.finish(.failure(CancellationError()))
    }
  }

  /// Runs a callback that answers nothing.
  func tell(_ name: String, _ payload: JSONValue = .object([:])) {
    channel.invokeMethod("call", arguments: ["name": name, "payload": payload.jsonText])
  }

  /// Tells Dart how tall the content is.
  func resized(_ height: CGFloat) { channel.invokeMethod("height", arguments: Double(height)) }

  /// The app's client token, or nil for someone who's signed out.
  func token() async throws -> String? { try await call("getToken", timeoutSeconds: 60).string.flatMap { $0.isEmpty ? nil : $0 } }

  func requiredToken() async throws -> String {
    guard let token = try await token() else {
      throw CalmLensError(code: CalmLensError.invalidConfig, message: "getToken returned no token")
    }
    return token
  }

  // MARK: Keyboard

  private weak var container: UIView?

  /// Has Flutter scroll to the field being typed in, which it only does for its own.
  func watchFields(in container: UIView) {
    self.container = container
    for name in [
      UIResponder.keyboardDidShowNotification, UITextView.textDidBeginEditingNotification, UITextField.textDidBeginEditingNotification,
    ] {
      NotificationCenter.default.addObserver(self, selector: #selector(fieldChanged), name: name, object: nil)
    }
  }

  @objc private func fieldChanged() {
    // After the app has made room for the keyboard, and the field has its place.
    DispatchQueue.main.async { [weak self] in
      guard let self, let container, let field = container.focusedField else { return }
      let frame = field.convert(field.bounds, to: container)
      channel.invokeMethod("focused", arguments: [frame.minX, frame.minY, frame.maxX, frame.maxY].map(Double.init))
    }
  }
}

/// An error the app's callback threw, with its message when it's for the person to see.
struct CallFailed: LocalizedError {
  let errorDescription: String?
}

/// The first answer to a call, from whichever of the app, a timeout and a cancellation comes first.
private final class Answer: @unchecked Sendable {
  private let lock = NSLock()
  private var result: Result<JSONValue, any Error>?
  private var waiting: CheckedContinuation<JSONValue, any Error>?

  func finish(_ result: Result<JSONValue, any Error>) {
    let waiting = lock.withLock { () -> CheckedContinuation<JSONValue, any Error>? in
      guard self.result == nil else { return nil }
      self.result = result
      defer { self.waiting = nil }
      return self.waiting
    }
    waiting?.resume(with: result)
  }

  func value() async throws -> JSONValue {
    try await withCheckedThrowingContinuation { continuation in
      let result = lock.withLock { () -> Result<JSONValue, any Error>? in
        if self.result == nil { waiting = continuation }
        return self.result
      }
      if let result { continuation.resume(with: result) }
    }
  }
}
