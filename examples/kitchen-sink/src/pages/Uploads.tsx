// The upload widget on the project's two uploaders, with the project's human check, and the project itself.

import { CalmLensAsset, CalmLensUploader } from "calmlens/react";
import { useState } from "react";
import { type AssetSummary, call, post } from "../api";
import { Action, Failure, Json, Section, Status, useConfig, useLoad } from "../ui";

interface PlatformState {
  settings: {
    projectId: string;
    origins: string[];
    humanCheck: "off" | "invisible" | "always";
    avatarUploaderId: string | null;
  };
  uploaders: { id: string; key: string | null; name: string; access: string; visibility: string }[];
  assets: AssetSummary[];
}

export function UploadsPage() {
  const config = useConfig();
  const project = useLoad(() => call<PlatformState>("/api/platform-settings"));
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
            browser uploads straight to CalmLens with only the uploader ID, from the project's
            origins. The project's human check runs first (invisible unless the visitor needs to
            click), and the uploader reveals each decision.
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
            client token per file (<code>clientTokens.sign</code>, signed locally with the API key),
            so only your signed-in users can upload. Images, video and audio.
          </>
        }
      >
        <CalmLensUploader
          projectId={config.projectId}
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
        title="Platform settings"
        note={
          <>
            The project sets the origins, human check and theme for uploads and comments. The server
            reads them with <code>projects.retrieveSettings</code> and sends the revision with each
            change to <code>projects.updateSettings</code>.
          </>
        }
      >
        <Failure error={project.error} />
        {project.value ? (
          <>
            <p>
              <code>{project.value.settings.projectId}</code>, origins{" "}
              {project.value.settings.origins.join(", ")}
            </p>
            <fieldset className="row">
              <legend>Human check</legend> <Status value={project.value.settings.humanCheck} />
              {(["off", "invisible", "always"] as const).map((mode) => (
                <Action
                  key={mode}
                  label={`Set ${mode}`}
                  disabled={project.value?.settings.humanCheck === mode}
                  onRun={async () => {
                    await post("/api/platform-settings", { humanCheck: mode });
                    project.reload();
                  }}
                />
              ))}
            </fieldset>
            <ul className="list" aria-label="Uploaders">
              {project.value.uploaders.map((uploader) => (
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
              label={`Latest uploads on the project (${project.value.assets.length})`}
              value={project.value.assets}
            />
          </>
        ) : null}
      </Section>
    </>
  );
}
