import { getAttempt, logEvent } from "@/lib/server/attempt";
import { fail, json, readJson, sameOrigin } from "@/lib/server/http";
import { getParticipant } from "@/lib/server/session";
import { db } from "@/lib/server/supabase";

/** Registra uscite (blur) e rientri (focus) dalla pagina del test. */
export async function POST(req: Request) {
  if (!sameOrigin(req)) return fail("Richiesta non valida", 403);
  const participant = await getParticipant();
  if (!participant) return fail("Sessione non valida", 401);

  const body = await readJson<{ type?: unknown }>(req);
  if (body?.type !== "blur" && body?.type !== "focus") return fail("Evento non valido", 400);

  const attempt = await getAttempt(participant.id, participant.testCode);
  if (!attempt || attempt.status !== "in_progress") return json({ ok: true });

  // Limite di sicurezza contro l'invio massivo di eventi.
  const since = new Date(Date.now() - 60_000).toISOString();
  const { count } = await db()
    .from("attempt_events")
    .select("id", { count: "exact", head: true })
    .eq("attempt_id", attempt.id)
    .in("type", ["blur", "focus"])
    .gte("at", since);
  if ((count ?? 0) < 60) await logEvent(attempt.id, body.type);

  return json({ ok: true });
}
