package com.calmlens.flutter

import android.app.Activity
import android.content.Context
import android.graphics.Rect
import android.view.View
import android.widget.FrameLayout
import androidx.activity.compose.LocalActivityResultRegistryOwner
import androidx.activity.result.ActivityResultRegistryOwner
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.ui.platform.ComposeView
import androidx.compose.ui.platform.ViewCompositionStrategy
import androidx.compose.ui.platform.createLifecycleAwareWindowRecomposer
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import androidx.lifecycle.LifecycleOwner
import androidx.lifecycle.LifecycleRegistry
import androidx.lifecycle.ViewModelStore
import androidx.lifecycle.ViewModelStoreOwner
import androidx.lifecycle.setViewTreeLifecycleOwner
import androidx.lifecycle.setViewTreeViewModelStoreOwner
import androidx.savedstate.SavedStateRegistryController
import androidx.savedstate.SavedStateRegistryOwner
import androidx.savedstate.setViewTreeSavedStateRegistryOwner
import io.flutter.plugin.platform.PlatformView

/**
 * One widget's Compose view. Flutter's activity isn't one of AndroidX's own, so the view brings what
 * Compose expects of one: a lifecycle that follows the activity's, and somewhere to keep its state.
 */
internal class HostView(context: Context, private val app: AppLink, activities: ActivityResults) : PlatformView {
  private val owner = HostOwner(activities.activity)
  private val frame = HostFrame(context, app)

  init {
    frame.setViewTreeLifecycleOwner(owner)
    frame.setViewTreeViewModelStoreOwner(owner)
    frame.setViewTreeSavedStateRegistryOwner(owner)
    val results = object : ActivityResultRegistryOwner {
      override val activityResultRegistry = activities
    }
    frame.addView(
      ComposeView(context).apply {
        // Compose would look for a lifecycle at the top of the window, where Flutter's activity has none.
        setParentCompositionContext(frame.createLifecycleAwareWindowRecomposer(lifecycle = owner.lifecycle))
        setViewCompositionStrategy(ViewCompositionStrategy.DisposeOnLifecycleDestroyed(owner))
        setContent {
          CompositionLocalProvider(LocalActivityResultRegistryOwner provides results) {
            app.shown?.let { AppView(app, it) }
          }
        }
      },
    )
  }

  override fun getView(): View = frame

  override fun dispose() {
    owner.close()
    app.close()
  }
}

/** Tells Flutter where the field being typed in is, when Compose asks for it to be on screen. */
private class HostFrame(context: Context, private val app: AppLink) : FrameLayout(context) {
  override fun requestChildRectangleOnScreen(child: View, rectangle: Rect, immediate: Boolean): Boolean {
    val density = resources.displayMetrics.density
    app.focused(
      listOf(rectangle.left + child.left, rectangle.top + child.top, rectangle.right + child.left, rectangle.bottom + child.top)
        .map { (it / density).toDouble() },
    )
    return true
  }
}

private class HostOwner(activity: Activity?) : LifecycleOwner, ViewModelStoreOwner, SavedStateRegistryOwner {
  private val registry = LifecycleRegistry(this)
  private val saved = SavedStateRegistryController.create(this)
  private val followed = (activity as? LifecycleOwner)?.lifecycle
  private val follower = LifecycleEventObserver { _, event ->
    if (event != Lifecycle.Event.ON_DESTROY) registry.currentState = event.targetState
  }

  override val lifecycle: Lifecycle get() = registry
  override val viewModelStore = ViewModelStore()
  override val savedStateRegistry get() = saved.savedStateRegistry

  init {
    saved.performRestore(null)
    // Observing brings it to the state the activity is in now.
    if (followed == null) registry.currentState = Lifecycle.State.RESUMED else followed.addObserver(follower)
  }

  fun close() {
    followed?.removeObserver(follower)
    // A lifecycle can only be destroyed once it has been created.
    if (registry.currentState == Lifecycle.State.INITIALIZED) registry.currentState = Lifecycle.State.CREATED
    registry.currentState = Lifecycle.State.DESTROYED
    viewModelStore.clear()
  }
}
