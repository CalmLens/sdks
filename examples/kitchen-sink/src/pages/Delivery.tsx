// Delivering assets: components, lenses, signed transforms, overlays, automatic format and
// quality, video stills and clips, and signed private URLs.

import { CalmLensAsset, CalmLensImage, CalmLensVideo } from "calmlens/react";
import { useState } from "react";
import { type AssetSummary, call, post, waitForAsset } from "../api";
import { Action, Failure, Section, useConfig, useLoad } from "../ui";

interface Delivery {
  asset: AssetSummary;
  urls: Record<string, string>;
  signedExpiresAt: number;
}

const LABELS: Record<string, string> = {
  thumbnail: "Lens: kitchen-thumbnail (cover 320×240, auto format)",
  watermark: "Lens: kitchen-watermark (text overlay)",
  automatic: "Signed transform: width 480, format=auto, quality=auto",
  overlay: "Signed transform with a text overlay",
  blurred: "Signed transform: blur",
  placeholder: "Placeholder (blurred ThumbHash)",
  still: "Video still: preview/time=1,width=480 (signed)",
};

export function DeliveryPage() {
  const [delivery, setDelivery] = useState<Delivery | null>(null);
  const [video, setVideo] = useState<Delivery | null>(null);
  const load = async (assetId: string) => call<Delivery>(`/api/delivery/${assetId}`);
  return (
    <>
      <Section
        title="Images: components, lenses and signed transforms"
        note={
          <>
            The server uploads a sample photo once by external ID, then builds its URLs:{" "}
            <code>cdn.getAssetUrl</code> for public URLs and named lenses,{" "}
            <code>cdn.signTransformUrl</code> for direct transforms (custom sizes, automatic format
            and quality, overlays, blur), and <code>cdn.signAssetUrl</code> for a private grant.{" "}
            <code>CalmLensImage</code> renders a responsive <code>srcset</code> using built-in
            lenses with a blurred placeholder; <code>CalmLensAsset</code> picks the right viewer for
            any type.
          </>
        }
      >
        <Action
          label="Load the sample photo"
          kind="primary"
          onRun={async () => {
            const asset = await post<AssetSummary>("/api/samples/photo", { photo: "lake" });
            // The CDN serves the photo once it's moderated.
            await waitForAsset(asset.id);
            setDelivery(await load(asset.id));
          }}
        />
        {delivery ? <Images delivery={delivery} /> : null}
      </Section>
      <Section
        title="Video: player, stills and clips"
        note={
          <>
            <code>CalmLensVideo</code> plays a video (streamed when the project streams), a still
            from any moment comes from <code>preview/time=…</code>, and <code>/clip</code> serves a
            short silent MP4 excerpt for hover previews: unsigned for the default five seconds, or
            signed for a chosen <code>time</code> and <code>duration</code>.
          </>
        }
      >
        <VideoPicker onPick={async (assetId) => setVideo(await load(assetId))} />
        {video ? <Video delivery={video} /> : null}
      </Section>
      <Lenses />
    </>
  );
}

function Images({ delivery }: { delivery: Delivery }) {
  const { urls, asset } = delivery;
  return (
    <>
      <div className="grid">
        <figure className="tile">
          <CalmLensImage
            src={urls.rendered as string}
            alt={asset.altText ?? asset.name}
            widths={[640, 1024, 1280]}
            sizes="(min-width: 900px) 320px, 100vw"
          />
          <figcaption>CalmLensImage, responsive widths</figcaption>
        </figure>
        <figure className="tile">
          <CalmLensAsset src={urls.signed as string} aspectRatio={4 / 3} fit="cover" />
          <figcaption>CalmLensAsset from a signed URL</figcaption>
        </figure>
        {Object.entries(LABELS).map(([key, label]) =>
          urls[key] ? (
            <figure key={key} className="tile">
              <img src={urls[key]} alt={`${asset.name}: ${label}`} loading="lazy" />
              <figcaption>{label}</figcaption>
            </figure>
          ) : null,
        )}
      </div>
      <p className="muted">
        Signed URL expires {new Date(delivery.signedExpiresAt).toLocaleTimeString()}.{" "}
        <a href={urls.info} target="_blank" rel="noreferrer">
          Display info
        </a>
      </p>
    </>
  );
}

function VideoPicker({ onPick }: { onPick: (assetId: string) => Promise<void> }) {
  const videos = useLoad(() =>
    call<{ items: AssetSummary[] }>(`/api/assets?filter=${encodeURIComponent("type==video")}`),
  );
  return (
    <>
      <Failure error={videos.error} />
      {videos.value?.items.length === 0 ? (
        <p className="muted">
          Upload a clean video on the Moderation page (or the token uploader) first.
        </p>
      ) : null}
      <div className="row">
        {videos.value?.items
          .filter((item) => item.decision === "allowed")
          .slice(0, 4)
          .map((item) => (
            <Action key={item.id} label={`Show ${item.name}`} onRun={() => onPick(item.id)} />
          ))}
      </div>
    </>
  );
}

function Video({ delivery }: { delivery: Delivery }) {
  const { urls, asset } = delivery;
  return (
    <div className="grid">
      <figure className="tile">
        <CalmLensVideo src={urls.rendered as string} />
        <figcaption>CalmLensVideo</figcaption>
      </figure>
      {urls.still ? (
        <figure className="tile">
          <img src={urls.still} alt={`${asset.name} at one second`} />
          <figcaption>{LABELS.still}</figcaption>
        </figure>
      ) : null}
      {urls.clip ? (
        <figure className="tile">
          <video src={urls.clip} muted loop autoPlay playsInline />
          <figcaption>/clip (first five seconds)</figcaption>
        </figure>
      ) : null}
      {urls.clipSigned ? (
        <figure className="tile">
          <video src={urls.clipSigned} muted loop autoPlay playsInline />
          <figcaption>/clip/duration=2,time=1 (signed)</figcaption>
        </figure>
      ) : null}
    </div>
  );
}

function Lenses() {
  const lenses = useLoad(() =>
    call<{
      items: {
        id: string;
        identifier: string;
        name: string;
        type: string;
        active: boolean;
        transform: unknown;
      }[];
    }>("/api/lenses"),
  );
  const config = useConfig();
  return (
    <Section
      title="Lenses"
      note={
        <>
          A lens is a named transform the CDN serves at <code>/rendered/@identifier</code>. The
          server keeps the app's lenses in code with <code>lenses.ensure</code> on start (it skips
          ones that haven't changed), and <code>lenses.list</code> lists the project's own.
        </>
      }
    >
      <Failure error={lenses.error} />
      <ul className="list">
        {lenses.value?.items.map((lens) => (
          <li key={lens.id}>
            <code>@{lens.identifier}</code> <span>{lens.name}</span>
            <code className="muted">{JSON.stringify(lens.transform)}</code>
          </li>
        ))}
      </ul>
      <p className="muted">The app ensures: {Object.values(config.lenses).join(", ")}</p>
    </Section>
  );
}
