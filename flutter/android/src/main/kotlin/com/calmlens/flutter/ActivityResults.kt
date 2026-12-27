package com.calmlens.flutter

import android.app.Activity
import android.content.Intent
import android.os.Handler
import android.os.Looper
import androidx.activity.result.ActivityResultRegistry
import androidx.activity.result.contract.ActivityResultContract
import androidx.core.app.ActivityOptionsCompat
import io.flutter.embedding.engine.plugins.activity.ActivityPluginBinding
import io.flutter.plugin.common.PluginRegistry

/**
 * Opens the pickers and the camera from Flutter's activity, which isn't one of AndroidX's own: the
 * views ask for them through an [ActivityResultRegistry], and Flutter hands plugins the results.
 */
internal class ActivityResults : ActivityResultRegistry(), PluginRegistry.ActivityResultListener {
  private val main = Handler(Looper.getMainLooper())
  private var binding: ActivityPluginBinding? = null

  /** What each request of ours is to AndroidX, whose own codes are too long for some activities. */
  private val waiting = mutableMapOf<Int, Int>()
  private var next = FIRST

  val activity: Activity? get() = binding?.activity

  fun attach(binding: ActivityPluginBinding) {
    this.binding = binding
    binding.addActivityResultListener(this)
  }

  fun detach() {
    binding?.removeActivityResultListener(this)
    binding = null
  }

  override fun <I, O> onLaunch(requestCode: Int, contract: ActivityResultContract<I, O>, input: I, options: ActivityOptionsCompat?) {
    val activity = activity ?: return cancel(requestCode)
    contract.getSynchronousResult(activity, input)?.let { result ->
      main.post { dispatchResult(requestCode, result.value) }
      return
    }
    val code = next
    next = if (next == LAST) FIRST else next + 1
    waiting[code] = requestCode
    try {
      activity.startActivityForResult(contract.createIntent(activity, input), code, options?.toBundle())
    } catch (_: android.content.ActivityNotFoundException) {
      waiting.remove(code)
      cancel(requestCode)
    }
  }

  private fun cancel(requestCode: Int) {
    main.post { dispatchResult(requestCode, Activity.RESULT_CANCELED, null) }
  }

  override fun onActivityResult(requestCode: Int, resultCode: Int, data: Intent?): Boolean {
    val request = waiting.remove(requestCode) ?: return false
    return dispatchResult(request, resultCode, data)
  }

  private companion object {
    const val FIRST = 0xCA00
    const val LAST = 0xCAFF
  }
}
