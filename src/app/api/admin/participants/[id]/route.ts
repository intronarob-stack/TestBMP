import type { NextRequest } from "next/server";
import { fail, json, readJson, sameOrigin } from "@/lib/server/http";
import { audit } from "@/lib/server/ratelimit";
import { getAdmin } from "@/lib/server/session";
import { db } from "@/lib/server/supabase";

/**
 * PATCH { active: boolean }      → abilita/disabilita il partecipante
 * PATCH { resetAttempt: true }   → elimina il tentativo (consente di rifare il test).
 *                                  Operazione eccezionale, registrata nell'audit log.
 */
export async function PATCH(req: NextRequest, ctx: RouteContext<"/api/admin/participants/[id]">) {
  if (!sameOrigin(req)) return fail("Invalid request", 403);
  const admin = await getAdmin();
  if (!admin) return fail("Not authorized", 401);

  const { id } = await ctx.params;
  const body = await readJson<{ active?: unknown; resetAttempt?: unknown; testCode?: unknown }>(req);

  if (typeof body?.active === "boolean") {
    const { error } = await db().from("participants").update({ active: body.active }).eq("id", id);
    if (error) return fail("Update failed", 400);
    await audit(body.active ? "participant_enabled" : "participant_disabled", admin.email, { participant_id: id });
    return json({ ok: true });
  }

  if (body?.resetAttempt === true) {
    const testCode = typeof body?.testCode === "string" ? body.testCode : null;
    if (!testCode) return fail("Test not specified", 400);
    const { data: attempt } = await db()
      .from("attempts")
      .select("id, status, total_score")
      .eq("participant_id", id)
      .eq("test_code", testCode)
      .maybeSingle();
    if (!attempt) return fail("No attempt to reset", 404);
    const { error } = await db().from("attempts").delete().eq("id", attempt.id);
    if (error) return fail("Reset failed", 400);
    await audit("attempt_reset", admin.email, { participant_id: id, test_code: testCode, previous: attempt });
    return json({ ok: true });
  }

  return fail("Invalid request", 400);
}
