// "Did you mean …?" for a mistyped command or option.

/** The edits (an insertion, deletion, substitution or swap of neighbours) that turn `a` into `b`. */
const distance = (a: string, b: string): number => {
  const rows = Array.from({ length: a.length + 1 }, (_, i) =>
    Array.from({ length: b.length + 1 }, (_, j) => (i === 0 ? j : j === 0 ? i : 0)),
  );
  for (let i = 1; i <= a.length; i++)
    for (let j = 1; j <= b.length; j++) {
      rows[i]![j] = Math.min(
        rows[i - 1]![j]! + 1,
        rows[i]![j - 1]! + 1,
        rows[i - 1]![j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1),
      );
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1])
        rows[i]![j] = Math.min(rows[i]![j]!, rows[i - 2]![j - 2]! + 1);
    }
  return rows[a.length]![b.length]!;
};

/** The closest of `options` to `value`, or undefined when none is a likely typo of it. */
export const closest = (value: string, options: readonly string[]): string | undefined => {
  const [best] = options
    .map((option) => ({ option, edits: distance(value.toLowerCase(), option) }))
    .filter(({ option, edits }) => edits <= Math.max(1, Math.floor(option.length / 3)))
    .sort((a, b) => a.edits - b.edits);
  return best?.option;
};

/** ` Did you mean "apply"?`, or nothing when no option is close. */
export const didYouMean = (value: string, options: readonly string[]): string => {
  const suggestion = closest(value, options);
  return suggestion ? ` Did you mean "${suggestion}"?` : "";
};
