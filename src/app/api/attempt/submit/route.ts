import { finalize, getAttempt, isExpired } from "@/lib/server/attempt";
import { clientIp, fail, json, sameOrigin } from "@/lib/server/http";
import { audit } from "@/lib/server/ratelimit";
import { getParticipant } from "@/lib/server/session";

/** Invio definitivo: la correzione avviene a DB (finalize_attempt). Restituisce SOLO il punteggio. */
export async function POST(req: Request) {
  if (!sameOrigin(req)) return fail("Richiesta non valida", 403);
  const participant = await getParticipant();
  if (!participant) return fail("Sessione non valida", 401);

  const attempt = await getAttempt(participant.id, participant.testCode);
  if (!attempt) return fail("Test non avviato", 409);

  if (attempt.status === "completed") {
    return json({ totalScore: Number(attempt.total_score), finalizedBy: attempt.finalized_by });
  }

  const by = isExpired(attempt, 0) ? "timeout" : "participant";
  const result = await finalize(attempt.id, by, clientIp(req));
  await audit("attempt_submitted", participant.email, { attempt_id: attempt.id, by });
  return json({ totalScore: Number(result.total_score), finalizedBy: result.finalized_by });
}
