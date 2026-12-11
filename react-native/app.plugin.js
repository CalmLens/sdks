// The Expo config plugin: `"plugins": ["@calmlens/react-native"]` in app.json. For the Android
// build it adds the CalmLens Maven repository (https://maven.calmlens.com), which serves
// com.calmlens:calmlens-android, through Expo's `android.extraMavenRepos` Gradle property, keeping
// any repositories already listed there, and raises `android.minSdkVersion` to 26 (Android 8), the
// lowest the CalmLens Android library runs on, unless the app already asks for more.
const { withGradleProperties } = require("expo/config-plugins");

const REPOSITORIES = "android.extraMavenRepos";
const REPOSITORY = "https://maven.calmlens.com";
const MIN_SDK = "android.minSdkVersion";
const LOWEST_SDK = 26;

/** Sets the Gradle property `key` to what `change` makes of its current value (or undefined). */
const setProperty = (properties, key, change) => {
  const existing = properties.find((item) => item.type === "property" && item.key === key);
  const value = change(existing?.value);
  if (existing) existing.value = value;
  else properties.push({ type: "property", key, value });
};

const withCalmLens = (config) =>
  withGradleProperties(config, (config) => {
    setProperty(config.modResults, REPOSITORIES, (current) => {
      let repositories = [];
      try {
        repositories = current ? JSON.parse(current) : [];
      } catch {
        throw new Error(`${REPOSITORIES} in gradle.properties isn't a JSON list`);
      }
      if (!repositories.some((repository) => (repository.url ?? repository) === REPOSITORY))
        repositories.push({ url: REPOSITORY });
      return JSON.stringify(repositories);
    });
    setProperty(config.modResults, MIN_SDK, (current) => {
      const asked = Number.parseInt(current ?? "", 10);
      return String(Number.isNaN(asked) ? LOWEST_SDK : Math.max(asked, LOWEST_SDK));
    });
    return config;
  });

module.exports = withCalmLens;
