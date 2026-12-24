import { n as ClassificationTestSignal } from "./TestTriggers-C2uRPLrt.js";
export declare const MEDIA_TEST_SIGNALS: readonly ["sexual", "violence", "self-harm", "harassment", "hate", "criminal-activity", "personal-information", "profanity", "spam", "ai-safety", "violence.graphic"];
/** Read this aloud, or render it as large, high-contrast text in a video frame. */
export declare function generateMediaTestCode(signal: ClassificationTestSignal, testInputKey: string): Promise<string>;