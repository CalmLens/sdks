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

// The Java SDK, built from its own sources so the Android library and its tests use this checkout's
// core. Published builds depend on com.calmlens:calmlens-sdk at the same version instead.
include(":core")
include(":calmlens-android")
