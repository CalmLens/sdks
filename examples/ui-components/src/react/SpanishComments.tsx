import { es } from "calmlens/locales/es";
import { CalmLensComments } from "calmlens/react";

export function SpanishComments({ thread }: { thread: string }) {
  return <CalmLensComments projectId="proj_7Hq2Vn9Lx4Rt6Bp3Kw8M" thread={thread} locale={es} />;
}
