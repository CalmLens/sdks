package com.calmlens.reactnative

import android.os.Handler
import android.os.Looper
import java.util.UUID
import java.util.concurrent.ConcurrentHashMap
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.withTimeout

/** The app's callbacks, run in JavaScript, by request. */
internal object CallRequests {
  /** An error the app's callback threw, with its message for the view to show. */
  private class CallFailed(message: String?) : Exception(message)

  // As long as an app's own request could take, uploads included.
  private const val TIMEOUT_MS = 600_000L
  private val main = Handler(Looper.getMainLooper())
  private val waiting = ConcurrentHashMap<String, CompletableDeferred<String?>>()

  /** Has JavaScript run a callback, and waits for what it resolves to, as JSON. */
  suspend fun call(name: String, payload: Map<String, Any?>, dispatch: (Map<String, Any?>) -> Unit): String? {
    val requestId = UUID.randomUUID().toString()
    val answer = CompletableDeferred<String?>()
    waiting[requestId] = answer
    send(requestId, name, payload, dispatch)
    try {
      return withTimeout(TIMEOUT_MS) { answer.await() }
    } catch (_: kotlinx.coroutines.TimeoutCancellationException) {
      throw CallFailed(null)
    } finally {
      waiting.remove(requestId)
    }
  }

  /** Has JavaScript run a callback that answers nothing. */
  fun tell(name: String, payload: Map<String, Any?>, dispatch: (Map<String, Any?>) -> Unit) =
    send(UUID.randomUUID().toString(), name, payload, dispatch)

  private fun send(requestId: String, name: String, payload: Map<String, Any?>, dispatch: (Map<String, Any?>) -> Unit) {
    main.post { dispatch(mapOf("requestId" to requestId, "name" to name, "payload" to payload)) }
  }

  fun resolve(requestId: String, value: String?, failed: Boolean, message: String?) {
    val answer = waiting.remove(requestId) ?: return
    if (failed) answer.completeExceptionally(CallFailed(message)) else answer.complete(value)
  }
}
