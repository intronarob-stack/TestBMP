import { fail, json, sameOrigin } from "@/lib/server/http";
import { clearSessions } from "@/lib/server/session";

export async function POST(req: Request) {
  if (!sameOrigin(req)) return fail("Invalid request", 403);
  await clearSessions();
  return json({ ok: true });
}
