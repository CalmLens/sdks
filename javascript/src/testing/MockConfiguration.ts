import {
  applyConfiguration,
  type ConfigurationFile,
  parseConfiguration,
  planConfiguration,
  readConfigurationState,
} from "../cli/configuration";
import type { MockCalmLensServerClient } from "./MockCalmLensServerClient";

/** What `calmlens.config.json` holds, as text, or as the object importing it gives. */
export type MockConfiguration = string | object;

/**
 * Gives a mock client's project what `calmlens.config.json` holds: its policies, lenses, uploaders,
 * metadata fields and settings, as `calmlens apply` does for a real one. Tests then use the
 * lenses and uploaders your app is deployed with. Applying it again changes only what differs.
 *
 * ```ts
 * import config from "../calmlens.config.json";
 *
 * const client = new MockCalmLensServerClient({ apiKey: createMockApiKey() });
 * await applyMockConfiguration(client, config);
 * ```
 */
export const applyMockConfiguration = async (
  client: MockCalmLensServerClient,
  configuration: MockConfiguration,
): Promise<void> => {
  // Read from text either way, so the caller's object isn't changed
  const config: ConfigurationFile = parseConfiguration(
    typeof configuration === "string" ? configuration : JSON.stringify(configuration),
  );
  const state = await readConfigurationState(client, config);
  await applyConfiguration(client, config, state, planConfiguration(config, state));
};
