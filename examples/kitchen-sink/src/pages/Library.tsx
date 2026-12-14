// Versions by external ID, the trash, automatic tags and alt text, search and hash lists.

import { useState } from "react";
import { type AssetSummary, call, post, waitForAsset } from "../api";
import { Action, AssetCard, Failure, Json, Section, useLoad } from "../ui";

const PROFILE_ID = "kitchen-sink-profile-ada";

export function VersionsPage() {
  const [current, setCurrent] = useState<AssetSummary | null>(null);
  const [versions, setVersions] = useState<AssetSummary[]>([]);
  const trash = useLoad(() => call<{ items: AssetSummary[] }>("/api/assets?trashed=1"));
  const refresh = async () => {
    const asset = await call<AssetSummary>(`/api/external/${PROFILE_ID}`);
    setCurrent(asset);
    setVersions((await call<{ items: AssetSummary[] }>(`/api/versions/${asset.id}`)).items);
    trash.reload();
  };
  return (
    <>
      <Section
        title="Versions by external ID"
        note={
          <>
            Uploading with the same <code>externalId</code> and <code>overwrite: true</code> makes a
            new version: once approved it takes over the external ID (URLs and{" "}
            <code>assets.retrieveByExternalId</code> serve it), and <code>assets.listVersions</code>{" "}
            lists every version, newest first. Upload the two photos in turn as Ada's profile
            picture.
          </>
        }
      >
        <div className="row">
          <Action
            label="Upload the lake as the new version"
            onRun={async () => {
              const created = await post<AssetSummary>("/api/versions", {
                externalId: PROFILE_ID,
                photo: "lake",
              });
              await waitForAsset(created.id);
              await refresh();
            }}
          />
          <Action
            label="Upload the kitten as the new version"
            onRun={async () => {
              const created = await post<AssetSummary>("/api/versions", {
                externalId: PROFILE_ID,
                photo: "kitten",
              });
              await waitForAsset(created.id);
              await refresh();
            }}
          />
        </div>
        {current ? (
          <>
            <h3>The external ID serves</h3>
            <AssetCard asset={current}>
              <Action
                label="Move to the trash"
                kind="danger"
                onRun={async () => {
                  await call(`/api/assets/${current.id}`, { method: "DELETE" });
                  setCurrent(null);
                  trash.reload();
                }}
              />
            </AssetCard>
            <h3>Versions ({versions.length})</h3>
            <ul className="list">
              {versions.map((version) => (
                <li key={version.id}>
                  <code>{version.id}</code> <span>{version.name}</span>
                  <span className="muted">
                    {version.replacedByAssetId
                      ? `replaced by ${version.replacedByAssetId}`
                      : "current"}
                  </span>
                </li>
              ))}
            </ul>
          </>
        ) : null}
      </Section>
      <Section
        title="Trash and restore"
        note={
          <>
            <code>assets.delete</code> moves an asset to the trash for the project's trash period:
            the CDN stops serving it and lists leave it out, but{" "}
            <code>assets.list({"{ trashed: true }"})</code> finds it and <code>assets.restore</code>{" "}
            brings it back as it was. Removing content (<code>assets.removeContent</code>) skips the
            trash.
          </>
        }
      >
        <Failure error={trash.error} />
        {trash.value?.items.length === 0 ? <p className="muted">The trash is empty.</p> : null}
        <div className="grid">
          {trash.value?.items.map((asset) => (
            <AssetCard key={asset.id} asset={asset}>
              <Action
                label="Restore"
                onRun={async () => {
                  await post(`/api/assets/${asset.id}/restore`);
                  trash.reload();
                }}
              />
            </AssetCard>
          ))}
        </div>
      </Section>
    </>
  );
}

interface SearchResult {
  score: number;
  matchedFields: string[];
  asset: { id: string; name: string; type: string };
}

export function SearchPage() {
  const [photo, setPhoto] = useState<AssetSummary | null>(null);
  const [query, setQuery] = useState("lake");
  const [results, setResults] = useState<{ mode: string; items: SearchResult[] } | null>(null);
  const search = async (mode: "keyword" | "semantic") => {
    const page = await call<{ items: SearchResult[] }>(
      `/api/search?mode=${mode}&q=${encodeURIComponent(query)}`,
    );
    setResults({ mode, items: page.items });
  };
  return (
    <>
      <Section
        title="Automatic tags and alt text"
        note={
          <>
            With the <code>autoTagging</code> processing feature, CalmLens describes each allowed
            upload with up to ten <code>autoTags</code> and a one-sentence <code>altText</code>,
            which <code>CalmLensImage</code> and <code>CalmLensAsset</code> use for their alt text.
            Your own <code>altText</code> and <code>tags</code> are set with{" "}
            <code>assets.update</code> and never replaced.
          </>
        }
      >
        <Action
          label="Load the sample photos"
          onRun={async () => {
            await post("/api/samples/photo", { photo: "kitten" });
            const lake = await post<AssetSummary>("/api/samples/photo", { photo: "lake" });
            setPhoto(await waitForAsset(lake.id));
          }}
        />
        {photo ? (
          <AssetCard asset={photo}>
            <Action
              label="Refresh"
              onRun={async () => setPhoto(await call<AssetSummary>(`/api/assets/${photo.id}`))}
            />
            <Action
              label="Add the tag “scenery”"
              onRun={async () =>
                setPhoto(
                  await post<AssetSummary>(`/api/assets/${photo.id}/alt-text`, {
                    tags: [...new Set([...photo.tags, "scenery"])],
                  }),
                )
              }
            />
          </AssetCard>
        ) : null}
      </Section>
      <Section
        title="Search"
        note={
          <>
            <code>assets.search</code> finds assets by keyword (names, tags, automatic tags, alt
            text and extracted text, free) or by meaning (<code>semantic</code>, billed per query),
            each result with its score and the fields it matched.
          </>
        }
      >
        <form
          className="row"
          onSubmit={(event) => {
            event.preventDefault();
            void search("keyword");
          }}
        >
          <label>
            Query <input value={query} onChange={(event) => setQuery(event.target.value)} />
          </label>
          <Action label="Keyword search" kind="primary" onRun={() => search("keyword")} />
          <Action label="Semantic search" onRun={() => search("semantic")} />
        </form>
        {results ? (
          <ul className="list" aria-label={`${results.mode} results`}>
            {results.items.length === 0 ? <li className="muted">No matches.</li> : null}
            {results.items.map((item) => (
              <li key={item.asset.id}>
                <span>{item.asset.name}</span>
                <code>{item.asset.id}</code>
                <span className="muted">
                  {item.score.toFixed(3)} · {item.matchedFields.join(", ")}
                </span>
              </li>
            ))}
          </ul>
        ) : null}
      </Section>
    </>
  );
}

interface HashListView {
  id: string;
  name: string;
  action: string;
  entries: { id: string; hash: string; label: string | null }[];
}

export function HashListsPage() {
  const lists = useLoad(() => call<{ items: HashListView[] }>("/api/hash-lists"));
  const [again, setAgain] = useState<AssetSummary | null>(null);
  return (
    <Section
      title="Hash lists"
      note={
        <>
          A <em>block</em> hash list blocks images that match its entries; a <em>flag</em> list
          reports them. The server creates a list with <code>hashLists.create</code>, adds the
          kitten photo with <code>hashLists.addEntry({"{ assetId }"})</code> (its perceptual hash),
          then uploads the same photo again: it's blocked.
        </>
      }
    >
      <div className="row">
        <Action
          label="Add the kitten to a block list"
          onRun={async () => {
            await post("/api/hash-lists/block-kitten");
            lists.reload();
          }}
        />
        <Action
          label="Upload the kitten again"
          kind="primary"
          onRun={async () =>
            setAgain(
              await waitForAsset((await post<AssetSummary>("/api/hash-lists/upload-kitten")).id),
            )
          }
        />
      </div>
      {again ? <AssetCard asset={again} /> : null}
      <Failure error={lists.error} />
      {lists.value?.items.map((list) => (
        <div key={list.id}>
          <h3>
            {list.name} <span className="muted">({list.action})</span>
          </h3>
          <ul className="list">
            {list.entries.map((entry) => (
              <li key={entry.id}>
                <span>{entry.label ?? "Entry"}</span>
                <code>{entry.hash.slice(0, 16)}…</code>
                <Action
                  label="Remove"
                  kind="danger"
                  onRun={async () => {
                    await call(`/api/hash-lists/${list.id}/entries/${entry.id}`, {
                      method: "DELETE",
                    });
                    lists.reload();
                  }}
                />
              </li>
            ))}
          </ul>
        </div>
      ))}
      {again ? <Json label="Blocked upload" value={again} /> : null}
    </Section>
  );
}
