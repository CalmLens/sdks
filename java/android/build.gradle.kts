plugins {
  id("com.android.library") version "9.4.1" apply false
  id("ru.vyarus.animalsniffer") version "2.0.1" apply false
  id("org.jetbrains.kotlin.plugin.compose") version "2.4.10" apply false
}

// The version is the Java SDK's own, from its package.json, so the core and the Android library
// always release together.
val sdkVersion: String =
  Regex("\"version\"\\s*:\\s*\"([^\"]+)\"")
    .find(file("../package.json").readText())!!
    .groupValues[1]

allprojects {
  group = "com.calmlens"
  version = sdkVersion
}
