import { expect, test } from "bun:test";
import { buildPdf } from "../server/samples";

test("the sample PDF's cross-reference table points at each object", () => {
  const pdf = new TextDecoder().decode(buildPdf(["Hello (world)", "x".repeat(130)]));
  const xref = Number(pdf.match(/startxref\n(\d+)/)?.[1]);
  expect(pdf.slice(xref, xref + 4)).toBe("xref");
  const offsets = [...pdf.slice(xref).matchAll(/^(\d{10}) 00000 n $/gm)].map((match) =>
    Number(match[1]),
  );
  expect(offsets).toHaveLength(5);
  offsets.forEach((offset, index) => {
    expect(pdf.slice(offset, offset + `${index + 1} 0 obj`.length)).toBe(`${index + 1} 0 obj`);
  });
  // Parentheses are escaped, and the long line is wrapped inside the page.
  expect(pdf).toContain("(Hello \\(world\\)) '");
  expect(pdf).toContain(`(${"x".repeat(60)}) '`);
});
