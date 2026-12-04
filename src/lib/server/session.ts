import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";
import { cookies } from "next/headers";
import { env } from "./env";
import { db } from "./supabase";
import type { Participant, TestCode } from "@/lib/types";

const PARTICIPANT_COOKIE = "ob_p";
const ADMIN_COOKIE = "ob_a";
const PARTICIPANT_TTL_S = 12 * 60 * 60; // 12 ore
const ADMIN_TTL_S = 8 * 60 * 60; // 8 ore

type ParticipantToken = { k: "p"; sub: string; t?: string; exp: number };
type AdminToken = { k: "a"; email: string; exp: number };

function sign(payload: object): string {
  const body = Buffer.from(JSON.stringify(payload)).toString("base64url");
  const sig = createHmac("sha256", env.sessionSecret).update(body).digest("base64url");
  return `${body}.${sig}`;
}

function verify<T extends { exp: number }>(token: string | undefined): T | null {
  if (!token) return null;
  const [body, sig] = token.split(".");
  if (!body || !sig) return null;
  const expected = createHmac("sha256", env.sessionSecret).update(body).digest();
  const given = Buffer.from(sig, "base64url");
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null;
  try {
    const payload = JSON.parse(Buffer.from(body, "base64url").toString()) as T;
    if (typeof payload.exp !== "number" || payload.exp < Date.now() / 1000) return null;
    return payload;
  } catch {
    return null;
  }
}

function cookieOptions(maxAge: number) {
  return {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "strict" as const,
    path: "/",
    maxAge,
  };
}

/** testCode: il test a cui è associata questa sessione (= ruolo del partecipante, salvo "angular"). */
export async function setParticipantSession(participantId: string, testCode: TestCode) {
  const store = await cookies();
  const exp = Math.floor(Date.now() / 1000) + PARTICIPANT_TTL_S;
  store.set(PARTICIPANT_COOKIE, sign({ k: "p", sub: participantId, t: testCode, exp }), cookieOptions(PARTICIPANT_TTL_S));
  store.delete(ADMIN_COOKIE);
}

export async function setAdminSession(email: string) {
  const store = await cookies();
  const exp = Math.floor(Date.now() / 1000) + ADMIN_TTL_S;
  store.set(ADMIN_COOKIE, sign({ k: "a", email: email.toLowerCase(), exp }), cookieOptions(ADMIN_TTL_S));
  store.delete(PARTICIPANT_COOKIE);
}

export async function clearSessions() {
  const store = await cookies();
  store.delete(PARTICIPANT_COOKIE);
  store.delete(ADMIN_COOKIE);
}

/** Partecipante della sessione corrente, ricontrollato a DB (deve essere ancora attivo). */
export async function getParticipant(): Promise<Participant | null> {
  const store = await cookies();
  const token = verify<ParticipantToken>(store.get(PARTICIPANT_COOKIE)?.value);
  if (!token || token.k !== "p") return null;
  const { data } = await db()
    .from("participants")
    .select("id, email, full_name, role, active, duration_override_minutes")
    .eq("id", token.sub)
    .eq("active", true)
    .maybeSingle();
  if (!data) return null;
  const testCode = (token.t === "angular" ? "angular" : data.role) as Participant["testCode"];
  return { ...data, testCode } as Participant;
}

/** Amministratore della sessione corrente, ricontrollato su admin_emails a ogni richiesta. */
export async function getAdmin(): Promise<{ email: string } | null> {
  const store = await cookies();
  const token = verify<AdminToken>(store.get(ADMIN_COOKIE)?.value);
  if (!token || token.k !== "a") return null;
  const { data } = await db().from("admin_emails").select("email").eq("email", token.email).maybeSingle();
  return data ? { email: token.email } : null;
}
