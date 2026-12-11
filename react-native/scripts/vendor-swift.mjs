// Copies the CalmLens Swift package's sources into ios/vendor, which the pod builds: run before the
// package is packed, and before building an example app from this checkout.
import { cpSync, mkdirSync, rmSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const sources = resolve(root, "../swift/Sources");
const vendor = resolve(root, "ios/vendor");
rmSync(vendor, { recursive: true, force: true });
mkdirSync(vendor, { recursive: true });
for (const target of ["CalmLens", "CalmLensUI"])
  cpSync(resolve(sources, target), resolve(vendor, target), { recursive: true });
