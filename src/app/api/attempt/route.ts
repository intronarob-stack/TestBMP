import { buildAttemptState } from "@/lib/server/attempt";
import { fail, json } from "@/lib/server/http";
import { getParticipant } from "@/lib/server/session";

/** Stato del tentativo. Non contiene mai testi delle domande né soluzioni. */
export async function GET() {
  const participant = await getParticipant();
  if (!participant) return fail("Invalid session", 401);

  const state = await buildAttemptState(participant);
  if (!state) return fail("No test available for your profile. Contact the organiser.", 409);
  return json(state);
}
