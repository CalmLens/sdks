// Compile-time checks on exported types that no generated API contract covers (tsconfig.contract.json).
import type { ProcessingFeatureId, ProcessingFeatureResults } from "../src/index";

/** Feature results hold only the features a request can turn on in `processingOptions.features`. */
export const featureResultsAreRequestable: [
  Exclude<keyof ProcessingFeatureResults, ProcessingFeatureId>,
] extends [never]
  ? true
  : false = true;
