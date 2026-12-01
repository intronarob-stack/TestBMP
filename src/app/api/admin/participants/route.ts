import { fail, json, normalizeEmail, readJson, sameOrigin } from "@/lib/server/http";
import { audit } from "@/lib/server/ratelimit";
import { getAdmin } from "@/lib/server/session";
import { db } from "@/lib/server/supabase";

/** Aggiunge un partecipante (email, nome, ruolo). */
export async function POST(req: Request) {
  if (!sameOrigin(req)) return fail("Richiesta non valida", 403);
  const admin = await getAdmin();
  if (!admin) return fail("Non autorizzato", 401);

  const body = await readJson<{ email?: unknown; fullName?: unknown; role?: unknown }>(req);
  const email = normalizeEmail(body?.email);
  const fullName = typeof body?.fullName === "string" ? body.fullName.trim().slice(0, 200) : "";
  const role = body?.role === "functional" || body?.role === "technical" ? body.role : null;
  if (!email || !fullName || !role) return fail("Email, nome e tipologia sono obbligatori", 400);

  const { error } = await db().from("participants").insert({ email, full_name: fullName, role });
  if (error) {
    return fail(error.code === "23505" ? "Email già presente" : "Inserimento non riuscito", 400);
  }
  await audit("participant_added", admin.email, { email, role });
  return json({ ok: true });
}
