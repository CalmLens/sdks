// Copies this repository's @calmlens/react-native into node_modules, with the Swift sources its pod
// builds, so the native build always uses the SDK beside this example. Runs after `bun install`;
// run it again (`bun run sync-sdk`) after changing the SDK, then rebuild the app. An app outside
// this repository installs the published package and needs none of this.
import { execFileSync } from "node:child_process";
import { cpSync, rmSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const app = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const sdk = resolve(app, "../../react-native");
const target = resolve(app, "node_modules/@calmlens/react-native");
execFileSync(
  process.execPath,
  [resolve(sdk, "../scripts/vendor-swift.mjs"), resolve(sdk, "ios/vendor")],
  { stdio: "inherit" },
);
rmSync(target, { recursive: true, force: true });
for (const entry of [
  "package.json",
  "app.plugin.js",
  "expo-module.config.json",
  "src",
  "ios",
  "android",
]) {
  cpSync(resolve(sdk, entry), resolve(target, entry), {
    recursive: true,
    filter: (path) =>
      !path.includes("/node_modules") && !path.includes("/build/") && !path.endsWith("/build"),
  });
}
