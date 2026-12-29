import { beforeEach, expect, it } from "bun:test";
import { fireEvent, waitFor, within } from "@testing-library/dom";
import { act, StrictMode } from "react";
import { hydrateRoot } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { CalmLensReviews, useCalmLensReviews, type WidgetPost } from "../src/react";
import { comment, PROJECT, page, session } from "./comment-fixtures";
import { reactMount } from "./react-mount";
import { QuietSocket, reactProblems, widgetApi } from "./widget-api";

const mount = reactMount();
beforeEach(() => localStorage.clear());

const signIn = () =>
  localStorage.setItem(`calmlens-comments:${PROJECT}`, JSON.stringify(session()));

type RootProps = React.ComponentProps<typeof CalmLensReviews.Root>;

const root = (fetch: ReturnType<typeof widgetApi>): RootProps => ({
  projectId: PROJECT,
  thread: "boots",
  fetch: fetch as unknown as RootProps["fetch"],
  WebSocket: QuietSocket as unknown as RootProps["WebSocket"],
});

const review = (id: string, overrides: Partial<WidgetPost> = {}) =>
  comment(id, { rating: 4, title: `title of ${id}`, ...overrides });

const Layout = (props: RootProps) => (
  <CalmLensReviews.Root {...props}>
    <CalmLensReviews.Title />
    <CalmLensReviews.Average />
    <CalmLensReviews.Breakdown />
    <CalmLensReviews.Sort />
    <CalmLensReviews.SignIn asChild>
      <button type="button">Join in</button>
    </CalmLensReviews.SignIn>
    <CalmLensReviews.SignInForm data-testid="sign-in" />
    <CalmLensReviews.Status data-testid="status" />
    <CalmLensReviews.Message />
    <CalmLensReviews.Form data-testid="form">
      <CalmLensReviews.RatingInput />
      <CalmLensReviews.TitleInput />
      <CalmLensReviews.BodyInput />
      <CalmLensReviews.Error />
      <CalmLensReviews.Cancel asChild>
        <button type="button">Never mind</button>
      </CalmLensReviews.Cancel>
      <CalmLensReviews.Submit asChild>
        <button type="submit">Send it</button>
      </CalmLensReviews.Submit>
    </CalmLensReviews.Form>
    <CalmLensReviews.List>
      {(item) => (
        <CalmLensReviews.Item data-testid={item.id}>
          <CalmLensReviews.Avatar />
          <CalmLensReviews.Stars />
          <CalmLensReviews.Author />
          <CalmLensReviews.Time />
          <CalmLensReviews.Headline />
          <CalmLensReviews.Body />
          <CalmLensReviews.Like />
          <CalmLensReviews.Edit asChild>
            <button type="button">Change {item.id}</button>
          </CalmLensReviews.Edit>
          <CalmLensReviews.Replies>
            {(reply) => (
              <CalmLensReviews.Item>
                <b>{reply.author.name} answered</b>
                <CalmLensReviews.Body />
              </CalmLensReviews.Item>
            )}
          </CalmLensReviews.Replies>
        </CalmLensReviews.Item>
      )}
    </CalmLensReviews.List>
    <CalmLensReviews.Empty data-testid="empty" />
    <CalmLensReviews.LoadMore />
  </CalmLensReviews.Root>
);

it("writes and changes a review in the app's own layout, and keeps what's typed as it renders", async () => {
  signIn();
  let mine: WidgetPost | null = null;
  const sent: unknown[] = [];
  const other = review("r1", {
    replies: [comment("a1", { parentId: "r1", depth: 1, body: "Thank you" })],
  });
  const save = ({ body }: { body: any }) => {
    sent.push([body.rating, body.title, body.body]);
    mine = review("mine", { own: true, ...body });
    return mine;
  };
  const fetch = widgetApi({
    "GET /posts": () => ({ ...page(mine ? [mine, other] : [other]), viewerReview: mine }),
    "POST /posts": save,
    "PATCH /posts/mine": save,
  });
  const app = (className: string) => (
    <StrictMode>
      <Layout {...root(fetch)} className={className} />
    </StrictMode>
  );
  const { host, render } = await mount(app("one"));
  const ui = within(host);
  const press = (name: string) => act(async () => ui.getByRole("button", { name }).click());
  const form = ui.getByTestId("form");
  await waitFor(() => expect(form.hidden).toBe(false));
  const item = within(ui.getByTestId("r1"));
  expect(item.getByRole("heading", { name: "title of r1" })).toBeTruthy();
  expect(item.getByRole("img", { name: /4/ })).toBeTruthy();
  expect(item.getByText("Ada answered")).toBeTruthy();
  expect(item.getByText("Thank you")).toBeTruthy();
  expect(ui.queryByRole("button", { name: "Change r1" })).toBeNull();
  expect(ui.queryByRole("button", { name: "Never mind" })).toBeNull();

  const [title, body] = within(form).getAllByRole<HTMLInputElement>("textbox");
  await act(async () => fireEvent.input(body!, { target: { value: "Warm and dry" } }));
  await act(async () => fireEvent.input(title!, { target: { value: "Lovely" } }));
  await render(app("two"));
  expect([title!.value, body!.value]).toEqual(["Lovely", "Warm and dry"]);
  await press("Send it");
  expect(within(form).getByRole("alert").textContent).not.toBe("");
  expect(sent).toEqual([]);

  await act(async () => within(form).getAllByRole("radio")[4]!.click());
  expect(within(form).queryByRole("alert")).toBeNull();
  await press("Send it");
  await waitFor(() => expect(form.hidden).toBe(true));
  expect(ui.getByRole("status").textContent).not.toBe("");

  await press("Change mine");
  expect(form.hidden).toBe(false);
  expect(within(form).getAllByRole("radio")[4]!.getAttribute("aria-checked")).toBe("true");
  expect([title!.value, body!.value]).toEqual(["Lovely", "Warm and dry"]);
  await press("Never mind");
  expect(form.hidden).toBe(true);
  await press("Change mine");
  await act(async () => fireEvent.input(body!, { target: { value: "Leaks now" } }));
  await press("Send it");
  await waitFor(() => expect(form.hidden).toBe(true));
  expect(sent).toEqual([
    [5, "Lovely", "Warm and dry"],
    [5, "Lovely", "Leaks now"],
  ]);
  expect(within(ui.getByTestId("mine")).getByText("Leaks now")).toBeTruthy();
});

it("gives the hook its state and actions", async () => {
  signIn();
  let refuse = true;
  const queries: string[] = [];
  const fetch = widgetApi({
    "GET /posts": ({ query }) => {
      queries.push(`${query.get("sort")} ${query.get("rating")}`);
      return page([review("r1")]);
    },
    "POST /posts": ({ body }) =>
      refuse
        ? Response.json({ code: "post/rate-limited" }, { status: 429 })
        : review("new", { own: true, ...body }),
    "PUT /posts/r1/like": () => ({ likes: 1, liked: true }),
  });
  let reviews!: ReturnType<typeof useCalmLensReviews>;
  const Screen = () => {
    reviews = useCalmLensReviews();
    return null;
  };
  const app = () => (
    <CalmLensReviews.Root {...root(fetch)}>
      <Screen />
    </CalmLensReviews.Root>
  );
  const { render } = await mount(app());
  await waitFor(() => expect(reviews.status).toBe("loaded"));
  expect(reviews).toMatchObject({ canReview: true, sort: "newest", author: { name: "Grace" } });
  const before = reviews.reviews;
  await render(app());
  expect(reviews.reviews).toBe(before);

  await act(async () => reviews.setSort("highest"));
  await act(async () => reviews.setFilters({ rating: 4 }));
  expect(queries.slice(-2)).toEqual(["highest null", "highest 4"]);
  expect(reviews.filters).toEqual({ rating: 4, withMedia: false, verified: false });

  await act(async () => reviews.setDraft({ rating: 3, body: "Fine" }));
  expect(reviews.draft).toEqual({ rating: 3, title: "", body: "Fine" });
  const submit = () => act(async () => expect(await reviews.submit()).toBe(!refuse));
  await submit();
  expect(reviews.error).toBeTruthy();
  expect(reviews.draft.body).toBe("Fine");
  refuse = false;
  await submit();
  expect(reviews.error).toBeUndefined();
  expect(reviews.draft).toEqual({ rating: 0, title: "", body: "" });

  await act(async () => reviews.like(before[0]!));
  expect(reviews.reviews[0]).toMatchObject({ liked: true, likes: 1 });
  expect(before[0]).toMatchObject({ liked: false, likes: 0 });

  await act(async () => reviews.signOut());
  expect(reviews).toMatchObject({ author: null, canReview: false });
});

it("asks a reader to sign in, and says when the reviews can't load", async () => {
  let fails = true;
  const fetch = widgetApi({
    "GET /posts": () =>
      fails ? Response.json({ code: "project/not-found" }, { status: 404 }) : page([]),
  });
  const { warn } = console;
  console.warn = () => {};
  const { host } = await mount(<Layout {...root(fetch)} />);
  const ui = within(host);
  const retry = await within(ui.getByTestId("status")).findByRole("button");
  console.warn = warn;
  fails = false;
  await act(async () => retry.click());
  await waitFor(() => expect(ui.getByTestId("empty").hidden).toBe(false));
  expect(ui.getByTestId("status").hidden).toBe(true);
  expect(ui.getByTestId("form").hidden).toBe(true);
  expect(ui.getByTestId("sign-in").hidden).toBe(true);
  await act(async () => ui.getByRole("button", { name: "Join in" }).click());
  expect(within(ui.getByTestId("sign-in")).getAllByRole("textbox").length).toBeGreaterThan(0);
});

it("sends the first page from the server, and keeps it until the reviews load", async () => {
  let load!: () => void;
  const loading = new Promise<void>((resolve) => {
    load = resolve;
  });
  const fetch = widgetApi({
    "GET /posts": () => loading.then(() => page([review("r1"), review("r2")])),
  });
  const app = <Layout {...root(fetch)} sort="top" initialPage={page([review("r1")])} />;
  const host = document.body.appendChild(document.createElement("div"));
  host.innerHTML = renderToString(app);
  const ui = within(host);
  const first = ui.getByText("body of r1");
  const sort = () => ui.getByRole<HTMLSelectElement>("combobox").value;
  expect(sort()).toBe("top");
  const problems = await reactProblems(async (report) => {
    const hydrated = await act(async () => hydrateRoot(host, app, { onRecoverableError: report }));
    expect(ui.getByText("body of r1")).toBe(first);
    expect(sort()).toBe("top");
    await act(async () => load());
    await ui.findByText("body of r2");
    expect(ui.getByText("body of r1")).toBe(first);
    await act(async () => hydrated.unmount());
  });
  expect(problems).toEqual([]);
});
