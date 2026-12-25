import { CalmLensComments } from "calmlens/react";

export function ArticleComments({
  article,
  onCountChange,
}: {
  article: { id: string; url: string; title: string };
  onCountChange?: (count: number) => void;
}) {
  return (
    <CalmLensComments
      projectId="proj_7Hq2Vn9Lx4Rt6Bp3Kw8M"
      thread={article.id}
      url={article.url}
      title={article.title}
      onCountChange={onCountChange}
    />
  );
}
