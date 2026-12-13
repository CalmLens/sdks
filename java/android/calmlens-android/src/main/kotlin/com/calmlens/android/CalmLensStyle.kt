package com.calmlens.android

import androidx.compose.ui.graphics.luminance
import androidx.compose.material3.ButtonColors
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.MaterialTheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.Immutable
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp

/**
 * The views' colours and corner radius, the same settings as the JavaScript components' theme.
 * Anything left null keeps the app's Material theme colour. Provide it around the views:
 *
 * ```kotlin
 * CompositionLocalProvider(LocalCalmLensStyle provides CalmLensStyle(accent = Color(0xFF635BFF))) {
 *   CalmLensComments(projectId = "proj_…", thread = "article-1", commenterToken = token)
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
 * @property radius the pick area's, file rows' and media's corner radius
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
  val radius: Dp = 12.dp,
) {
  @Composable internal fun accentColor(): Color = accent ?: MaterialTheme.colorScheme.primary

  @Composable internal fun accentTextColor(): Color = accentText ?: MaterialTheme.colorScheme.onPrimary

  @Composable internal fun textColor(): Color = text ?: MaterialTheme.colorScheme.onSurface

  @Composable internal fun mutedColor(): Color = muted ?: MaterialTheme.colorScheme.onSurfaceVariant

  @Composable internal fun borderColor(): Color = border ?: MaterialTheme.colorScheme.outlineVariant

  @Composable internal fun surfaceColor(): Color = surface ?: MaterialTheme.colorScheme.surfaceVariant

  @Composable internal fun successColor(): Color = success ?: Color(0xFF12A26F)

  @Composable internal fun warningColor(): Color = warning ?: Color(0xFFE8A317)

  @Composable internal fun dangerColor(): Color = danger ?: MaterialTheme.colorScheme.error

  @Composable internal fun buttonColors(): ButtonColors =
    ButtonDefaults.buttonColors(containerColor = accentColor(), contentColor = accentTextColor())
}

/** The style of the CalmLens views inside it. */
public val LocalCalmLensStyle: androidx.compose.runtime.ProvidableCompositionLocal<CalmLensStyle> =
  staticCompositionLocalOf { CalmLensStyle() }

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
  val scheme = when (project.colorScheme()) {
    "dark" -> androidx.compose.material3.darkColorScheme()
    "light" -> androidx.compose.material3.lightColorScheme()
    else -> MaterialTheme.colorScheme
  }
  // Each palette applies to its own scheme; the theme has no background, so the scheme's own is used.
  val palette = project.palette(dark)
  val accent = app.accent ?: color(palette.primary())
  val style = app.copy(
    accent = accent,
    accentText = app.accentText ?: accent?.let { if (it.luminance() > 0.179f) Color.Black else Color.White },
    background = app.background ?: scheme.background,
    surface = app.surface ?: color(palette.surface()),
    radius = if (app.radius == 12.dp) project.radius()?.dp ?: app.radius else app.radius,
  )
  MaterialTheme(colorScheme = scheme) {
    androidx.compose.runtime.CompositionLocalProvider(LocalCalmLensStyle provides style, content = content)
  }
}
