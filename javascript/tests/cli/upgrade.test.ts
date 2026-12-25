import { expect, test } from "bun:test";
import { detectInstallation, isNewer } from "../../src/cli/upgrade";

test("upgrade uses whatever installed the CLI", () => {
  const cases: [path: string, method: string, command: string, runs: boolean][] = [
    [
      "/opt/homebrew/Cellar/calmlens/0.66.0/bin/calmlens",
      "homebrew",
      "brew upgrade calmlens/sdks/calmlens",
      true,
    ],
    [
      "/Users/me/.nvm/versions/node/v26.3.0/lib/node_modules/calmlens/bin/calmlens.js",
      "npm",
      "npm install --global calmlens@latest",
      true,
    ],
    [
      "C:\\Users\\me\\AppData\\Roaming\\npm\\node_modules\\calmlens\\bin\\calmlens.js",
      "npm",
      "npm install --global calmlens@latest",
      true,
    ],
    [
      "/Users/me/.bun/install/global/node_modules/calmlens/bin/calmlens.js",
      "bun",
      "bun add --global calmlens@latest",
      true,
    ],
    [
      "/Users/me/Library/pnpm/global/5/.pnpm/calmlens@0.66.0/node_modules/calmlens/bin/calmlens.js",
      "pnpm",
      "pnpm add --global calmlens@latest",
      true,
    ],
    [
      "/Users/me/.config/yarn/global/node_modules/calmlens/bin/calmlens.js",
      "yarn",
      "yarn global add calmlens@latest",
      true,
    ],
    // Someone else's version choice: only say what to run.
    [
      "/Users/me/.npm/_npx/1f2e/node_modules/calmlens/bin/calmlens.js",
      "npx",
      "npx calmlens@latest",
      false,
    ],
    [
      "/work/app/node_modules/calmlens/bin/calmlens.js",
      "project",
      "npm install --save-dev calmlens@latest",
      false,
    ],
    [
      "C:\\Users\\me\\scoop\\apps\\calmlens\\current\\calmlens.exe",
      "scoop",
      "scoop update calmlens",
      false,
    ],
  ];
  for (const [path, method, command, runs] of cases) {
    const found = detectInstallation(path, "darwin");
    expect({ method: found.method, command: found.command, runs: Boolean(found.run) }).toEqual({
      method,
      command,
      runs,
    } as never);
  }
});

test("the install script upgrades the copy that is running, except on Windows", () => {
  expect(detectInstallation("/Users/me/tools/calmlens", "linux")).toEqual({
    method: "script",
    command: "curl -fsSL https://calmlens.com/install.sh | sh",
    directory: "/Users/me/tools",
  });
  const windows = detectInstallation(
    "C:\\Users\\me\\AppData\\Local\\CalmLens\\bin\\calmlens.exe",
    "win32",
  );
  expect(windows.directory).toBeUndefined();
  expect(windows.command).toContain("install.ps1");
});

test("versions compare as numbers, and a release beats its prerelease", () => {
  expect(isNewer("0.100.0", "0.66.0")).toBe(true);
  expect(isNewer("0.66.0", "0.66.0")).toBe(false);
  expect(isNewer("0.65.9", "0.66.0")).toBe(false);
  expect(isNewer("1.0.0", "1.0.0-beta.1")).toBe(true);
});
