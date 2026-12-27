// Puts the files the published Flutter package has, and this repository keeps elsewhere, into flutter/:
// the Swift sources its iOS half builds, and the changelog of the Java SDK, whose releases it shares.
// Run before `flutter pub publish` (release-flutter.yml).
import { execFileSync } from "node:child_process";
import { copyFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const scripts = dirname(fileURLToPath(import.meta.url));
const flutter = resolve(scripts, "../flutter");
execFileSync(
  process.execPath,
  [resolve(scripts, "vendor-swift.mjs"), resolve(flutter, "ios/calmlens/Sources/calmlens/Vendor")],
  { stdio: "inherit" },
);
copyFileSync(resolve(scripts, "../java/CHANGELOG.md"), resolve(flutter, "CHANGELOG.md"));
