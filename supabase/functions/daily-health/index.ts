// Receives one day of readings from an iPhone Shortcut and upserts it by date.
// The token opens this function only, and the function only writes daily_health.
import { validate } from "./validate.ts";

const MAX_BODY_BYTES = 1024;
const MIN_TOKEN_LENGTH = 32;

function reply(status: number, body: Record<string, unknown>): Response {
  return Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
}

async function tokenMatches(given: string, expected: string): Promise<boolean> {
  const digest = async (s: string) =>
    new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)));
  const [a, b] = await Promise.all([digest(given), digest(expected)]);
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
  return diff === 0;
}

// Supabase provides these to every Edge Function; they are never in the repo.
function databaseHeaders(): Record<string, string> {
  const keys = JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") ?? "{}");
  const key = keys.default ?? Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!key) throw new Error("no database key");
  // New-style sb_secret_ keys go in apikey only; legacy keys are JWTs.
  return key.startsWith("sb_") ? { apikey: key } : { apikey: key, Authorization: `Bearer ${key}` };
}

export async function handler(req: Request): Promise<Response> {
  if (req.method !== "POST") return reply(405, { error: "POST only" });

  const expected = Deno.env.get("HEALTH_INGEST_TOKEN") ?? "";
  if (expected.length < MIN_TOKEN_LENGTH) {
    console.error("HEALTH_INGEST_TOKEN is missing or shorter than 32 characters");
    return reply(500, { error: "not configured" });
  }
  if (!(await tokenMatches(req.headers.get("x-health-token") ?? "", expected))) {
    return reply(401, { error: "bad token" });
  }

  const text = await req.text();
  if (text.length > MAX_BODY_BYTES) return reply(413, { error: "body too large" });

  let row;
  try {
    row = validate(JSON.parse(text));
  } catch (e) {
    const message = e instanceof SyntaxError ? "body must be valid JSON" : (e as Error).message;
    return reply(422, { error: message });
  }

  try {
    const res = await fetch(
      `${Deno.env.get("SUPABASE_URL")}/rest/v1/daily_health?on_conflict=date`,
      {
        method: "POST",
        headers: {
          ...databaseHeaders(),
          "Content-Type": "application/json",
          Prefer: "resolution=merge-duplicates,return=minimal",
        },
        body: JSON.stringify(row),
      },
    );
    await res.body?.cancel();
    // Log the status only: database errors can quote the row.
    if (!res.ok) throw new Error(`database returned ${res.status}`);
  } catch (e) {
    console.error("save failed:", (e as Error).message);
    return reply(502, { error: "could not save" });
  }

  const { date, ...readings } = row;
  return reply(200, { ok: true, date, saved: Object.keys(readings) });
}

if (import.meta.main) Deno.serve(handler);
