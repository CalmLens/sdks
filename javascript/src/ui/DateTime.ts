const formatters = new Map<string, Intl.DateTimeFormat[]>();
const MAX_FORMATTERS = 32;

const makeFormatters = (lang?: string, timeZone?: string) => [
  new Intl.DateTimeFormat(lang, { dateStyle: "medium", timeZone }),
  new Intl.DateTimeFormat(lang, { timeStyle: "short", timeZone }),
  new Intl.DateTimeFormat(lang, { dateStyle: "short", timeStyle: "short", timeZone }),
];

const isTime = ({ type }: Intl.DateTimeFormatPart) => /^(?:hour|minute|dayPeriod)$/.test(type);
const isDate = ({ type }: Intl.DateTimeFormatPart) => /^(?:era|year|month|day)$/.test(type);

/**
 * A date and its time, such as "Jun 2, 2026, 9:05 AM". Some engines join the two with "at", so a
 * server and a browser would disagree: this always joins them as the language's short dates are.
 */
export const formatDateTime = (time: Date, lang?: string, timeZone?: string): string => {
  const key = `${lang ?? ""} ${timeZone ?? ""}`;
  let made = formatters.get(key);
  if (!made) {
    made = makeFormatters(lang, timeZone);
    const [oldest] = formatters.keys();
    if (formatters.size >= MAX_FORMATTERS && oldest !== undefined) formatters.delete(oldest);
    formatters.set(key, made);
  }
  const [date, clock, short] = made as [
    Intl.DateTimeFormat,
    Intl.DateTimeFormat,
    Intl.DateTimeFormat,
  ];
  const parts = short.formatToParts(time);
  const timeFirst = parts.findIndex(isTime) < parts.findIndex(isDate);
  const [before, after] = timeFirst ? [isTime, isDate] : [isDate, isTime];
  const joint = parts
    .slice(parts.map(before).lastIndexOf(true) + 1, parts.findIndex(after))
    .map(({ value }) => value)
    .join("");
  const halves = [date.format(time), clock.format(time)];
  if (timeFirst) halves.reverse();
  // What comes before a comma or space ends the date, as in "6. 2."
  return halves.join(joint.match(/[,،]?\s*$/)?.[0] || " ");
};
