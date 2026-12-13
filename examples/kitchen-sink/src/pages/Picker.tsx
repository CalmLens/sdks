// The media picker: an editor chooses the project's allowed assets, with a short-lived read-only
// token the server creates with `projects.createPickerToken`, and the page inserts what they chose.

import { CalmLensImage, CalmLensMediaPicker, type PickedAsset } from "calmlens/react";
import { useState } from "react";
import { Action, Section, useConfig } from "../ui";

export function PickerPage() {
  const config = useConfig();
  const [open, setOpen] = useState(false);
  const [picked, setPicked] = useState<PickedAsset[]>([]);
  return (
    <Section
      title="Choose images from the project"
      note={
        <>
          <code>CalmLensMediaPicker</code> lists the project's allowed assets, with folders and
          search. It asks <code>/api/picker-token</code> for a token, which the server creates with{" "}
          <code>projects.createPickerToken</code>: read-only, for this project, ten minutes, images
          only. Load the sample photo on the Delivery page first if the library is empty.
        </>
      }
    >
      {open ? (
        <div className="picker">
          <CalmLensMediaPicker
            project={config.projectId}
            tokenUrl="/api/picker-token"
            accept="image/*"
            multiple
            {...(config.apiUrl ? { baseUrl: config.apiUrl } : {})}
            onSelect={(assets) => {
              setPicked(assets);
              setOpen(false);
            }}
            onCancel={() => setOpen(false)}
          />
        </div>
      ) : (
        <Action label="Choose images" kind="primary" onRun={async () => setOpen(true)} />
      )}
      {picked.length > 0 ? (
        <div className="grid">
          {picked.map((asset) => (
            <figure className="tile" key={asset.id}>
              <CalmLensImage
                src={asset.url}
                alt={asset.altText ?? asset.name}
                {...(asset.width && asset.height
                  ? { width: asset.width, height: asset.height }
                  : {})}
                sizes="(min-width: 900px) 320px, 100vw"
              />
              <figcaption>
                {asset.name} <code>{asset.id}</code>
              </figcaption>
            </figure>
          ))}
        </div>
      ) : null}
    </Section>
  );
}
