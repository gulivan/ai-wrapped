// Minutes of each day when at least one session was running, as a 1440-bit
// map (base64, 180 bytes). Sessions often run in parallel, so the sum of their
// durations can exceed the calendar; the union of busy minutes is the real
// time spent, and sum / union is how many usually ran at once. OR-merging is
// idempotent, so rescanning a file never double-counts.

const MINUTES_PER_DAY = 1440;
const BYTES = MINUTES_PER_DAY / 8;
const DAY_MS = 86_400_000;
/** Longest stretch one session may mark (guards against sessions left open for days). */
const MAX_SESSION_MS = 12 * 3_600_000;

export const decodeActive = (value: string | undefined): Uint8Array => {
  const out = new Uint8Array(BYTES);
  if (!value) return out;
  try {
    const bytes = Buffer.from(value, "base64");
    out.set(bytes.subarray(0, BYTES));
  } catch {
    // Corrupt entry: treat as empty.
  }
  return out;
};

export const encodeActive = (bits: Uint8Array): string => Buffer.from(bits).toString("base64");

export const countActiveMinutes = (value: string | undefined): number => {
  if (!value) return 0;
  let count = 0;
  for (const byte of decodeActive(value)) {
    let b = byte;
    while (b) {
      b &= b - 1;
      count += 1;
    }
  }
  return count;
};

/** Local wall-clock time (as a UTC timestamp) of `ms` in the formatter's time zone. */
const localMs = (ms: number, formatter: Intl.DateTimeFormat): number => {
  const parts = Object.fromEntries(formatter.formatToParts(new Date(ms)).map((p) => [p.type, p.value]));
  const hour = Number(parts.hour) % 24;
  return Date.UTC(Number(parts.year), Number(parts.month) - 1, Number(parts.day), hour, Number(parts.minute), Number(parts.second));
};

/**
 * Mark the minutes covered by a session ([start, start + durationMs]) in
 * `days` (date key -> bit map), in the formatter's time zone.
 */
export const markActive = (
  days: Map<string, Uint8Array>,
  startIso: string | null,
  durationMs: number | null,
  formatter: Intl.DateTimeFormat,
): void => {
  if (!startIso || !durationMs || durationMs <= 0) return;
  const start = Date.parse(startIso);
  if (!Number.isFinite(start)) return;
  // The zone offset at the start is used for the whole session (DST mid-session is rare).
  const offset = localMs(start, formatter) - start;
  const end = start + Math.min(durationMs, MAX_SESSION_MS);
  for (let t = Math.floor((start + offset) / 60_000) * 60_000; t < end + offset; t += 60_000) {
    const dayStart = Math.floor(t / DAY_MS) * DAY_MS;
    const key = new Date(dayStart).toISOString().slice(0, 10);
    let bits = days.get(key);
    if (!bits) {
      bits = new Uint8Array(BYTES);
      days.set(key, bits);
    }
    const minute = Math.floor((t - dayStart) / 60_000);
    bits[minute >> 3] |= 1 << (minute & 7);
  }
};

export const activeTimeFormatter = (timeZone: string) =>
  new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  });
