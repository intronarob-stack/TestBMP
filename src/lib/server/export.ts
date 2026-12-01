import "server-only";
import ExcelJS from "exceljs";
import { db } from "./supabase";
import { getAnswers, getVersionKey, listParticipants, mergeAnswers, type VersionKey } from "./admin-data";
import { ROLE_LABEL, STATUS_LABEL, TEST_LABEL } from "@/lib/types";

const OUTCOME_LABEL = { correct: "Corretta", wrong: "Errata", blank: "Non data" } as const;

function styleSheet(sheet: ExcelJS.Worksheet) {
  const header = sheet.getRow(1);
  header.font = { bold: true, color: { argb: "FFFFFFFF" } };
  header.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF000000" } };
  header.alignment = { vertical: "middle" };
  sheet.views = [{ state: "frozen", ySplit: 1 }];
  if (sheet.columnCount > 0) {
    sheet.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: sheet.columnCount } };
  }
}

const toDate = (v: string | null) => (v ? new Date(v) : null);

export async function buildResultsWorkbook(): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = "Onboarding Test";
  wb.created = new Date();

  const rows = await listParticipants();
  const { data: tests } = await db().from("tests").select("code, title");
  const testTitle = new Map((tests ?? []).map((t) => [t.code as string, t.title as string]));

  /* ---- Foglio 1: Risultati ---- */
  const results = wb.addWorksheet("Risultati");
  results.columns = [
    { header: "Email", key: "email", width: 34 },
    { header: "Nome", key: "name", width: 26 },
    { header: "Test assegnato", key: "test", width: 18 },
    { header: "Versione test", key: "version", width: 12 },
    { header: "Tipologia", key: "role", width: 12 },
    { header: "Stato", key: "status", width: 14 },
    { header: "Risposte corrette", key: "correct", width: 12 },
    { header: "Risposte errate", key: "wrong", width: 12 },
    { header: "Risposte non date", key: "blank", width: 12 },
    { header: "Penalità applicata", key: "penalty", width: 12 },
    { header: "Punteggio totale", key: "score", width: 12 },
    { header: "Data inizio", key: "started", width: 18 },
    { header: "Data completamento", key: "completed", width: 18 },
    { header: "Chiusura", key: "by", width: 12 },
    { header: "Uscite dalla pagina", key: "away", width: 12 },
    { header: "Tempo fuori pagina (s)", key: "awaySec", width: 14 },
    { header: "Anomalie", key: "flag", width: 10 },
  ];
  for (const r of rows) {
    results.addRow({
      email: r.email,
      name: r.fullName,
      test: testTitle.get(r.testCode) ?? r.testCode,
      version: r.versionNumber,
      role: ROLE_LABEL[r.role],
      status: STATUS_LABEL[r.status],
      correct: r.correct,
      wrong: r.wrong,
      blank: r.blank,
      penalty: r.penalty,
      score: r.totalScore,
      started: toDate(r.startedAt),
      completed: toDate(r.completedAt),
      by: r.finalizedBy === "timeout" ? "Scadenza" : r.finalizedBy === "participant" ? "Manuale" : null,
      away: r.attemptId ? r.awayCount : null,
      awaySec: r.attemptId ? r.awaySeconds : null,
      flag: r.flagged ? "Sì" : null,
    });
  }
  results.getColumn("penalty").numFmt = "0.00";
  results.getColumn("score").numFmt = "0.00";
  results.getColumn("started").numFmt = "dd/mm/yyyy hh:mm";
  results.getColumn("completed").numFmt = "dd/mm/yyyy hh:mm";
  styleSheet(results);

  /* ---- Foglio 2: Dettaglio risposte ---- */
  const detail = wb.addWorksheet("Dettaglio risposte");
  detail.columns = [
    { header: "Email", key: "email", width: 34 },
    { header: "Nome", key: "name", width: 26 },
    { header: "Tipologia", key: "role", width: 12 },
    { header: "Versione", key: "version", width: 10 },
    { header: "N. domanda", key: "n", width: 10 },
    { header: "Domanda", key: "question", width: 70 },
    { header: "Risposta data", key: "given", width: 12 },
    { header: "Risposta corretta", key: "correct", width: 12 },
    { header: "Esito", key: "outcome", width: 12 },
    { header: "Nota del partecipante", key: "note", width: 40 },
  ];

  const keyCache = new Map<string, VersionKey>();
  const withAttempt = rows.filter((r) => r.attemptId);
  const { data: attempts } = await db()
    .from("attempts")
    .select("id, test_version_id")
    .in("id", withAttempt.map((r) => r.attemptId!).concat("00000000-0000-0000-0000-000000000000"));
  const versionOf = new Map((attempts ?? []).map((a) => [a.id as string, a.test_version_id as string]));

  for (const r of withAttempt) {
    const versionId = versionOf.get(r.attemptId!);
    if (!versionId) continue;
    if (!keyCache.has(versionId)) keyCache.set(versionId, await getVersionKey(versionId));
    const merged = mergeAnswers(keyCache.get(versionId)!, await getAnswers(r.attemptId!));
    for (const q of merged) {
      detail.addRow({
        email: r.email,
        name: r.fullName,
        role: ROLE_LABEL[r.role],
        version: r.versionNumber,
        n: q.position,
        question: q.text,
        given: q.selectedLabel,
        correct: q.correctLabel,
        outcome: OUTCOME_LABEL[q.outcome],
        note: q.note,
      });
    }
  }
  styleSheet(detail);

  /* ---- Fogli chiave: versioni usate + versioni pubblicate ---- */
  const { data: published } = await db().from("test_versions").select("id").eq("status", "published");
  for (const p of published ?? []) {
    if (!keyCache.has(p.id)) keyCache.set(p.id, await getVersionKey(p.id));
  }
  const { data: versionMeta } = await db()
    .from("test_versions")
    .select("id, tests(code)")
    .in("id", [...keyCache.keys()].concat("00000000-0000-0000-0000-000000000000"));
  const codeOf = new Map(
    (versionMeta ?? []).map((v) => {
      const t = v.tests as unknown;
      const code = (Array.isArray(t) ? t[0]?.code : (t as { code?: string })?.code) as string;
      return [v.id as string, code];
    }),
  );

  const sortedKeys = [...keyCache.values()].sort(
    (a, b) => (codeOf.get(a.versionId) ?? "").localeCompare(codeOf.get(b.versionId) ?? "") || a.versionNumber - b.versionNumber,
  );
  for (const key of sortedKeys) {
    const code = codeOf.get(key.versionId) as keyof typeof TEST_LABEL | undefined;
    const name = `Chiave - ${code ? TEST_LABEL[code] : "Test"} v${key.versionNumber}`.slice(0, 31);
    const sheet = wb.addWorksheet(name);
    sheet.columns = [
      { header: "N.", key: "n", width: 6 },
      { header: "Sezione", key: "section", width: 28 },
      { header: "Domanda", key: "question", width: 70 },
      { header: "Risposta corretta", key: "label", width: 10 },
      { header: "Testo risposta corretta", key: "text", width: 60 },
      { header: "Spiegazione", key: "explanation", width: 60 },
      { header: "Riferimento", key: "reference", width: 14 },
    ];
    for (const q of key.questions) {
      sheet.addRow({
        n: q.position,
        section: q.section,
        question: q.text,
        label: q.correctLabel,
        text: q.options.find((o) => o.id === q.correctOptionId)?.text ?? null,
        explanation: q.explanation,
        reference: q.reference,
      });
    }
    styleSheet(sheet);
  }

  return Buffer.from(await wb.xlsx.writeBuffer());
}
