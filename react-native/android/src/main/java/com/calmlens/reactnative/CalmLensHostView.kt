package com.calmlens.reactnative

import android.content.Context
import androidx.compose.runtime.Composable
import expo.modules.kotlin.AppContext
import expo.modules.kotlin.views.ComposableScope
import expo.modules.kotlin.views.ComposeProps
import expo.modules.kotlin.views.ExpoComposeView

/** No props: the host takes its size from React Native's layout. */
class CalmLensHostProps : ComposeProps

/**
 * Hosts a CalmLens view's composition. Expo's Compose views render inside a parent that owns a
 * ComposeView, so each component wraps its view in this host (like `<Host>` in `@expo/ui`) and
 * apps need nothing more.
 */
class CalmLensHostView(context: Context, appContext: AppContext) :
  ExpoComposeView<CalmLensHostProps>(context, appContext, withHostingView = true) {
  @Composable
  override fun ComposableScope.Content() {
    Children(this)
  }
}
