// Run: deno test supabase/functions/daily-health/   (all values are fake)
import { validate } from "./validate.ts";

const now = new Date("2026-06-15T12:00:00Z");
const day = { date: "2026-06-15" };

function same(actual: unknown, expected: unknown) {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    throw new Error(`got ${JSON.stringify(actual)}, wanted ${JSON.stringify(expected)}`);
  }
}
function rejects(body: unknown, part: string) {
  try {
    validate(body, now);
  } catch (e) {
    if ((e as Error).message.includes(part)) return;
    throw new Error(`wrong message: ${(e as Error).message}`);
  }
  throw new Error(`accepted ${JSON.stringify(body)}`);
}

Deno.test("accepts and rounds a full day", () =>
  same(validate({ ...day, sleep_hours: 7.256, resting_hr: 50.04, hrv_ms: 61.26 }, now),
    { ...day, sleep_hours: 7.26, resting_hr: 50, hrv_ms: 61.3 }));

Deno.test("accepts numbers sent as text", () =>
  same(validate({ ...day, resting_hr: " 52 " }, now), { ...day, resting_hr: 52 }));

Deno.test("leaves out empty, null and zero readings", () =>
  same(validate({ ...day, sleep_hours: 0, resting_hr: "", hrv_ms: 55 }, now), { ...day, hrv_ms: 55 }));

Deno.test("allows tomorrow in UTC, not later", () => {
  same(validate({ date: "2026-06-16", hrv_ms: 55 }, now), { date: "2026-06-16", hrv_ms: 55 });
  rejects({ date: "2026-06-17", hrv_ms: 55 }, "future");
});

Deno.test("rejects bad input", () => {
  rejects([], "JSON object");
  rejects(null, "JSON object");
  rejects({ hrv_ms: 55 }, "YYYY-MM-DD");
  rejects({ date: "6/15/2026", hrv_ms: 55 }, "YYYY-MM-DD");
  rejects({ date: "2026-02-30", hrv_ms: 55 }, "real calendar");
  rejects({ date: "2019-12-31", hrv_ms: 55 }, "too old");
  rejects({ ...day }, "no readings");
  rejects({ ...day, sleep_hours: 25 }, "between");
  rejects({ ...day, resting_hr: 10 }, "between");
  rejects({ ...day, hrv_ms: -5 }, "between");
  rejects({ ...day, resting_hr: "52 bpm" }, "number");
  rejects({ ...day, resting_hr: true }, "number");
  rejects({ ...day, hrv_ms: [55] }, "number");
  rejects({ ...day, weight: 80 }, "only date");
});
