import { useEffect, useState } from "react";
import { type DocumentBadgeComponent, definePlugin, useClient } from "sanity";
import { type HoldDocument, holdDocumentId } from "../hold.js";
import { badgeFor } from "./badge.js";

/**
 * Shows "Held by CalmLens" on documents the CalmLens service unpublished. It reads the hold record
 * the service writes, with the editor's own Studio session: no CalmLens key is in the Studio.
 */
export const CalmLensHeldBadge: DocumentBadgeComponent = ({ id, draft, published }) => {
  const client = useClient({ apiVersion: "2025-02-19" });
  const [hold, setHold] = useState<HoldDocument | null>(null);
  const revisions = `${draft?._rev}:${published?._rev}`;
  useEffect(() => {
    let current = true;
    void revisions;
    client.getDocument<HoldDocument>(holdDocumentId(id)).then(
      (document) => current && setHold(document ?? null),
      () => current && setHold(null),
    );
    return () => {
      current = false;
    };
  }, [client, id, revisions]);
  return badgeFor(hold);
};

/** The CalmLens Studio plugin: add `calmLens()` to `plugins` in `sanity.config.ts`. */
export const calmLens = definePlugin({
  name: "calmlens",
  document: {
    badges: (previous) => [...previous, CalmLensHeldBadge],
  },
});
