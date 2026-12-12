package com.calmlens.android

import java.io.Closeable
import java.util.concurrent.TimeUnit
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.Response
import okhttp3.WebSocket
import okhttp3.WebSocketListener

/**
 * Opens a thread's live connection, a WebSocket. The default uses OkHttp; supply your own to route
 * it through your app's networking or to test.
 */
public fun interface CalmLensLiveTransport {
  /**
   * Connects to [url] and calls [listener] with each text message, then once when the connection
   * closes or fails. Closing the returned connection ends it without a further call.
   */
  public fun connect(url: String, headers: Map<String, String>, listener: Listener): Closeable

  /** Hears a live connection. */
  public interface Listener {
    /** A text message arrived. */
    public fun onMessage(text: String)

    /** The connection closed or failed. */
    public fun onClosed()
  }
}

/** Opens live connections with OkHttp, pinging every 30 seconds so idle connections stay open. */
internal object OkHttpLiveTransport : CalmLensLiveTransport {
  private val client by lazy { OkHttpClient.Builder().pingInterval(30, TimeUnit.SECONDS).build() }

  override fun connect(url: String, headers: Map<String, String>, listener: CalmLensLiveTransport.Listener): Closeable {
    val request = Request.Builder().url(url).apply { headers.forEach { (name, value) -> header(name, value) } }.build()
    val socket = client.newWebSocket(request, object : WebSocketListener() {
      override fun onMessage(webSocket: WebSocket, text: String) = listener.onMessage(text)

      override fun onClosing(webSocket: WebSocket, code: Int, reason: String) {
        webSocket.close(1000, null)
        listener.onClosed()
      }

      override fun onFailure(webSocket: WebSocket, t: Throwable, response: Response?) = listener.onClosed()
    })
    return Closeable { socket.cancel() }
  }
}
