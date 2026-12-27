import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { findGaps } from "./check-widget-parity.mjs";

const COMPLETE = {
  "javascript/src/chat/React.tsx": "export const CalmLensChat = forwardRef(() => null);\n",
  "go/testdata/widget-contract.json": '{ "widgets": [{ "name": "CalmLensChat" }] }\n',
  "javascript/src/solid/index.jsx": "export const CalmLensChat = createWidget(hostedChat);\n",
  "javascript/src/angular/index.ts": "export class CalmLensChat extends CalmLensWidget {}\n",
  "swift/Sources/CalmLensUI/Chat.swift": "public struct CalmLensChat: View {\n}\n",
  "java/android/calmlens-android/src/main/kotlin/com/calmlens/android/Chat.kt":
    "@Composable\npublic fun CalmLensChat(\n) {}\n",
  "react-native/src/index.tsx": "export function CalmLensChat() {}\n",
  "react-native/src/index.web.tsx": "export function CalmLensChat() {}\n",
  "flutter/lib/src/community.dart": "class CalmLensChat extends CalmLensWidget {\n}\n",
};

const repository = (t, files) => {
  const root = mkdtempSync(join(tmpdir(), "calmlens-parity-test-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  for (const [path, contents] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), contents);
  }
  const git = (...args) =>
    execFileSync(
      "git",
      [
        "-c",
        "user.name=Test",
        "-c",
        "user.email=test@example.com",
        "-c",
        "commit.gpgsign=false",
        ...args,
      ],
      { cwd: root, stdio: "ignore" },
    );
  git("init");
  return { root, git };
};

test("a widget on every platform passes", (t) => {
  assert.deepEqual(findGaps(repository(t, COMPLETE).root), []);
});

for (const path of Object.keys(COMPLETE).slice(1))
  test(`a widget missing from ${path} is refused`, (t) => {
    const { [path]: _, ...files } = COMPLETE;
    const gaps = findGaps(repository(t, files).root);
    assert.equal(gaps.length, 1);
    assert.match(gaps[0], /^CalmLensChat /);
  });

test("a commit is judged by its own files, not the ones here", (t) => {
  const { root, git } = repository(t, {
    "javascript/src/chat/React.tsx": COMPLETE["javascript/src/chat/React.tsx"],
  });
  git("add", "-A");
  git("commit", "-m", "Web only");
  for (const [path, contents] of Object.entries(COMPLETE)) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), contents);
  }
  assert.deepEqual(findGaps(root), []);
  assert.equal(findGaps(root, "HEAD").length, 1);
});
