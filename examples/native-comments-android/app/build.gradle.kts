// An Android app with CalmLens comments and uploads, from com.calmlens:calmlens-android. It never
// holds an API key: your server signs commenter and upload tokens, which the app fetches.
plugins {
  id("com.android.application")
  id("org.jetbrains.kotlin.plugin.compose")
}

/** A value from `-P<name>=…` or gradle.properties, or an empty string. */
fun setting(name: String) = (findProperty(name) as String?).orEmpty().replace("\"", "")

android {
  namespace = "com.calmlens.example"
  compileSdk = 36

  defaultConfig {
    applicationId = "com.calmlens.example.comments"
    minSdk = 26
    targetSdk = 36
    versionCode = 1
    versionName = "1.0"
    buildConfigField("String", "SITE_ID", "\"${setting("calmlens.siteId")}\"")
    buildConfigField("String", "THREAD", "\"${setting("calmlens.thread").ifEmpty { "native-example" }}\"")
    buildConfigField("String", "UPLOADER_ID", "\"${setting("calmlens.uploaderId")}\"")
    buildConfigField("String", "TOKEN_URL", "\"${setting("calmlens.tokenUrl")}\"")
  }

  compileOptions {
    sourceCompatibility = JavaVersion.VERSION_17
    targetCompatibility = JavaVersion.VERSION_17
  }

  buildFeatures {
    compose = true
    buildConfig = true
  }
}

kotlin { jvmToolchain(17) }

dependencies {
  implementation("com.calmlens:calmlens-android:0.48.2")
  implementation(platform("androidx.compose:compose-bom:2026.06.01"))
  implementation("androidx.compose.material3:material3")
  implementation("androidx.activity:activity-compose:1.13.0")
}
