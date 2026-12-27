export type Row = {
  date: string;
  sleep_hours?: number;
  resting_hr?: number;
  hrv_ms?: number;
};

// Limits match the check constraints on public.daily_health.
const METRICS = {
  sleep_hours: { min: 0.01, max: 24, decimals: 2 },
  resting_hr: { min: 20, max: 150, decimals: 1 },
  hrv_ms: { min: 1, max: 400, decimals: 1 },
} as const;

const DAY_MS = 86_400_000;

function parseDate(value: unknown, now: Date): string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    throw new Error("date must look like YYYY-MM-DD");
  }
  const d = new Date(`${value}T00:00:00Z`);
  if (Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== value) {
    throw new Error("date is not a real calendar date");
  }
  // One day of slack: the phone's local date can be ahead of UTC.
  const latest = new Date(now.getTime() + DAY_MS).toISOString().slice(0, 10);
  if (value > latest) throw new Error("date is in the future");
  if (value < "2020-01-01") throw new Error("date is too old");
  return value;
}

/** Returns a clean row, or throws an Error whose message is safe to send back. */
export function validate(body: unknown, now = new Date()): Row {
  if (typeof body !== "object" || body === null || Array.isArray(body)) {
    throw new Error("body must be a JSON object");
  }
  const input = body as Record<string, unknown>;
  for (const key of Object.keys(input)) {
    if (key !== "date" && !Object.hasOwn(METRICS, key)) {
      throw new Error("only date, sleep_hours, resting_hr and hrv_ms are allowed");
    }
  }

  const row: Row = { date: parseDate(input.date, now) };
  for (const key of Object.keys(METRICS) as (keyof typeof METRICS)[]) {
    let value = input[key];
    // Shortcuts sends numbers as text in some setups, and "" when Health has none.
    if (typeof value === "string") {
      value = value.trim();
      if (value !== "") {
        if (!/^\d+(\.\d+)?$/.test(value as string)) throw new Error(`${key} must be a number`);
        value = Number(value);
      }
    }
    // Missing readings are left out so they never overwrite a saved value.
    // Zero counts as missing: Shortcuts adds up "no samples" to 0.
    if (value === undefined || value === null || value === "" || value === 0) continue;
    if (typeof value !== "number" || !Number.isFinite(value)) {
      throw new Error(`${key} must be a number`);
    }
    const { min, max, decimals } = METRICS[key];
    const rounded = Number(value.toFixed(decimals));
    if (rounded < min || rounded > max) {
      throw new Error(`${key} must be between ${min} and ${max}`);
    }
    row[key] = rounded;
  }
  if (Object.keys(row).length === 1) throw new Error("no readings to save");
  return row;
}
