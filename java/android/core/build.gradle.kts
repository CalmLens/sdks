// The Java SDK's sources, compiled for the Android library. Maven builds and publishes the JAR
// (../pom.xml); this project only lets Gradle use the same code. Its coordinates match the published
// artifact, so the AAR's POM depends on com.calmlens:calmlens-sdk.
plugins {
  `java-library`
  // Checks the compiled core against Android's API at the library's minSdk (26, with the desugared
  // Java library), so a JVM-only API on the app path fails the build.
  id("ru.vyarus.animalsniffer")
}

base { archivesName.set("calmlens-sdk") }

java {
  toolchain { languageVersion.set(JavaLanguageVersion.of(17)) }
}

sourceSets {
  main {
    java {
      setSrcDirs(listOf("../../src/main/java"))
      // Android has no module path; the JAR Maven publishes keeps its module-info.
      exclude("module-info.java")
      // The mock API server is for JVM tests of server code, not apps.
      exclude("com/calmlens/testing/**")
    }
    resources { setSrcDirs(listOf("../../src/main/resources")) }
  }
}

dependencies {
  api("com.google.code.gson:gson:2.11.0")
  compileOnly("org.jspecify:jspecify:1.0.0")
  compileOnly("com.fasterxml.jackson.core:jackson-annotations:2.18.3")
  signature("com.toasttab.android:gummy-bears-api-26:0.16.0@signature")
}

animalsniffer {
  sourceSets = listOf(project.sourceSets.main.get())
  // Records are desugared by D8. Code marked @JvmOnly (the server client, and the app client's
  // java.net.http transport, which it loads only after Class.forName finds it) is skipped.
  ignore = listOf("java.lang.Record")
  annotation = "com.calmlens.internal.JvmOnly"
}
