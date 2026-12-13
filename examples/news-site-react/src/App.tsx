import { CalmLensComments } from "calmlens/react";
import { getCommentCounts, writeCommenterSession } from "calmlens/ui";
import { type MouseEvent, useCallback, useEffect, useState } from "react";
import {
  getCommenterToken,
  getConfig,
  getSession,
  getTestCode,
  type NewsConfig,
  type Reader,
  signIn,
  signOut,
} from "./api";
import { ARTICLES, type Article, findArticle } from "./articles";

// ------ Routing: the home page and /articles/<slug>

const usePath = () => {
  const [path, setPath] = useState(window.location.pathname);
  useEffect(() => {
    const onPop = () => setPath(window.location.pathname);
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);
  const navigate = useCallback((to: string) => {
    window.history.pushState(null, "", to);
    setPath(to);
    window.scrollTo(0, 0);
  }, []);
  return [path, navigate] as const;
};

type Navigate = (to: string) => void;

const Link = ({
  to,
  navigate,
  children,
}: {
  to: string;
  navigate: Navigate;
  children: React.ReactNode;
}) => (
  <a
    href={to}
    onClick={(event: MouseEvent) => {
      if (event.metaKey || event.ctrlKey || event.shiftKey || event.button !== 0) return;
      event.preventDefault();
      navigate(to);
    }}
  >
    {children}
  </a>
);

// ------ Light and dark: the page's own setting, which the comments follow through CSS

type Theme = "light" | "dark";

const useTheme = () => {
  const [theme, setTheme] = useState<Theme>(() => {
    try {
      const saved = localStorage.getItem("calmnews-theme");
      if (saved === "light" || saved === "dark") return saved;
    } catch {}
    return window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
  });
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    try {
      localStorage.setItem("calmnews-theme", theme);
    } catch {}
  }, [theme]);
  return [theme, setTheme] as const;
};

// ------ Pages

const formatDate = (date: string) =>
  new Date(`${date}T12:00:00Z`).toLocaleDateString("en-GB", { dateStyle: "long" });

const commentLabel = (count: number | undefined) =>
  count === undefined ? "" : count === 1 ? "1 comment" : `${count} comments`;

function Home({ config, navigate }: { config: NewsConfig | undefined; navigate: Navigate }) {
  const [counts, setCounts] = useState<Record<string, number>>();
  useEffect(() => {
    if (!config) return;
    // One request for every article's count, from the browser: it needs only the project ID.
    getCommentCounts({
      projectId: config.projectId,
      namespace: "articles",
      baseUrl: config.apiUrl,
      threads: ARTICLES.map((article) => article.id),
    })
      .then(setCounts)
      .catch(() => setCounts(undefined));
  }, [config]);

  return (
    <main className="home">
      <h1 className="visually-hidden">Latest news</h1>
      <ol className="article-list">
        {ARTICLES.map((article) => (
          <li key={article.id}>
            <p className="kicker">{article.section}</p>
            <h2>
              <Link to={`/articles/${article.slug}`} navigate={navigate}>
                {article.title}
              </Link>
            </h2>
            <p className="standfirst">{article.standfirst}</p>
            <p className="meta">
              <time dateTime={article.publishedAt}>{formatDate(article.publishedAt)}</time>
              {counts ? (
                <span data-testid={`count-${article.id}`}>
                  {" "}
                  · {commentLabel(counts[article.id])}
                </span>
              ) : null}
            </p>
          </li>
        ))}
      </ol>
    </main>
  );
}

function ArticlePage({
  article,
  config,
  configError,
  reader,
  signOutCount,
}: {
  article: Article;
  config: NewsConfig | undefined;
  configError: string | undefined;
  reader: Reader | null | undefined;
  signOutCount: number;
}) {
  // The token and the reader it was signed for: after a sign-out it never reaches the widget.
  const [signed, setSigned] = useState<{ readerId: string; token: string }>();
  const token = reader && signed?.readerId === reader.id ? signed.token : undefined;
  const [count, setCount] = useState<number>();
  const [testCode, setTestCode] = useState<string | null>(null);

  // A token for the signed-in reader: the widget exchanges it and signs them in to comment.
  useEffect(() => {
    if (!config || !reader) return;
    let current = true;
    getCommenterToken().then((value) => {
      if (current && value) setSigned({ readerId: reader.id, token: value });
    });
    return () => {
      current = false;
    };
  }, [config, reader]);

  useEffect(() => {
    if (config) getTestCode().then(setTestCode);
  }, [config]);

  useEffect(() => {
    document.title = `${article.title} · Calmnews`;
    return () => {
      document.title = "Calmnews";
    };
  }, [article]);

  return (
    <main className="article">
      <article>
        <p className="kicker">{article.section}</p>
        <h1>{article.title}</h1>
        <p className="standfirst">{article.standfirst}</p>
        <p className="meta">
          <time dateTime={article.publishedAt}>{formatDate(article.publishedAt)}</time>
          {count !== undefined ? ` · ${commentLabel(count)}` : null}
        </p>
        {article.body.map((paragraph) => (
          <p key={paragraph}>{paragraph}</p>
        ))}
      </article>

      <section className="comments" aria-labelledby="comments-heading">
        <h2 id="comments-heading">Comments</h2>
        {testCode ? (
          <details className="test-code">
            <summary>Try a comment CalmLens refuses</summary>
            <p>
              Post this test code as the whole comment. CalmLens treats it as harassment, so it's
              refused and the text stays in the box.
            </p>
            <code>{testCode}</code>
          </details>
        ) : null}
        {config ? (
          <CalmLensComments
            // Signing out of the site starts a fresh widget, without the old commenter session.
            key={signOutCount}
            project={config.projectId}
            namespace="articles"
            baseUrl={config.apiUrl}
            thread={article.id}
            url={`${window.location.origin}/articles/${article.slug}`}
            title={article.title}
            token={token}
            getToken={async () => (reader ? getCommenterToken() : null)}
            onCountChange={setCount}
          />
        ) : (
          <p className="notice">{configError ?? "Loading comments…"}</p>
        )}
      </section>
    </main>
  );
}

// ------ The site

export function App() {
  const [path, navigate] = usePath();
  const [theme, setTheme] = useTheme();
  const [reader, setReader] = useState<Reader | null>();
  const [readers, setReaders] = useState<Reader[]>([]);
  const [config, setConfig] = useState<NewsConfig>();
  const [configError, setConfigError] = useState<string>();
  const [signOutCount, setSignOutCount] = useState(0);

  useEffect(() => {
    getSession().then((session) => {
      setReader(session.reader);
      setReaders(session.readers);
    });
    getConfig()
      .then(setConfig)
      .catch((error: Error) =>
        setConfigError(`Comments aren't set up: ${error.message || "the server isn't configured"}`),
      );
  }, []);

  const onSignIn = async (readerId: string) => setReader((await signIn(readerId)).reader);
  const onSignOut = async () => {
    await signOut();
    // Signing out of the site signs the reader out of comments too.
    if (config) writeCommenterSession(config.projectId, undefined);
    setReader(null);
    setSignOutCount((value) => value + 1);
  };

  const slug = path.match(/^\/articles\/([^/]+)\/?$/)?.[1];
  const article = slug ? findArticle(slug) : undefined;

  return (
    <>
      <header className="masthead">
        <Link to="/" navigate={navigate}>
          <span className="logo">Calmnews</span>
        </Link>
        <span className="tagline">The Larkfield daily</span>
        <div className="masthead-actions">
          <button
            type="button"
            className="button"
            aria-pressed={theme === "dark"}
            onClick={() => setTheme(theme === "dark" ? "light" : "dark")}
          >
            Dark mode
          </button>
          {reader ? (
            <>
              <span className="reader">Signed in as {reader.name}</span>
              <button type="button" className="button" onClick={onSignOut}>
                Sign out
              </button>
            </>
          ) : reader === null ? (
            <label className="sign-in">
              <span>Sign in as</span>
              <select
                value=""
                onChange={(event) => event.target.value && onSignIn(event.target.value)}
              >
                <option value="">Choose a reader…</option>
                {readers.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.name}
                  </option>
                ))}
              </select>
            </label>
          ) : null}
        </div>
      </header>
      {slug && !article ? (
        <main className="article">
          <h1>Article not found</h1>
          <Link to="/" navigate={navigate}>
            Back to the latest news
          </Link>
        </main>
      ) : article ? (
        <ArticlePage
          article={article}
          config={config}
          configError={configError}
          reader={reader}
          signOutCount={signOutCount}
        />
      ) : (
        <Home config={config} navigate={navigate} />
      )}
      <footer className="footer">
        A CalmLens Comments example. Larkfield, its news and its readers are made up.
      </footer>
    </>
  );
}
