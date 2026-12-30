#if canImport(SwiftUI)
// SwiftUI views, for Apple platforms only: the package builds on Linux for its server products.
import Foundation
import SwiftUI
import Testing
import UniformTypeIdentifiers
import ViewInspector

@testable import CalmLens
@testable import CalmLensUI

/// Replays the SDK contract's ui-cases.json (packages/sdk-contract/uiCases.ts) through the SwiftUI
/// views: each case's requests must be the ones it lists, in order, and each element must reach the
/// state it expects. The Android views and the JavaScript components replay the same cases.
@MainActor @Suite(.serialized) struct UICasesTests {
  nonisolated static let fixture = load("ui-cases.json")
  nonisolated static let messages = load("ui-messages.json")
  nonisolated static let cases = fixture["cases"]?.array ?? []
  /// How long a step may take. Waits end as soon as their condition holds, so this only bounds a
  /// failing case; CI's iOS simulators are far slower than a Mac, and the first case waits for the
  /// simulator's start and for the suites that share the main actor.
  nonisolated static let timeout: TimeInterval = 300
  /// How often a step looks before it gives up. Every suite shares the main actor, which can keep the
  /// view waiting for longer than `timeout`: time spent waiting for a turn isn't time the view had.
  nonisolated static let minimumLooks = 500

  nonisolated static func load(_ name: String) -> JSONValue {
    guard let url = Bundle.module.url(forResource: name, withExtension: nil, subdirectory: "Resources"),
      let data = try? Data(contentsOf: url), let value = JSONValue.parse(data)
    else { fatalError("\(name) is missing") }
    return value
  }

  @Test(arguments: cases.map { $0["name"]!.string! }) func replays(_ name: String) async throws {
    let c = try #require(Self.cases.first { $0["name"]?.string == name })
    let props = c["props"]?.object ?? [:]
    let baseURL = Self.fixture["baseUrl"]!.string!
    let script = Script(c["exchanges"]?.array ?? [])
    let checks = Checks()
    let token = props.string("humanCheckToken")
    let humanCheck = HumanCheckClosure { required in
      await checks.add(required)
      guard let token else { throw CalmLensError(code: "test/unexpected-human-check", message: "This case runs no human check") }
      return token
    }
    let picker = Picker()
    let choices = Choices()
    let player = FakePlayer()
    let liveSocket = LiveSocket()
    await HumanPasses.shared.reset()

    let app = AppAnswers(props)
    // Draws the case's view again with other props, as an app does with new data.
    var redraw: (([String: JSONValue]) -> AnyView)?
    var shown = props
    var view: AnyView
    var listening: Task<Void, Never>?
    defer { listening?.cancel() }
    switch c["view"]?.string {
    case "comments":
      let model = CommentsModel(projectId: props.string("projectId")!, thread: props.string("thread")!, baseURL: baseURL, humanCheck: humanCheck,
        transport: script, liveTransport: liveSocket)
      listening = Task { await model.run(props.string("authorToken"), live: true) }
      view = AnyView(CommentsContent(model: model, messages: .comments, imageLoader: NoImages()))
    case "uploader":
      let client = try CalmLensAppClient(uploaderId: props.string("uploaderId")!, token: props.string("uploadToken"), baseURL: baseURL,
        humanCheck: humanCheck, transport: script, retryBaseDelay: 0)
      let model = UploaderModel(client: client, onUploaded: { _ in }, onRejected: { _ in })
      view = AnyView(UploaderContent(model: model, messages: .uploader, multiple: false) {
        Task { model.add(await picker.pick(from: .files, multiple: false, accept: [.item])) }
      })
    case "asset":
      let fresh = props.string("freshSrc")
      let model = AssetModel(src: props.string("src")!, claims: nil, transport: script,
        onExpired: fresh.map { address in { @Sendable in address } })
      Task { await model.load() }
      view = AnyView(AssetContent(model: model, alt: props.string("alt"), options: AssetView.Options(), messages: .uploader,
        imageLoader: NoImages(), onOpen: { _ in }, player: props["player"]?.bool == true ? { player.play($0) } : nil))
    case "picker":
      let fresh = props.string("freshPickerToken")
      let client = try CalmLensPickerClient(projectId: props.string("projectId")!, token: props.string("pickerToken"),
        getToken: fresh.map { token in { @Sendable in token } }, baseURL: baseURL, transport: script)
      let uploaderId = props.string("uploaderId")
      let uploader = try uploaderId.map {
        try CalmLensAppClient(uploaderId: $0, token: props.string("uploadToken"), projectId: props.string("projectId"),
          baseURL: baseURL, humanCheck: humanCheck, transport: script, retryBaseDelay: 0)
      }
      let model = PickerModel(client: client, multiple: props["multiple"]?.bool ?? false, maxSelected: props["maxSelected"]?.double.map { Int($0) },
        accept: props.string("accept"), folderId: props.string("folderId"), uploads: uploaderId != nil, uploader: uploader,
        sources: uploaderId == nil ? [] : CalmLensFileSource.allCases, onSelect: { choices.chosen = $0.map(\.id) },
        onCancel: props["cancellable"]?.bool == true ? { choices.cancelled += 1 } : nil, onSelectionChange: nil)
      await model.loadIfNeeded()
      view = AnyView(PickerContent(model: model, messages: .uploader, imageLoader: NoImages()) { source in
        Task { model.upload(await picker.pick(from: source, multiple: model.multiple, accept: model.types.contentTypes)) }
      })
    case "chat":
      let model = ChatModel()
      redraw = { props in
        var chat = ChatConfiguration(items: props.array("items").compactMap(ChatItem.init(json:)), hasOlder: props["hasOlder"]?.bool ?? false,
          typing: props.array("typing").compactMap(\.string), disabled: props["disabled"]?.bool ?? false, messages: .chat)
        if app.has("onSend") { chat.onSend = { try app.call("onSend", ["text": .string($0.text)]) } }
        if app.has("onRetry") { chat.onRetry = { try app.call("onRetry", ["id": .string($0.id)]) } }
        if app.has("onReveal") { chat.onReveal = { try app.call("onReveal", ["id": .string($0.id)]).map(ChatRevealed.init(json:)) } }
        if app.has("onReport") { chat.onReport = { _ = try? app.call("onReport", ["id": .string($0.id)]) } }
        if app.has("onReact") {
          chat.onReact = { try app.call("onReact", ["id": .string($0.id), "emoji": $1.map(JSONValue.string) ?? .null]) }
        }
        if props["reactionChoices"] != nil { chat.reactionChoices = props.array("reactionChoices").compactMap(ChatReactionChoice.init(json:)) }
        if app.has("onLoadOlder") { chat.onLoadOlder = { try app.call("onLoadOlder", [:]) } }
        if app.has("onTyping") { chat.onTyping = { _ = try? app.call("onTyping", [:]) } }
        chat.composer = CalmLensChat.composer(ChatComposerOptions(), chat)
        return AnyView(ChatContent(model: model, configuration: chat, imageLoader: NoImages()))
      }
      view = redraw!(props)
    case "report":
      let reasons = props["reasons"]?.array?.compactMap(ReportReason.init(json:)) ?? ReportReason.defaults()
      view = AnyView(ReportContent(model: ReportModel(), configuration: ReportConfiguration(subject: props.string("subject"), reasons: reasons,
        noteMaxLength: 1000, messages: .report, onReport: {
          try app.call("onReport", ["reason": .string($0.reason), "note": .string($0.note), "subject": $0.subject.map(JSONValue.string) ?? .null])
        }, onClose: { _ = try? app.call("onClose", [:]) })))
    case "photos":
      let model = PhotoEditorModel(client: try CalmLensAppClient(uploaderId: props.string("uploaderId")!, token: props.string("uploadToken"),
        baseURL: baseURL, humanCheck: humanCheck, transport: script, retryBaseDelay: 0))
      redraw = { props in
        var editor = PhotoEditorConfiguration(photos: props.array("photos").compactMap(EditorPhoto.init(json:)),
          maxPhotos: props["maxPhotos"]?.int ?? 6, disabled: false, messages: .photos, uploaderMessages: .uploader)
        if app.has("onAdd") { editor.onAdd = { try app.call("onAdd", ["assetId": .string($0.assetId)]) } }
        if app.has("onRemove") { editor.onRemove = { try app.call("onRemove", ["id": .string($0.id)]) } }
        if app.has("onReorder") { editor.onReorder = { try app.call("onReorder", ["ids": .array($0.map(JSONValue.string))]) } }
        let configuration = editor
        return AnyView(PhotoEditorContent(model: model, uploads: model.uploads, configuration: configuration, imageLoader: NoImages()) {
          Task { model.add(await picker.pick(from: .photos, multiple: true, accept: [.image]), configuration) }
        })
      }
      view = redraw!(props)
    case "queue":
      let model = ReviewQueueModel()
      let queue = ReviewQueueConfiguration(
        decisions: props["decisions"]?.array?.compactMap { $0.string.flatMap(ReviewQueueDecision.init(rawValue:)) } ?? ReviewQueueDecision.allCases,
        coverMedia: true, noteMaxLength: 1499, messages: .queue,
        load: { ReviewQueuePage(json: try app.call("load", ["cursor": $0.map(JSONValue.string) ?? .null]) ?? .null) },
        onDecide: {
          try app.call("onDecide", ["id": .string($0.id), "decision": .string($1.decision.rawValue), "note": .string($1.note)])
        })
      Task { await model.start(queue) }
      view = AnyView(ReviewQueueContent(model: model, configuration: queue, imageLoader: NoImages()))
    default:
      Issue.record("Unknown view in \(name)")
      return
    }

    for step in c["steps"]?.array ?? [] {
      if let mismatch = script.mismatch { Issue.record("\(mismatch)"); return }
      if let want = step["expect"] {
        try await expect(view, want, script)
      } else if let id = step["tap"]?.string {
        let found = try await waitFor(view, "\(id) to be enabled", script) { element in element.map { !$0.isDisabled() } ?? false }(id)
        try found.button().tap()
      } else if let typed = step["type"] {
        let id = typed["id"]!.string!
        let found = try await waitFor(view, "\(id) to exist", script) { $0 != nil }(id)
        try found.textField().setInput(typed["text"]!.string!)
      } else if let changes = step["set"]?.object {
        shown.merge(changes) { $1 }
        guard let redraw else { Issue.record("\(name) can't be given new props"); return }
        view = redraw(shown)
      } else if let called = step["called"] {
        let callback = called["callback"]!.string!
        try await waitUntil("\(callback) to be called as \(called), not \(app.calls[callback] ?? [])", script) {
          let calls = app.calls[callback] ?? []
          return (called["times"]?.int.map { $0 == calls.count } ?? true) && (called["with"].map { $0 == calls.last } ?? true)
        }
      } else if let live = step["live"] {
        try await waitUntil("the live connection", script) { liveSocket.url != nil }
        let url = try #require(URLComponents(url: liveSocket.url!, resolvingAgainstBaseURL: false))
        #expect(url.percentEncodedPath == live["path"]!.string!, "live connection path")
        let wantedQuery = live["query"]!.array!.map { "\($0.array![0].string!)=\($0.array![1].string!)" }.sorted()
        #expect((url.queryItems ?? []).map { "\($0.name)=\($0.value ?? "")" }.sorted() == wantedQuery, "live connection query")
        #expect(url.scheme == "wss", "live connection scheme")
        liveSocket.send(String(decoding: live["message"]!.jsonData, as: UTF8.self))
      } else if let failure = step["playerFails"] {
        let found = try await waitFor(view, "the player", script) { $0 != nil }("asset.player")
        _ = found
        let source = try #require(player.source, "no player was shown")
        source.failed(MediaPlayback(position: failure["position"]!.double!, playing: failure["playing"]!.bool!))
      } else if let ids = step["chosen"]?.array {
        let want = ids.compactMap(\.string)
        try await waitUntil("the picker to choose \(want)", script) { choices.chosen == want }
      } else if let times = step["cancelled"]?.double {
        try await waitUntil("the picker to cancel \(Int(times)) times", script) { choices.cancelled == Int(times) }
      } else if let files = step["pick"]?.array {
        picker.queue(files.map {
          PickedFile(name: $0["name"]!.string!, contentType: $0["contentType"]!.string!, data: Data(base64Encoded: $0["bytesBase64"]!.string!)!)
        })
      } else {
        Issue.record("Unknown step \(step)")
      }
    }
    // Requests still in flight on a slow simulator arrive before the count is checked, and the
    // short pause after them catches any the case doesn't list.
    try? await waitUntil("every request", script) { script.index >= script.expected }
    try await Task.sleep(nanoseconds: 50_000_000)
    #expect(script.mismatch == nil, "\(script.mismatch ?? "")")
    #expect(script.index == script.expected, "requests sent")
    let wanted = c["humanChecks"]?.array?.map { ($0["mode"]!.string!, $0["action"]!.string!) } ?? []
    let actual = await checks.all.map { ($0.mode, $0.action) }
    #expect(actual.count == wanted.count && zip(actual, wanted).allSatisfy { $0.0 == $1.0 && $0.1 == $1.1 }, "human checks")
  }

  typealias Element = InspectableView<ViewType.ClassifiedView>

  private func find(_ view: AnyView, _ id: String) -> Element? {
    try? view.inspect().find(viewWithAccessibilityIdentifier: id)
  }

  /// Polls until `condition` holds for the element with the id, letting the views' tasks run.
  private func waitFor(_ view: AnyView, _ what: String, _ script: Script, _ condition: @escaping (Element?) -> Bool)
    -> (String) async throws -> Element
  {
    { id in
      let deadline = Date().addingTimeInterval(Self.timeout)
      var looks = 0
      while Date() < deadline || looks < Self.minimumLooks {
        looks += 1
        if let mismatch = script.mismatch { throw Failure(description: mismatch) }
        let found = self.find(view, id)
        if condition(found), let found { return found }
        try await Task.sleep(nanoseconds: 10_000_000)
      }
      throw Failure(description: "Timed out waiting for \(what)")
    }
  }

  /// Polls until `condition` holds, letting the views' tasks run.
  private func waitUntil(_ what: String, _ script: Script, _ condition: () -> Bool) async throws {
    let deadline = Date().addingTimeInterval(Self.timeout)
    var looks = 0
    while Date() < deadline || looks < Self.minimumLooks {
      looks += 1
      if let mismatch = script.mismatch { throw Failure(description: mismatch) }
      if condition() { return }
      try await Task.sleep(nanoseconds: 10_000_000)
    }
    throw Failure(description: "Timed out waiting for \(what)")
  }

  /// What the media picker gave the app.
  @MainActor final class Choices {
    var chosen: [String]?
    var cancelled = 0
  }

  /// The app's side of a view on its own data: records each callback and gives the case's answers.
  @MainActor final class AppAnswers {
    struct Refusal: LocalizedError { let errorDescription: String? }

    private(set) var calls: [String: [JSONValue]] = [:]
    private let callbacks: [String]
    private let answers: JSONValue?

    init(_ props: [String: JSONValue]) {
      callbacks = props.array("callbacks").compactMap(\.string)
      answers = props["answers"]
    }

    /// Whether the app gave the view this callback.
    func has(_ callback: String) -> Bool { callbacks.contains(callback) }

    @discardableResult func call(_ callback: String, _ payload: [String: JSONValue]) throws -> JSONValue? {
      calls[callback, default: []].append(.object(payload))
      let given = answers?[callback]?.array ?? []
      let index = calls[callback]!.count - 1
      guard given.indices.contains(index) else { return nil }
      if let failure = given[index]["fails"] { throw Refusal(errorDescription: failure.string) }
      return given[index]["returns"]
    }
  }

  struct Failure: Error, CustomStringConvertible { let description: String }

  private func expect(_ view: AnyView, _ want: JSONValue, _ script: Script) async throws {
    let id = want["id"]!.string!
    let exists = want["exists"]?.bool
    var last = "missing"
    let deadline = Date().addingTimeInterval(Self.timeout)
    var looks = 0
    while Date() < deadline || looks < Self.minimumLooks {
      looks += 1
      if let mismatch = script.mismatch { throw Failure(description: mismatch) }
      if let found = find(view, id) {
        let state = State(found)
        last = "\(state)"
        if exists != false && matches(state, want) { return }
        if exists == false { last = "present" }
      } else {
        last = "missing"
        if exists == false { return }
      }
      try await Task.sleep(nanoseconds: 10_000_000)
    }
    Issue.record("\(id): wanted \(want), found \(last)")
  }

  private func matches(_ state: State, _ want: JSONValue) -> Bool {
    (want["text"] == nil || state.text == text(want["text"]!)) && (want["label"] == nil || state.label == text(want["label"]!))
      && (want["value"] == nil || state.value == want["value"]!.string) && (want["enabled"] == nil || state.enabled == want["enabled"]!.bool)
      && (want["selected"] == nil || state.selected == want["selected"]!.bool)
  }

  /// What the contract reads of an element: its text, accessible label, value and state.
  struct State: CustomStringConvertible {
    let text: String
    let label: String
    let value: String
    let enabled: Bool
    let selected: Bool

    @MainActor init(_ element: Element) {
      let shown = (try? element.text().string()) ?? (try? element.button().labelView().text().string())
        ?? (try? element.link().labelView().text().string())
        ?? (try? element.button().labelView().find(ViewType.Text.self).string())
        // A view that VoiceOver reads as one, such as a message's reactions.
        ?? element.findAll(ViewType.Text.self).compactMap { try? $0.string() }.joined(separator: " ")
      let input = try? element.textField().input()
      text = shown ?? ""
      label = (try? element.accessibilityLabel().string()) ?? shown ?? ""
      value = input ?? (try? element.accessibilityValue().string()) ?? shown ?? ""
      enabled = !element.isDisabled()
      selected = (try? element.accessibilityTraits().contains(.isSelected)) ?? false
    }

    var description: String { "text=\(text) label=\(label) value=\(value) enabled=\(enabled) selected=\(selected)" }
  }

  /// An instant as the views show it: the device's medium date and short time.
  private func date(_ want: JSONValue) -> String? {
    want["date"]?.double.map { Date(timeIntervalSince1970: $0 / 1000).formatted(date: .abbreviated, time: .shortened) }
  }

  private func text(_ want: JSONValue) -> String {
    if let literal = want["literal"]?.string { return literal }
    if let date = date(want) { return date }
    let key = want["message"]!.string!
    let dot = key.firstIndex(of: ".")!
    let message = Self.messages[String(key[..<dot])]![String(key[key.index(after: dot)...])]!.string!
    let values = (want["values"]?.object ?? [:]).mapValues { value -> CustomStringConvertible in
      date(value) ?? value.double.map { Int($0) as CustomStringConvertible } ?? (value.string ?? "")
    }
    return CalmLensMessages.fill(message, values)
  }

  actor Checks {
    var all: [HumanCheckRequired] = []
    func add(_ required: HumanCheckRequired) { all.append(required) }
  }

  final class Picker: CalmLensFilePicker, @unchecked Sendable {
    private let lock = NSLock()
    private var picks: [[PickedFile]] = []
    func queue(_ files: [PickedFile]) { lock.withLock { picks.append(files) } }
    func pick(from source: CalmLensFileSource, multiple: Bool, accept: [UTType]) async -> [PickedFile] {
      lock.withLock { picks.isEmpty ? [] : picks.removeFirst() }
    }
  }

  /// The app's player: shows what it plays and where it resumes, and keeps the source to fail it.
  @MainActor final class FakePlayer {
    var source: CalmLensMediaSource?

    func play(_ source: CalmLensMediaSource) -> AnyView {
      self.source = source
      return AnyView(VStack {
        Text(source.url.absoluteString).accessibilityIdentifier("asset.player")
        if let resume = source.resumeFrom { Text("\(Int(resume.position))").accessibilityIdentifier("asset.player.resume") }
      })
    }
  }

  /// The thread's live connection: keeps the URL the view opened and sends it the case's messages.
  final class LiveSocket: CalmLensLiveTransport, @unchecked Sendable {
    private let lock = NSLock()
    private var opened: URL?
    private var continuation: AsyncThrowingStream<String, any Error>.Continuation?

    var url: URL? { lock.withLock { opened } }

    func connect(_ url: URL, headers: [String: String]) -> AsyncThrowingStream<String, any Error> {
      AsyncThrowingStream { continuation in
        lock.withLock {
          opened = url
          self.continuation = continuation
        }
      }
    }

    func send(_ message: String) { _ = lock.withLock { continuation }?.yield(message) }
  }

  struct NoImages: CalmLensImageLoader {
    func load(_ url: URL) async -> Image? { nil }
  }

  /// Answers each request with the case's next exchange, after checking it is the one expected.
  final class Script: CalmLensTransport, @unchecked Sendable {
    private let lock = NSLock()
    private let exchanges: [JSONValue]
    private var position = 0
    private var firstMismatch: String?

    init(_ exchanges: [JSONValue]) { self.exchanges = exchanges }

    var expected: Int { exchanges.count }
    var index: Int { lock.withLock { position } }
    var mismatch: String? { lock.withLock { firstMismatch } }

    func send(_ request: HTTPRequest) async throws -> HTTPResponse {
      try lock.withLock {
        if let problem = check(request) {
          if firstMismatch == nil { firstMismatch = problem }
          throw URLError(.cannotConnectToHost)
        }
        let response = exchanges[position - 1]["response"]!
        return HTTPResponse(status: response["status"]!.int!, headers: ["content-type": "application/json"],
          body: response["body"].map(\.jsonData) ?? Data())
      }
    }

    private func check(_ request: HTTPRequest) -> String? {
      guard position < exchanges.count else { return "request \(position + 1) wasn't expected: \(request.method) \(request.url)" }
      let want = exchanges[position]["request"]!
      position += 1
      let components = URLComponents(url: request.url, resolvingAgainstBaseURL: false)!
      let sent = "\(request.method) \(components.percentEncodedPath)"
      let wanted = "\(want["method"]!.string!) \(want["path"]!.string!)"
      if sent != wanted { return "request \(position): \(sent) is not \(wanted)" }
      if let query = want["query"]?.array {
        let wantedQuery = query.map { "\($0.array![0].string!)=\($0.array![1].string!)" }.sorted()
        let sentQuery = (components.queryItems ?? []).map { "\($0.name)=\($0.value ?? "")" }.sorted()
        if wantedQuery != sentQuery { return "request \(position): query \(sentQuery) is not \(wantedQuery)" }
      }
      for (name, value) in want["headers"]?.object ?? [:] {
        let actual = request.header(name)
        if value["$absent"] != nil {
          if actual != nil { return "request \(position): header \(name) is \(actual!)" }
        } else if actual != value.string {
          return "request \(position): header \(name) is \(actual ?? "nil"), not \(value.string ?? "")"
        }
      }
      if let json = want["json"], JSONValue.parse(request.body ?? Data()) != json {
        return "request \(position): body \(String(decoding: request.body ?? Data(), as: UTF8.self)) is not \(json)"
      }
      return nil
    }
  }
}
#endif
