import { CalmLensAsset, CalmLensComposer, CalmLensUploader } from "calmlens/react";
import { useState, useSyncExternalStore } from "react";
import {
  ACCEPT,
  fetchAssetUrl,
  GALLERY_SIZES,
  GALLERY_WIDTHS,
  MAX_FILE_SIZE,
  playground,
} from "../playground";

export function App() {
  const { config, items, ageConfirmed, multiple } = useSyncExternalStore(
    playground.subscribe,
    playground.get,
  );
  const [lastPost, setLastPost] = useState<string | null>(null);
  return (
    <>
      <section className="panel">
        <h2>Upload</h2>
        <CalmLensUploader
          uploaderId={config.uploaderId}
          tokenUrl="/api/upload-token"
          baseUrl={config.baseUrl}
          accept={ACCEPT}
          maxFileSizeInBytes={MAX_FILE_SIZE}
          multiple={multiple}
          onUploaded={(upload) => playground.addUpload(upload, "React")}
        />
      </section>
      <section className="panel">
        <h2>Composer</h2>
        <CalmLensComposer
          uploaderId={config.uploaderId}
          tokenUrl="/api/upload-token"
          baseUrl={config.baseUrl}
          accept={ACCEPT}
          maxFileSizeInBytes={MAX_FILE_SIZE}
          multiple={multiple}
          onSubmitted={(result) => setLastPost(result.text)}
        />
        {lastPost && <p className="caption">Submitted: {lastPost}</p>}
      </section>
      <section className="panel">
        <h2>Gallery</h2>
        {items.length === 0 && <p className="empty">Uploads that aren't blocked appear here.</p>}
        <ul className="gallery">
          {items.map((item) => (
            <li key={item.assetId}>
              <CalmLensAsset
                src={item.src}
                onExpired={() => fetchAssetUrl(item.assetId)}
                viewerClaims={{ ageConfirmed }}
                alt={item.name}
                aspectRatio={item.aspectRatio}
                image={{ widths: GALLERY_WIDTHS, sizes: GALLERY_SIZES }}
                onAgeConfirmRequest={playground.reveal}
              />
              <p className="caption">
                {item.name}{" "}
                <span className="chip" data-status={item.status}>
                  {item.status ?? "submitted"}
                </span>
              </p>
            </li>
          ))}
        </ul>
      </section>
    </>
  );
}
