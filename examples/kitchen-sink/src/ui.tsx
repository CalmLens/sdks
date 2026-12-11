// Small building blocks every page shares: a section with its note, an action button that shows
// its progress and error, an asset's moderation summary and a JSON view.

import { createContext, type ReactNode, useCallback, useContext, useEffect, useState } from "react";
import type { AssetSummary, KitchenSinkConfig } from "./api";

export const ConfigContext = createContext<KitchenSinkConfig | null>(null);

/** The server's configuration; pages render only once it has loaded. */
export const useConfig = () => {
  const config = useContext(ConfigContext);
  if (!config) throw new Error("useConfig outside ConfigContext");
  return config;
};

/** A page section: its title, a short note on what it shows, then its content. */
export function Section(props: { title: string; note: ReactNode; children?: ReactNode }) {
  return (
    <section className="section">
      <h2>{props.title}</h2>
      <p className="note">{props.note}</p>
      {props.children}
    </section>
  );
}

/** Runs `action` on click, disabled while it runs, and reports a failure under the button. */
export function Action(props: {
  label: string;
  onRun: () => Promise<unknown>;
  disabled?: boolean;
  kind?: "primary" | "secondary" | "danger";
}) {
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <span className="action">
      <button
        type="button"
        className={props.kind ?? "secondary"}
        disabled={props.disabled || running}
        aria-busy={running}
        onClick={async () => {
          setRunning(true);
          setError(null);
          try {
            await props.onRun();
          } catch (caught) {
            setError(caught instanceof Error ? caught.message : String(caught));
          } finally {
            setRunning(false);
          }
        }}
      >
        {running ? `${props.label}…` : props.label}
      </button>
      {error ? (
        <span className="error" role="alert">
          {error}
        </span>
      ) : null}
    </span>
  );
}

/** Loads `load` on mount and whenever `reload` is called; `deps` restart it. */
export function useLoad<T>(load: () => Promise<T>, deps: unknown[] = []) {
  const [value, setValue] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [version, setVersion] = useState(0);
  useEffect(() => {
    let current = true;
    load().then(
      (result) => {
        if (current) {
          setValue(result);
          setError(null);
        }
      },
      (caught: unknown) => {
        if (current) setError(caught instanceof Error ? caught.message : String(caught));
      },
    );
    return () => {
      current = false;
    };
  }, [version, ...deps]);
  const reload = useCallback(() => setVersion((value) => value + 1), []);
  return { value, error, reload };
}

export function Status({ value }: { value: string | null }) {
  return <span className={`chip chip-${value ?? "pending"}`}>{value ?? "pending"}</span>;
}

/** An asset's ID, type, moderation outcome and tags, as the pages show it. */
export function AssetCard({ asset, children }: { asset: AssetSummary; children?: ReactNode }) {
  return (
    <article className="asset-card" aria-label={asset.name}>
      <header>
        <strong>{asset.name}</strong> <Status value={asset.decision ?? asset.status} />
      </header>
      <dl>
        <dt>ID</dt>
        <dd>
          <code>{asset.id}</code>
        </dd>
        <dt>Type</dt>
        <dd>{asset.type}</dd>
        {asset.externalId ? (
          <>
            <dt>External ID</dt>
            <dd>
              <code>{asset.externalId}</code>
            </dd>
          </>
        ) : null}
        <dt>Classification</dt>
        <dd>
          {asset.status}
          {asset.failureReason ? ` (${asset.failureReason})` : ""}
          {asset.testInput ? ", test input" : ""}
        </dd>
        {asset.decidedBy ? (
          <>
            <dt>Decided by</dt>
            <dd>{asset.decidedBy}</dd>
          </>
        ) : null}
        {asset.flaggedCategories.length ? (
          <>
            <dt>Flagged</dt>
            <dd>{asset.flaggedCategories.join(", ")}</dd>
          </>
        ) : null}
        {asset.pendingReview ? (
          <>
            <dt>Pending review</dt>
            <dd>{asset.pendingReview}</dd>
          </>
        ) : null}
        {asset.tags.length ? (
          <>
            <dt>Tags</dt>
            <dd>{asset.tags.join(", ")}</dd>
          </>
        ) : null}
        {asset.autoTags.length ? (
          <>
            <dt>Automatic tags</dt>
            <dd>{asset.autoTags.join(", ")}</dd>
          </>
        ) : null}
        {asset.altText ? (
          <>
            <dt>Alt text</dt>
            <dd>{asset.altText}</dd>
          </>
        ) : null}
        {asset.trashedAt ? (
          <>
            <dt>In the trash since</dt>
            <dd>{new Date(asset.trashedAt).toLocaleString()}</dd>
          </>
        ) : null}
      </dl>
      {children ? <div className="row">{children}</div> : null}
    </article>
  );
}

export function Json({ value, label }: { value: unknown; label: string }) {
  return (
    <details className="json">
      <summary>{label}</summary>
      <pre>{JSON.stringify(value, null, 2)}</pre>
    </details>
  );
}

export function Failure({ error }: { error: string | null }) {
  return error ? (
    <p className="error" role="alert">
      {error}
    </p>
  ) : null;
}
