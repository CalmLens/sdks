// CalmLens for Android: Jetpack Compose views for comments, uploads and assets over the Java SDK's
// app client. Published as com.calmlens:calmlens-android (an AAR).
plugins {
  id("com.android.library")
  id("org.jetbrains.kotlin.plugin.compose")
  `maven-publish`
}

android {
  namespace = "com.calmlens.android"
  // 36 and Compose BOM 2026.06: later Compose releases need compileSdk 37, which apps (and React
  // Native's template) don't use yet.
  compileSdk = 36

  defaultConfig {
    minSdk = 26
    consumerProguardFiles("consumer-rules.pro")
  }

  compileOptions {
    sourceCompatibility = JavaVersion.VERSION_17
    targetCompatibility = JavaVersion.VERSION_17
  }

  buildFeatures { compose = true }

  testOptions {
    unitTests {
      isIncludeAndroidResources = true
      all { it.systemProperty("robolectric.logging.enabled", "false") }
    }
  }

  publishing {
    singleVariant("release") {
      withSourcesJar()
      withJavadocJar()
    }
  }

  lint {
    abortOnError = true
    warningsAsErrors = false
    checkDependencies = true
  }
}

kotlin {
  jvmToolchain(17)
  explicitApi()
  // The standard library apps already have: React Native and Expo apps compile with Kotlin 2.2,
  // which can't read a newer standard library's metadata.
  coreLibrariesVersion = "2.2.0"
  // Metadata that apps on Kotlin 2.1 and later can read (a compiler reads the next version's).
  compilerOptions {
    languageVersion.set(org.jetbrains.kotlin.gradle.dsl.KotlinVersion.KOTLIN_2_2)
    apiVersion.set(org.jetbrains.kotlin.gradle.dsl.KotlinVersion.KOTLIN_2_2)
  }
}

dependencies {
  api(project(":calmlens-sdk"))

  val composeBom = platform("androidx.compose:compose-bom:2026.06.01")
  implementation(composeBom)
  api("androidx.compose.runtime:runtime")
  api("androidx.compose.ui:ui")
  implementation("androidx.compose.foundation:foundation")
  implementation("androidx.compose.material3:material3")
  implementation("androidx.activity:activity-compose:1.13.0")
  implementation("androidx.webkit:webkit:1.16.0")
  implementation("org.jetbrains.kotlinx:kotlinx-coroutines-android:1.11.0")
  // The comments view's live connection. 4.x, as React Native apps already have.
  implementation("com.squareup.okhttp3:okhttp:4.12.0")
  // Background uploads, where Android has no user-initiated jobs.
  implementation("androidx.work:work-runtime:2.10.5")

  testImplementation(composeBom)
  testImplementation("androidx.compose.ui:ui-test-junit4")
  testImplementation("androidx.compose.ui:ui-test-manifest")
  testImplementation("org.robolectric:robolectric:4.18.1")
  testImplementation("junit:junit:4.13.2")
  testImplementation("com.squareup.okhttp3:mockwebserver:4.12.0")
  testImplementation("androidx.work:work-testing:2.10.5")
}

// The CalmLens Maven repository serves each release's aar, jars and pom (and no Gradle module
// metadata), so the pom alone describes the dependencies.
tasks.withType<GenerateModuleMetadata> { enabled = false }

afterEvaluate {
  publishing {
    // Where the release workflow (release-java-sdk.yml) signs the files and gathers them.
    repositories { maven { name = "release"; url = uri(layout.buildDirectory.dir("release")) } }
    publications {
      register<MavenPublication>("release") {
        from(components["release"])
        artifactId = "calmlens-android"
        pom {
          name.set("CalmLens for Android")
          description.set("Jetpack Compose views for CalmLens comments, uploads and assets.")
          url.set("https://calmlens.com/docs/sdk/java/android")
          licenses { license { name.set("MIT License"); url.set("https://opensource.org/license/mit") } }
          scm { url.set("https://github.com/CalmLens/sdks/tree/main/java/android") }
          developers { developer { name.set("CalmLens"); url.set("https://calmlens.com") } }
        }
      }
    }
  }
}
