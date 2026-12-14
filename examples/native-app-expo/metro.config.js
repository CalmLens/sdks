const path = require("node:path");
const { getDefaultConfig } = require("expo/metro-config");

const config = getDefaultConfig(__dirname);

// @calmlens/react-native comes from react-native in this repository (see the README): bundle its
// TypeScript source, and resolve its imports (react, react-native, expo) from this app only, so
// there's one copy of each. An app outside this repository installs the package and leaves this out.
const sdk = path.resolve(__dirname, "../../react-native");
const jsSdk = path.resolve(__dirname, "../../javascript");
config.watchFolders = [...(config.watchFolders ?? []), sdk, jsSdk];
config.resolver.nodeModulesPaths = [path.join(__dirname, "node_modules")];
config.resolver.disableHierarchicalLookup = true;
const resolve = config.resolver.resolveRequest;
config.resolver.resolveRequest = (context, name, platform) =>
  name === "@calmlens/react-native"
    ? { type: "sourceFile", filePath: path.join(sdk, "src/index.tsx") }
    : (resolve ?? context.resolveRequest)(context, name, platform);

module.exports = config;
