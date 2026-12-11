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
  }
}

rootProject.name = "calmlens-android-build"

// The Java SDK, built from its own sources (core/) so the Android library and its tests use this
// checkout's core. The project is named for the Java SDK's artifact, so the published AAR's pom
// depends on com.calmlens:calmlens-sdk at the same version.
include(":calmlens-sdk")
project(":calmlens-sdk").projectDir = file("core")
include(":calmlens-android")
