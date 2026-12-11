package com.calmlens.example

import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import com.calmlens.android.CalmLensComments
import com.calmlens.android.CalmLensUploader
import java.net.URL
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.json.JSONObject

class MainActivity : ComponentActivity() {
  override fun onCreate(savedInstanceState: Bundle?) {
    super.onCreate(savedInstanceState)
    setContent { MaterialTheme { Surface { Example() } } }
  }
}

/**
 * A token your server signed for the signed-in user: `GET <tokenUrl>/commenter` or `/upload`,
 * answering `{ "token": "…" }`. Never sign tokens in the app: that needs your API key. Blocking, so
 * call it off the main thread.
 */
private fun fetchToken(kind: String): String {
  check(BuildConfig.TOKEN_URL.isNotEmpty()) { "Set calmlens.tokenUrl" }
  val body = URL("${BuildConfig.TOKEN_URL.trimEnd('/')}/$kind").readText()
  return JSONObject(body).getString("token")
}

@Composable
private fun Example() {
  var commenterToken by remember { mutableStateOf<String?>(null) }
  LaunchedEffect(Unit) {
    // Signed in when your server signs a commenter token; read-only otherwise.
    commenterToken = withContext(Dispatchers.IO) { runCatching { fetchToken("commenter") }.getOrNull() }
  }
  Column(
    Modifier.verticalScroll(rememberScrollState()).padding(16.dp),
    verticalArrangement = Arrangement.spacedBy(24.dp),
  ) {
    if (BuildConfig.UPLOADER_ID.isNotEmpty()) {
      // The uploader calls the provider off the main thread, once for each upload.
      CalmLensUploader(
        uploaderId = BuildConfig.UPLOADER_ID,
        uploadTokens = { fetchToken("upload") },
        accept = listOf("image/*"),
      )
    }
    key(commenterToken) {
      CalmLensComments(
        siteId = BuildConfig.SITE_ID,
        thread = BuildConfig.THREAD,
        commenterToken = commenterToken,
      )
    }
  }
}
