import { CalmLensReviews } from "calmlens/react";

export function ProductReviews({
  product,
  getToken,
}: {
  product: { id: string; url: string; name: string };
  getToken: () => Promise<string | null>;
}) {
  return (
    <CalmLensReviews
      projectId="proj_7Hq2Vn9Lx4Rt6Bp3Kw8M"
      thread={product.id}
      url={product.url}
      title={product.name}
      sort="newest"
      getToken={getToken}
    />
  );
}
