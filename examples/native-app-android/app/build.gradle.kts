// An Android app with the CalmLens uploader, media picker, asset view and comments, from
// com.calmlens:calmlens-android. It never holds an API key: your server signs author, upload and
// picker tokens, which the app fetches. Without calmlens.projectId it runs against the examples' local
// demo server (examples/native-app-server).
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
    applicationId = "com.calmlens.example.native"
    minSdk = 26
    targetSdk = 36
    versionCode = 1
    versionName = "1.0"
    buildConfigField("String", "PROJECT_ID", "\"${setting("calmlens.projectId")}\"")
    buildConfigField("String", "THREAD", "\"${setting("calmlens.thread").ifEmpty { "native-example" }}\"")
    buildConfigField("String", "UPLOADER_ID", "\"${setting("calmlens.uploaderId")}\"")
    buildConfigField("String", "TOKEN_URL", "\"${setting("calmlens.tokenUrl")}\"")
    buildConfigField("String", "ASSET_URL", "\"${setting("calmlens.assetUrl")}\"")
    // The emulator reaches the computer it runs on at 10.0.2.2.
    buildConfigField("String", "DEMO_SERVER", "\"${setting("calmlens.demoServer").ifEmpty { "http://10.0.2.2:6480" }}\"")
  }

  // Minified as an app in the Play Store is, which the SDK has to work with.
  buildTypes {
    release {
      isMinifyEnabled = true
      isShrinkResources = true
      proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"))
      signingConfig = signingConfigs.getByName("debug")
    }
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
  implementation("com.calmlens:calmlens-android:0.67.0")
  implementation(platform("androidx.compose:compose-bom:2026.06.01"))
  implementation("androidx.compose.material3:material3")
  implementation("androidx.activity:activity-compose:1.13.0")
}
