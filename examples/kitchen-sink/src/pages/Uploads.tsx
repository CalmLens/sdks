// The upload widget on the site's two uploaders, with the site's human check, and the site itself.

import { CalmLensAsset, CalmLensUploader } from "calmlens/react";
import { useState } from "react";
import { type AssetSummary, call, post } from "../api";
import { Action, Failure, Json, Section, Status, useConfig, useLoad } from "../ui";

interface SiteState {
  site: {
    id: string;
    name: string;
    origins: string[];
    humanCheck: "off" | "invisible" | "always";
    avatarUploaderId: string | null;
  };
  uploaders: { id: string; key: string | null; name: string; access: string; visibility: string }[];
  assets: AssetSummary[];
}

export function UploadsPage() {
  const config = useConfig();
  const site = useLoad(() => call<SiteState>("/api/site"));
  const [uploaded, setUploaded] = useState<{ assetId: string; status?: string }[]>([]);
  const onUploaded = (upload: { assetId: string; status?: string }) =>
    setUploaded((items) => [{ assetId: upload.assetId, status: upload.status }, ...items]);
  return (
    <>
      <Section
        title="Upload widget: anyone"
        note={
          <>
            <code>CalmLensUploader</code> with an uploader whose access is <em>anyone</em>: the
            browser uploads straight to CalmLens with only the uploader ID, from the site's origins.
            The site's human check runs first (invisible unless the visitor needs to click), and the
            uploader reveals each decision.
          </>
        }
      >
        <CalmLensUploader
          uploaderId={config.uploaders.anyone}
          baseUrl={config.apiUrl}
          cdnBaseUrl={config.cdnUrl}
          accept="image/*"
          multiple
          onUploaded={onUploaded}
        />
      </Section>
      <Section
        title="Upload widget: signed-in uploads"
        note={
          <>
            An uploader with <em>token</em> access: the widget asks the server for a single-use
            token per file (<code>uploadTokens.sign</code>, signed locally with the API key), so
            only your signed-in users can upload. Images, video and audio.
          </>
        }
      >
        <CalmLensUploader
          uploaderId={config.uploaders.token}
          baseUrl={config.apiUrl}
          cdnBaseUrl={config.cdnUrl}
          accept="image/*,video/*,audio/*"
          token={async () =>
            (await post<{ token: string }>("/api/upload-token", { kind: "token" })).token
          }
          onUploaded={onUploaded}
        />
      </Section>
      {uploaded.length ? (
        <Section
          title="Your uploads"
          note="Each upload shown with CalmLensAsset from its public URL."
        >
          <div className="grid">
            {uploaded.map((item) => (
              <figure key={item.assetId} className="tile">
                <CalmLensAsset
                  src={`${config.cdnUrl ?? "https://cdn.calmlens.com/v1"}/assets/${config.projectId}/${item.assetId}`}
                  aspectRatio={4 / 3}
                  fit="cover"
                />
                <figcaption>
                  <code>{item.assetId}</code> <Status value={item.status ?? null} />
                </figcaption>
              </figure>
            ))}
          </div>
        </Section>
      ) : null}
      <Section
        title="Sites"
        note={
          <>
            A site holds the origins its pages load from, its uploaders, comments and theme. The
            server finds or creates this one with <code>sites.list</code>/<code>sites.create</code>,
            ensures its uploaders by key with <code>uploaders.ensure</code>, and lists them and the
            site's uploads with <code>sites.listUploaders</code> and <code>sites.listAssets</code>.
            Changing the human check uses <code>sites.update</code> with the site's revision.
          </>
        }
      >
        <Failure error={site.error} />
        {site.value ? (
          <>
            <p>
              <strong>{site.value.site.name}</strong> <code>{site.value.site.id}</code>, origins{" "}
              {site.value.site.origins.join(", ")}
            </p>
            <fieldset className="row">
              <legend>Human check</legend> <Status value={site.value.site.humanCheck} />
              {(["off", "invisible", "always"] as const).map((mode) => (
                <Action
                  key={mode}
                  label={`Set ${mode}`}
                  disabled={site.value?.site.humanCheck === mode}
                  onRun={async () => {
                    await post("/api/site", { humanCheck: mode });
                    site.reload();
                  }}
                />
              ))}
            </fieldset>
            <ul className="list" aria-label="Uploaders">
              {site.value.uploaders.map((uploader) => (
                <li key={uploader.id}>
                  <span>{uploader.name}</span>
                  <code>{uploader.id}</code>
                  <span className="muted">
                    {uploader.access}, {uploader.visibility}
                  </span>
                </li>
              ))}
            </ul>
            <Json
              label={`Latest uploads on the site (${site.value.assets.length})`}
              value={site.value.assets}
            />
          </>
        ) : null}
      </Section>
    </>
  );
}
