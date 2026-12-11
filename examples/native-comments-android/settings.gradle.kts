pluginManagement {
  repositories {
    google()
    mavenCentral()
    gradlePluginPortal()
  }
}

dependencyResolutionManagement {
  repositoriesMode.set(RepositoriesMode.FAIL_ON_PROJECT_REPOS)
  repositories {
    google()
    mavenCentral()
    maven {
      url = uri("https://maven.calmlens.com")
      content { includeGroup("com.calmlens") }
    }
  }
}

rootProject.name = "native-comments-android"
include(":app")

// This repository's Android library in place of the published com.calmlens:calmlens-android, so the
// example always builds against the SDK beside it. An app outside this repository leaves this out.
includeBuild("../../java/android")
