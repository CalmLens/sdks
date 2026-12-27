// Builds the app against this repository's Android library in place of the published
// com.calmlens:calmlens-android, so the example always runs the SDK beside it: the app's Android
// build reads the library from the Maven repository folder that scripts/local-android-sdk.mjs publishes
// it to, at the Java SDK's version here. An app outside this repository leaves this plugin out.
const { withProjectBuildGradle } = require("expo/config-plugins");

const MARK = "// This repository's Android library (plugins/withThisCheckout.js).";
const BLOCK = `
${MARK}
allprojects {
  repositories {
    exclusiveContent {
      forRepository { maven { url = uri("\${rootDir}/../../../java/android/calmlens-android/build/release") } }
      filter { includeGroup("com.calmlens") }
    }
  }
  def calmLensVersion = new groovy.json.JsonSlurper()
    .parse(new File(rootDir, "../../../java/package.json")).version
  configurations.configureEach {
    resolutionStrategy.eachDependency { details ->
      if (details.requested.group == "com.calmlens" && details.requested.name in ["calmlens-android", "calmlens-sdk"]) {
        details.useVersion(calmLensVersion)
      }
    }
  }
}
`;

module.exports = (config) =>
  withProjectBuildGradle(config, (config) => {
    if (!config.modResults.contents.includes(MARK)) config.modResults.contents += BLOCK;
    return config;
  });
