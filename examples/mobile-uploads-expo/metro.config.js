const fs = require("node:fs");
const path = require("node:path");
const { getDefaultConfig } = require("expo/metro-config");

const config = getDefaultConfig(__dirname);

// `@calmlens/sdk` and `@calmlens/react-native` are linked from `javascript` and `react-native`
// in this repo (see the README). Metro only bundles files it watches, so watch their real folders.
const linked = ["node_modules/calmlens", "node_modules/@calmlens/sdk", "node_modules/@calmlens/react-native"]
  .map((entry) => {
    try {
      return fs.realpathSync(path.join(__dirname, entry));
    } catch {
      return null;
    }
  })
  .filter((dir) => dir && !dir.startsWith(__dirname));

if (linked.length > 0) {
  config.watchFolders = [...new Set([...(config.watchFolders ?? []), ...linked])];
  config.resolver.nodeModulesPaths = [
    path.join(__dirname, "node_modules"),
    ...linked.map((dir) => path.join(dir, "node_modules")),
  ];
}

module.exports = config;
