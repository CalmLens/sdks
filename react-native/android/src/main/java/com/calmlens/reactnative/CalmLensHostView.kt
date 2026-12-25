package com.calmlens.reactnative

import android.content.Context
import android.graphics.Rect
import android.widget.ScrollView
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
  private var scroll: ScrollView? = null

  /**
   * Scrolls to the field being typed in once the app has made room for the keyboard. Compose asks
   * for that as the field takes focus, before the scroll view is any shorter.
   */
  private val shorter = OnLayoutChangeListener { _, _, top, _, bottom, _, oldTop, _, oldBottom ->
    if (bottom - top < oldBottom - oldTop) post {
      val field = findFocus() ?: return@post
      val area = Rect().also(field::getFocusedRect)
      area.inset(0, -(FIELD_SPACE_DP * resources.displayMetrics.density).toInt())
      field.requestRectangleOnScreen(area)
    }
  }

  override fun onAttachedToWindow() {
    super.onAttachedToWindow()
    scroll = generateSequence(parent) { it.parent }.filterIsInstance<ScrollView>().firstOrNull()
    scroll?.addOnLayoutChangeListener(shorter)
  }

  override fun onDetachedFromWindow() {
    scroll?.removeOnLayoutChangeListener(shorter)
    scroll = null
    super.onDetachedFromWindow()
  }

  @Composable
  override fun ComposableScope.Content() {
    Children(this)
  }
}

private const val FIELD_SPACE_DP = 24
