// The Expo config plugin: `"plugins": ["@calmlens/react-native"]` in app.json.
// For Android it adds the CalmLens Maven repository (https://maven.calmlens.com) and raises
// `android.minSdkVersion` to 26 (Android 8). For iOS it ensures `NSCameraUsageDescription`,
// `NSPhotoLibraryUsageDescription`, and `NSMicrophoneUsageDescription` are configured when absent.
const { withGradleProperties, withInfoPlist } = require("expo/config-plugins");

const REPOSITORIES = "android.extraMavenRepos";
const REPOSITORY = "https://maven.calmlens.com";
const MIN_SDK = "android.minSdkVersion";
const LOWEST_SDK = 26;

const DEFAULT_CAMERA_PERMISSION = "Allow $(PRODUCT_NAME) to take photos and record videos to upload.";
const DEFAULT_PHOTOS_PERMISSION = "Allow $(PRODUCT_NAME) to access your photo library to choose uploads.";
const DEFAULT_MICROPHONE_PERMISSION = "Allow $(PRODUCT_NAME) to use your microphone when recording videos.";

/** Sets the Gradle property `key` to what `change` makes of its current value (or undefined). */
const setProperty = (properties, key, change) => {
  const existing = properties.find((item) => item.type === "property" && item.key === key);
  const value = change(existing?.value);
  if (existing) existing.value = value;
  else properties.push({ type: "property", key, value });
};

const withCalmLens = (config, options = {}) => {
  config = withGradleProperties(config, (gradleConfig) => {
    setProperty(gradleConfig.modResults, REPOSITORIES, (current) => {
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
    setProperty(gradleConfig.modResults, MIN_SDK, (current) => {
      const asked = Number.parseInt(current ?? "", 10);
      return String(Number.isNaN(asked) ? LOWEST_SDK : Math.max(asked, LOWEST_SDK));
    });
    return gradleConfig;
  });

  config = withInfoPlist(config, (plistConfig) => {
    if (!plistConfig.modResults.NSCameraUsageDescription && options.cameraPermission !== false) {
      plistConfig.modResults.NSCameraUsageDescription =
        options.cameraPermission || DEFAULT_CAMERA_PERMISSION;
    }
    if (!plistConfig.modResults.NSPhotoLibraryUsageDescription && options.photosPermission !== false) {
      plistConfig.modResults.NSPhotoLibraryUsageDescription =
        options.photosPermission || DEFAULT_PHOTOS_PERMISSION;
    }
    if (
      !plistConfig.modResults.NSMicrophoneUsageDescription &&
      options.microphonePermission !== false
    ) {
      plistConfig.modResults.NSMicrophoneUsageDescription =
        options.microphonePermission || DEFAULT_MICROPHONE_PERMISSION;
    }
    return plistConfig;
  });

  return config;
};

module.exports = withCalmLens;
