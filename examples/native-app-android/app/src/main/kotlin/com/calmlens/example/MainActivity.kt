package com.calmlens.example

import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.NavigationBar
import androidx.compose.material3.NavigationBarItem
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableStateListOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import com.calmlens.android.CalmLensAsset
import com.calmlens.android.CalmLensComments
import com.calmlens.android.CalmLensMediaPicker
import com.calmlens.android.CalmLensUploader
import com.calmlens.app.PickedAsset
import java.net.URL
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.json.JSONObject

/**
 * Where the app finds CalmLens and the server that signs its tokens. Without `calmlens.projectId` it
 * runs against the examples' local demo server; with it, against CalmLens and your server.
 */
private object Config {
  val demo = BuildConfig.PROJECT_ID.isEmpty()
  val projectId = if (demo) "proj_demo" else BuildConfig.PROJECT_ID
  val uploaderId = if (demo) "upl_demo" else BuildConfig.UPLOADER_ID
  val tokenUrl = if (demo) "${BuildConfig.DEMO_SERVER}/tokens" else BuildConfig.TOKEN_URL
  /** The API and CDN; null for CalmLens's own. */
  val baseUrl = if (demo) "${BuildConfig.DEMO_SERVER}/v1" else null
  val cdnBaseUrl = if (demo) "${BuildConfig.DEMO_SERVER}/cdn/v1" else null
  /** The asset shown before one is picked. */
  val assetUrl = if (demo) "${BuildConfig.DEMO_SERVER}/cdn/v1/assets/proj_demo/asset_demo002" else BuildConfig.ASSET_URL.ifEmpty { null }
}

class MainActivity : ComponentActivity() {
  override fun onCreate(savedInstanceState: Bundle?) {
    enableEdgeToEdge()
    super.onCreate(savedInstanceState)
    setContent { MaterialTheme { Example() } }
  }
}

/**
 * A token your server signed for the signed-in user: `GET <tokenUrl>/commenter`, `/upload` or
 * `/picker`, answering `{ "token": "…" }`. Never sign tokens in the app: that needs your API key.
 * Blocking, so call it off the main thread.
 */
private fun fetchToken(kind: String): String {
  check(Config.tokenUrl.isNotEmpty()) { "Set calmlens.tokenUrl" }
  val body = URL("${Config.tokenUrl.trimEnd('/')}/$kind").readText()
  return JSONObject(body).getString("token")
}

private enum class Tab(val label: String, val icon: String) { UPLOAD("Upload", "⬆"), LIBRARY("Library", "🖼"), COMMENTS("Comments", "💬") }

@Composable
private fun Example() {
  var tab by rememberSaveable { mutableStateOf(Tab.UPLOAD) }
  val tabs = if (Config.demo) listOf(Tab.UPLOAD, Tab.LIBRARY) else Tab.entries
  Scaffold(
    bottomBar = {
      NavigationBar {
        for (each in tabs) {
          NavigationBarItem(selected = tab == each, onClick = { tab = each }, icon = { Text(each.icon) }, label = { Text(each.label) })
        }
      }
    },
  ) { padding ->
    Column(Modifier.padding(padding).fillMaxSize()) {
      when (tab) {
        Tab.UPLOAD -> Uploads()
        Tab.LIBRARY -> Library()
        Tab.COMMENTS -> Comments()
      }
    }
  }
}

/** The uploader: each file's progress and decision. */
@Composable
private fun Uploads() {
  Column(Modifier.verticalScroll(rememberScrollState()).padding(top = 16.dp)) {
    Text("Upload", Modifier.padding(horizontal = 16.dp), style = MaterialTheme.typography.headlineMedium)
    // The uploader calls the provider off the main thread, once for each upload.
    CalmLensUploader(
      uploaderId = Config.uploaderId,
      uploadTokens = { fetchToken("upload") },
      multiple = true,
      accept = listOf("image/*", "video/*", "application/pdf"),
      baseUrl = Config.baseUrl,
      cdnBaseUrl = Config.cdnBaseUrl ?: com.calmlens.android.WebViewHumanCheck.DEFAULT_CDN_BASE_URL,
    )
    if (Config.demo) {
      Text(
        "Uploads go to the demo server's Uploads folder, so the Library tab lists them too.",
        Modifier.padding(horizontal = 16.dp),
        style = MaterialTheme.typography.bodySmall,
      )
    }
  }
}

/** The media picker in a bottom sheet, and the assets chosen with it shown with the asset view. */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun Library() {
  var picking by remember { mutableStateOf(false) }
  val chosen = remember { mutableStateListOf<PickedAsset>() }
  Column(
    Modifier.verticalScroll(rememberScrollState()).padding(16.dp),
    verticalArrangement = Arrangement.spacedBy(16.dp),
  ) {
    Text("Library", style = MaterialTheme.typography.headlineMedium)
    Button(onClick = { picking = true }, Modifier.fillMaxWidth()) { Text("Choose from the library") }
    if (chosen.isEmpty()) Config.assetUrl?.let { CalmLensAsset(src = it, modifier = Modifier.fillMaxWidth().height(240.dp)) }
    for (asset in chosen) {
      key(asset.id()) {
        Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
          CalmLensAsset(src = asset.url(), alt = asset.altText(), modifier = Modifier.fillMaxWidth().height(240.dp))
          Text(asset.name(), style = MaterialTheme.typography.bodySmall)
        }
      }
    }
  }
  if (picking) {
    ModalBottomSheet(onDismissRequest = { picking = false }, sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true)) {
      CalmLensMediaPicker(
        projectId = Config.projectId,
        onSelect = { assets ->
          chosen.clear()
          chosen.addAll(assets)
          picking = false
        },
        modifier = Modifier.fillMaxSize(),
        pickerTokens = { fetchToken("picker") },
        multiple = true,
        maxSelected = 4,
        // New photos and files upload through the uploader, and the picker chooses them once they're allowed.
        uploaderId = Config.uploaderId,
        uploadTokens = { fetchToken("upload") },
        baseUrl = Config.baseUrl,
        cdnBaseUrl = Config.cdnBaseUrl ?: com.calmlens.android.WebViewHumanCheck.DEFAULT_CDN_BASE_URL,
        onCancel = { picking = false },
      )
    }
  }
}

/** A comment thread, signed in when your server signs a commenter token. */
@Composable
private fun Comments() {
  var commenterToken by remember { mutableStateOf<String?>(null) }
  LaunchedEffect(Unit) {
    commenterToken = withContext(Dispatchers.IO) { runCatching { fetchToken("commenter") }.getOrNull() }
  }
  Column(Modifier.verticalScroll(rememberScrollState())) {
    key(commenterToken) {
      CalmLensComments(projectId = Config.projectId, thread = BuildConfig.THREAD, commenterToken = commenterToken)
    }
  }
}
