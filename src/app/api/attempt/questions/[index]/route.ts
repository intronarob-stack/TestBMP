import { after, type NextRequest } from "next/server";
import { buildQuestion, getAttemptChecked, logEvent, tooManyQuestionViews } from "@/lib/server/attempt";
import { fail, json } from "@/lib/server/http";
import { getParticipant } from "@/lib/server/session";
import { db } from "@/lib/server/supabase";

/**
 * Restituisce UNA sola domanda (testo + opzioni mescolate), solo durante un tentativo
 * in corso. Non esiste alcun endpoint che restituisca l'intero test.
 */
export async function GET(_req: NextRequest, ctx: RouteContext<"/api/attempt/questions/[index]">) {
  const participant = await getParticipant();
  if (!participant) return fail("Sessione non valida", 401);

  const attempt = await getAttemptChecked(participant.id, participant.testCode);
  if (!attempt || attempt.status !== "in_progress") return fail("Test non in corso", 403);

  const { index: raw } = await ctx.params;
  const index = Number.parseInt(raw, 10);
  if (!Number.isInteger(index) || index < 1 || index > attempt.question_order.length) {
    return fail("Domanda non valida", 404);
  }

  if (await tooManyQuestionViews(attempt.id)) {
    await logEvent(attempt.id, "rate_limited");
    if (!attempt.flagged) await db().from("attempts").update({ flagged: true }).eq("id", attempt.id);
    return fail("Troppe richieste ravvicinate: attendi qualche secondo.", 429);
  }

  const question = await buildQuestion(attempt, index);
  if (!question) return fail("Domanda non trovata", 404);

  // Il log "domanda vista" serve solo alle statistiche admin: non c'è motivo
  // di far aspettare il partecipante per scriverlo, lo registriamo dopo la risposta.
  after(() => logEvent(attempt.id, "question_view", question.questionId));
  return json(question);
}
