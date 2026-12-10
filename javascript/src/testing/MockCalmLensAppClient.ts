import CalmLensAppClient from "../client/CalmLensAppClient";
import type { CalmLensAppClientOptions } from "../client/CalmLensTypes";
import { validateAppClientOptions } from "../client/CalmLensUtils";
import { createMockApiKey } from "./MockApiKey";
import { checkMockUploader, type MockEndpoints, type MockUploader } from "./MockCalmLensApi";
import {
  getMockApi,
  MockCalmLensServerClient,
  mockClientOptions,
} from "./MockCalmLensServerClient";
import type { MockModerate } from "./MockDecision";

export type { MockUploader } from "./MockCalmLensApi";

export interface MockCalmLensAppClientOptions extends CalmLensAppClientOptions {
  mockOptions?: {
    /**
     * The mock project the uploads go into. Pass the `MockCalmLensServerClient` your server code
     * uses to see the uploads there and serve them from its CDN. Without one, the client creates
     * its own, available as `server`.
     */
    server?: MockCalmLensServerClient;
    /**
     * Settings for the uploader this client uploads through (`MockUploader`). When
     * `mockOptions.server` already ensured an uploader with the same `uploaderId` via
     * `uploaders.ensure()`, its settings apply automatically and any fields set here override
     * them.
     */
    uploader?: MockUploader;
    /** The server's `mockOptions.moderate` when the client creates its own server. */
    moderate?: MockModerate;
  };
}

/**
 * The real `CalmLensAppClient`, answered by the in-memory API of a `MockCalmLensServerClient`.
 * The API applies `mockOptions.uploader` to this client's uploads like CalmLens applies an
 * uploader: its token, content type and size rules with the API's error codes, and its visibility,
 * folder, content retention and decision display. The client can check and continue only the
 * uploads it made.
 */
export class MockCalmLensAppClient extends CalmLensAppClient {
  /** The mock project the uploads are stored in. */
  readonly server: MockCalmLensServerClient;
  readonly #uploaderId: string;

  constructor(options: MockCalmLensAppClientOptions) {
    validateAppClientOptions(options);
    const { mockOptions = {}, ...clientOptions } = options;
    // Plain JavaScript can pass renamed or misspelt uploader keys, which would test nothing.
    if (mockOptions.uploader) checkMockUploader(mockOptions.uploader);
    const server =
      mockOptions.server ??
      new MockCalmLensServerClient({
        apiKey: createMockApiKey([
          {
            actions: ["assets:create", "assets:read", "assets:update"],
            folderId: null,
            includeSubfolders: true,
          },
        ]),
        mockOptions: { moderate: mockOptions.moderate },
      });
    let endpoints: MockEndpoints | undefined;
    const { cdnFetch: _cdnFetch, ...requestOptions } = mockClientOptions(
      getMockApi(server),
      () => endpoints!,
      { uploader: mockOptions.uploader ?? {}, uploads: new Set() },
    );
    super({
      ...clientOptions,
      maxRetries: clientOptions.maxRetries ?? 0,
      ...requestOptions,
    } as CalmLensAppClientOptions);
    endpoints = { baseUrl: this.toJSON().baseUrl, cdnBaseUrl: server.toJSON().cdnBaseUrl };
    this.server = server;
    this.#uploaderId = options.uploaderId;
  }

  /** Keeps tokens out of `console.log` and `util.inspect`. */
  [Symbol.for("nodejs.util.inspect.custom")](): string {
    return `MockCalmLensAppClient { uploaderId: ${JSON.stringify(this.#uploaderId)} }`;
  }
}
