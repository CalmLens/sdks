export type CommentsTokenState = {
  resolvedToken: string | null;
  pending: boolean;
};

export interface CommentsTokenSource {
  projectId: string;
  token: string | null | undefined;
  getToken: (() => Promise<string | null>) | undefined;
  tokenUrl: string | undefined;
}

export type CommentsTokenFetcher = (
  tokenUrl: string,
  body: Record<string, unknown>,
) => Promise<string | null>;

export const COMMENTS_TOKEN_INVALIDATION_CODES = new Set([
  "author/session-invalid",
  "author/session-required",
  "client-token/expired",
  "client-token/invalid",
]);

export function hasAsyncCommentsTokenSource(
  source: Pick<CommentsTokenSource, "token" | "getToken" | "tokenUrl">,
): boolean {
  return (
    source.token === undefined &&
    (source.getToken !== undefined || source.tokenUrl !== undefined)
  );
}

/**
 * Manages initial resolution and on-demand refresh (on Retry or token/session invalidation) of
 * a comments thread's client token while guarding against stale out-of-order responses.
 */
export function createCommentsTokenController(
  initialSource: CommentsTokenSource,
  fetchToken: CommentsTokenFetcher,
  onChange: (state: CommentsTokenState) => void,
) {
  let source = { ...initialSource };
  let disposed = false;
  let generation = 0;

  const currentInitialState = (src: CommentsTokenSource): CommentsTokenState => {
    const asyncSource = hasAsyncCommentsTokenSource(src);
    return {
      resolvedToken: asyncSource ? null : (src.token ?? null),
      pending: asyncSource,
    };
  };

  const emit = (next: CommentsTokenState) => {
    if (!disposed) onChange(next);
  };

  const refresh = async (): Promise<string | null> => {
    if (!hasAsyncCommentsTokenSource(source)) {
      return source.token ?? null;
    }
    const current = ++generation;
    try {
      const value = source.getToken
        ? await source.getToken()
        : source.tokenUrl
          ? await fetchToken(source.tokenUrl, { projectId: source.projectId })
          : null;
      const resolved = value ?? null;
      if (!disposed && current === generation) {
        emit({ resolvedToken: resolved, pending: false });
      }
      return resolved;
    } catch (error) {
      if (!disposed && current === generation) {
        emit({ resolvedToken: null, pending: false });
      }
      throw error;
    }
  };

  const loadInitial = (): Promise<string | null> => {
    if (!hasAsyncCommentsTokenSource(source)) {
      const resolved = source.token ?? null;
      emit({ resolvedToken: resolved, pending: false });
      return Promise.resolve(resolved);
    }
    emit({ resolvedToken: null, pending: true });
    return refresh().catch(() => null);
  };

  const handleInvalidation = (code?: string): Promise<string | null> => {
    if (code !== undefined && !COMMENTS_TOKEN_INVALIDATION_CODES.has(code)) {
      return Promise.resolve(source.token ?? null);
    }
    return refresh();
  };

  return {
    initialState: currentInitialState(initialSource),
    update(nextSource: CommentsTokenSource) {
      source = { ...nextSource };
    },
    loadInitial,
    refresh,
    handleInvalidation,
    dispose() {
      disposed = true;
      generation += 1;
    },
  };
}
