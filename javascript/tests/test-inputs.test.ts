import { expect, test } from "bun:test";
import { crc32, inflateSync } from "node:zlib";
import { CalmLensError, SDK_ERROR_CODES } from "../src/client/CalmLensError";
import {
  type ClassificationTestSignal,
  detectTestImage,
  detectTestTrigger,
  generateCompactTestCode,
  generateMediaTestCode,
  generateTestTextCode,
  getTestInputQualifiers,
  paintTestImage,
  TEST_INPUT_PRESETS,
  TEST_INPUT_QUALIFIER_ERRORS,
  type TestInput,
  testInputForSignal,
} from "../src/test-inputs";
import { testdata } from "./testdata";

const key = "01234567012345670123456701234567";
test("rejects truncated image data and missing keys", async () => {
  const image = await paintTestImage("violence", key);
  expect(await detectTestImage({ ...image, rgba: image.rgba.slice(0, -4) }, key)).toBeUndefined();
  expect(await detectTestImage(image, "")).toBeUndefined();
  expect(await detectTestImage(image, key)).toEqual({
    instances: [{ category: "violence", qualifiers: [] }],
  });
});

// The shared contract every SDK replays (packages/sdk-contract/testInputs.ts).
const fixture = testdata("test-inputs.json");
const scenarioOf = (source: { input?: TestInput; signal?: ClassificationTestSignal }) =>
  source.signal ?? (source.input as TestInput);
/** The rejection's error code, or the rejection's name when the call succeeded. */
const rejectionCode = (name: string, run: Promise<unknown>) =>
  run.then(
    () => name,
    (error) => (error instanceof CalmLensError ? error.code : error),
  );

test("generates the contract's text codes and reads them back", async () => {
  for (const testCase of fixture.text) {
    const code = await generateTestTextCode(scenarioOf(testCase), testCase.key);
    expect({ name: testCase.name, code }).toEqual({ name: testCase.name, code: testCase.code });
    expect(await detectTestTrigger(code, testCase.key)).toEqual(
      testCase.signal ? testInputForSignal(testCase.signal) : testCase.input,
    );
  }
});

test("recognises a code only as the whole text", async () => {
  const code = await generateTestTextCode("harassment", key);
  expect(await detectTestTrigger(`  ${code}\n`, key)).toEqual(testInputForSignal("harassment"));
  expect(await detectTestTrigger(`Nice post ${code}`, key)).toBeUndefined();
  expect(await detectTestTrigger(`${code} ${code}`, key)).toBeUndefined();
});

test("generates the contract's compact codes and reads them back as their scenario", async () => {
  for (const { signal, key: codeKey, code, input } of fixture.compactCodes.codes) {
    const generated = await generateCompactTestCode(signal, codeKey);
    expect({ signal, code: generated }).toEqual({ signal, code });
    expect(generated).toHaveLength(fixture.compactCodes.length);
    expect(await detectTestTrigger(` ${generated.toUpperCase()} `, codeKey)).toEqual(input);
    expect(await detectTestTrigger(`Nice post ${generated}`, codeKey)).toBeUndefined();
  }
  expect(await rejectionCode("signed", generateCompactTestCode("nonsense" as never, key))).toBe(
    SDK_ERROR_CODES.INVALID_ARGUMENT,
  );
  expect(await rejectionCode("signed", generateCompactTestCode("violence", "not-a-key"))).toBe(
    SDK_ERROR_CODES.INVALID_ARGUMENT,
  );
});

test("signs an instance without qualifiers as one with none", async () => {
  for (const { key: codeKey, input, code } of fixture.defaultQualifiers)
    expect(await generateTestTextCode(input, codeKey)).toBe(code);
});

test("generates the contract's media phrases", async () => {
  for (const testCase of fixture.media)
    expect(await generateMediaTestCode(testCase.signal, testCase.key)).toBe(testCase.code);
});

test("matches the contract's presets and signal shortcuts", () => {
  expect(TEST_INPUT_PRESETS).toEqual(fixture.presets);
  for (const { signal, kind, input } of fixture.signalInputs)
    expect(testInputForSignal(signal, kind)).toEqual(input);
});

test("rejects the contract's invalid inputs", async () => {
  for (const rejection of fixture.rejections) {
    const run =
      rejection.kind === "media"
        ? generateMediaTestCode(rejection.signal, rejection.key)
        : generateTestTextCode(scenarioOf(rejection), rejection.key);
    const error = await run.then(
      () => undefined,
      (caught) => caught,
    );
    // A refused qualifier's details: its category, qualifier, reason and allowed list.
    const { path: _path, ...details } = error instanceof CalmLensError ? (error.details ?? {}) : {};
    expect({
      name: rejection.name,
      code: error instanceof CalmLensError ? error.code : error,
      ...(rejection.details ? { details } : {}),
    }).toEqual({
      name: rejection.name,
      code: SDK_ERROR_CODES.INVALID_ARGUMENT,
      ...(rejection.details ? { details: rejection.details } : {}),
    });
  }
});

test("rejects each qualifier mistake with its own reason, naming the qualifier", async () => {
  const refusal = async (category: string, qualifiers: string[]) => {
    const error = await generateTestTextCode(
      { instances: [{ category, qualifiers }] } as unknown as TestInput,
      key,
    ).catch((caught) => caught);
    expect(error).toBeInstanceOf(CalmLensError);
    const { allowed: _allowed, ...details } = error.details ?? {};
    return { code: error.code, ...details };
  };
  const at = (index: number, category: string, qualifier: string, reason: string) => ({
    code: SDK_ERROR_CODES.INVALID_ARGUMENT,
    path: ["instances", 0, "qualifiers", index],
    category,
    qualifier,
    reason,
  });
  const { unknown, automatic, repeated } = TEST_INPUT_QUALIFIER_ERRORS;
  expect(await refusal("harassment", ["harassment-insult"])).toEqual(
    at(0, "harassment", "harassment-insult", unknown),
  );
  expect(await refusal("harassment", ["harassment-abuse", "hate-symbol"])).toEqual(
    at(1, "harassment", "hate-symbol", unknown),
  );
  expect(await refusal("sexual", ["sexual-text"])).toEqual(
    at(0, "sexual", "sexual-text", automatic),
  );
  expect(await refusal("harassment", ["sexual-text"])).toEqual(
    at(0, "harassment", "sexual-text", automatic),
  );
  expect(await refusal("harassment", ["harassment-threat", "harassment-threat"])).toEqual(
    at(1, "harassment", "harassment-threat", repeated),
  );
  const unknownError = await generateTestTextCode(
    { instances: [{ category: "sexual", qualifiers: ["sexual-unknown"] }] } as unknown as TestInput,
    key,
  ).catch((caught) => caught);
  expect(unknownError.details.allowed).toEqual(getTestInputQualifiers("sexual"));
});

test("lists the qualifiers a test input may give for a category", () => {
  expect(getTestInputQualifiers("harassment")).toContain("harassment-abuse");
  expect(getTestInputQualifiers("sexual")).not.toContain("sexual-text");
});

/** A PNG's size and RGBA pixels, checking its chunks' CRCs and the zlib stream's checksum. */
const decodePng = (png: Uint8Array) => {
  const view = new DataView(png.buffer, png.byteOffset, png.byteLength);
  expect([...png.subarray(0, 8)]).toEqual([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const chunks: { kind: string; body: Uint8Array }[] = [];
  for (let offset = 8; offset < png.length; ) {
    const length = view.getUint32(offset);
    const typed = png.subarray(offset + 4, offset + 8 + length);
    expect(view.getUint32(offset + 8 + length)).toBe(crc32(typed));
    chunks.push({ kind: new TextDecoder().decode(typed.subarray(0, 4)), body: typed.subarray(4) });
    offset += 12 + length;
  }
  expect(chunks.map((chunk) => chunk.kind)).toEqual(["IHDR", "IDAT", "IEND"]);
  const header = new DataView(chunks[0]!.body.buffer, chunks[0]!.body.byteOffset);
  const [width, height] = [header.getUint32(0), header.getUint32(4)];
  expect([...chunks[0]!.body.subarray(8)]).toEqual([8, 6, 0, 0, 0]);
  const raw = inflateSync(chunks[1]!.body);
  const rgba = new Uint8Array(width * height * 4);
  for (let row = 0; row < height; row++) {
    expect(raw[row * (width * 4 + 1)]).toBe(0);
    rgba.set(raw.subarray(row * (width * 4 + 1) + 1, (row + 1) * (width * 4 + 1)), row * width * 4);
  }
  return { width, height, rgba };
};

test("paints a test image as a PNG of its pixels", async () => {
  const image = await paintTestImage(TEST_INPUT_PRESETS.regionalDelivery, key);
  expect(decodePng(image.png)).toEqual({
    width: image.width,
    height: image.height,
    rgba: image.rgba,
  });
});

// One test per image: painting and reading a whole image is slow enough that the contract's set
// doesn't fit one test's time limit on a CI runner.
for (const testCase of fixture.images)
  test(`paints the contract's ${testCase.name} test image byte for byte`, async () => {
    const image = await paintTestImage(scenarioOf(testCase), testCase.key);
    expect({ width: image.width, height: image.height }).toEqual({
      width: testCase.width,
      height: testCase.height,
    });
    expect(new Bun.CryptoHasher("sha256").update(image.rgba).digest("hex")).toBe(
      testCase.rgbaSha256,
    );
    expect(await detectTestImage(image, testCase.key)).toEqual(
      testCase.signal ? testInputForSignal(testCase.signal, "image") : testCase.input,
    );
  });

test("refuses to paint the contract's test images that are too large", async () => {
  for (const rejection of fixture.imageRejections)
    expect({
      name: rejection.name,
      code: await rejectionCode(
        rejection.name,
        paintTestImage(scenarioOf(rejection), rejection.key),
      ),
    }).toEqual({ name: rejection.name, code: SDK_ERROR_CODES.INVALID_ARGUMENT });
});
