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

  @State private var files: [PickedFile] = []
  @State private var pickingSource: CalmLensFileSource?
  @State private var busy = false
  @State private var errorMessage: String?
  @Environment(\.calmLensStyle) private var style
  @Environment(\.calmLensBaseURL) private var envBaseURL
  @Environment(\.calmLensCDNBaseURL) private var envCDNBaseURL
  @Environment(\.calmLensTransport) private var envTransport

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

  private var accepted: AcceptedTypes { AcceptedTypes(accept) }

  private var availableSources: [CalmLensFileSource] {
    accepted.available(CalmLensFileSource.allCases)
  }

  private var canSubmit: Bool {
    guard !busy else { return false }
    let trimmed = draftText.wrappedValue.trimmingCharacters(in: .whitespacesAndNewlines)
    return allowEmpty || !trimmed.isEmpty || !files.isEmpty
  }

  public var body: some View {
    VStack(alignment: .leading, spacing: 8) {
      if uploaderId != nil && humanCheck == nil { CalmLensHumanCheckHost(webCheck) }
      if attachmentsEnabled, !files.isEmpty {
        ScrollView(.horizontal, showsIndicators: false) {
          HStack(spacing: 8) {
            ForEach(files.indices, id: \.self) { index in
              let file = files[index]
              HStack(spacing: 4) {
                Text(file.name).font(.caption).lineLimit(1)
                Button {
                  let removed = files.remove(at: index)
                  removed.cleanup()
                } label: {
                  Image(systemName: "xmark.circle.fill")
                }
                .accessibilityLabel(messages.format("attachmentRemove", ["name": file.name]))
              }
              .padding(.horizontal, 8)
              .padding(.vertical, 4)
              .background(style.background, in: Capsule())
              .overlay(Capsule().strokeBorder(style.border))
            }
          }
        }
      }
      TextField(messages["label"], text: draftText, prompt: Text(placeholder), axis: .vertical)
        .lineLimit(2...)
        .textFieldStyle(.plain)
        .accessibilityIdentifier("composer.input")
      if let errorMessage {
        HStack(alignment: .firstTextBaseline, spacing: 6) {
          Image(systemName: "exclamationmark.circle")
            .font(.footnote)
            .foregroundStyle(style.danger)
            .accessibilityHidden(true)
          Text(errorMessage).font(.footnote).foregroundStyle(style.danger).accessibilityIdentifier("composer.error")
        }
      }
      HStack(spacing: 8) {
        if attachmentsEnabled {
          Menu {
            ForEach(availableSources, id: \.self) { source in
              Button {
                pickingSource = source
              } label: {
                Label(CalmLensMessages.uploader[PickerContent.label(source)], systemImage: PickerContent.symbol(source))
              }
            }
          } label: {
            Label(messages["attach"], systemImage: "paperclip")
          }
          .disabled(busy || (!multiple && !files.isEmpty) || files.count >= maxFiles)
          .accessibilityIdentifier("composer.attach")
        }
        if let maxLength {
          Text("\(draftText.wrappedValue.count)/\(maxLength)")
            .font(.caption)
            .foregroundStyle(style.muted)
        }
        Spacer()
        if let onCancel {
          Button(messages["cancel"], action: onCancel)
            .disabled(busy)
            .accessibilityIdentifier("composer.cancel")
        }
        Button(busy ? messages["submitting"] : messages["submit"]) {
          Task { await submit() }
        }
        .buttonStyle(.borderedProminent)
        .tint(style.accent)
        .foregroundStyle(style.accentText)
        .disabled(!canSubmit)
        .accessibilityIdentifier("composer.submit")
      }
    }
    .padding(10)
    .background(style.surface, in: RoundedRectangle(cornerRadius: style.radius))
    .overlay(RoundedRectangle(cornerRadius: style.radius).strokeBorder(errorMessage != nil ? style.dangerBorder : style.border).allowsHitTesting(false))
    .fileSources(
      $pickingSource,
      multiple: multiple,
      maxCount: max(1, maxFiles - files.count),
      types: accepted
    ) { picked in
      let limit = multiple ? maxFiles : 1
      if files.count + picked.count > limit {
        picked.forEach { $0.cleanup() }
        errorMessage = messages["tooManyAttachments"]
        return
      }
      if multiple { files += picked } else {
        files.forEach { $0.cleanup() }
        files = Array(picked.prefix(1))
      }
    }
  }

  private func submit() async {
    guard canSubmit else { return }
    busy = true
    errorMessage = nil
    defer { busy = false }
    let submittedText = draftText.wrappedValue
    let submittedFiles = files
    do {
      var assetIds: [String] = []
      if let uploaderId, !submittedFiles.isEmpty {
        let client = try CalmLensAppClient(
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
        for file in submittedFiles {
          let uploaded = try await file.withUpload { try await client.create($0) }
          assetIds.append(uploaded.id)
        }
      }
      try await onSubmit(ComposerSubmission(text: submittedText, files: submittedFiles, assetIds: assetIds))
      submittedFiles.forEach { $0.cleanup() }
      if clearOnSubmit {
        draftText.wrappedValue = ""
        files = []
      }
    } catch let error as CalmLensError {
      errorMessage = messages.has(error.code) ? messages.error(error.code) : messages["submitFailed"]
    } catch {
      errorMessage = error.localizedDescription
    }
  }
}
#endif
