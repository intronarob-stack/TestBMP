import { clientIp, fail, json, normalizeEmail, readJson, sameOrigin } from "@/lib/server/http";
import { isLoginLimited, recordLogin } from "@/lib/server/ratelimit";
import { setParticipantSession } from "@/lib/server/session";
import { db } from "@/lib/server/supabase";

/**
 * Primo passo del login. Esiti:
 *  - admin        → il client mostra il campo password (nessuna sessione creata qui)
 *  - participant  → sessione partecipante creata.
 *                   SCELTA PROGETTUALE: si verifica solo che l'email sia autorizzata,
 *                   NON l'identità di chi la inserisce.
 *  - unauthorized → messaggio generico
 */
export async function POST(req: Request) {
  if (!sameOrigin(req)) return fail("Richiesta non valida", 403);

  const ip = clientIp(req);
  if (await isLoginLimited({ kind: "identify", ip, windowMinutes: 10, maxPerIp: 30 })) {
    return fail("Troppi tentativi. Riprova tra qualche minuto.", 429);
  }

  const body = await readJson<{ email?: unknown; test?: unknown }>(req);
  const email = normalizeEmail(body?.email);
  // Unico override ammesso: accesso dal link dedicato /angular. In tutti gli
  // altri casi (login principale) si usa il test assegnato al ruolo.
  const requestedTest = body?.test === "angular" ? "angular" : null;
  if (!email) {
    await recordLogin("identify", ip, null, false);
    return json({ kind: "unauthorized" });
  }

  const { data: admin } = await db().from("admin_emails").select("email").eq("email", email).maybeSingle();
  if (admin) {
    await recordLogin("identify", ip, email, true);
    return json({ kind: "admin" });
  }

  const { data: participant } = await db()
    .from("participants")
    .select("id, role")
    .eq("email", email)
    .eq("active", true)
    .maybeSingle();

  await recordLogin("identify", ip, email, Boolean(participant));
  if (!participant) return json({ kind: "unauthorized" });

  await setParticipantSession(participant.id, requestedTest ?? participant.role);
  return json({ kind: "participant" });
}
