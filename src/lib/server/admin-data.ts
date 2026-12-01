import "server-only";
import { db } from "./supabase";
import type { AttemptStatus, Role, TestCode } from "@/lib/types";

export interface ParticipantRow {
  participantId: string;
  email: string;
  fullName: string;
  role: Role;
  /** Test a cui si riferisce questa riga: può differire dal ruolo (es. "angular"). */
  testCode: TestCode;
  active: boolean;
  attemptId: string | null;
  status: AttemptStatus;
  versionNumber: number | null;
  startedAt: string | null;
  expiresAt: string | null;
  completedAt: string | null;
  finalizedBy: "participant" | "timeout" | null;
  correct: number | null;
  wrong: number | null;
  blank: number | null;
  penalty: number | null;
  totalScore: number | null;
  flagged: boolean;
  awayCount: number;
  awaySeconds: number;
}

export interface ParticipantFilters {
  q?: string;
  test?: string;
  status?: string;
}

type EventRow = { attempt_id: string; type: string; at: string };

/** Numero di uscite dalla pagina e durata totale (coppie blur → focus). */
export function computeAway(events: EventRow[], endAt: string | null): { count: number; seconds: number } {
  let count = 0;
  let seconds = 0;
  let awaySince: number | null = null;
  for (const e of events) {
    const t = new Date(e.at).getTime();
    if (e.type === "blur" && awaySince === null) {
      count++;
      awaySince = t;
    } else if (e.type === "focus" && awaySince !== null) {
      seconds += (t - awaySince) / 1000;
      awaySince = null;
    }
  }
  if (awaySince !== null && endAt) seconds += Math.max(0, (new Date(endAt).getTime() - awaySince) / 1000);
  return { count, seconds: Math.round(seconds) };
}

async function awayByAttempt(attemptIds: string[]) {
  const map = new Map<string, EventRow[]>();
  if (attemptIds.length === 0) return map;
  const { data } = await db()
    .from("attempt_events")
    .select("attempt_id, type, at")
    .in("attempt_id", attemptIds)
    .in("type", ["blur", "focus"])
    .order("at");
  for (const e of (data ?? []) as EventRow[]) {
    if (!map.has(e.attempt_id)) map.set(e.attempt_id, []);
    map.get(e.attempt_id)!.push(e);
  }
  return map;
}

export async function listParticipants(filters: ParticipantFilters = {}): Promise<ParticipantRow[]> {
  let query = db().from("participant_status").select("*").order("full_name");
  if (filters.test && ["functional", "technical", "angular"].includes(filters.test)) {
    query = query.eq("test_code", filters.test);
  }
  if (filters.status && ["not_started", "in_progress", "completed"].includes(filters.status)) {
    query = query.eq("status", filters.status);
  }
  if (filters.q) {
    const q = filters.q.replace(/[%,()]/g, " ").trim();
    if (q) query = query.or(`email.ilike.%${q}%,full_name.ilike.%${q}%`);
  }
  const { data, error } = await query;
  if (error) throw error;

  const rows = data ?? [];
  const events = await awayByAttempt(rows.filter((r) => r.attempt_id).map((r) => r.attempt_id as string));

  return rows.map((r) => {
    const end = r.completed_at ?? (r.status === "in_progress" ? new Date().toISOString() : null);
    const away = r.attempt_id ? computeAway(events.get(r.attempt_id) ?? [], end) : { count: 0, seconds: 0 };
    return {
      participantId: r.participant_id,
      email: r.email,
      fullName: r.full_name,
      role: r.role,
      testCode: r.test_code,
      active: r.active,
      attemptId: r.attempt_id,
      status: r.status,
      versionNumber: r.version_number,
      startedAt: r.started_at,
      expiresAt: r.expires_at,
      completedAt: r.completed_at,
      finalizedBy: r.finalized_by,
      correct: r.correct_count,
      wrong: r.wrong_count,
      blank: r.blank_count,
      penalty: r.penalty === null ? null : Number(r.penalty),
      totalScore: r.total_score === null ? null : Number(r.total_score),
      flagged: r.flagged ?? false,
      awayCount: away.count,
      awaySeconds: away.seconds,
    };
  });
}

/* ----------------------------- Dettaglio ----------------------------- */

export interface QuestionDetail {
  questionId: string;
  position: number;
  section: string | null;
  text: string;
  options: { id: string; label: string; text: string }[];
  correctOptionId: string | null;
  correctLabel: string | null;
  explanation: string | null;
  reference: string | null;
  selectedOptionId: string | null;
  selectedLabel: string | null;
  outcome: "correct" | "wrong" | "blank";
  note: string | null;
}

export interface VersionKey {
  versionId: string;
  versionNumber: number;
  title: string;
  questions: Omit<QuestionDetail, "selectedOptionId" | "selectedLabel" | "outcome" | "note">[];
}

/** Domande + opzioni + chiave di una versione (solo per uso admin). */
export async function getVersionKey(versionId: string): Promise<VersionKey> {
  const [{ data: version }, { data: questions }] = await Promise.all([
    db().from("test_versions").select("id, version_number, title").eq("id", versionId).single(),
    db()
      .from("questions")
      .select("id, position, section, text, options(id, label, text, position), answer_keys(correct_option_id, explanation, reference)")
      .eq("test_version_id", versionId)
      .order("position"),
  ]);

  return {
    versionId,
    versionNumber: version?.version_number ?? 0,
    title: version?.title ?? "",
    questions: (questions ?? []).map((q) => {
      const options = [...(q.options as { id: string; label: string; text: string; position: number }[])]
        .sort((a, b) => a.position - b.position)
        .map(({ id, label, text }) => ({ id, label, text }));
      const keyRaw = q.answer_keys as unknown;
      const key = (Array.isArray(keyRaw) ? keyRaw[0] : keyRaw) as
        | { correct_option_id: string; explanation: string | null; reference: string | null }
        | undefined;
      return {
        questionId: q.id,
        position: q.position,
        section: q.section,
        text: q.text,
        options,
        correctOptionId: key?.correct_option_id ?? null,
        correctLabel: options.find((o) => o.id === key?.correct_option_id)?.label ?? null,
        explanation: key?.explanation ?? null,
        reference: key?.reference ?? null,
      };
    }),
  };
}

export async function getAnswers(attemptId: string) {
  const { data } = await db()
    .from("attempt_answers")
    .select("question_id, selected_option_id, note")
    .eq("attempt_id", attemptId);
  return new Map((data ?? []).map((a) => [a.question_id as string, a]));
}

export function mergeAnswers(
  key: VersionKey,
  answers: Map<string, { selected_option_id: string | null; note: string | null }>,
): QuestionDetail[] {
  return key.questions.map((q) => {
    const a = answers.get(q.questionId);
    const selected = a?.selected_option_id ?? null;
    return {
      ...q,
      selectedOptionId: selected,
      selectedLabel: q.options.find((o) => o.id === selected)?.label ?? null,
      outcome: !selected ? "blank" : selected === q.correctOptionId ? "correct" : "wrong",
      note: a?.note ?? null,
    };
  });
}

/**
 * testCode opzionale: un partecipante può avere più righe (il test del proprio
 * ruolo + eventualmente "angular"). Senza indicazione si sceglie il test del
 * ruolo (comportamento di sempre), utile per link vecchi senza ?test=.
 */
export async function getParticipantDetail(participantId: string, testCode?: string) {
  const rows = await listParticipants();
  const own = rows.filter((r) => r.participantId === participantId);
  if (own.length === 0) return null;
  const row =
    (testCode ? own.find((r) => r.testCode === testCode) : undefined) ??
    own.find((r) => r.testCode === r.role) ??
    own[0];
  if (!row.attemptId) return { row, questions: [] as QuestionDetail[], events: [] as EventRow[] };

  const { data: attempt } = await db().from("attempts").select("test_version_id").eq("id", row.attemptId).single();
  const [key, answers, { data: events }] = await Promise.all([
    getVersionKey(attempt!.test_version_id),
    getAnswers(row.attemptId),
    db()
      .from("attempt_events")
      .select("attempt_id, type, at")
      .eq("attempt_id", row.attemptId)
      .in("type", ["blur", "focus", "rate_limited"])
      .order("at"),
  ]);
  return { row, questions: mergeAnswers(key, answers), events: (events ?? []) as EventRow[] };
}

/* ------------------------- Statistiche per domanda ------------------------- */

export interface TestVersionSummary {
  id: string;
  versionNumber: number;
  status: "draft" | "published" | "archived";
}

export interface TestSummary {
  code: TestCode;
  title: string;
  versions: TestVersionSummary[];
}

/** Elenco dei test con tutte le loro versioni (per i selettori della pagina statistiche). */
export async function listTestsWithVersions(): Promise<TestSummary[]> {
  const { data } = await db()
    .from("tests")
    .select("code, title, test_versions(id, version_number, status)")
    .order("code");
  return (data ?? []).map((t) => ({
    code: t.code as TestCode,
    title: t.title as string,
    versions: ((t.test_versions as { id: string; version_number: number; status: string }[]) ?? [])
      .sort((a, b) => b.version_number - a.version_number)
      .map((v) => ({ id: v.id, versionNumber: v.version_number, status: v.status as TestVersionSummary["status"] })),
  }));
}

export interface QuestionStatOption {
  id: string;
  label: string;
  text: string;
  isCorrect: boolean;
  count: number;
}

export interface QuestionStat {
  questionId: string;
  position: number;
  section: string | null;
  text: string;
  correct: number;
  wrong: number;
  blank: number;
  options: QuestionStatOption[];
}

/**
 * Per ogni domanda di una versione: quante risposte corrette/errate/non date,
 * calcolate sui soli tentativi completati, e quante volte è stata scelta
 * ciascuna opzione (utile per individuare domande ambigue).
 */
export async function getQuestionStats(versionId: string): Promise<QuestionStat[]> {
  const key = await getVersionKey(versionId);

  const { data: completedAttempts } = await db()
    .from("attempts")
    .select("id")
    .eq("test_version_id", versionId)
    .eq("status", "completed");
  const attemptIds = (completedAttempts ?? []).map((a) => a.id as string);

  const countsByQuestion = new Map<string, Map<string, number>>();
  if (attemptIds.length > 0) {
    const { data: answers } = await db()
      .from("attempt_answers")
      .select("question_id, selected_option_id")
      .in("attempt_id", attemptIds)
      .not("selected_option_id", "is", null);
    for (const a of answers ?? []) {
      const qid = a.question_id as string;
      const oid = a.selected_option_id as string;
      const m = countsByQuestion.get(qid) ?? new Map<string, number>();
      m.set(oid, (m.get(oid) ?? 0) + 1);
      countsByQuestion.set(qid, m);
    }
  }

  const totalCompleted = attemptIds.length;
  return key.questions.map((q) => {
    const optionCounts = countsByQuestion.get(q.questionId) ?? new Map<string, number>();
    const options = q.options.map((o) => ({
      id: o.id,
      label: o.label,
      text: o.text,
      isCorrect: o.id === q.correctOptionId,
      count: optionCounts.get(o.id) ?? 0,
    }));
    const correct = options.find((o) => o.isCorrect)?.count ?? 0;
    const answered = options.reduce((sum, o) => sum + o.count, 0);
    return {
      questionId: q.questionId,
      position: q.position,
      section: q.section,
      text: q.text,
      correct,
      wrong: answered - correct,
      blank: Math.max(0, totalCompleted - answered),
      options,
    };
  });
}
