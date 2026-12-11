package com.calmlens.android

import android.net.Uri
import android.webkit.WebResourceRequest
import android.webkit.WebView
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.annotation.Config

/** The human check's WebView stays on the CDN, and only the CDN's origin can post to the app. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35])
class HumanCheckTest {
  private val check = WebViewHumanCheck()

  private fun request(url: String, mainFrame: Boolean = true) = object : WebResourceRequest {
    override fun getUrl(): Uri = Uri.parse(url)
    override fun isForMainFrame() = mainFrame
    override fun isRedirect() = false
    override fun hasGesture() = false
    override fun getMethod() = "GET"
    override fun getRequestHeaders() = emptyMap<String, String>()
  }

  @Test
  fun onlyTheCdnsOriginCanPostToTheApp() {
    assertEquals("https://cdn.calmlens.com", check.cdnOrigin)
    assertEquals("http://10.0.2.2:8787", WebViewHumanCheck("http://10.0.2.2:8787/v1").cdnOrigin)
    assertEquals("https://cdn.example.test", WebViewHumanCheck("https://cdn.example.test:443/v1").cdnOrigin)
  }

  @Test
  fun theMainFrameCantLeaveTheCdn() {
    val client = HumanCheckClient(check)
    val view = WebView(RuntimeEnvironment.getApplication())

    assertFalse(client.shouldOverrideUrlLoading(view, request("https://cdn.calmlens.com/v1/embed/human-check?action=upload")))
    assertFalse(client.shouldOverrideUrlLoading(view, request("https://CDN.calmlens.com:443/v1/other")))
    for (url in listOf(
      "https://evil.example.test/",
      "http://cdn.calmlens.com/v1/embed/human-check",
      "https://cdn.calmlens.com:8443/",
      "https://cdn.calmlens.com.evil.example.test/",
      "https://cdn.calmlens.com@evil.example.test/",
    )) {
      assertTrue(url, client.shouldOverrideUrlLoading(view, request(url)))
    }
    // The check's own frames, such as Turnstile's, load from elsewhere.
    assertFalse(client.shouldOverrideUrlLoading(view, request("https://challenges.cloudflare.com/x", mainFrame = false)))
  }
}
