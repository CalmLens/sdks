/**
 * Portable test inputs: presets and custom instances share one authenticated format. CalmLens
 * recognises a code only as the whole text and a test image only as the whole
 * upload, signed with the project's own key.
 */
import { withValidTestInputArguments } from "../client/CalmLensTestInputArguments";
import { encodeTestImagePng } from "../client/TestImagePng";
import { generateMediaTestCode as generateContractMediaTestCode } from "../contract/MediaTestTriggers.js";
import {
  type ClassificationTestSignal,
  type CompactTestSignal,
  generateCompactTestCode as generateContractCompactTestCode,
  generateTestTextCode as generateContractTestTextCode,
  paintTestImage as paintContractTestImage,
  type TestInput,
  type TestInputSignal,
} from "../contract/TestTriggers.js";

export { MEDIA_TEST_SIGNALS } from "../contract/MediaTestTriggers.js";
export {
  type ClassificationTestSignal,
  COMPACT_TEST_SIGNALS,
  type CompactTestSignal,
  detectTestImage,
  detectTestTrigger,
  getImageTestCategories,
  getTestInputQualifiers,
  TEST_DETECTION_BOX_MAX,
  TEST_DETECTIONS_MAX,
  TEST_FACE_AGE_MAX,
  TEST_FACE_AGE_PRESETS,
  TEST_INPUT_KEY_PATTERN,
  TEST_INPUT_PRESETS,
  TEST_INPUT_QUALIFIER_ERRORS,
  type TestDetections,
  type TestInput,
  type TestInputSignal,
  testInputForSignal,
} from "../contract/TestTriggers.js";

/** A spoken media test phrase for `signal`, signed with the project's test input key. */
export const generateMediaTestCode = (
  signal: ClassificationTestSignal,
  key: string,
): Promise<string> =>
  withValidTestInputArguments(key, () => generateContractMediaTestCode(signal, key));

/** A text code for `scenario` (`clean` for none), signed with the project's test input key. */
export const generateTestTextCode = (
  scenario: TestInput | TestInputSignal,
  key: string,
): Promise<string> =>
  withValidTestInputArguments(key, () => generateContractTestTextCode(scenario, key));

/**
 * A compact text code for `signal` (`clt_<alias>_<tag>`, 23 characters of lowercase letters,
 * digits and underscores), signed with the project's test input key, for fields too short for a
 * full code. It stands for the signal's scenario (`clean` for none) and counts only as the whole
 * text.
 */
export const generateCompactTestCode = (signal: CompactTestSignal, key: string): Promise<string> =>
  withValidTestInputArguments(key, () => generateContractCompactTestCode(signal, key));

/** A painted test image: its RGBA pixels, row by row, and the same image as PNG bytes. */
export interface TestImage {
  width: number;
  height: number;
  rgba: Uint8Array;
  /** The image as a PNG, to upload as it is. */
  png: Uint8Array;
}

/**
 * The test image for `scenario` (`clean` for none), signed with the project's test input key. Upload its `png` bytes
 * (or encode `rgba` in another format: the image survives lossy formats and resizing) as the whole
 * image, optionally on a plain single-colour border.
 */
export const paintTestImage = async (
  scenario: TestInput | TestInputSignal,
  key: string,
): Promise<TestImage> => {
  const image = await withValidTestInputArguments(key, () => paintContractTestImage(scenario, key));
  return { ...image, png: encodeTestImagePng(image.width, image.height, image.rgba) };
};
