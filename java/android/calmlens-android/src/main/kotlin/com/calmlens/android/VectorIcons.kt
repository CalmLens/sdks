package com.calmlens.android

import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.StrokeJoin
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.graphics.vector.PathBuilder
import androidx.compose.ui.graphics.vector.path
import androidx.compose.ui.unit.dp

internal object CalmLensVectors {
  private val black = SolidColor(Color.Black)

  private fun strokeIcon(name: String, mirrors: Boolean = false, block: PathBuilder.() -> Unit): ImageVector =
    ImageVector.Builder(
      name = name,
      defaultWidth = 24.dp,
      defaultHeight = 24.dp,
      viewportWidth = 24f,
      viewportHeight = 24f,
      autoMirror = mirrors,
    ).apply {
      path(
        stroke = black,
        strokeLineWidth = 2f,
        strokeLineCap = StrokeCap.Round,
        strokeLineJoin = StrokeJoin.Round,
        pathBuilder = block,
      )
    }.build()

  private fun fillIcon(name: String, block: PathBuilder.() -> Unit): ImageVector =
    ImageVector.Builder(
      name = name,
      defaultWidth = 24.dp,
      defaultHeight = 24.dp,
      viewportWidth = 24f,
      viewportHeight = 24f,
    ).apply {
      path(fill = black, pathBuilder = block)
    }.build()

  val Close: ImageVector by lazy {
    strokeIcon("CalmLensClose") {
      moveTo(18f, 6f)
      lineTo(6f, 18f)
      moveTo(6f, 6f)
      lineTo(18f, 18f)
    }
  }

  val Check: ImageVector by lazy {
    strokeIcon("CalmLensCheck") {
      moveTo(20f, 6f)
      lineTo(9f, 17f)
      lineTo(4f, 12f)
    }
  }

  val Star: ImageVector by lazy {
    strokeIcon("CalmLensStar") {
      moveTo(12f, 2f)
      lineTo(15.09f, 8.26f)
      lineTo(22f, 9.27f)
      lineTo(17f, 14.14f)
      lineTo(18.18f, 21.02f)
      lineTo(12f, 17.77f)
      lineTo(5.82f, 21.02f)
      lineTo(7f, 14.14f)
      lineTo(2f, 9.27f)
      lineTo(8.91f, 8.26f)
      close()
    }
  }

  val StarFilled: ImageVector by lazy {
    fillIcon("CalmLensStarFilled") {
      moveTo(12f, 2f)
      lineTo(15.09f, 8.26f)
      lineTo(22f, 9.27f)
      lineTo(17f, 14.14f)
      lineTo(18.18f, 21.02f)
      lineTo(12f, 17.77f)
      lineTo(5.82f, 21.02f)
      lineTo(7f, 14.14f)
      lineTo(2f, 9.27f)
      lineTo(8.91f, 8.26f)
      close()
    }
  }

  val Play: ImageVector by lazy {
    fillIcon("CalmLensPlay") {
      moveTo(8f, 5f)
      lineTo(19f, 12f)
      lineTo(8f, 19f)
      close()
    }
  }

  val Camera: ImageVector by lazy {
    strokeIcon("CalmLensCamera") {
      moveTo(23f, 19f)
      curveTo(23f, 20.1f, 22.1f, 21f, 21f, 21f)
      lineTo(3f, 21f)
      curveTo(1.9f, 21f, 1f, 20.1f, 1f, 19f)
      lineTo(1f, 8f)
      curveTo(1f, 6.9f, 1.9f, 6f, 3f, 6f)
      lineTo(7f, 6f)
      lineTo(9f, 3f)
      lineTo(15f, 3f)
      lineTo(17f, 6f)
      lineTo(21f, 6f)
      curveTo(22.1f, 6f, 23f, 6.9f, 23f, 8f)
      close()
      moveTo(12f, 17f)
      arcToRelative(4f, 4f, 0f, true, false, 0f, -8f)
      arcToRelative(4f, 4f, 0f, true, false, 0f, 8f)
    }
  }

  val Photos: ImageVector by lazy {
    strokeIcon("CalmLensPhotos") {
      moveTo(5f, 3f)
      lineTo(19f, 3f)
      curveTo(20.1f, 3f, 21f, 3.9f, 21f, 5f)
      lineTo(21f, 19f)
      curveTo(21f, 20.1f, 20.1f, 21f, 19f, 21f)
      lineTo(5f, 21f)
      curveTo(3.9f, 21f, 3f, 20.1f, 3f, 19f)
      lineTo(3f, 5f)
      curveTo(3f, 3.9f, 3.9f, 3f, 5f, 3f)
      close()
      moveTo(21f, 15f)
      lineTo(16f, 10f)
      lineTo(5f, 21f)
      moveTo(8.5f, 10f)
      arcToRelative(1.5f, 1.5f, 0f, true, false, 0f, -3f)
      arcToRelative(1.5f, 1.5f, 0f, true, false, 0f, 3f)
    }
  }

  val Folder: ImageVector by lazy {
    strokeIcon("CalmLensFolder") {
      moveTo(22f, 19f)
      curveTo(22f, 20.1f, 21.1f, 21f, 20f, 21f)
      lineTo(4f, 21f)
      curveTo(2.9f, 21f, 2f, 20.1f, 2f, 19f)
      lineTo(2f, 5f)
      curveTo(2f, 3.9f, 2.9f, 3f, 4f, 3f)
      lineTo(9f, 3f)
      lineTo(11f, 6f)
      lineTo(20f, 6f)
      curveTo(21.1f, 6f, 22f, 6.9f, 22f, 8f)
      close()
    }
  }

  val Video: ImageVector by lazy {
    strokeIcon("CalmLensVideo") {
      moveTo(23f, 7f)
      lineTo(16f, 12f)
      lineTo(23f, 17f)
      close()
      moveTo(3f, 5f)
      lineTo(14f, 5f)
      curveTo(15.1f, 5f, 16f, 5.9f, 16f, 7f)
      lineTo(16f, 17f)
      curveTo(16f, 18.1f, 15.1f, 19f, 14f, 19f)
      lineTo(3f, 19f)
      curveTo(1.9f, 19f, 1f, 18.1f, 1f, 17f)
      lineTo(1f, 7f)
      curveTo(1f, 5.9f, 1.9f, 5f, 3f, 5f)
      close()
    }
  }

  val Audio: ImageVector by lazy {
    strokeIcon("CalmLensAudio") {
      moveTo(9f, 18f)
      lineTo(9f, 5f)
      lineTo(21f, 3f)
      lineTo(21f, 16f)
      moveTo(6f, 21f)
      arcToRelative(3f, 3f, 0f, true, false, 0f, -6f)
      arcToRelative(3f, 3f, 0f, true, false, 0f, 6f)
      moveTo(18f, 19f)
      arcToRelative(3f, 3f, 0f, true, false, 0f, -6f)
      arcToRelative(3f, 3f, 0f, true, false, 0f, 6f)
    }
  }

  val Document: ImageVector by lazy {
    strokeIcon("CalmLensDocument") {
      moveTo(14f, 2f)
      lineTo(6f, 2f)
      curveTo(4.9f, 2f, 4f, 2.9f, 4f, 4f)
      lineTo(4f, 20f)
      curveTo(4f, 21.1f, 4.9f, 22f, 6f, 22f)
      lineTo(18f, 22f)
      curveTo(19.1f, 22f, 20f, 21.1f, 20f, 20f)
      lineTo(20f, 8f)
      close()
      moveTo(14f, 2f)
      lineTo(14f, 8f)
      lineTo(20f, 8f)
      moveTo(8f, 13f)
      lineTo(16f, 13f)
      moveTo(8f, 17f)
      lineTo(13f, 17f)
    }
  }

  val Attach: ImageVector by lazy {
    strokeIcon("CalmLensAttach") {
      moveTo(21.44f, 11.05f)
      lineTo(12.25f, 20.24f)
      curveTo(9.9f, 22.58f, 6.1f, 22.58f, 3.76f, 20.24f)
      curveTo(1.41f, 17.89f, 1.41f, 14.09f, 3.76f, 11.75f)
      lineTo(12.95f, 2.56f)
      curveTo(14.51f, 1f, 17.05f, 1f, 18.61f, 2.56f)
      curveTo(20.17f, 4.12f, 20.17f, 6.66f, 18.61f, 8.22f)
      lineTo(9.41f, 17.41f)
      curveTo(8.63f, 18.19f, 7.36f, 18.19f, 6.58f, 17.41f)
      curveTo(5.8f, 16.63f, 5.8f, 15.36f, 6.58f, 14.58f)
      lineTo(15.07f, 6.1f)
    }
  }

  val More: ImageVector by lazy {
    fillIcon("CalmLensMore") {
      for (cx in listOf(5f, 12f, 19f)) {
        moveTo(cx - 1.75f, 12f)
        arcToRelative(1.75f, 1.75f, 0f, true, false, 3.5f, 0f)
        arcToRelative(1.75f, 1.75f, 0f, true, false, -3.5f, 0f)
      }
    }
  }

  val CheckCircle: ImageVector by lazy {
    strokeIcon("CalmLensCheckCircle") {
      moveTo(21f, 12f)
      arcToRelative(9f, 9f, 0f, true, true, -18f, 0f)
      arcToRelative(9f, 9f, 0f, true, true, 18f, 0f)
      moveTo(9f, 12f)
      lineTo(11f, 14f)
      lineTo(15f, 10f)
    }
  }

  val AlertTriangle: ImageVector by lazy {
    strokeIcon("CalmLensAlertTriangle") {
      moveTo(10.3f, 3.9f)
      lineTo(1.8f, 18f)
      arcToRelative(2f, 2f, 0f, false, false, 1.7f, 3f)
      lineTo(20.5f, 21f)
      arcToRelative(2f, 2f, 0f, false, false, 1.7f, -3f)
      lineTo(13.7f, 3.9f)
      arcToRelative(2f, 2f, 0f, false, false, -3.4f, 0f)
      close()
      moveTo(12f, 9f)
      lineTo(12f, 13f)
      moveTo(12f, 17f)
      lineTo(12.01f, 17f)
    }
  }

  val AlertCircle: ImageVector by lazy {
    strokeIcon("CalmLensAlertCircle") {
      moveTo(21f, 12f)
      arcToRelative(9f, 9f, 0f, true, true, -18f, 0f)
      arcToRelative(9f, 9f, 0f, true, true, 18f, 0f)
      moveTo(12f, 8f)
      lineTo(12f, 12f)
      moveTo(12f, 16f)
      lineTo(12.01f, 16f)
    }
  }

  val Plus: ImageVector by lazy {
    strokeIcon("CalmLensPlus") {
      moveTo(12f, 5f)
      lineTo(12f, 19f)
      moveTo(5f, 12f)
      lineTo(19f, 12f)
    }
  }

  val Pause: ImageVector by lazy {
    fillIcon("CalmLensPause") {
      for (left in listOf(6.5f, 13.5f)) {
        moveTo(left, 5f)
        lineTo(left + 4f, 5f)
        lineTo(left + 4f, 19f)
        lineTo(left, 19f)
        close()
      }
    }
  }

  val File: ImageVector by lazy {
    strokeIcon("CalmLensFile") {
      moveTo(14f, 2f)
      lineTo(6f, 2f)
      curveTo(4.9f, 2f, 4f, 2.9f, 4f, 4f)
      lineTo(4f, 20f)
      curveTo(4f, 21.1f, 4.9f, 22f, 6f, 22f)
      lineTo(18f, 22f)
      curveTo(19.1f, 22f, 20f, 21.1f, 20f, 20f)
      lineTo(20f, 8f)
      close()
      moveTo(14f, 2f)
      lineTo(14f, 8f)
      lineTo(20f, 8f)
    }
  }

  private fun PathBuilder.captions() {
    moveTo(5f, 4f)
    lineTo(19f, 4f)
    curveTo(20.1f, 4f, 21f, 4.9f, 21f, 6f)
    lineTo(21f, 18f)
    curveTo(21f, 19.1f, 20.1f, 20f, 19f, 20f)
    lineTo(5f, 20f)
    curveTo(3.9f, 20f, 3f, 19.1f, 3f, 18f)
    lineTo(3f, 6f)
    curveTo(3f, 4.9f, 3.9f, 4f, 5f, 4f)
    close()
    for (left in listOf(7f, 13.5f)) {
      moveTo(left + 3f, 10.2f)
      curveTo(left + 1.5f, 9.3f, left, 10.3f, left, 12f)
      curveTo(left, 13.7f, left + 1.5f, 14.7f, left + 3f, 13.8f)
    }
  }

  val Captions: ImageVector by lazy { strokeIcon("CalmLensCaptions") { captions() } }

  val CaptionsOff: ImageVector by lazy {
    strokeIcon("CalmLensCaptionsOff") {
      captions()
      moveTo(2f, 2f)
      lineTo(22f, 22f)
    }
  }

  val Send: ImageVector by lazy {
    strokeIcon("CalmLensSend") {
      moveTo(12f, 19f)
      lineTo(12f, 5f)
      moveTo(6f, 11f)
      lineTo(12f, 5f)
      lineTo(18f, 11f)
    }
  }

  val Flag: ImageVector by lazy {
    strokeIcon("CalmLensFlag") {
      moveTo(5f, 21f)
      lineTo(5f, 4f)
      lineTo(19f, 4f)
      lineTo(16f, 9f)
      lineTo(19f, 14f)
      lineTo(5f, 14f)
    }
  }

  val React: ImageVector by lazy {
    strokeIcon("CalmLensReact") {
      moveTo(21f, 12f)
      arcToRelative(9f, 9f, 0f, isMoreThanHalf = true, isPositiveArc = true, dx1 = -18f, dy1 = 0f)
      arcToRelative(9f, 9f, 0f, isMoreThanHalf = false, isPositiveArc = true, dx1 = 18f, dy1 = 0f)
      close()
      moveTo(8.5f, 14.5f)
      curveToRelative(0.9f, 1.2f, 2.1f, 1.8f, 3.5f, 1.8f)
      reflectiveCurveToRelative(2.6f, -0.6f, 3.5f, -1.8f)
      moveTo(9f, 9.5f)
      horizontalLineToRelative(0.01f)
      moveTo(15f, 9.5f)
      horizontalLineToRelative(0.01f)
    }
  }

  val Rotate: ImageVector by lazy {
    strokeIcon("CalmLensRotate") {
      moveTo(20f, 11f)
      arcToRelative(8f, 8f, 0f, true, false, -2.3f, 5.7f)
      moveTo(20f, 4f)
      lineTo(20f, 11f)
      lineTo(13f, 11f)
    }
  }

  val Mirror: ImageVector by lazy {
    strokeIcon("CalmLensMirror") {
      moveTo(12f, 3f)
      lineTo(12f, 21f)
      moveTo(8f, 7f)
      lineTo(8f, 17f)
      lineTo(2.5f, 17f)
      close()
      moveTo(16f, 7f)
      lineTo(16f, 17f)
      lineTo(21.5f, 17f)
      close()
    }
  }

  val Minus: ImageVector by lazy {
    strokeIcon("CalmLensMinus") {
      moveTo(5f, 12f)
      lineTo(19f, 12f)
    }
  }

  val Grip: ImageVector by lazy {
    fillIcon("CalmLensGrip") {
      for (x in listOf(7f, 13f)) {
        for (y in listOf(5f, 12f, 19f)) {
          moveTo(x, y)
          arcToRelative(2f, 2f, 0f, true, false, 4f, 0f)
          arcToRelative(2f, 2f, 0f, true, false, -4f, 0f)
        }
      }
    }
  }

  val Earlier: ImageVector by lazy {
    strokeIcon("CalmLensEarlier", mirrors = true) {
      moveTo(15f, 6f)
      lineTo(9f, 12f)
      lineTo(15f, 18f)
    }
  }

  val Later: ImageVector by lazy {
    strokeIcon("CalmLensLater", mirrors = true) {
      moveTo(9f, 6f)
      lineTo(15f, 12f)
      lineTo(9f, 18f)
    }
  }
}
