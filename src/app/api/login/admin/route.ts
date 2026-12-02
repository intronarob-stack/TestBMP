import { clientIp, fail, json, normalizeEmail, readJson, sameOrigin } from "@/lib/server/http";
import { audit, isLoginLimited, recordLogin } from "@/lib/server/ratelimit";
import { setAdminSession } from "@/lib/server/session";
import { authClient, db } from "@/lib/server/supabase";

/**
 * Login amministratore: email presente in admin_emails E password corretta
 * (verificata da Supabase Auth, che conserva solo l'hash).
 */
export async function POST(req: Request) {
  if (!sameOrigin(req)) return fail("Invalid request", 403);

  const ip = clientIp(req);
  const body = await readJson<{ email?: unknown; password?: unknown }>(req);
  const email = normalizeEmail(body?.email);
  const password = typeof body?.password === "string" ? body.password : "";

  if (
    await isLoginLimited({
      kind: "admin_password",
      ip,
      email,
      windowMinutes: 15,
      maxPerIp: 20,
      maxPerEmail: 5,
      onlyFailures: true,
    })
  ) {
    return fail("Too many failed attempts. Try again in 15 minutes.", 429);
  }

  const invalid = async () => {
    await recordLogin("admin_password", ip, email, false);
    return fail("Invalid credentials", 401);
  };

  if (!email || !password) return invalid();

  const { data: admin } = await db().from("admin_emails").select("email").eq("email", email).maybeSingle();
  if (!admin) return invalid();

  const { data, error } = await authClient().auth.signInWithPassword({ email, password });
  if (error || !data.user || data.user.email?.toLowerCase() !== email) return invalid();

  await recordLogin("admin_password", ip, email, true);
  await audit("admin_login", email, { ip });
  await setAdminSession(email);
  return json({ ok: true });
}
