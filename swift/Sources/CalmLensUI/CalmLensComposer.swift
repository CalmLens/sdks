#if canImport(SwiftUI)
// SwiftUI views, for Apple platforms only: the package builds on Linux for its server products.
#if canImport(CalmLens)
  import CalmLens
#endif
import SwiftUI
import UniformTypeIdentifiers

/// What a submitted ``CalmLensComposer`` sends or returns.
public struct ComposerSubmission: Sendable {
  public let text: String
  public let files: [PickedFile]
  public let assetIds: [String]
}

/// A native text and media composer for posts, messages, and forms. Uploads attachments directly
/// through an uploader when `uploaderId` is given, or hands text and files to `onSubmit`.
public struct CalmLensComposer: View {
  @StateObject private var webCheck: WebViewHumanCheck
  @Binding private var text: String
  @State private var internalText: String
  private let usesExternalBinding: Bool
  private let placeholder: String
  private let maxLength: Int?
  private let allowEmpty: Bool
  private let clearOnSubmit: Bool
  private let accept: String?
  private let multiple: Bool
  private let maxFiles: Int
  private let attachmentsEnabled: Bool
  private let uploaderId: String?
  private let token: String?
  private let getToken: (@Sendable () async throws -> String)?
  private let tokenURL: String?
  private let projectId: String?
  private let baseURL: String?
  private let cdnBaseURL: String?
  private let humanCheck: (any HumanCheck)?
  private let transport: (any CalmLensTransport)?
  private let messages: CalmLensMessages
  private let onSubmit: @Sendable (ComposerSubmission) async throws -> Void
  private let onCancel: (() -> Void)?

  @StateObject private var model = ComposerModel()
  @Environment(\.calmLensBaseURL) private var envBaseURL
  @Environment(\.calmLensCDNBaseURL) private var envCDNBaseURL
  @Environment(\.calmLensTransport) private var envTransport

  /// - Parameter accept: the file types to offer, comma-separated: asset types, MIME types or extensions, such as `image,video/mp4,.pdf`
  public init(
    text: Binding<String>? = nil,
    defaultValue: String = "",
    placeholder: String? = nil,
    maxLength: Int? = nil,
    allowEmpty: Bool = false,
    clearOnSubmit: Bool = true,
    accept: String? = "image/*,video/*",
    multiple: Bool = true,
    maxFiles: Int = 4,
    attachments: Bool = true,
    uploaderId: String? = nil,
    token: String? = nil,
    getToken: (@Sendable () async throws -> String)? = nil,
    tokenURL: String? = nil,
    projectId: String? = nil,
    baseURL: String? = nil,
    cdnBaseURL: String? = nil,
    humanCheck: (any HumanCheck)? = nil,
    transport: (any CalmLensTransport)? = nil,
    messages: CalmLensMessages = .composer,
    onCancel: (() -> Void)? = nil,
    onSubmit: @escaping @Sendable (ComposerSubmission) async throws -> Void
  ) {
    _webCheck = StateObject(wrappedValue: WebViewHumanCheck(cdnBaseURL: cdnBaseURL ?? WebViewHumanCheck.defaultCDNBaseURL, projectId: projectId))
    if let text {
      _text = text
      _internalText = State(initialValue: text.wrappedValue)
      usesExternalBinding = true
    } else {
      _text = .constant("")
      _internalText = State(initialValue: defaultValue)
      usesExternalBinding = false
    }
    self.placeholder = placeholder ?? messages["placeholder"]
    self.maxLength = maxLength
    self.allowEmpty = allowEmpty
    self.clearOnSubmit = clearOnSubmit
    self.accept = accept
    self.multiple = multiple
    self.maxFiles = max(1, maxFiles)
    self.attachmentsEnabled = attachments
    self.uploaderId = uploaderId
    self.token = token
    self.getToken = getToken
    self.tokenURL = tokenURL
    self.projectId = projectId
    self.baseURL = baseURL
    self.cdnBaseURL = cdnBaseURL
    self.humanCheck = humanCheck
    self.transport = transport
    self.messages = messages
    self.onCancel = onCancel
    self.onSubmit = onSubmit
  }

  private var draftText: Binding<String> {
    Binding(
      get: { usesExternalBinding ? text : internalText },
      set: { next in
        let clamped = maxLength.map { String(next.prefix($0)) } ?? next
        if usesExternalBinding { text = clamped }
        internalText = clamped
      }
    )
  }

  public var body: some View {
    VStack(alignment: .leading, spacing: 0) {
      if uploaderId != nil && humanCheck == nil { CalmLensHumanCheckHost(webCheck) }
      ComposerContent(model: model, text: draftText, configuration: configuration)
    }
  }

  private var configuration: ComposerConfiguration {
    var configuration = ComposerConfiguration(messages: messages, onSubmit: onSubmit)
    configuration.placeholder = placeholder
    configuration.maxLength = maxLength
    configuration.allowEmpty = allowEmpty
    configuration.clearOnSubmit = clearOnSubmit
    configuration.accept = accept
    configuration.multiple = multiple
    configuration.maxFiles = maxFiles
    configuration.attachments = attachmentsEnabled
    configuration.onCancel = onCancel
    if let uploaderId {
      configuration.client = {
        try CalmLensAppClient(
          uploaderId: uploaderId,
          token: token,
          getToken: getToken,
          tokenURL: tokenURL,
          projectId: projectId,
          baseURL: baseURL ?? envBaseURL,
          cdnBaseURL: cdnBaseURL ?? envCDNBaseURL,
          humanCheck: humanCheck ?? webCheck,
          transport: transport ?? envTransport
        )
      }
    }
    return configuration
  }
}

/// What a composer takes and does, for ``CalmLensComposer`` and the chat's message box.
struct ComposerConfiguration {
  var messages: CalmLensMessages
  var label: String
  var placeholder: String
  var submitLabel: String
  var submittingLabel: String
  var submitFailed: String
  var maxLength: Int?
  var allowEmpty = false
  var clearOnSubmit = true
  var accept: String?
  var multiple = true
  var maxFiles = 4
  var attachments = true
  var enabled = true
  /// Shown when there's nothing to send. Without it the button is disabled until there is.
  var emptyMessage: String?
  /// One row, as in a chat.
  var inline = false
  /// Uploads the files before `onSubmit`, when there's an uploader.
  var client: (() throws -> CalmLensAppClient)?
  var onCancel: (() -> Void)?
  var onError: ((any Error) -> Void)?
  var onSubmit: @MainActor (ComposerSubmission) async throws -> Void

  init(messages: CalmLensMessages, onSubmit: @escaping @MainActor (ComposerSubmission) async throws -> Void) {
    self.messages = messages
    self.onSubmit = onSubmit
    label = messages["label"]
    placeholder = messages["placeholder"]
    submitLabel = messages["submit"]
    submittingLabel = messages["submitting"]
    submitFailed = messages["submitFailed"]
  }
}

@MainActor
final class ComposerModel: ObservableObject {
  @Published private(set) var files: [PickedFile] = []
  @Published private(set) var busy = false
  @Published private(set) var errorMessage: String?

  func isEmpty(_ text: String) -> Bool { text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty && files.isEmpty }

  func canSubmit(_ text: String, _ configuration: ComposerConfiguration) -> Bool {
    configuration.enabled && !busy && (configuration.allowEmpty || configuration.emptyMessage != nil || !isEmpty(text))
  }

  func remove(at index: Int) {
    guard files.indices.contains(index) else { return }
    files.remove(at: index).cleanup()
  }

  func add(_ picked: [PickedFile], _ configuration: ComposerConfiguration) {
    let limit = configuration.multiple ? configuration.maxFiles : 1
    if files.count + picked.count > limit {
      picked.forEach { $0.cleanup() }
      errorMessage = configuration.messages["tooManyAttachments"]
      return
    }
    errorMessage = nil
    files += picked
  }

  func submit(_ text: Binding<String>, _ configuration: ComposerConfiguration) async {
    guard canSubmit(text.wrappedValue, configuration) else { return }
    if !configuration.allowEmpty, isEmpty(text.wrappedValue), let emptyMessage = configuration.emptyMessage {
      errorMessage = emptyMessage
      announce(emptyMessage)
      return
    }
    busy = true
    errorMessage = nil
    defer { busy = false }
    let submittedText = text.wrappedValue
    let submittedFiles = files
    do {
      var assetIds: [String] = []
      if let makeClient = configuration.client, !submittedFiles.isEmpty {
        let client = try makeClient()
        for file in submittedFiles {
          let uploaded = try await file.withUpload { try await client.create($0) }
          assetIds.append(uploaded.id)
        }
      }
      try await configuration.onSubmit(ComposerSubmission(text: submittedText, files: submittedFiles, assetIds: assetIds))
      submittedFiles.forEach { $0.cleanup() }
      if configuration.clearOnSubmit {
        text.wrappedValue = ""
        files = []
      }
    } catch {
      let failure = failureText(error, configuration.messages, fallback: configuration.submitFailed)
      errorMessage = failure
      announce(failure)
      configuration.onError?(error)
    }
  }
}

struct ComposerContent: View {
  @ObservedObject var model: ComposerModel
  @Binding var text: String
  let configuration: ComposerConfiguration

  @State private var pickingSource: CalmLensFileSource?
  @Environment(\.calmLensStyle) private var style
  @Environment(\.calmLensIcons) private var icons

  private var accepted: AcceptedTypes { AcceptedTypes(configuration.accept) }

  var body: some View {
    VStack(alignment: .leading, spacing: 8) {
      if configuration.attachments, !model.files.isEmpty { chosenFiles }
      if configuration.inline {
        if let error = model.errorMessage { ProblemText(error, id: "composer.error") }
        HStack(alignment: .bottom, spacing: 8) {
          if configuration.attachments { attachMenu.labelStyle(.iconOnly).padding(.vertical, 8) }
          input(lines: 1...6)
            .padding(.horizontal, 14)
            .padding(.vertical, 9)
            .background(style.surface, in: RoundedRectangle(cornerRadius: 20))
            .overlay(RoundedRectangle(cornerRadius: 20)
              .strokeBorder(model.errorMessage != nil ? style.dangerBorder : style.border).allowsHitTesting(false))
          sendButton
        }
      } else {
        input(lines: 2...12)
        if let error = model.errorMessage { ProblemText(error, id: "composer.error") }
        HStack(spacing: 8) {
          if configuration.attachments { attachMenu }
          if let maxLength = configuration.maxLength {
            Text("\(text.count)/\(maxLength)").font(.caption).foregroundStyle(style.muted)
          }
          Spacer()
          if let onCancel = configuration.onCancel {
            Button(configuration.messages["cancel"], action: onCancel)
              .disabled(model.busy)
              .accessibilityIdentifier("composer.cancel")
          }
          Button(model.busy ? configuration.submittingLabel : configuration.submitLabel, action: submit)
            .buttonStyle(.borderedProminent)
            .tint(style.accent)
            .foregroundStyle(style.accentText)
            .disabled(!model.canSubmit(text, configuration))
            .accessibilityIdentifier("composer.submit")
        }
      }
    }
    .padding(configuration.inline ? 0 : 10)
    .background(configuration.inline ? .clear : style.surface, in: RoundedRectangle(cornerRadius: style.radius))
    .overlay {
      if !configuration.inline {
        RoundedRectangle(cornerRadius: style.radius)
          .strokeBorder(model.errorMessage != nil ? style.dangerBorder : style.border).allowsHitTesting(false)
      }
    }
    .fileSources($pickingSource, multiple: configuration.multiple, maxCount: max(1, configuration.maxFiles - model.files.count),
      types: accepted) { model.add($0, configuration) }
  }

  private func submit() { Task { await model.submit($text, configuration) } }

  private func input(lines: ClosedRange<Int>) -> some View {
    TextField(configuration.label, text: $text, prompt: Text(configuration.placeholder), axis: .vertical)
      .lineLimit(lines)
      .textFieldStyle(.plain)
      .foregroundStyle(style.text)
      .disabled(!configuration.enabled)
      .accessibilityIdentifier("composer.input")
  }

  private var sendButton: some View {
    Button(action: submit) {
      ZStack {
        if model.busy { ProgressView().controlSize(.small) } else { IconView(icons.send).fontWeight(.semibold) }
      }
      .frame(width: 38, height: 38)
      .foregroundStyle(style.accentText)
      .background(style.accent, in: Circle())
    }
    .buttonStyle(.plain)
    .disabled(!model.canSubmit(text, configuration))
    .accessibilityLabel(model.busy ? configuration.submittingLabel : configuration.submitLabel)
    .accessibilityIdentifier("composer.submit")
  }

  private var attachMenu: some View {
    Menu {
      ForEach(accepted.available(CalmLensFileSource.allCases), id: \.self) { source in
        Button {
          pickingSource = source
        } label: {
          Label { Text(CalmLensMessages.uploader[PickerContent.label(source)]) } icon: { icons.source(source) }
        }
      }
    } label: {
      Label { Text(configuration.messages["attach"]) } icon: { IconView(icons.attach) }
    }
    .disabled(!configuration.enabled || model.busy || model.files.count >= (configuration.multiple ? configuration.maxFiles : 1))
    .accessibilityIdentifier("composer.attach")
  }

  private var chosenFiles: some View {
    ScrollView(.horizontal, showsIndicators: false) {
      HStack(spacing: 8) {
        ForEach(model.files.indices, id: \.self) { index in
          let file = model.files[index]
          HStack(spacing: 4) {
            Text(file.name).font(.caption).lineLimit(1)
            Button { model.remove(at: index) } label: { IconView(icons.remove, size: 10).padding(4).contentShape(Rectangle()) }
              .disabled(model.busy)
              .accessibilityLabel(configuration.messages.format("attachmentRemove", ["name": file.name]))
          }
          .padding(.horizontal, 8)
          .padding(.vertical, 4)
          .background(style.background, in: Capsule())
          .overlay(Capsule().strokeBorder(style.border))
        }
      }
    }
  }
}
#endif
