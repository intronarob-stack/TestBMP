import { finalize, getAttemptChecked } from "@/lib/server/attempt";
import { fail, json, readJson, sameOrigin } from "@/lib/server/http";
import { getParticipant } from "@/lib/server/session";
import { db } from "@/lib/server/supabase";

const UUID = /^[0-9a-f-]{36}$/i;

/** Salva/cambia/rimuove la risposta a una domanda. Risponde solo "ok": nessun feedback di correttezza. */
export async function PUT(req: Request) {
  if (!sameOrigin(req)) return fail("Richiesta non valida", 403);
  const participant = await getParticipant();
  if (!participant) return fail("Sessione non valida", 401);

  const body = await readJson<{ questionId?: unknown; optionId?: unknown; note?: unknown }>(req);
  const questionId = typeof body?.questionId === "string" && UUID.test(body.questionId) ? body.questionId : null;
  const optionId =
    body?.optionId === null ? null : typeof body?.optionId === "string" && UUID.test(body.optionId) ? body.optionId : undefined;
  const note = typeof body?.note === "string" ? body.note.slice(0, 2000) : "";
  if (!questionId || optionId === undefined) return fail("Dati non validi", 400);

  const attempt = await getAttemptChecked(participant.id, participant.testCode);
  if (!attempt || attempt.status !== "in_progress") return fail("Il test è chiuso", 409);

  const { data, error } = await db().rpc("save_answer", {
    p_attempt_id: attempt.id,
    p_question_id: questionId,
    p_option_id: optionId,
    p_note: note,
  });
  if (error) return fail("Salvataggio non riuscito", 500);

  switch (data as string) {
    case "OK":
      return json({ ok: true });
    case "EXPIRED":
      await finalize(attempt.id, "timeout");
      return fail("Tempo scaduto", 409);
    case "CLOSED":
      return fail("Il test è chiuso", 409);
    default:
      return fail("Dati non validi", 400);
  }
}
