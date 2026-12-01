import { buildAttemptState } from "@/lib/server/attempt";
import { clientIp, fail, json, sameOrigin } from "@/lib/server/http";
import { audit } from "@/lib/server/ratelimit";
import { getParticipant } from "@/lib/server/session";
import { db } from "@/lib/server/supabase";

/** Pulsante "Avvia il test": crea il tentativo (idempotente, vincolo unique a DB). */
export async function POST(req: Request) {
  if (!sameOrigin(req)) return fail("Richiesta non valida", 403);
  const participant = await getParticipant();
  if (!participant) return fail("Sessione non valida", 401);

  const { data, error } = await db().rpc("start_attempt", {
    p_participant_id: participant.id,
    p_ip: clientIp(req),
    p_ua: req.headers.get("user-agent"),
    p_test_code: participant.testCode,
  });
  if (error) {
    if (error.message.includes("NO_PUBLISHED_VERSION")) {
      return fail("Nessun test disponibile per il tuo profilo. Contatta l'organizzatore.", 409);
    }
    return fail("Impossibile avviare il test", 500);
  }

  await audit("attempt_started", participant.email, { attempt_id: (data as { id: string }).id });
  return json(await buildAttemptState(participant));
}
