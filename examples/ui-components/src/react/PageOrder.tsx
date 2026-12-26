import { CalmLensPageStrip } from "calmlens/react";

// `pages` holds the numbers of the pages to keep, in order. Save it with your own record.
export function PageOrder({
  src,
  pages,
  onChange,
}: {
  src: string;
  pages: number[];
  onChange: (pages: number[]) => void;
}) {
  return (
    <CalmLensPageStrip
      src={`${src}/rendered`}
      label="Pages"
      pages={pages}
      onPagesChange={onChange}
    />
  );
}
