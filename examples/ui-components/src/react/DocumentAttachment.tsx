import type { AssetInfo } from "calmlens/app";
import { CalmLensDocument } from "calmlens/react";

export function DocumentAttachment({ src, info }: { src: string; info: AssetInfo }) {
  return (
    <div style={{ height: 600 }}>
      <CalmLensDocument src={src} asset={info} label="Attachment" />
    </div>
  );
}
