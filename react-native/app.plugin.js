// The Expo config plugin: `"plugins": ["@calmlens/react-native"]` in app.json. Adds the CalmLens
// Maven repository (https://maven.calmlens.com), which serves com.calmlens:calmlens-android, to the
// Android build's repositories through Expo's `android.extraMavenRepos` Gradle property, keeping any
// repositories already listed there.
const { withGradleProperties } = require("expo/config-plugins");

const KEY = "android.extraMavenRepos";
const REPOSITORY = "https://maven.calmlens.com";

const withCalmLens = (config) =>
  withGradleProperties(config, (config) => {
    const existing = config.modResults.find(
      (item) => item.type === "property" && item.key === KEY,
    );
    let repositories = [];
    try {
      repositories = existing ? JSON.parse(existing.value) : [];
    } catch {
      throw new Error(`${KEY} in gradle.properties isn't a JSON list`);
    }
    if (!repositories.some((repository) => (repository.url ?? repository) === REPOSITORY))
      repositories.push({ url: REPOSITORY });
    const value = JSON.stringify(repositories);
    if (existing) existing.value = value;
    else config.modResults.push({ type: "property", key: KEY, value });
    return config;
  });

module.exports = withCalmLens;
