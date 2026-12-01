import "server-only";
import { db } from "./supabase";

type LoginKind = "identify" | "admin_password";

/**
 * Rate limit basato su DB (funziona anche su serverless, dove la memoria non è condivisa).
 * Conta i tentativi recenti per IP e, se indicata, per email.
 */
export async function isLoginLimited(opts: {
  kind: LoginKind;
  ip: string | null;
  email?: string | null;
  windowMinutes: number;
  maxPerIp: number;
  maxPerEmail?: number;
  onlyFailures?: boolean;
}): Promise<boolean> {
  const since = new Date(Date.now() - opts.windowMinutes * 60_000).toISOString();

  const count = async (column: "ip" | "email", value: string) => {
    let query = db()
      .from("login_attempts")
      .select("id", { count: "exact", head: true })
      .eq("kind", opts.kind)
      .eq(column, value)
      .gte("at", since);
    if (opts.onlyFailures) query = query.eq("success", false);
    const { count } = await query;
    return count ?? 0;
  };

  if (opts.ip && (await count("ip", opts.ip)) >= opts.maxPerIp) return true;
  if (opts.email && opts.maxPerEmail && (await count("email", opts.email)) >= opts.maxPerEmail) return true;
  return false;
}

export async function recordLogin(kind: LoginKind, ip: string | null, email: string | null, success: boolean) {
  await db().from("login_attempts").insert({ kind, ip, email, success });
}

export async function audit(event: string, actor: string | null, payload?: Record<string, unknown>) {
  await db().from("audit_log").insert({ event, actor, payload: payload ?? null });
}
