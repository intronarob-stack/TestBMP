import "server-only";
import { createHash } from "node:crypto";
import { db } from "./supabase";
import type {
  Attempt,
  AttemptStateResponse,
  Participant,
  QuestionResponse,
  TestInfo,
  TestVersion,
} from "@/lib/types";

export const GRACE_MS = 10_000;

/**
 * Email di test senza limite di tentativi (comma-separated in UNLIMITED_ATTEMPTS_EMAILS).
 * Per questi partecipanti, un tentativo completato viene cancellato automaticamente
 * al successivo caricamento dello stato, così si può rifare il test all'infinito.
 * Da usare SOLO per account di prova: la cancellazione è irreversibile.
 */
const UNLIMITED_ATTEMPTS_EMAILS = (process.env.UNLIMITED_ATTEMPTS_EMAILS ?? "")
  .split(",")
  .map((e) => e.trim().toLowerCase())
  .filter(Boolean);

function hasUnlimitedAttempts(email: string): boolean {
  return UNLIMITED_ATTEMPTS_EMAILS.includes(email.toLowerCase());
}

export async function getPublishedVersion(testCode: string): Promise<TestVersion | null> {
  const { data } = await db()
    .from("test_versions")
    .select("*, tests!inner(code)")
    .eq("tests.code", testCode)
    .eq("status", "published")
    .maybeSingle();
  return (data as TestVersion) ?? null;
}

export async function getVersion(id: string): Promise<TestVersion> {
  const { data, error } = await db().from("test_versions").select("*").eq("id", id).single();
  if (error) throw error;
  return data as TestVersion;
}

async function countQuestions(versionId: string): Promise<number> {
  const { count } = await db()
    .from("questions")
    .select("id", { count: "exact", head: true })
    .eq("test_version_id", versionId);
  return count ?? 0;
}

export async function getAttempt(participantId: string, testCode: string): Promise<Attempt | null> {
  const { data } = await db()
    .from("attempts")
    .select("*")
    .eq("participant_id", participantId)
    .eq("test_code", testCode)
    .maybeSingle();
  return (data as Attempt) ?? null;
}

export function isExpired(attempt: Attempt, graceMs = GRACE_MS): boolean {
  return Date.now() > new Date(attempt.expires_at).getTime() + graceMs;
}

export async function finalize(attemptId: string, by: "participant" | "timeout", ip?: string | null) {
  const { data, error } = await db().rpc("finalize_attempt", {
    p_attempt_id: attemptId,
    p_by: by,
    p_ip: ip ?? null,
  });
  if (error) throw error;
  return data as Attempt;
}

/** Chiusura "lazy": un tentativo scaduto viene chiuso appena qualcuno lo tocca. */
export async function getAttemptChecked(participantId: string, testCode: string): Promise<Attempt | null> {
  const attempt = await getAttempt(participantId, testCode);
  if (attempt && attempt.status === "in_progress" && isExpired(attempt)) {
    return finalize(attempt.id, "timeout");
  }
  return attempt;
}

function testInfo(version: TestVersion, totalQuestions: number, durationOverrideMinutes?: number | null): TestInfo {
  return {
    title: version.title,
    totalQuestions,
    durationMinutes: durationOverrideMinutes ?? version.duration_minutes,
    pointsCorrect: Number(version.points_correct),
    penaltyWrong: Number(version.penalty_wrong),
  };
}

export async function buildAttemptState(participant: Participant): Promise<AttemptStateResponse | null> {
  let attempt = await getAttemptChecked(participant.id, participant.testCode);

  if (attempt && attempt.status === "completed" && hasUnlimitedAttempts(participant.email)) {
    await db().from("attempts").delete().eq("id", attempt.id);
    attempt = null;
  }

  if (!attempt) {
    const version = await getPublishedVersion(participant.testCode);
    if (!version) return null;
    return {
      status: "not_started",
      name: participant.full_name,
      test: testInfo(version, await countQuestions(version.id), participant.duration_override_minutes),
    };
  }

  const version = await getVersion(attempt.test_version_id);

  if (attempt.status === "completed") {
    return {
      status: "completed",
      name: participant.full_name,
      test: { title: version.title },
      totalScore: Number(attempt.total_score),
      finalizedBy: attempt.finalized_by,
    };
  }

  const { data: answers } = await db()
    .from("attempt_answers")
    .select("question_id, selected_option_id")
    .eq("attempt_id", attempt.id);
  const answeredSet = new Set(
    (answers ?? []).filter((a) => a.selected_option_id).map((a) => a.question_id as string),
  );

  return {
    status: "in_progress",
    name: participant.full_name,
    test: testInfo(version, attempt.question_order.length, participant.duration_override_minutes),
    expiresAt: attempt.expires_at,
    serverNow: new Date().toISOString(),
    answered: attempt.question_order.map((id) => answeredSet.has(id)),
  };
}

/* ------------------------- Mescolamento opzioni ------------------------- */

function mulberry32(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = seed;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Ordine delle opzioni deterministico per (tentativo, domanda): stabile tra un caricamento e l'altro. */
function shuffleFor<T>(items: T[], attemptId: string, questionId: string): T[] {
  const seed = createHash("sha256").update(`${attemptId}:${questionId}`).digest().readUInt32LE(0);
  const rand = mulberry32(seed);
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

/**
 * Una sola domanda per richiesta, senza alcuna informazione sulla correttezza.
 * NB: la query NON tocca la tabella answer_keys.
 */
export async function buildQuestion(attempt: Attempt, index: number): Promise<QuestionResponse | null> {
  const questionId = attempt.question_order[index - 1];
  if (!questionId) return null;

  const [{ data: question }, { data: options }, { data: answer }] = await Promise.all([
    db().from("questions").select("id, section, text").eq("id", questionId).single(),
    db().from("options").select("id, text, position").eq("question_id", questionId).order("position"),
    db()
      .from("attempt_answers")
      .select("selected_option_id, note")
      .eq("attempt_id", attempt.id)
      .eq("question_id", questionId)
      .maybeSingle(),
  ]);
  if (!question || !options) return null;

  return {
    index,
    total: attempt.question_order.length,
    questionId,
    section: question.section,
    text: question.text,
    options: shuffleFor(options, attempt.id, questionId).map((o) => ({ id: o.id, text: o.text })),
    selectedOptionId: answer?.selected_option_id ?? null,
    note: answer?.note ?? "",
  };
}

export async function logEvent(
  attemptId: string,
  type: "question_view" | "blur" | "focus" | "rate_limited",
  questionId?: string,
) {
  await db().from("attempt_events").insert({ attempt_id: attemptId, type, question_id: questionId ?? null });
}

/** Anti-scraping: troppe domande richieste in pochi secondi. */
export async function tooManyQuestionViews(attemptId: string): Promise<boolean> {
  const since = new Date(Date.now() - 10_000).toISOString();
  const { count } = await db()
    .from("attempt_events")
    .select("id", { count: "exact", head: true })
    .eq("attempt_id", attemptId)
    .eq("type", "question_view")
    .gte("at", since);
  return (count ?? 0) >= 15;
}
