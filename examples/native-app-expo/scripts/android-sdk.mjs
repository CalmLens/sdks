// Publishes this repository's Android library, and the Java SDK it builds on, into the library's
// own Maven repository folder (java/android/calmlens-android/build/release), which
// plugins/withThisCheckout.js adds to the app's Android build. `bun run android` runs it first, so
// the app always uses the SDK beside this example. An app outside this repository uses the
// published com.calmlens:calmlens-android and needs none of this.
//
// The library builds with its own Gradle, not the app's: React Native's Gradle plugins and the
// library each need a Gradle version the other can't build with, so one build can't include both.
import { execFileSync } from "node:child_process";
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const app = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const library = resolve(app, "../../java/android");
const { version } = JSON.parse(readFileSync(resolve(library, "../package.json"), "utf8"));

execFileSync(
  resolve(library, "gradlew"),
  [
    "-p",
    library,
    "-q",
    ":calmlens-android:publishReleasePublicationToReleaseRepository",
    ":calmlens-sdk:jar",
  ],
  { stdio: "inherit" },
);

// The library's POM depends on com.calmlens:calmlens-sdk, which Maven publishes; put the jar the
// library's build made beside it, with a POM for its one dependency.
const core = resolve(
  library,
  `calmlens-android/build/release/com/calmlens/calmlens-sdk/${version}`,
);
mkdirSync(core, { recursive: true });
copyFileSync(
  resolve(library, `core/build/libs/calmlens-sdk-${version}.jar`),
  resolve(core, `calmlens-sdk-${version}.jar`),
);
writeFileSync(
  resolve(core, `calmlens-sdk-${version}.pom`),
  `<?xml version="1.0" encoding="UTF-8"?>
<project xmlns="http://maven.apache.org/POM/4.0.0">
  <modelVersion>4.0.0</modelVersion>
  <groupId>com.calmlens</groupId>
  <artifactId>calmlens-sdk</artifactId>
  <version>${version}</version>
  <dependencies>
    <dependency>
      <groupId>com.google.code.gson</groupId>
      <artifactId>gson</artifactId>
      <version>2.11.0</version>
    </dependency>
  </dependencies>
</project>
`,
);
