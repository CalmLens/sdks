package com.calmlens.android

import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.platform.LocalUriHandler
import androidx.compose.ui.platform.UriHandler
import androidx.compose.ui.test.junit4.v2.createComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.performClick
import com.calmlens.Transport
import java.io.Closeable
import java.util.concurrent.CopyOnWriteArrayList
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35])
@GraphicsMode(GraphicsMode.Mode.NATIVE)
class CommentsAttachmentsTest {
  @get:Rule val compose = createComposeRule()

  @Test
  fun attachmentPreviewsLoadFromPreviewUrlAndTappingOpensRenderedUrl() {
    val body = """
      {
        "thread": {
          "threadId": "cthr_1",
          "status": "open",
          "commentCount": 1,
          "settings": {
            "signIn": {"sso": true, "email": false},
            "reactions": true,
            "avatarUploaderId": null,
            "attachmentUploaderId": null,
            "sort": "newest",
            "theme": {"colorScheme": "light"},
            "branding": false
          }
        },
        "comments": [
          {
            "id": "cmt_1",
            "parentId": null,
            "depth": 0,
            "author": {"id": "cmtr_1", "name": "Ada", "avatarUrl": null},
            "body": "Look",
            "attachments": [
              {
                "assetId": "asset_pic",
                "type": "image",
                "url": "https://cdn.calmlens.test/v1/assets/proj/asset_pic/rendered",
                "previewUrl": "https://cdn.calmlens.test/v1/assets/proj/asset_pic/preview"
              },
              {
                "assetId": "asset_vid",
                "type": "video",
                "url": "https://cdn.calmlens.test/v1/assets/proj/asset_vid/rendered",
                "previewUrl": "https://cdn.calmlens.test/v1/assets/proj/asset_vid/preview"
              }
            ],
            "status": "published",
            "featured": false,
            "likes": 0,
            "liked": false,
            "own": false,
            "replyCount": 0,
            "createdAt": 1765000000000,
            "editedAt": null
          }
        ],
        "nextCursor": null
      }
    """.trimIndent()
    val loadedUrls = CopyOnWriteArrayList<String>()
    val openedUrls = mutableListOf<String>()
    val uriHandler = object : UriHandler {
      override fun openUri(uri: String) {
        openedUrls += uri
      }
    }
    val transport = Transport {
      Transport.Response(200, mapOf("content-type" to listOf("application/json")), body.toByteArray())
    }
    compose.setContent {
      CompositionLocalProvider(LocalUriHandler provides uriHandler) {
        CalmLensComments(
          projectId = "proj_1",
          thread = "article-1",
          commenterToken = null,
          baseUrl = "https://api.calmlens.test/v1",
          transport = transport,
          liveTransport = { _, _, _ -> Closeable {} },
          imageLoader = { url -> loadedUrls += url; ImageBitmap(1, 1) },
        )
      }
    }
    compose.waitUntil(5_000) {
      compose.onAllNodes(androidx.compose.ui.test.hasTestTag("comment.cmt_1.attachment.asset_vid")).fetchSemanticsNodes().isNotEmpty()
    }
    compose.waitUntil(5_000) { loadedUrls.size >= 2 }
    assertEquals(
      setOf(
        "https://cdn.calmlens.test/v1/assets/proj/asset_pic/preview",
        "https://cdn.calmlens.test/v1/assets/proj/asset_vid/preview",
      ),
      loadedUrls.toSet(),
    )
    compose.onNodeWithTag("comment.cmt_1.attachment.asset_vid").performClick()
    assertEquals(listOf("https://cdn.calmlens.test/v1/assets/proj/asset_vid/rendered"), openedUrls)
  }
}
