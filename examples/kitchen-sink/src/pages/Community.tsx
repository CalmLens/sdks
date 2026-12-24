// Hosted Comments with single sign-on, Authors, avatars and data subject requests.

import { CalmLensComments, CalmLensUploader } from "calmlens/react";
import { getCommentCounts } from "calmlens/ui";
import { useEffect, useState } from "react";
import { call, post, type Reader } from "../api";
import { Action, Failure, Json, Section, Status, useConfig, useLoad } from "../ui";

const THREADS = [
  { id: "kitchen-sink-recipes", title: "Weeknight recipes" },
  { id: "kitchen-sink-garden", title: "Garden notes" },
];

const THEMES = {
  Default: {
    colorScheme: "auto",
    light: { primary: null, surface: null },
    dark: { primary: null, surface: null },
    radius: null,
    fontFamily: null,
  },
  Forest: {
    colorScheme: "light",
    light: { primary: "#2f6b3a", surface: null },
    radius: 4,
    fontFamily: "Lora",
  },
  Night: {
    colorScheme: "dark",
    dark: { primary: "#8b7bff", surface: null },
    radius: 14,
    fontFamily: null,
  },
} as const;

/** The app's pretend sign-in, shared by the Comments and Avatars pages. */
function useReader() {
  const session = useLoad(() => call<{ reader: Reader | null; readers: Reader[] }>("/api/session"));
  return {
    reader: session.value?.reader ?? null,
    readers: session.value?.readers ?? [],
    signIn: async (readerId: string) => {
      await post("/api/sign-in", { readerId });
      session.reload();
    },
    signOut: async () => {
      await post("/api/sign-out");
      session.reload();
    },
  };
}

function SignIn({ session }: { session: ReturnType<typeof useReader> }) {
  return (
    <fieldset className="row">
      <legend className="visually-hidden">Sign in to the app</legend>
      {session.reader ? (
        <>
          Signed in to the app as <strong>{session.reader.name}</strong>
          <Action label="Sign out" onRun={session.signOut} />
        </>
      ) : (
        <>
          Not signed in to the app.
          {session.readers.map((reader) => (
            <Action
              key={reader.id}
              label={`Sign in as ${reader.name}`}
              onRun={() => session.signIn(reader.id)}
            />
          ))}
        </>
      )}
    </fieldset>
  );
}

export function CommentsPage() {
  const config = useConfig();
  const session = useReader();
  const [thread, setThread] = useState<(typeof THREADS)[number]>(THREADS[0]);
  const [counts, setCounts] = useState<Record<string, number> | null>(null);
  const [testCode, setTestCode] = useState<string | null>(null);
  useEffect(() => {
    if (!config.testInputs) return;
    call<{ text: string }>("/api/comment-test-code").then(
      (result) => setTestCode(result.text),
      () => setTestCode(null),
    );
  }, [config]);
  const comments = useLoad(() =>
    call<{
      items: {
        id: string;
        body: string;
        status: string;
        featured: boolean;
        author?: { name: string };
      }[];
    }>("/api/comments"),
  );
  useEffect(() => {
    // One request from the browser for every thread's count, with no API key.
    getCommentCounts({
      projectId: config.projectId,
      threads: THREADS.map((item) => item.id),
      ...(config.apiUrl ? { baseUrl: config.apiUrl } : {}),
    }).then(setCounts, () => setCounts(null));
  }, [config]);
  return (
    <>
      <Section
        title="Hosted Comments"
        note={
          <>
            <code>&lt;CalmLensComments&gt;</code> (the React wrapper of{" "}
            <code>&lt;calmlens-comments&gt;</code>) keyed by a thread ID. Signed in to the app, the
            server signs a client token (<code>clientTokens.sign</code>) and the widget signs in as
            that reader; signed out, readers confirm an email code. Readers react, reply and report,
            every comment is moderated before it appears, and new comments arrive live in every open
            tab. Counts come from <code>getCommentCounts</code>; posting passes the project's human
            check.
          </>
        }
      >
        <SignIn session={session} />
        <div className="row" role="tablist" aria-label="Threads">
          {THREADS.map((item) => (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={item.id === thread.id}
              className={item.id === thread.id ? "primary" : "secondary"}
              onClick={() => setThread(item)}
            >
              {item.title} {counts ? `(${counts[item.id] ?? 0})` : ""}
            </button>
          ))}
        </div>
        {testCode ? (
          <details>
            <summary>Try a comment CalmLens refuses</summary>
            <p>
              Post this test code as the whole comment. CalmLens treats it as harassment, so it's
              refused and the text stays in the box.
            </p>
            <code className="wrap">{testCode}</code>
          </details>
        ) : null}
        <CalmLensComments
          // A new session or thread starts a fresh widget.
          key={`${thread.id}-${session.reader?.id ?? "signed-out"}`}
          projectId={config.projectId}
          thread={thread.id}
          title={thread.title}
          url={`${window.location.origin}/comments#${thread.id}`}
          baseUrl={config.apiUrl}
          cdnBaseUrl={config.cdnUrl}
          live
          getToken={async () =>
            session.reader
              ? (await post<{ token: string | null }>("/api/author-token")).token
              : null
          }
          onCountChange={(count) => setCounts((value) => ({ ...value, [thread.id]: count }))}
        />
      </Section>
      <Section
        title="Theme"
        note={
          <>
            The project's theme (colour scheme, primary colour, corner radius and font) styles both
            the comments and the uploader;{" "}
            <code>projects.updateSettings({"{ settings: { theme } }"})</code> changes it for every
            page that shows them. Reload the widget to see it.
          </>
        }
      >
        <div className="row">
          {Object.entries(THEMES).map(([name, theme]) => (
            <Action
              key={name}
              label={`Use ${name}`}
              onRun={() => post("/api/platform-settings", { theme })}
            />
          ))}
        </div>
      </Section>
      <Section
        title="Moderating comments from the server"
        note={
          <>
            <code>posts.list</code> reads the project's discussion posts with their status, and{" "}
            <code>posts.decide</code> removes or restores one, with a reason.{" "}
            <code>posts.update</code> features one.
          </>
        }
      >
        <Failure error={comments.error} />
        <Action label="Refresh" onRun={async () => comments.reload()} />
        <ul className="list">
          {comments.value?.items.map((comment) => (
            <li key={comment.id}>
              <span>
                <strong>{comment.author?.name ?? "Someone"}</strong>: {comment.body}
              </span>
              <Status value={comment.status} />
              {comment.status === "removed" ? (
                <Action
                  label="Restore"
                  onRun={async () => {
                    await call(`/api/comments/${comment.id}/decisions`, {
                      method: "POST",
                      json: { decision: "allowed" },
                    });
                    comments.reload();
                  }}
                />
              ) : (
                <Action
                  label="Remove"
                  kind="danger"
                  onRun={async () => {
                    await call(`/api/comments/${comment.id}/decisions`, {
                      method: "POST",
                      json: { decision: "blocked" },
                    });
                    comments.reload();
                  }}
                />
              )}
              <Action
                label={comment.featured ? "Unfeature" : "Feature"}
                onRun={async () => {
                  await call(`/api/comments/${comment.id}`, {
                    method: "PATCH",
                    json: { featured: !comment.featured },
                  });
                  comments.reload();
                }}
              />
            </li>
          ))}
        </ul>
      </Section>
    </>
  );
}

interface AuthorView {
  authorId: string;
  status: "active" | "watched" | "suspended" | "banned";
  statusUntil: number | null;
  statusReason: string | null;
  strikes: number;
  lastSeenAt: number;
}

export function AuthorsPage() {
  const authors = useLoad(() => call<{ items: AuthorView[] }>("/api/authors"));
  const [signals, setSignals] = useState<{ authorId: string; items: unknown[] } | null>(null);
  const setStatus = async (author: AuthorView, status: AuthorView["status"], days?: number) => {
    await call(`/api/authors/${encodeURIComponent(author.authorId)}`, {
      method: "PATCH",
      json: {
        status,
        statusUntil: days ? Date.now() + days * 24 * 60 * 60 * 1000 : null,
        reason: `Set to ${status} in the kitchen sink`,
      },
    });
    authors.reload();
  };
  return (
    <Section
      title="Authors: status, strikes and bans"
      note={
        <>
          Every participant in discussions (and every upload's <code>authorId</code>) is an author.
          Blocked content adds strikes; <code>authors.update</code> watches, suspends (until a time)
          or bans an author, whose new posts are then held or refused, and{" "}
          <code>authors.listSignals</code> shows the bot and spam signals recorded for them.{" "}
          <code>authors.list</code> lists those active on this project.
        </>
      }
    >
      <Failure error={authors.error} />
      {authors.value?.items.length === 0 ? (
        <p className="muted">Post a comment on the Comments page first.</p>
      ) : null}
      <ul className="list">
        {authors.value?.items.map((author) => (
          <li key={author.authorId}>
            <code>{author.authorId}</code> <Status value={author.status} />
            <span className="muted">
              {author.strikes} {author.strikes === 1 ? "strike" : "strikes"}
              {author.statusUntil ? `, until ${new Date(author.statusUntil).toLocaleString()}` : ""}
            </span>
            <Action label="Watch" onRun={() => setStatus(author, "watched")} />
            <Action label="Suspend 1 day" onRun={() => setStatus(author, "suspended", 1)} />
            <Action label="Ban" kind="danger" onRun={() => setStatus(author, "banned")} />
            <Action label="Reinstate" onRun={() => setStatus(author, "active")} />
            <Action
              label="Signals"
              onRun={async () =>
                setSignals({
                  authorId: author.authorId,
                  items: (
                    await call<{ items: unknown[] }>(
                      `/api/authors/${encodeURIComponent(author.authorId)}/signals`,
                    )
                  ).items,
                })
              }
            />
          </li>
        ))}
      </ul>
      {signals ? (
        <Json
          label={`Signals for ${signals.authorId} (${signals.items.length})`}
          value={signals.items}
        />
      ) : null}
    </Section>
  );
}

export function AvatarsPage() {
  const config = useConfig();
  const session = useReader();
  const [avatar, setAvatar] = useState<{ assetId: string; status?: string } | null>(null);
  const cdn = config.cdnUrl ?? "https://cdn.calmlens.com/v1";
  return (
    <Section
      title="Avatars"
      note={
        <>
          Profile pictures go through their own uploader (public images, token access): the server
          signs a token for the signed-in user with an external ID of theirs, and the picture is
          shown through the <code>@{config.lenses.avatar}</code> lens (a 256×256 face-centred crop).
          In Comments, readers can also upload a picture of their own from the account menu, because
          the project allows author pictures.
        </>
      }
    >
      <SignIn session={session} />
      {session.reader ? (
        <CalmLensUploader
          key={session.reader.id}
          uploaderId={config.uploaders.avatars}
          baseUrl={config.apiUrl}
          cdnBaseUrl={config.cdnUrl}
          accept="image/*"
          camera
          token={async () =>
            (
              await post<{ token: string }>("/api/upload-token", {
                kind: "avatars",
                externalId: `avatar-${session.reader?.id}-${Date.now()}`,
              })
            ).token
          }
          onUploaded={(upload) => setAvatar({ assetId: upload.assetId, status: upload.status })}
        />
      ) : (
        <p className="muted">Sign in to upload a profile picture.</p>
      )}
      {avatar ? (
        <figure className="avatar">
          <img
            src={`${cdn}/assets/${config.projectId}/${avatar.assetId}/rendered/@${config.lenses.avatar}`}
            alt={`${session.reader?.name ?? "Reader"}'s profile`}
            width={128}
            height={128}
          />
          <figcaption>
            <Status value={avatar.status ?? null} />
          </figcaption>
        </figure>
      ) : null}
    </Section>
  );
}

interface ReaderView {
  id: string;
  name: string;
  hasAvatar: boolean;
}

export function PrivacyPage() {
  const readers = useLoad(() => call<{ items: ReaderView[] }>("/api/readers"));
  const [exported, setExported] = useState<{ id: string; data: unknown } | null>(null);
  return (
    <Section
      title="Data subject requests (GDPR)"
      note={
        <>
          Every reader who signs in to comment is an author with a profile. For a reader's access
          request, <code>authors.export</code> returns everything stored about them (profile,
          comments, reactions, reports and moderation history) as JSON; for erasure,{" "}
          <code>authors.delete</code> deletes the reader, their comments and their record, and{" "}
          <code>authors.deleteAvatar</code> just their picture. Asset content is removed with{" "}
          <code>assets.removeContent</code> or deleted with <code>assets.delete</code>.
        </>
      }
    >
      <Failure error={readers.error} />
      {readers.value?.items.length === 0 ? (
        <p className="muted">Post a comment on the Comments page first.</p>
      ) : null}
      <ul className="list">
        {readers.value?.items.map((author) => (
          <li key={author.id}>
            <span>{author.name}</span>
            <code>{author.id}</code>
            <Action
              label="Export"
              onRun={async () =>
                setExported({
                  id: author.id,
                  data: await call(`/api/authors/${encodeURIComponent(author.id)}/export`),
                })
              }
            />
            {author.hasAvatar ? (
              <Action
                label="Delete picture"
                onRun={async () => {
                  await call(`/api/authors/${encodeURIComponent(author.id)}/avatar`, {
                    method: "DELETE",
                  });
                  readers.reload();
                }}
              />
            ) : null}
            <Action
              label="Delete reader"
              kind="danger"
              onRun={async () => {
                if (!window.confirm(`Delete ${author.name} and their comments?`)) return;
                await call(`/api/authors/${encodeURIComponent(author.id)}`, {
                  method: "DELETE",
                });
                readers.reload();
              }}
            />
          </li>
        ))}
      </ul>
      {exported ? (
        <>
          <Json label={`Export of ${exported.id}`} value={exported.data} />
          <a
            href={URL.createObjectURL(
              new Blob([JSON.stringify(exported.data, null, 2)], { type: "application/json" }),
            )}
            download={`${exported.id}.json`}
          >
            Download the export
          </a>
        </>
      ) : null}
    </Section>
  );
}
