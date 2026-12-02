export { signUploadTokenWithApiKey as signUploadToken } from "./client/CalmLensUploadTokens";

import { withValidTestInputArguments } from "./client/CalmLensTestInputArguments";
import { generateMediaTestCode as generateContractMediaTestCode } from "./contract/MediaTestTriggers.js";
import type { ClassificationTestSignal } from "./contract/TestTriggers.js";

export { MEDIA_TEST_SIGNALS } from "./contract/MediaTestTriggers.js";

/** A spoken media test phrase for `signal`, signed with the project's test input key. */
export const generateMediaTestCode = (
  signal: ClassificationTestSignal,
  key: string,
): Promise<string> =>
  withValidTestInputArguments(key, () => generateContractMediaTestCode(signal, key));
export { createMockApiKey, MOCK_API_KEY_ID, MOCK_API_KEY_PREFIX } from "./testing/MockApiKey";
export type {
  MockCalmLensAppClientOptions,
  MockUploadPreset,
} from "./testing/MockCalmLensAppClient";
export { MockCalmLensAppClient } from "./testing/MockCalmLensAppClient";
export type {
  MockCalmLensCall,
  MockCalmLensOperation,
  MockCalmLensServerClientOptions,
  MockEventInput,
  MockFailureOptions,
  MockRequestFailure,
  MockReviewDecision,
  MockServedUrl,
} from "./testing/MockCalmLensServerClient";
export { MockCalmLensServerClient } from "./testing/MockCalmLensServerClient";
export type {
  MockAssetOutcome,
  MockDetectedFace,
  MockDetectedLink,
  MockDetectedPerson,
  MockModerate,
  MockModerationInput,
  MockModerationTrigger,
  MockQrCode,
  MockRegionalDecision,
  MockTextRegion,
} from "./testing/MockDecision";
export { MockDecision, mockDecision } from "./testing/MockDecision";
export type {
  MockDatabaseStorage,
  MockImageStorage,
  MockStoredContent,
} from "./testing/MockStorage";
export {
  InMemoryMockDatabaseStorage,
  InMemoryMockImageStorage,
} from "./testing/MockStorage";
export {
  createWebhookHeaders,
  createWebhookSignatureHeader,
  toWebhookEventPayload,
} from "./testing/MockWebhooks";
