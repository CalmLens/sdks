/**
 * Portable test inputs: presets and custom instances share one authenticated format. CalmLens
 * recognises a code only as the whole text and a test image only as the whole
 * upload, signed with the project's own key.
 */
import { withValidTestInputArguments } from "./client/CalmLensTestInputArguments";
import {
  type ClassificationTestSignal,
  generateTestTextCode as generateContractTestTextCode,
  paintTestImage as paintContractTestImage,
  type TestInput,
} from "./contract/TestTriggers.js";

export {
  type ClassificationTestSignal,
  detectTestImage,
  detectTestTrigger,
  getImageTestCategories,
  TEST_DETECTION_BOX_MAX,
  TEST_DETECTIONS_MAX,
  TEST_FACE_AGE_MAX,
  TEST_FACE_AGE_PRESETS,
  TEST_INPUT_KEY_PATTERN,
  TEST_INPUT_PRESETS,
  type TestDetections,
  type TestInput,
  testInputForSignal,
} from "./contract/TestTriggers.js";

/** A text code for `scenario`, signed with the project's test input key. */
export const generateTestTextCode = (
  scenario: TestInput | ClassificationTestSignal,
  key: string,
): Promise<string> =>
  withValidTestInputArguments(key, () => generateContractTestTextCode(scenario, key));

/** An RGBA test image for `scenario`, signed with the project's test input key. */
export const paintTestImage = (
  scenario: TestInput | ClassificationTestSignal,
  key: string,
): ReturnType<typeof paintContractTestImage> =>
  withValidTestInputArguments(key, () => paintContractTestImage(scenario, key));
