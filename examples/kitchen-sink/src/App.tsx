import { type MouseEvent, type ReactNode, useEffect, useState } from "react";
import { call, type KitchenSinkConfig } from "./api";
import { AuthorsPage, AvatarsPage, CommentsPage, PrivacyPage } from "./pages/Community";
import { DeliveryPage } from "./pages/Delivery";
import { EventsPage } from "./pages/Events";
import { HashListsPage, SearchPage, VersionsPage } from "./pages/Library";
import { ModerationPage, PoliciesPage, ReviewPage } from "./pages/Moderation";
import { PickerPage } from "./pages/Picker";
import { UploadsPage } from "./pages/Uploads";
import { ConfigContext } from "./ui";

/** Every page, in the order the navigation lists them. */
const PAGES: { path: string; title: string; render: () => ReactNode }[] = [
  { path: "/moderation", title: "Moderation", render: () => <ModerationPage /> },
  { path: "/policies", title: "Policies", render: () => <PoliciesPage /> },
  { path: "/review", title: "Review and reports", render: () => <ReviewPage /> },
  { path: "/events", title: "Events and webhooks", render: () => <EventsPage /> },
  { path: "/uploads", title: "Uploaders and sites", render: () => <UploadsPage /> },
  { path: "/delivery", title: "Delivery and lenses", render: () => <DeliveryPage /> },
  { path: "/picker", title: "Media picker", render: () => <PickerPage /> },
  { path: "/versions", title: "Versions and trash", render: () => <VersionsPage /> },
  { path: "/search", title: "Tags and search", render: () => <SearchPage /> },
  { path: "/hash-lists", title: "Hash lists", render: () => <HashListsPage /> },
  { path: "/comments", title: "Comments", render: () => <CommentsPage /> },
  { path: "/authors", title: "Authors", render: () => <AuthorsPage /> },
  { path: "/avatars", title: "Avatars", render: () => <AvatarsPage /> },
  { path: "/privacy", title: "Data requests", render: () => <PrivacyPage /> },
];

const usePath = () => {
  const [path, setPath] = useState(window.location.pathname);
  useEffect(() => {
    const onPop = () => setPath(window.location.pathname);
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);
  const navigate = (event: MouseEvent<HTMLAnchorElement>, to: string) => {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.button !== 0) return;
    event.preventDefault();
    window.history.pushState(null, "", to);
    setPath(to);
  };
  return { path, navigate };
};

export function App() {
  const { path, navigate } = usePath();
  const [config, setConfig] = useState<KitchenSinkConfig | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    call<KitchenSinkConfig>("/api/config").then(setConfig, (caught: Error) =>
      setError(caught.message),
    );
  }, []);
  const page = PAGES.find((item) => item.path === path);
  useEffect(() => {
    document.title = page ? `${page.title} · CalmLens kitchen sink` : "CalmLens kitchen sink";
  }, [page]);
  return (
    <div className="layout">
      <nav aria-label="Features">
        <a href="/" className="brand" onClick={(event) => navigate(event, "/")}>
          CalmLens kitchen sink
        </a>
        <ul>
          {PAGES.map((item) => (
            <li key={item.path}>
              <a
                href={item.path}
                aria-current={item.path === path ? "page" : undefined}
                onClick={(event) => navigate(event, item.path)}
              >
                {item.title}
              </a>
            </li>
          ))}
        </ul>
      </nav>
      <main>
        {error ? (
          <p className="error" role="alert">
            The server couldn't set up the project: {error}
          </p>
        ) : !config ? (
          <p className="muted">Setting up the site, uploaders and lenses…</p>
        ) : (
          <ConfigContext.Provider value={config}>
            {page ? (
              <>
                <h1>{page.title}</h1>
                {page.render()}
              </>
            ) : (
              <Home config={config} navigate={navigate} />
            )}
          </ConfigContext.Provider>
        )}
      </main>
    </div>
  );
}

function Home(props: {
  config: KitchenSinkConfig;
  navigate: (event: MouseEvent<HTMLAnchorElement>, to: string) => void;
}) {
  return (
    <>
      <h1>Every CalmLens feature in one app</h1>
      <p>
        Each page shows one part of CalmLens with the published SDK (<code>calmlens</code>): the
        server in <code>server/api.ts</code> holds the API key, and the pages call it or use the
        browser components. All content is synthetic.
      </p>
      <dl className="facts">
        <dt>Project</dt>
        <dd>
          <code>{props.config.projectId}</code>
        </dd>
        <dt>Site</dt>
        <dd>
          <code>{props.config.siteId}</code>
        </dd>
        <dt>API</dt>
        <dd>{props.config.apiUrl ?? "https://api.calmlens.com/v1"}</dd>
        <dt>Test inputs</dt>
        <dd>{props.config.testInputs ? "on" : "off (set CALMLENS_TEST_INPUT_KEY)"}</dd>
        <dt>Webhooks</dt>
        <dd>
          {props.config.webhooks
            ? "receiving from calmlens listen"
            : "off (set CALMLENS_WEBHOOK_SECRET)"}
        </dd>
      </dl>
      <ul className="pages">
        {PAGES.map((item) => (
          <li key={item.path}>
            <a href={item.path} onClick={(event) => props.navigate(event, item.path)}>
              {item.title}
            </a>
          </li>
        ))}
      </ul>
      <p className="muted">
        Not shown here: appeals and custom domains, which aren't released yet.
      </p>
    </>
  );
}
