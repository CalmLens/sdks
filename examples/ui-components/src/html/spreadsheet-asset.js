import "calmlens/elements";

export function mountSpreadsheetAsset(container, { assetId, src }) {
  const asset = document.createElement("calmlens-asset");
  asset.setAttribute("src", src);
  asset.getText = async () => {
    const response = await fetch(`/api/spreadsheets/${assetId}/text`);
    if (!response.ok) throw new Error("Spreadsheet text unavailable");
    return response.text();
  };
  container.replaceChildren(asset);
}
