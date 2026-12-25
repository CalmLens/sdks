import { CalmLensAsset } from "calmlens/react";

export function SpreadsheetAsset({ assetId, src }: { assetId: string; src: string }) {
  return (
    <CalmLensAsset
      src={src}
      spreadsheet={{
        getText: async () => {
          const response = await fetch(`/api/spreadsheets/${assetId}/text`);
          if (!response.ok) throw new Error("Spreadsheet text unavailable");
          return response.text();
        },
      }}
    />
  );
}
