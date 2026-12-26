package com.calmlens.android

import androidx.compose.material3.Icon
import androidx.compose.material3.LocalContentColor
import androidx.compose.runtime.Composable
import androidx.compose.runtime.Immutable
import androidx.compose.runtime.ProvidableCompositionLocal
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.painter.Painter
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.graphics.vector.rememberVectorPainter

/** An icon of your own: a vector, or a painter such as `painterResource(R.drawable.play)`. */
@Immutable
public class CalmLensIcon private constructor(private val vector: ImageVector?, private val painter: Painter?) {
  public constructor(vector: ImageVector) : this(vector, null)

  public constructor(painter: Painter) : this(null, painter)

  @Composable internal fun painter(): Painter = painter ?: rememberVectorPainter(checkNotNull(vector))

  override fun equals(other: Any?): Boolean = other is CalmLensIcon && other.vector == vector && other.painter == painter

  override fun hashCode(): Int = 31 * vector.hashCode() + painter.hashCode()
}

/**
 * The views' icons, by the same names as the JavaScript components' `icons`. Each is shown in the
 * colour of the text around it. Provide your own around the views; those left out stay as they are:
 *
 * ```kotlin
 * CompositionLocalProvider(LocalCalmLensIcons provides CalmLensIcons(play = CalmLensIcon(Icons.Rounded.PlayArrow))) {
 *   CalmLensAudio(src = url)
 * }
 * ```
 *
 * @property react adds a reaction
 * @property more opens a menu of more actions
 * @property add adds a photo
 * @property remove removes, cancels or closes
 * @property check marks what's chosen
 * @property image the photo library, and an image without a preview
 * @property file any file that isn't one of the others
 * @property previousPage goes back, such as moving a photo earlier
 * @property nextPage goes on, such as into a folder
 * @property captions the captions show
 * @property rotate turns an image
 * @property mirror mirrors an image left to right
 * @property grip drags a page to its place
 */
@Immutable
public data class CalmLensIcons(
  val play: CalmLensIcon = CalmLensIcon(CalmLensVectors.Play),
  val pause: CalmLensIcon = CalmLensIcon(CalmLensVectors.Pause),
  val star: CalmLensIcon = CalmLensIcon(CalmLensVectors.Star),
  val starFilled: CalmLensIcon = CalmLensIcon(CalmLensVectors.StarFilled),
  val react: CalmLensIcon = CalmLensIcon(CalmLensVectors.React),
  val report: CalmLensIcon = CalmLensIcon(CalmLensVectors.Flag),
  val more: CalmLensIcon = CalmLensIcon(CalmLensVectors.More),
  val attach: CalmLensIcon = CalmLensIcon(CalmLensVectors.Attach),
  val send: CalmLensIcon = CalmLensIcon(CalmLensVectors.Send),
  val add: CalmLensIcon = CalmLensIcon(CalmLensVectors.Plus),
  val remove: CalmLensIcon = CalmLensIcon(CalmLensVectors.Close),
  val check: CalmLensIcon = CalmLensIcon(CalmLensVectors.Check),
  val success: CalmLensIcon = CalmLensIcon(CalmLensVectors.CheckCircle),
  val warning: CalmLensIcon = CalmLensIcon(CalmLensVectors.AlertTriangle),
  val error: CalmLensIcon = CalmLensIcon(CalmLensVectors.AlertCircle),
  val camera: CalmLensIcon = CalmLensIcon(CalmLensVectors.Camera),
  val folder: CalmLensIcon = CalmLensIcon(CalmLensVectors.Folder),
  val image: CalmLensIcon = CalmLensIcon(CalmLensVectors.Photos),
  val video: CalmLensIcon = CalmLensIcon(CalmLensVectors.Video),
  val audio: CalmLensIcon = CalmLensIcon(CalmLensVectors.Audio),
  val document: CalmLensIcon = CalmLensIcon(CalmLensVectors.Document),
  val file: CalmLensIcon = CalmLensIcon(CalmLensVectors.File),
  val previousPage: CalmLensIcon = CalmLensIcon(CalmLensVectors.Earlier),
  val nextPage: CalmLensIcon = CalmLensIcon(CalmLensVectors.Later),
  val captions: CalmLensIcon = CalmLensIcon(CalmLensVectors.Captions),
  val captionsOff: CalmLensIcon = CalmLensIcon(CalmLensVectors.CaptionsOff),
  val rotate: CalmLensIcon = CalmLensIcon(CalmLensVectors.Rotate),
  val mirror: CalmLensIcon = CalmLensIcon(CalmLensVectors.Mirror),
  val zoomIn: CalmLensIcon = CalmLensIcon(CalmLensVectors.Plus),
  val zoomOut: CalmLensIcon = CalmLensIcon(CalmLensVectors.Minus),
  val grip: CalmLensIcon = CalmLensIcon(CalmLensVectors.Grip),
) {
  internal fun source(source: CalmLensFileSource): CalmLensIcon = when (source) {
    CalmLensFileSource.CAMERA -> camera
    CalmLensFileSource.PHOTOS -> image
    CalmLensFileSource.FILES -> folder
  }

  /** The icon for an asset's kind. */
  internal fun kind(kind: String): CalmLensIcon = when (kind) {
    "image" -> image
    "video" -> video
    "audio" -> audio
    "document" -> document
    else -> file
  }
}

/** The icons of the CalmLens views inside it. */
public val LocalCalmLensIcons: ProvidableCompositionLocal<CalmLensIcons> =
  staticCompositionLocalOf { CalmLensIcons() }

/** One of the icons. The control or text around it says what it means. */
@Composable
internal fun IconView(icon: CalmLensIcon, modifier: Modifier, tint: Color = LocalContentColor.current) {
  Icon(icon.painter(), contentDescription = null, modifier = modifier, tint = tint)
}
