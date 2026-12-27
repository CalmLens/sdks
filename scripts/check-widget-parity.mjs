// Refuses widgets that exist on the web but not in the native SDKs. The list starts from the
// components `calmlens/react` exports, so a new web widget fails here until it's in the shared widget
// contract (packages/sdk-contract/widgetContract.ts in the main repository), whose per-platform tests
// check its props, and in Solid, Angular, SwiftUI, Compose, React Native (on phones and on the web) and Flutter.
//
// It runs in CI and, through .githooks/pre-push, on every commit pushed:
//
//   node scripts/check-widget-parity.mjs            the files here
//   node scripts/check-widget-parity.mjs <commit>   a commit

import { execFileSync } from "node:child_process";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

/** Web exports that aren't widgets of their own, and why the native SDKs have no counterpart. */
const WEB_ONLY = {
  CalmLensCommentsPreview: "Server rendering, which apps don't have.",
  CalmLensReviewsPreview: "Server rendering, which apps don't have.",
  CalmLensProvider: "Shared defaults for React. React Native exports its own from ./hooks.",
};

const CONTRACT = "go/testdata/widget-contract.json";
const PLATFORMS = [
  {
    name: "Solid",
    paths: "javascript/src/solid/index.jsx",
    declares: (widget) => new RegExp(`^export const ${widget}\\b`, "m"),
  },
  {
    name: "Angular",
    paths: "javascript/src/angular/index.ts",
    declares: (widget) => new RegExp(`^export class ${widget}\\b`, "m"),
  },
  {
    name: "SwiftUI",
    paths: "swift/Sources/CalmLensUI/*.swift",
    declares: (widget) => new RegExp(`^public struct ${widget}\\b[^{]*:[^{]*\\bView\\b`, "m"),
  },
  {
    name: "Jetpack Compose",
    paths: "java/android/calmlens-android/src/main/*.kt",
    declares: (widget) => new RegExp(`^public fun (<[^>]+> )?${widget}\\(`, "m"),
  },
  {
    name: "React Native",
    paths: "react-native/src/index.tsx",
    declares: (widget) => new RegExp(`^export (function|const) ${widget}\\b`, "m"),
  },
  {
    name: "React Native for web",
    paths: "react-native/src/index.web.tsx",
    declares: (widget) => new RegExp(`^export (function|const) ${widget}\\b`, "m"),
  },
  {
    name: "Flutter",
    paths: "flutter/lib/src/*.dart",
    declares: (widget) => new RegExp(`^class ${widget}\\b`, "m"),
  },
];

const git = (root, ...args) =>
  execFileSync("git", args, { cwd: root, encoding: "utf8", maxBuffer: 1 << 28 });

/** Every file matching a Git path pattern, joined: in a commit, or here when there's none. */
const readAll = (root, commit, pattern) => {
  const source = commit ? [commit] : ["--untracked"];
  try {
    return git(
      root,
      "grep",
      "-h",
      "-e",
      "",
      ...source,
      "--",
      `:(glob)${pattern.replace("/*.", "/**/*.")}`,
    );
  } catch (error) {
    if (error.status === 1) return "";
    throw error;
  }
};

/** What's missing, one line each. */
export const findGaps = (root, commit) => {
  const web = readAll(root, commit, "javascript/src/*.tsx");
  const widgets = [
    ...new Set(
      [...web.matchAll(/^export (?:const|function) (CalmLens[A-Z]\w*)/gm)].map(([, name]) => name),
    ),
  ].filter((name) => !(name in WEB_ONLY));
  if (widgets.length === 0)
    return ["No web widgets found, so this check is looking in the wrong place."];
  const contract = JSON.parse(readAll(root, commit, CONTRACT) || '{"widgets":[]}');
  const contracted = new Set(contract.widgets.map(({ name }) => name));
  const platforms = PLATFORMS.map((platform) => ({
    ...platform,
    source: readAll(root, commit, platform.paths),
  }));
  return widgets.flatMap((widget) => {
    const missing = platforms.filter(({ source, declares }) => !declares(widget).test(source));
    const places = missing.map(({ name }) => name);
    if (!contracted.has(widget)) places.push("the widget contract");
    return places.length > 0 ? [`${widget} is missing from ${places.join(", ")}.`] : [];
  });
};

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const gaps = findGaps(join(import.meta.dirname, ".."), process.argv[2]);
  if (gaps.length > 0) {
    console.error(
      `These widgets aren't on every platform:\n${gaps.map((gap) => `- ${gap}`).join("\n")}`,
    );
    process.exit(1);
  }
}
