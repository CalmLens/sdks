package com.calmlens.android

import androidx.compose.material3.ButtonColors
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.MaterialTheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.Immutable
import androidx.compose.runtime.ProvidableCompositionLocal
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.luminance
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import com.calmlens.Transport
import com.calmlens.app.AssetView

/**
 * The views' colours and corner radius, the same settings as the JavaScript components' theme.
 * Anything left null keeps the app's Material theme colour. Provide it around the views:
 *
 * ```kotlin
 * CompositionLocalProvider(LocalCalmLensStyle provides CalmLensStyle(accent = Color(0xFF635BFF))) {
 *   CalmLensComments(projectId = "proj_…", thread = "article-1", token = token)
 * }
 * ```
 *
 * @property accent buttons, links and the progress bar; the theme's primary colour by default
 * @property accentText text on the accent colour
 * @property text body text
 * @property muted secondary text, such as notes and a file's size
 * @property border borders and the progress track
 * @property surface the pick area's and notices' fill
 * @property background behind the comments and the file rows; none by default
 * @property radius the pick area's, file rows' and media's corner radius (`null` inherits project theme or defaults to `12.dp`)
 */
@Immutable
public data class CalmLensStyle(
  val accent: Color? = null,
  val accentText: Color? = null,
  val text: Color? = null,
  val muted: Color? = null,
  val border: Color? = null,
  val surface: Color? = null,
  val background: Color? = null,
  val success: Color? = null,
  val warning: Color? = null,
  val danger: Color? = null,
  val radius: Dp? = null,
) {
  internal fun cornerRadius(): Dp = radius ?: 12.dp

  @Composable internal fun accentColor(): Color = accent ?: MaterialTheme.colorScheme.primary

  @Composable internal fun accentTextColor(): Color = accentText ?: MaterialTheme.colorScheme.onPrimary

  @Composable internal fun textColor(): Color = text ?: MaterialTheme.colorScheme.onSurface

  @Composable internal fun mutedColor(): Color = muted ?: MaterialTheme.colorScheme.onSurfaceVariant

  @Composable internal fun borderColor(): Color = border ?: MaterialTheme.colorScheme.outlineVariant

  @Composable internal fun surfaceColor(): Color = surface ?: MaterialTheme.colorScheme.surfaceVariant

  @Composable internal fun successColor(): Color =
    success ?: if (MaterialTheme.colorScheme.surface.luminance() < 0.5f) Color(0xFF3FB950) else Color(0xFF1A7F37)

  @Composable internal fun warningColor(): Color =
    warning ?: if (MaterialTheme.colorScheme.surface.luminance() < 0.5f) Color(0xFFF0B429) else Color(0xFF9A6700)

  @Composable internal fun dangerColor(): Color = danger ?: MaterialTheme.colorScheme.error

  @Composable internal fun dangerBorderColor(): Color = dangerColor().copy(alpha = 0.55f)

  @Composable internal fun dangerSurfaceColor(): Color = dangerColor().copy(alpha = 0.06f)

  @Composable internal fun buttonColors(): ButtonColors =
    ButtonDefaults.buttonColors(containerColor = accentColor(), contentColor = accentTextColor())
}

/** The style of the CalmLens views inside it. */
public val LocalCalmLensStyle: ProvidableCompositionLocal<CalmLensStyle> =
  staticCompositionLocalOf { CalmLensStyle() }

/** Shared image loader used by CalmLens widgets when none is passed explicitly. */
public val LocalCalmLensImageLoader: ProvidableCompositionLocal<CalmLensImageLoader> =
  staticCompositionLocalOf { HttpImageLoader }

/** Shared CalmLens API base URL. */
public val LocalCalmLensBaseUrl: ProvidableCompositionLocal<String?> =
  staticCompositionLocalOf { null }

/** Shared CalmLens CDN base URL. */
public val LocalCalmLensCdnBaseUrl: ProvidableCompositionLocal<String> =
  staticCompositionLocalOf { WebViewHumanCheck.DEFAULT_CDN_BASE_URL }

/** Shared HTTP transport for CalmLens widgets. */
public val LocalCalmLensTransport: ProvidableCompositionLocal<Transport?> =
  staticCompositionLocalOf { null }

/** Shared live WebSocket transport for CalmLens comments. */
public val LocalCalmLensLiveTransport: ProvidableCompositionLocal<CalmLensLiveTransport?> =
  staticCompositionLocalOf { null }

/** Shared viewer claims for CalmLens asset and media views. */
public val LocalCalmLensViewerClaims: ProvidableCompositionLocal<AssetView.ViewerClaims?> =
  staticCompositionLocalOf { null }

@Composable
internal fun ProjectStyle(theme: com.calmlens.app.UploaderTheme?, content: @Composable () -> Unit) {
  // Keep picker and input identity stable while the project theme loads.
  val project = theme ?: com.calmlens.app.UploaderTheme.DEFAULT
  val app = LocalCalmLensStyle.current
  fun color(value: String?): Color? = value?.let { runCatching { Color(android.graphics.Color.parseColor(it)) }.getOrNull() }
  val dark = when (project.colorScheme()) {
    "dark" -> true
    "light" -> false
    else -> androidx.compose.foundation.isSystemInDarkTheme()
  }
  val palette = project.palette(dark)
  val host = MaterialTheme.colorScheme
  val baseScheme = when (project.colorScheme()) {
    "dark" -> androidx.compose.material3.darkColorScheme(
      secondary = host.secondary,
      onSecondary = host.onSecondary,
      tertiary = host.tertiary,
      onTertiary = host.onTertiary,
      error = host.error,
      onError = host.onError,
    )
    "light" -> androidx.compose.material3.lightColorScheme(
      secondary = host.secondary,
      onSecondary = host.onSecondary,
      tertiary = host.tertiary,
      onTertiary = host.onTertiary,
      error = host.error,
      onError = host.onError,
    )
    else -> host
  }
  val accent = app.accent ?: color(palette.primary())
  val accentText = app.accentText ?: accent?.let { if (it.luminance() > 0.179f) Color.Black else Color.White }
  val surface = app.surface ?: color(palette.surface())
  val scheme = baseScheme.copy(
    primary = accent ?: baseScheme.primary,
    onPrimary = accentText ?: baseScheme.onPrimary,
    surfaceVariant = surface ?: baseScheme.surfaceVariant,
    background = app.background ?: baseScheme.background,
  )
  val style = app.copy(
    accent = accent,
    accentText = accentText,
    background = app.background ?: scheme.background,
    surface = surface,
    radius = app.radius ?: project.radius()?.dp,
  )
  MaterialTheme(colorScheme = scheme) {
    CompositionLocalProvider(LocalCalmLensStyle provides style, content = content)
  }
}
