#if canImport(SwiftUI)
// SwiftUI views, for Apple platforms only: the package builds on Linux for its server products.
import Foundation
import Testing

@testable import CalmLensUI

/// The human check's web view stays on the CDN, and only the CDN's origin can post to the app.
@Suite struct HumanCheckTests {
  let check = WebViewHumanCheck()

  @Test func onlyTheCDNsOriginCanPostToTheApp() {
    #expect(check.isCDNOrigin(scheme: "https", host: "cdn.calmlens.com", port: 0))
    #expect(check.isCDNOrigin(scheme: "https", host: "CDN.calmlens.com", port: 443))
    #expect(!check.isCDNOrigin(scheme: "https", host: "evil.example.test", port: 0))
    #expect(!check.isCDNOrigin(scheme: "http", host: "cdn.calmlens.com", port: 0))
    #expect(!check.isCDNOrigin(scheme: "https", host: "cdn.calmlens.com", port: 8443))
    #expect(!check.isCDNOrigin(scheme: "https", host: "cdn.calmlens.com.evil.example.test", port: 0))
    let local = WebViewHumanCheck(cdnBaseURL: "http://localhost:8787/v1")
    #expect(local.isCDNOrigin(scheme: "http", host: "localhost", port: 8787))
    #expect(!local.isCDNOrigin(scheme: "http", host: "localhost", port: 0))
  }

  @Test func theMainFrameCantLeaveTheCDN() {
    #expect(check.allowsNavigation(to: URL(string: "https://cdn.calmlens.com/v1/embed/human-check?action=upload"), mainFrame: true))
    for url in [
      "https://evil.example.test/", "http://cdn.calmlens.com/v1/embed/human-check", "https://cdn.calmlens.com:8443/",
      "https://cdn.calmlens.com.evil.example.test/", "https://cdn.calmlens.com@evil.example.test/", "about:blank",
    ] {
      #expect(!check.allowsNavigation(to: URL(string: url), mainFrame: true), "\(url)")
    }
    // The check's own frames, such as Turnstile's, load from elsewhere.
    #expect(check.allowsNavigation(to: URL(string: "https://challenges.cloudflare.com/x"), mainFrame: false))
  }
}
#endif
