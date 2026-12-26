/** Seconds as `m:ss` or `h:mm:ss`, with tenths where a clip is cut that finely. */
export const formatTime = (seconds: number, tenths = false): string => {
  const units = tenths ? 10 : 1;
  const total = Math.max(0, tenths ? Math.round(seconds * 10) : Math.floor(seconds));
  const whole = Math.floor(total / units);
  const hours = Math.floor(whole / 3600);
  const minutes = Math.floor((whole % 3600) / 60);
  const pad = (value: number) => String(value).padStart(2, "0");
  const text = `${hours ? `${hours}:${pad(minutes)}` : minutes}:${pad(whole % 60)}`;
  return tenths ? `${text}.${total % 10}` : text;
};
