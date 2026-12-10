# Calmnews: a news site with CalmLens Comments

A small React news site with [CalmLens Comments](https://calmlens.com/docs/guides/comments) under
each article. Larkfield, its news and its readers are made up.

- **Comments under each article:** the `CalmLensComments` component from `calmlens/react`, keyed
  by the article's ID, with its URL and title. Readers post, reply, like and report, and new
  comments arrive live in every open tab.
- **Comment counts on the front page:** one request from the browser for every article's count,
  with `getCommentCounts` from `calmlens/ui`.
- **Single sign-on for the site's readers:** the site has a pretend sign-in (pick a reader). Its
  server signs a commenter token for the signed-in reader with `commenterTokens.sign`, and the
  widget exchanges it, so readers comment as themselves without a second account. Signing out of
  the site signs them out of comments too.
- **Email-code sign-in as the fallback:** a visitor who isn't signed in to the site can still
  comment by confirming their email address, because the site allows both.
- **The site's theme:** the page's own light and dark colours and type are passed to the widget
  through its `--calmlens-*` CSS properties, so the comments switch with the page.
- **Refused comments:** CalmLens checks every comment before it appears. A refused comment stays
  in the box with a note, so the reader can change it.

The API key stays on the server: the page only ever learns the site ID.

## Run it

It needs a CalmLens project and an API key with **Sites: read and write** and **Comments: write**
(signing commenter tokens needs Comments: write). Build the SDK from this repository, then install
and start the site:

```bash
(cd ../../javascript && bun install && bun run build)
bun install
CALMLENS_API_KEY=... CALMLENS_PROJECT_ID=... bun run dev
```

Open http://localhost:6415. On its first request the server finds or creates a site named
**Calmnews** in the project, with `http://localhost:6415` as an origin, single sign-on and email
sign-in on. To use a site you set up in the portal instead, set `CALMLENS_SITE_ID` (the key then
needs only Comments: write) and add `http://localhost:6415` to the site's origins. Set
`CALMNEWS_ORIGIN` if you serve the site from another address.

Rebuild the SDK and run `bun install` again after changing it, because Bun copies local packages.

| Variable                  | What it's for                                                           |
| ------------------------- | ----------------------------------------------------------------------- |
| `CALMLENS_API_KEY`        | Signs commenter tokens; never sent to the browser                       |
| `CALMLENS_PROJECT_ID`     | The project the site belongs to                                         |
| `CALMLENS_SITE_ID`        | Optional: an existing site, `site_…`                                    |
| `CALMLENS_TEST_INPUT_KEY` | Optional: shows a test code CalmLens always refuses (see below)         |
| `CALMLENS_API_URL`        | Optional: a CalmLens instance other than the hosted one, such as `…/v1` |

## Try it

1. On the front page, each article shows its comment count.
2. Pick a reader under **Sign in as**, open an article and post a comment. The widget says you're
   signed in as that reader without asking.
3. Reply to the comment, and open the same article in a second tab: comments posted in one appear
   in the other.
4. Post something abusive, or the test code under **Try a comment CalmLens refuses**: it's refused
   and stays in the box.
5. Sign out of the site, then press **Sign in** in the comments to sign in with an email code
   instead.
6. Switch **Dark mode** on and off: the comments follow the page.

### Testing refusals safely

CalmLens recognises test inputs signed with your project's **test input key** (under **Project
settings → Test inputs** in the portal). With `CALMLENS_TEST_INPUT_KEY` set, the server signs a
harassment test code, and the article page offers it. It counts only as the whole comment.

## What to look at

| File                                   | What it shows                                                                    |
| -------------------------------------- | -------------------------------------------------------------------------------- |
| [`server/api.ts`](server/api.ts)       | The pretend sign-in, `commenterTokens.sign` and finding or creating the site     |
| [`src/App.tsx`](src/App.tsx)           | `CalmLensComments`, `getCommentCounts` and signing out of comments with the site |
| [`src/styles.css`](src/styles.css)     | The page's light and dark tokens passed to the widget                            |
| [`server/plugin.ts`](server/plugin.ts) | Serving the API inside Vite's dev and preview servers                            |

The server's handler takes a web `Request` and returns a `Response`, so it moves to Hono, Next.js
route handlers or `Bun.serve` unchanged. A real site checks its own session where this one reads
the pretend sign-in cookie.

## Check

```bash
bun run check
bun run test
bun run build
```

The tests check that the server signs tokens only for a signed-in reader, and that a build made
with an API key in the environment never contains it.
