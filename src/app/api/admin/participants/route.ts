import { fail, json, normalizeEmail, readJson, sameOrigin } from "@/lib/server/http";
import { audit } from "@/lib/server/ratelimit";
import { getAdmin } from "@/lib/server/session";
import { db } from "@/lib/server/supabase";

/** Aggiunge un partecipante (email, nome, ruolo). */
export async function POST(req: Request) {
  if (!sameOrigin(req)) return fail("Invalid request", 403);
  const admin = await getAdmin();
  if (!admin) return fail("Not authorized", 401);

  const body = await readJson<{ email?: unknown; fullName?: unknown; role?: unknown }>(req);
  const email = normalizeEmail(body?.email);
  const fullName = typeof body?.fullName === "string" ? body.fullName.trim().slice(0, 200) : "";
  const role = body?.role === "functional" || body?.role === "technical" ? body.role : null;
  if (!email || !fullName || !role) return fail("Email, name and test are required", 400);

  const { error } = await db().from("participants").insert({ email, full_name: fullName, role });
  if (error) {
    return fail(error.code === "23505" ? "Email already exists" : "Insert failed", 400);
  }
  await audit("participant_added", admin.email, { email, role });
  return json({ ok: true });
}
