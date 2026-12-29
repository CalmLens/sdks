import { beforeEach, expect, it } from "bun:test";
import { fireEvent, waitFor, within } from "@testing-library/dom";
import { act, StrictMode } from "react";
import { hydrateRoot } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { CalmLensComments, useCalmLensComments } from "../src/react";
import { comment, PROJECT, page, session } from "./comment-fixtures";
import { reactMount } from "./react-mount";
import { QuietSocket, reactProblems, widgetApi } from "./widget-api";

const mount = reactMount();
beforeEach(() => localStorage.clear());

const signIn = () =>
  localStorage.setItem(`calmlens-comments:${PROJECT}`, JSON.stringify(session()));

type RootProps = React.ComponentProps<typeof CalmLensComments.Root>;

const root = (fetch: ReturnType<typeof widgetApi>): RootProps => ({
  projectId: PROJECT,
  thread: "article-1",
  fetch: fetch as unknown as RootProps["fetch"],
  WebSocket: QuietSocket as unknown as RootProps["WebSocket"],
});

const Layout = ({ children, ...props }: RootProps) => (
  <CalmLensComments.Root {...props}>
    <CalmLensComments.Title />
    <CalmLensComments.Status data-testid="status" />
    <CalmLensComments.Sort />
    <CalmLensComments.SignIn asChild>
      <button type="button">Join in</button>
    </CalmLensComments.SignIn>
    <CalmLensComments.SignInForm data-testid="sign-in" />
    <CalmLensComments.Composer data-testid="composer" />
    <CalmLensComments.List>
      {(item) => (
        <CalmLensComments.Item className="card">
          <CalmLensComments.Avatar />
          <CalmLensComments.Author />
          <CalmLensComments.Time />
          <CalmLensComments.Body />
          <CalmLensComments.EditForm />
          <CalmLensComments.Like />
          <CalmLensComments.Edit asChild>
            <button type="button">Change {item.id}</button>
          </CalmLensComments.Edit>
          <CalmLensComments.Delete asChild>
            <button type="button">Bin {item.id}</button>
          </CalmLensComments.Delete>
          <CalmLensComments.ConfirmDelete />
          <CalmLensComments.Reply asChild>
            <button type="button">Answer {item.id}</button>
          </CalmLensComments.Reply>
          <CalmLensComments.ReplyForm />
          <CalmLensComments.Error />
          <CalmLensComments.Replies />
        </CalmLensComments.Item>
      )}
    </CalmLensComments.List>
    <CalmLensComments.Empty data-testid="empty" />
    <CalmLensComments.LoadMore />
    {children}
  </CalmLensComments.Root>
);

const visible = (host: HTMLElement, name: string) => within(host).queryByRole("button", { name });

it("runs a thread in the app's own layout, and keeps what's typed as the app renders", async () => {
  signIn();
  const fetch = widgetApi({
    "GET /posts": ({ query }) =>
      query.get("cursor")
        ? page([comment("c3")])
        : page(
            [
              comment("c1", {
                replyCount: 1,
                replies: [comment("r1", { parentId: "c1", depth: 1 })],
              }),
              comment("c2", { own: true }),
            ],
            "next",
          ),
    "POST /posts": ({ body }) =>
      comment("new", { own: true, body: body.body, parentId: "c1", depth: 1 }),
    "PATCH /posts/c2": ({ body }) => comment("c2", { own: true, body: body.body }),
    "DELETE /posts/c2": () => ({}),
  });
  const app = (className: string) => (
    <StrictMode>
      <Layout {...root(fetch)} className={className} />
    </StrictMode>
  );
  const { host, render } = await mount(app("one"));
  const ui = within(host);
  const press = (name: string) => act(async () => ui.getByRole("button", { name }).click());
  const save = async (value: string) => {
    const box = document.activeElement as HTMLTextAreaElement;
    expect(box.tagName).toBe("TEXTAREA");
    await act(async () => fireEvent.input(box, { target: { value } }));
    await render(app(value));
    expect(box.isConnected).toBe(true);
    expect(box.value).toBe(value);
    await act(async () => box.form!.requestSubmit());
  };
  await ui.findByText("body of c1");
  expect(ui.getByText("body of r1")).toBeTruthy();
  expect(ui.getByTestId("status").hidden).toBe(true);
  expect(ui.getByTestId("composer").hidden).toBe(false);
  expect(visible(host, "Join in")).toBeNull();
  expect(visible(host, "Change c1")).toBeNull();

  await press("Answer c1");
  await waitFor(() => expect(document.activeElement?.tagName).toBe("TEXTAREA"));
  await save("A reply");
  await ui.findByText("A reply");

  await press("Change c2");
  await waitFor(() => expect(document.activeElement?.tagName).toBe("TEXTAREA"));
  expect(ui.queryByText("body of c2", { selector: "p" })).toBeNull();
  await save("Better words");
  await ui.findByText("Better words");

  await press("Bin c2");
  expect(visible(host, "Bin c2")).toBeNull();
  await act(async () =>
    within(ui.getByRole("group", { name: "Delete" }))
      .getByRole("button", { name: "Delete" })
      .click(),
  );
  await waitFor(() => expect(ui.queryByText("Better words")).toBeNull());

  await press("Show more comments");
  await ui.findByText("body of c3");
  expect(visible(host, "Show more comments")).toBeNull();
});

it("gives the hook its state and actions", async () => {
  signIn();
  let refuse = true;
  const sent: unknown[] = [];
  const fetch = widgetApi({
    "GET /posts": () => page([comment("c1")]),
    "POST /posts": ({ body }) => {
      sent.push(body.body);
      return refuse
        ? Response.json({ code: "post/rate-limited" }, { status: 429 })
        : comment("new", { own: true, body: body.body, createdAt: Date.UTC(2026, 11, 2) });
    },
    "PUT /posts/c1/like": () => ({ likes: 1, liked: true }),
  });
  let thread!: ReturnType<typeof useCalmLensComments>;
  const Screen = () => {
    thread = useCalmLensComments();
    return null;
  };
  const app = () => (
    <CalmLensComments.Root {...root(fetch)}>
      <Screen />
    </CalmLensComments.Root>
  );
  const { render } = await mount(app());
  await waitFor(() => expect(thread.status).toBe("loaded"));
  expect(thread).toMatchObject({ canComment: true, sort: "newest", author: { name: "Grace" } });
  const { comments } = thread;
  await render(app());
  expect(thread.comments).toBe(comments);

  const post = (body: string) => act(async () => expect(await thread.post(body)).toBe(!refuse));
  await post("Too soon");
  expect(thread.errors.post).toBeTruthy();
  refuse = false;
  await post("Hello");
  expect(sent).toEqual(["Too soon", "Hello"]);
  expect(thread.errors).toEqual({});
  expect(thread.comments.map(({ id }) => id)).toEqual(["new", "c1"]);

  await act(async () => thread.like(comments[0]!));
  expect(thread.comments[1]).toMatchObject({ liked: true, likes: 1 });
  expect(comments[0]).toMatchObject({ liked: false, likes: 0 });

  await act(async () => thread.signOut());
  expect(thread).toMatchObject({ author: null, canComment: false });
});

it("asks a reader to sign in, and says when a thread can't load", async () => {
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
  expect(ui.getByTestId("composer").hidden).toBe(true);
  expect(ui.getByTestId("sign-in").hidden).toBe(true);
  await act(async () => ui.getByRole("button", { name: "Join in" }).click());
  expect(within(ui.getByTestId("sign-in")).getAllByRole("textbox").length).toBeGreaterThan(0);
  expect(visible(host, "Join in")).toBeNull();
});

it("sends the first page from the server, and keeps it until the thread loads", async () => {
  let load!: () => void;
  const loading = new Promise<void>((resolve) => {
    load = resolve;
  });
  const fetch = widgetApi({
    "GET /posts": () => loading.then(() => page([comment("c1"), comment("c2")])),
  });
  const app = <Layout {...root(fetch)} initialPage={page([comment("c1")])} />;
  const host = document.body.appendChild(document.createElement("div"));
  host.innerHTML = renderToString(app);
  const ui = within(host);
  const first = ui.getByText("body of c1");
  const problems = await reactProblems(async (report) => {
    const hydrated = await act(async () => hydrateRoot(host, app, { onRecoverableError: report }));
    expect(ui.getByText("body of c1")).toBe(first);
    await act(async () => load());
    await ui.findByText("body of c2");
    expect(ui.getByText("body of c1")).toBe(first);
    await act(async () => hydrated.unmount());
  });
  expect(problems).toEqual([]);
});
