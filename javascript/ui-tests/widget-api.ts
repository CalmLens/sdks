import { mock } from "bun:test";
import { PROJECT } from "./comment-fixtures";

export interface ApiRequest {
  query: URLSearchParams;
  body: any;
}

/** A `fetch` for the comments API, answering from `routes`, keyed `METHOD /path`. */
export const widgetApi = (routes: Record<string, (request: ApiRequest) => unknown>) =>
  mock(async (url: string, init: RequestInit = {}) => {
    const { pathname, searchParams } = new URL(url);
    const path = pathname.replace(new RegExp(`^/v1/(?:discussions|projects)/${PROJECT}`), "");
    const result = await routes[`${init.method ?? "GET"} ${path}`]?.({
      query: searchParams,
      body: init.body ? JSON.parse(String(init.body)) : undefined,
    });
    if (result instanceof Response) return result;
    return Response.json(result ?? { code: "test/no-route" }, { status: result ? 200 : 404 });
  });

/** A live connection that never says anything. */
export class QuietSocket extends EventTarget {
  close() {}
}

/** What React says is wrong while `run` runs, such as HTML that differs from the server's. */
export const reactProblems = async (run: (report: (error: unknown) => void) => Promise<void>) => {
  const problems: unknown[] = [];
  const { error } = console;
  console.error = (...args: unknown[]) => problems.push(args);
  try {
    await run((problem) => problems.push(problem));
  } finally {
    console.error = error;
  }
  return problems;
};
