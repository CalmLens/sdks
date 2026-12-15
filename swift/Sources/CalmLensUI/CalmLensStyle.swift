#if canImport(SwiftUI)
// SwiftUI views, for Apple platforms only: the package builds on Linux for its server products.
import SwiftUI
#if canImport(CalmLens)
import CalmLens
#endif

/// The views' colours and corner radius, the same settings as the JavaScript components' theme.
/// Anything left out keeps the system's colour, so the views follow light and dark mode:
///
/// ```swift
/// CalmLensComments(projectId: "proj_…", thread: "article-1")
///   .calmLensStyle(CalmLensStyle(accent: .indigo, radius: 16))
/// ```
public struct CalmLensStyle: Sendable, Equatable {
  /// Buttons, links and the progress bar; the app's tint by default.
  public var accent: Color?
  /// Text on the accent colour.
  public var accentText: Color?
  /// Body text.
  public var text: Color?
  /// Secondary text, such as notes and a file's size.
  public var muted: Color?
  /// Borders and the progress track.
  public var border: Color?
  /// The pick area's and notices' fill.
  public var surface: Color?
  /// Behind the comments and the file rows; none by default.
  public var background: Color?
  public var success: Color?
  public var warning: Color?
  public var danger: Color?
  /// The pick area's, file rows' and media's corner radius, in points (`nil` inherits the project theme or defaults to `12`).
  public var radius: CGFloat?

  public init(accent: Color? = nil, accentText: Color? = nil, text: Color? = nil, muted: Color? = nil, border: Color? = nil, surface: Color? = nil,
    background: Color? = nil, success: Color? = nil, warning: Color? = nil, danger: Color? = nil, radius: CGFloat? = nil)
  {
    self.accent = accent
    self.accentText = accentText
    self.text = text
    self.muted = muted
    self.border = border
    self.surface = surface
    self.background = background
    self.success = success
    self.warning = warning
    self.danger = danger
    self.radius = radius
  }
}

/// A style's colours with the system's in place of those left out.
struct ResolvedStyle {
  let style: CalmLensStyle

  var accent: Color { style.accent ?? .accentColor }
  var accentText: Color { style.accentText ?? .white }
  var text: Color { style.text ?? .primary }
  var muted: Color { style.muted ?? .secondary }
  var border: Color { style.border ?? Color.primary.opacity(0.16) }
  var dangerBorder: Color { danger.opacity(0.55) }
  var dangerTint: Color { danger.opacity(0.06) }
  var surface: Color { style.surface ?? Color.primary.opacity(0.04) }
  var background: Color { style.background ?? .clear }
  var success: Color { style.success ?? .green }
  var warning: Color { style.warning ?? .orange }
  var danger: Color { style.danger ?? .red }
  var radius: CGFloat { style.radius ?? 12 }
}

private struct CalmLensStyleKey: EnvironmentKey {
  static let defaultValue = ResolvedStyle(style: CalmLensStyle())
}

private struct CalmLensImageLoaderKey: EnvironmentKey {
  static let defaultValue: any CalmLensImageLoader = URLSessionImageLoader.shared
}

private struct CalmLensViewerClaimsKey: EnvironmentKey {
  static let defaultValue: ViewerClaims? = nil
}

private struct CalmLensBaseURLKey: EnvironmentKey {
  static let defaultValue: String? = nil
}

private struct CalmLensCDNBaseURLKey: EnvironmentKey {
  static let defaultValue: String = WebViewHumanCheck.defaultCDNBaseURL
}

private struct CalmLensTransportKey: EnvironmentKey {
  static let defaultValue: (any CalmLensTransport)? = nil
}

private struct CalmLensLiveTransportKey: EnvironmentKey {
  static let defaultValue: (any CalmLensLiveTransport)? = nil
}

extension EnvironmentValues {
  var calmLensStyle: ResolvedStyle {
    get { self[CalmLensStyleKey.self] }
    set { self[CalmLensStyleKey.self] = newValue }
  }
  public var calmLensImageLoader: any CalmLensImageLoader {
    get { self[CalmLensImageLoaderKey.self] }
    set { self[CalmLensImageLoaderKey.self] = newValue }
  }
  public var calmLensViewerClaims: ViewerClaims? {
    get { self[CalmLensViewerClaimsKey.self] }
    set { self[CalmLensViewerClaimsKey.self] = newValue }
  }
  public var calmLensBaseURL: String? {
    get { self[CalmLensBaseURLKey.self] }
    set { self[CalmLensBaseURLKey.self] = newValue }
  }
  public var calmLensCDNBaseURL: String {
    get { self[CalmLensCDNBaseURLKey.self] }
    set { self[CalmLensCDNBaseURLKey.self] = newValue }
  }
  public var calmLensTransport: (any CalmLensTransport)? {
    get { self[CalmLensTransportKey.self] }
    set { self[CalmLensTransportKey.self] = newValue }
  }
  public var calmLensLiveTransport: (any CalmLensLiveTransport)? {
    get { self[CalmLensLiveTransportKey.self] }
    set { self[CalmLensLiveTransportKey.self] = newValue }
  }
}

extension View {
  /// Styles the CalmLens views inside this view.
  public func calmLensStyle(_ style: CalmLensStyle) -> some View { environment(\.calmLensStyle, ResolvedStyle(style: style)) }
  /// Sets the shared image loader for CalmLens views inside this view.
  public func calmLensImageLoader(_ loader: any CalmLensImageLoader) -> some View { environment(\.calmLensImageLoader, loader) }
  /// Sets default viewer claims for CalmLens asset/media views inside this view.
  public func calmLensViewerClaims(_ claims: ViewerClaims?) -> some View { environment(\.calmLensViewerClaims, claims) }
  /// Sets the CalmLens API base URL for descendant views.
  public func calmLensBaseURL(_ baseURL: String?) -> some View { environment(\.calmLensBaseURL, baseURL) }
  /// Sets the CalmLens CDN base URL for descendant views.
  public func calmLensCDNBaseURL(_ cdnBaseURL: String) -> some View { environment(\.calmLensCDNBaseURL, cdnBaseURL) }
  /// Sets the HTTP transport for descendant views.
  public func calmLensTransport(_ transport: (any CalmLensTransport)?) -> some View { environment(\.calmLensTransport, transport) }
  /// Sets the live WebSocket transport for descendant comment views.
  public func calmLensLiveTransport(_ transport: (any CalmLensLiveTransport)?) -> some View { environment(\.calmLensLiveTransport, transport) }
}

private struct SiteStyle: ViewModifier {
  @Environment(\.calmLensStyle) private var current
  @Environment(\.colorScheme) private var system
  let theme: CalmLensTheme?

  func body(content: Content) -> some View {
    let project = theme ?? .default
    let scheme: ColorScheme = project.colorScheme == "dark" ? .dark : project.colorScheme == "light" ? .light : system
    // Each palette applies to its own scheme; the theme has no background, so the views keep none.
    content.calmLensStyle(merged(project, scheme == .dark ? project.dark : project.light)).environment(\.colorScheme, scheme)
  }

  private func merged(_ project: CalmLensTheme, _ palette: CalmLensThemePalette) -> CalmLensStyle {
    func colour(_ hex: String?) -> Color? {
      guard let hex, hex.count == 7, let rgb = Int(hex.dropFirst(), radix: 16) else { return nil }
      return Color(red: Double(rgb >> 16) / 255, green: Double((rgb >> 8) & 255) / 255, blue: Double(rgb & 255) / 255)
    }
    var result = current.style
    if result.accent == nil, let accent = colour(palette.primary), let hex = palette.primary, let rgb = Int(hex.dropFirst(), radix: 16) {
      result.accent = accent
      func linear(_ channel: Int) -> Double {
        let value = Double(channel & 255) / 255
        return value <= 0.04045 ? value / 12.92 : pow((value + 0.055) / 1.055, 2.4)
      }
      let luminance = 0.2126 * linear(rgb >> 16) + 0.7152 * linear(rgb >> 8) + 0.0722 * linear(rgb)
      result.accentText = result.accentText ?? (luminance > 0.179 ? .black : .white)
    }
    result.surface = result.surface ?? colour(palette.surface)
    result.radius = result.radius ?? project.radius.map { CGFloat($0) }
    return result
  }
}

extension View {
  func siteStyle(_ theme: CalmLensTheme?) -> some View { modifier(SiteStyle(theme: theme)) }
}
#endif
