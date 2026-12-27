// Copies the CalmLens Swift package's sources into a folder of the React Native or Flutter package,
// whose iOS half builds them: node vendor-swift.mjs <folder>. Run before either package is packed,
// and before building an example app from this checkout.
import { cpSync, mkdirSync, rmSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const [folder] = process.argv.slice(2);
if (!folder) throw new Error("Usage: node vendor-swift.mjs <folder>");
const sources = resolve(dirname(fileURLToPath(import.meta.url)), "../swift/Sources");
const vendor = resolve(folder);
rmSync(vendor, { recursive: true, force: true });
mkdirSync(vendor, { recursive: true });
for (const target of ["CalmLens", "CalmLensUI"])
  cpSync(resolve(sources, target), resolve(vendor, target), { recursive: true });
