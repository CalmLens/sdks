#if canImport(SwiftUI)
// SwiftUI views, for Apple platforms only: the package builds on Linux for its server products.
#if canImport(CalmLens)
  import CalmLens
#endif
import SwiftUI

/// A reason to choose in a ``CalmLensReportDialog``.
public struct ReportReason: Sendable, Equatable, Identifiable {
  public var id: String
  public var label: String
  /// Asks for more detail before the report can be sent.
  public var noteRequired: Bool

  public init(id: String, label: String, noteRequired: Bool = false) {
    self.id = id
    self.label = label
    self.noteRequired = noteRequired
  }

  /// The usual reasons, worded by `messages`.
  public static func defaults(_ messages: CalmLensMessages = .report) -> [ReportReason] {
    ["harassment", "hate", "sexual", "violence", "selfHarm", "scam", "fake", "other"].map {
      ReportReason(id: $0, label: messages[$0], noteRequired: $0 == "other")
    }
  }
}

/// What someone reported.
public struct ReportSubmission: Sendable, Equatable {
  /// The chosen reason's `id`.
  public let reason: String
  /// What the reader added, or an empty string.
  public let note: String
  /// What's being reported, as the view was given it.
  public let subject: String?
}

/// Where someone says what's wrong with a post, a message or a person. Present it as a sheet with
/// `calmLensReportDialog(isPresented:)`, or place it in a screen of your own.
///
/// Accessibility identifiers follow the SDK's UI contract: `report.reason.<id>`, `report.note`,
/// `report.error`, `report.submit`, `report.cancel` and `report.close`.
public struct CalmLensReportDialog: View {
  @StateObject private var model = ReportModel()
  private let configuration: ReportConfiguration

  /// - Parameters:
  ///   - subject: what's being reported, such as an asset ID. It's passed back to `onReport`
  ///   - reasons: your own reasons, in place of the usual ones
  ///   - noteMaxLength: the longest note, in characters
  ///   - onReport: sends the report through your server. An error keeps the form and shows its description
  ///   - onClose: the reader pressed Cancel or Close. Dismiss the view here
  public init(subject: String? = nil, reasons: [ReportReason]? = nil, noteMaxLength: Int = 1000, messages: CalmLensMessages = .report,
    onReport: @escaping @MainActor (ReportSubmission) async throws -> Void, onClose: @escaping @MainActor () -> Void,
    onError: (@MainActor (any Error) -> Void)? = nil)
  {
    configuration = ReportConfiguration(subject: subject, reasons: reasons ?? ReportReason.defaults(messages), noteMaxLength: noteMaxLength,
      messages: messages, onReport: onReport, onClose: onClose, onError: onError)
  }

  public var body: some View { ReportContent(model: model, configuration: configuration) }
}

extension View {
  /// Presents a ``CalmLensReportDialog`` as a sheet while `isPresented` is true. Each time it opens
  /// the form is empty.
  /// - Parameter onClose: called however the sheet closes
  public func calmLensReportDialog(isPresented: Binding<Bool>, subject: String? = nil, reasons: [ReportReason]? = nil, noteMaxLength: Int = 1000,
    messages: CalmLensMessages = .report, onReport: @escaping @MainActor (ReportSubmission) async throws -> Void,
    onClose: (@MainActor () -> Void)? = nil, onError: (@MainActor (any Error) -> Void)? = nil) -> some View
  {
    modifier(ReportSheet(isPresented: isPresented, onClose: onClose) {
      CalmLensReportDialog(subject: subject, reasons: reasons, noteMaxLength: noteMaxLength, messages: messages, onReport: onReport,
        onClose: { isPresented.wrappedValue = false }, onError: onError)
    })
  }
}

private struct ReportSheet: ViewModifier {
  @Binding var isPresented: Bool
  let onClose: (@MainActor () -> Void)?
  let dialog: () -> CalmLensReportDialog
  // A sheet's content doesn't inherit the presenting view's values on every version.
  @Environment(\.calmLensStyle) private var style
  @State private var height: CGFloat = 0

  func body(content: Content) -> some View {
    content.sheet(isPresented: $isPresented, onDismiss: { onClose?() }) {
      // As tall as the form, so its buttons are in view; it scrolls where that's taller than the screen.
      dialog().calmLensStyle(style.style)
        .onPreferenceChange(ReportHeight.self) { [$height] measured in $height.wrappedValue = measured }
        .presentationDetents([height > 0 ? .height(height) : .large])
        .modifier(OpaqueSheet(background: style.background))
    }
  }
}

/// Keeps what's behind the sheet, such as a reported picture, from showing through the form.
private struct OpaqueSheet: ViewModifier {
  let background: Color
  @Environment(\.colorScheme) private var scheme

  func body(content: Content) -> some View {
    if #available(iOS 16.4, macOS 13.3, *) {
      content.presentationBackground { ZStack { scheme == .dark ? Color(white: 0.11) : .white; background } }
    } else {
      content
    }
  }
}

/// How tall the form is, for the sheet around it.
private struct ReportHeight: PreferenceKey {
  static let defaultValue: CGFloat = 0
  static func reduce(value: inout CGFloat, nextValue: () -> CGFloat) { value = max(value, nextValue()) }
}

struct ReportConfiguration {
  var subject: String?
  var reasons: [ReportReason]
  var noteMaxLength: Int
  var messages: CalmLensMessages
  var onReport: @MainActor (ReportSubmission) async throws -> Void
  var onClose: @MainActor () -> Void
  var onError: (@MainActor (any Error) -> Void)?
}

@MainActor
final class ReportModel: ObservableObject {
  @Published private(set) var reason: String?
  @Published private(set) var note = ""
  @Published private(set) var error: String?
  @Published private(set) var busy = false
  @Published private(set) var done = false

  func choose(_ id: String) {
    reason = id
    error = nil
  }

  func write(_ text: String, _ report: ReportConfiguration) {
    let clamped = String(text.prefix(report.noteMaxLength))
    guard clamped != note else { return }
    note = clamped
    error = nil
  }

  func submit(_ report: ReportConfiguration) async {
    guard !busy else { return }
    let text = report.messages
    let trimmed = note.trimmingCharacters(in: .whitespacesAndNewlines)
    guard let chosen = report.reasons.first(where: { $0.id == reason }) else { return refuse(text["reasonRequired"]) }
    if chosen.noteRequired, trimmed.isEmpty { return refuse(text["noteRequired"]) }
    busy = true
    error = nil
    do {
      try await report.onReport(ReportSubmission(reason: chosen.id, note: trimmed, subject: report.subject))
      done = true
      announce(text["thanksTitle"])
    } catch {
      refuse(failureText(error, text, fallback: text["failed"]))
      report.onError?(error)
    }
    busy = false
  }

  private func refuse(_ text: String) {
    error = text
    announce(text)
  }
}

struct ReportContent: View {
  @ObservedObject var model: ReportModel
  let configuration: ReportConfiguration

  @Environment(\.calmLensStyle) private var style

  private var messages: CalmLensMessages { configuration.messages }
  private var noteRequired: Bool { configuration.reasons.first { $0.id == model.reason }?.noteRequired ?? false }

  var body: some View {
    ScrollView {
      VStack(alignment: .leading, spacing: 16) {
        Text(messages[model.done ? "thanksTitle" : "title"])
          .font(.title3.weight(.semibold))
          .foregroundStyle(style.text)
          .accessibilityAddTraits(.isHeader)
          .accessibilityIdentifier("report.title")
        if model.done { thanks } else { form }
      }
      .padding(20)
      .frame(maxWidth: .infinity, alignment: .leading)
      .background(GeometryReader { Color.clear.preference(key: ReportHeight.self, value: $0.size.height) })
    }
    .background(style.background)
  }

  @ViewBuilder private var thanks: some View {
    Text(messages["thanks"]).foregroundStyle(style.text).accessibilityIdentifier("report.thanks")
    HStack {
      Spacer()
      Button(messages["close"]) { configuration.onClose() }
        .buttonStyle(.borderedProminent)
        .controlSize(.large)
        .tint(style.accent)
        .foregroundStyle(style.accentText)
        .accessibilityIdentifier("report.close")
    }
  }

  @ViewBuilder private var form: some View {
    VStack(alignment: .leading, spacing: 4) {
      Text(messages["reasonLabel"]).font(.subheadline).foregroundStyle(style.muted)
      ForEach(configuration.reasons) { reason in
        let chosen = reason.id == model.reason
        Button { model.choose(reason.id) } label: {
          HStack(spacing: 10) {
            RadioMark(chosen: chosen)
            Text(reason.label).foregroundStyle(style.text).multilineTextAlignment(.leading)
            Spacer(minLength: 0)
          }
          .padding(.vertical, 10)
          .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityAddTraits(chosen ? .isSelected : [])
        .accessibilityIdentifier("report.reason.\(reason.id)")
      }
    }
    VStack(alignment: .leading, spacing: 6) {
      let label = messages[noteRequired ? "note" : "noteOptional"]
      Text(label).font(.subheadline).foregroundStyle(style.muted).accessibilityHidden(true)
      TextField(label, text: Binding(get: { model.note }, set: { model.write($0, configuration) }), prompt: Text(""), axis: .vertical)
        .lineLimit(3...8)
        .textFieldStyle(.plain)
        .foregroundStyle(style.text)
        .padding(10)
        .background(style.surface, in: RoundedRectangle(cornerRadius: style.radius))
        .overlay(RoundedRectangle(cornerRadius: style.radius).strokeBorder(style.border).allowsHitTesting(false))
        .accessibilityIdentifier("report.note")
    }
    if let error = model.error { ProblemText(error, id: "report.error") }
    HStack(spacing: 12) {
      Spacer()
      Button(messages["cancel"]) { configuration.onClose() }
        .buttonStyle(.bordered)
        .tint(style.accent)
        .accessibilityIdentifier("report.cancel")
      Button { Task { await model.submit(configuration) } } label: {
        HStack(spacing: 6) {
          if model.busy { ProgressView().controlSize(.small) }
          Text(messages["submit"])
        }
      }
      .buttonStyle(.borderedProminent)
      .tint(style.accent)
      .foregroundStyle(style.accentText)
      .disabled(model.busy)
      .accessibilityIdentifier("report.submit")
    }
    .controlSize(.large)
  }
}

/// A reason's radio button.
private struct RadioMark: View {
  let chosen: Bool
  @Environment(\.calmLensStyle) private var style
  @ScaledMetric private var size: CGFloat = 20

  var body: some View {
    Circle()
      .strokeBorder(chosen ? style.accent : style.muted, lineWidth: 2)
      .overlay { if chosen { Circle().fill(style.accent).padding(5) } }
      .frame(width: size, height: size)
      .accessibilityHidden(true)
  }
}

extension ReportReason {
  init?(json: JSONValue) {
    guard let id = json["id"]?.string, let label = json["label"]?.string else { return nil }
    self.init(id: id, label: label, noteRequired: json["noteRequired"]?.bool ?? false)
  }
}
#endif
