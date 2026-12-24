// Server uploads and their decisions, policies, and the review queue with reports, reviewer
// decisions.

import { useState } from "react";
import { type AssetSummary, call, post, waitForAsset } from "../api";
import { Action, AssetCard, Failure, Json, Section, Status, useConfig, useLoad } from "../ui";

type Kind = "text" | "image" | "video" | "audio" | "document" | "website";

const KINDS: { kind: Kind; label: string; blocked: boolean; needs?: "video" | "speech" }[] = [
  { kind: "text", label: "Text", blocked: true },
  { kind: "image", label: "Image", blocked: true },
  { kind: "video", label: "Video", blocked: true, needs: "video" },
  { kind: "audio", label: "Audio", blocked: true, needs: "speech" },
  { kind: "document", label: "Document (PDF)", blocked: true },
  { kind: "website", label: "Website", blocked: false },
];

export function ModerationPage() {
  const config = useConfig();
  const [results, setResults] = useState<AssetSummary[]>([]);
  const upload = async (kind: Kind, blocked: boolean) => {
    const created = await post<AssetSummary>("/api/moderate", { kind, blocked });
    setResults((items) => [created, ...items]);
    const decided = await waitForAsset(created.id);
    setResults((items) => items.map((item) => (item.id === decided.id ? decided : item)));
  };
  return (
    <Section
      title="Server uploads and moderation decisions"
      note={
        <>
          The server uploads with <code>assets.create</code> and waits with{" "}
          <code>assets.retrieve({'{ waitFor: "decision" }'})</code>. Each type has a clean sample
          and a <em>blocked</em> one made from the project's test input key (a harassment test code,
          test image, spoken media phrase or a PDF holding the code), which CalmLens decides as
          their scenario says without moderating anything harmful.
          {config.testInputs ? null : " Set CALMLENS_TEST_INPUT_KEY to enable the blocked samples."}
        </>
      }
    >
      <table className="kinds">
        <tbody>
          {KINDS.map(({ kind, label, blocked, needs }) => {
            const missing = needs && !config.media[needs];
            return (
              <tr key={kind}>
                <th scope="row">{label}</th>
                <td>
                  <Action
                    label="Upload clean"
                    disabled={missing}
                    onRun={() => upload(kind, false)}
                  />
                </td>
                <td>
                  {blocked ? (
                    <Action
                      label="Upload blocked test input"
                      kind="danger"
                      disabled={missing || !config.testInputs}
                      onRun={() => upload(kind, true)}
                    />
                  ) : (
                    <span className="muted">Fetched from https://example.com/</span>
                  )}
                </td>
                <td className="muted">
                  {missing
                    ? needs === "video"
                      ? "Needs ffmpeg on the server"
                      : "Needs macOS say and ffmpeg on the server"
                    : null}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <div className="grid">
        {results.map((asset) => (
          <AssetCard key={asset.id} asset={asset} />
        ))}
      </div>
    </Section>
  );
}

const PRESETS = [
  { id: "children-platform", name: "Kids" },
  { id: "wholesome-community", name: "Teen-safe" },
  { id: "education-support", name: "Learning and support" },
  { id: "dating-app", name: "Dating" },
];

export function PoliciesPage() {
  const policies = useLoad(() =>
    call<{
      assigned: { id: string; name: string };
      policies: {
        id: string;
        name: string;
        preset: { id: string; mode: string; version: number } | null;
      }[];
    }>("/api/policies"),
  );
  return (
    <Section
      title="Policies and presets"
      note={
        <>
          Policies belong to the organisation: <code>policies.list</code> shows them,{" "}
          <code>policies.retrieveAssigned</code> the one this project moderates with,{" "}
          <code>policies.create({"{ presetId }"})</code> copies a built-in preset and{" "}
          <code>policies.assign</code> switches the project to it. Later uploads use the new policy.
        </>
      }
    >
      <Failure error={policies.error} />
      {policies.value ? (
        <>
          <p>
            Assigned: <strong>{policies.value.assigned.name}</strong>
          </p>
          <ul className="list">
            {policies.value.policies.map((policy) => (
              <li key={policy.id}>
                <span>
                  {policy.name}{" "}
                  {policy.preset ? (
                    <span className="muted">
                      ({policy.preset.mode}, {policy.preset.id} v{policy.preset.version})
                    </span>
                  ) : null}
                </span>
                {policy.id === policies.value?.assigned.id ? (
                  <Status value="assigned" />
                ) : (
                  <Action
                    label="Assign"
                    onRun={async () => {
                      await post("/api/policies/assign", { policyId: policy.id });
                      policies.reload();
                    }}
                  />
                )}
              </li>
            ))}
          </ul>
          <div className="row">
            {PRESETS.map((preset) => (
              <Action
                key={preset.id}
                label={`Copy ${preset.name} preset`}
                onRun={async () => {
                  await post("/api/policies/copy", { presetId: preset.id, name: preset.name });
                  policies.reload();
                }}
              />
            ))}
          </div>
        </>
      ) : null}
    </Section>
  );
}

export function ReviewPage() {
  const recent = useLoad(() =>
    call<{ items: AssetSummary[] }>(
      `/api/assets?filter=${encodeURIComponent("tags=in=(kitchen-sink)")}`,
    ),
  );
  return (
    <Section
      title="Review queue and reports"
      note={
        <>
          <code>assets.requestReview</code> reports an asset for a member (it joins the portal's
          review queue and sends <code>asset.reported</code>), and <code>assets.decide</code>{" "}
          records a reviewer's decision, which settles the review. The <em>Pending review</em> line
          shows an asset waiting in the queue; reviewers can also decide it in the portal.
        </>
      }
    >
      <Failure error={recent.error} />
      {recent.value?.items.length === 0 ? (
        <p className="muted">Upload something on the Moderation page first.</p>
      ) : null}
      <div className="grid">
        {recent.value?.items.map((asset) => (
          <AssetCard key={asset.id} asset={asset}>
            <Action
              label="Report"
              onRun={async () => {
                await post(`/api/assets/${asset.id}/report`, { note: "Reported as harassment" });
                recent.reload();
              }}
            />
            <Action
              label="Allow"
              onRun={async () => {
                await post(`/api/assets/${asset.id}/decide`, { decision: "allowed" });
                recent.reload();
              }}
            />
            <Action
              label="Block"
              kind="danger"
              onRun={async () => {
                await post(`/api/assets/${asset.id}/decide`, { decision: "blocked" });
                recent.reload();
              }}
            />
            <Json label="History" value={asset.history} />
          </AssetCard>
        ))}
      </div>
    </Section>
  );
}
