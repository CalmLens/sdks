import { CalmLensComments, CalmLensUploader, type WidgetIcons } from "calmlens/react";

const icons = {
  attach: "M12 4v16M4 12h16",
  remove: "M7 7l10 10M17 7L7 17",
} satisfies WidgetIcons;

export function CustomIconWidgets({
  projectId,
  articleId,
  uploaderId,
}: {
  projectId: string;
  articleId: string;
  uploaderId: string;
}) {
  return (
    <>
      <CalmLensComments projectId={projectId} thread={articleId} icons={icons} />
      <CalmLensUploader uploaderId={uploaderId} icons={icons} />
    </>
  );
}
