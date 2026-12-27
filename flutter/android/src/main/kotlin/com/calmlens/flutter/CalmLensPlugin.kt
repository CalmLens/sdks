package com.calmlens.flutter

import android.content.Context
import io.flutter.embedding.engine.plugins.FlutterPlugin
import io.flutter.embedding.engine.plugins.activity.ActivityAware
import io.flutter.embedding.engine.plugins.activity.ActivityPluginBinding
import io.flutter.plugin.common.StandardMessageCodec
import io.flutter.plugin.platform.PlatformViewFactory

/**
 * Shows the CalmLens Compose views in Flutter: every widget is one kind of platform view, whose
 * widget and options come from Dart.
 */
public class CalmLensPlugin : FlutterPlugin, ActivityAware {
  private val activities = ActivityResults()

  override fun onAttachedToEngine(binding: FlutterPlugin.FlutterPluginBinding) {
    binding.platformViewRegistry.registerViewFactory(
      "com.calmlens/view",
      object : PlatformViewFactory(StandardMessageCodec.INSTANCE) {
        override fun create(context: Context, viewId: Int, args: Any?) = HostView(context, AppLink(binding.binaryMessenger, viewId), activities)
      },
    )
  }

  override fun onDetachedFromEngine(binding: FlutterPlugin.FlutterPluginBinding) = Unit

  override fun onAttachedToActivity(binding: ActivityPluginBinding) = activities.attach(binding)

  override fun onReattachedToActivityForConfigChanges(binding: ActivityPluginBinding) = activities.attach(binding)

  override fun onDetachedFromActivity() = activities.detach()

  override fun onDetachedFromActivityForConfigChanges() = activities.detach()
}
