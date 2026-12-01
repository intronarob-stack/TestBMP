/**
 * Importa un test da Markdown (domande + chiave) in una NUOVA versione.
 *
 * Uso:
 *   npm run import:test -- <functional|technical> <file_test.md> <file_chiave.md> [--publish]
 *
 * Esempio:
 *   npm run import:test -- functional ../functional_onboarding_test.md ../functional_onboarding_answer_key.md --publish
 *
 * Con --dry-run valida soltanto i file, senza scrivere a DB.
 * Senza --publish la versione resta in bozza (draft) e si può pubblicare dopo con:
 *   npm run publish:test -- <id_versione>
 */
import { readFileSync } from "node:fs";
import { serviceClient } from "./lib";

interface ParsedQuestion {
  number: string;
  section: string | null;
  text: string;
  options: { label: string; text: string }[];
}

interface ParsedKey {
  number: string;
  answer: string;
  explanation: string;
  reference: string;
}

/**
 * Domande numeriche ("### 12. Testo") o alfanumeriche ("### A1. Testo").
 * I blocchi di codice ```lang ... ``` tra una domanda e la successiva vengono
 * accodati al testo della domanda corrente come blocco markdown.
 */
function parseTest(md: string) {
  const lines = md.split(/\r?\n/);
  const title = (lines.find((l) => l.startsWith("# ")) ?? "# Test").slice(2).trim();
  const questions: ParsedQuestion[] = [];
  let section: string | null = null;
  let inInstructions = false;
  const instructions: string[] = [];
  let current: ParsedQuestion | null = null;
  let inCode = false;
  let codeLang = "";
  let codeLines: string[] = [];

  for (const line of lines) {
    const fence = line.match(/^```(\w*)\s*$/);
    if (fence) {
      if (!inCode) {
        inCode = true;
        codeLang = fence[1] ?? "";
        codeLines = [];
      } else {
        inCode = false;
        if (current) current.text += `\n\n\`\`\`${codeLang}\n${codeLines.join("\n")}\n\`\`\``;
      }
      continue;
    }
    if (inCode) {
      codeLines.push(line);
      continue;
    }
    const h2 = line.match(/^## (.+)$/);
    if (h2) {
      inInstructions = /^instructions$/i.test(h2[1].trim());
      if (!inInstructions) section = h2[1].trim();
      current = null;
      continue;
    }
    const q = line.match(/^### (\S+)\.\s+(.+)$/);
    if (q) {
      // Una domanda chiude sempre le istruzioni, anche senza un'intestazione
      // di sezione intermedia (file con un elenco piatto di domande).
      inInstructions = false;
      current = { number: q[1], section, text: q[2].trim(), options: [] };
      questions.push(current);
      continue;
    }
    if (inInstructions) {
      if (line.trim()) instructions.push(line.trim());
      continue;
    }
    const o = line.match(/^- \[[ xX]\] ([A-F])\.\s+(.+)$/);
    if (o && current) {
      current.options.push({ label: o[1], text: o[2].trim() });
    }
  }
  return { title, instructions: instructions.join("\n").replace(/\*\*/g, ""), questions };
}

function parseKey(md: string): ParsedKey[] {
  const keys: ParsedKey[] = [];
  for (const line of md.split(/\r?\n/)) {
    const m = line.match(/^\|\s*(\S+)\s*\|\s*([A-F])\s*\|(.*)\|\s*([^|]*)\|\s*$/);
    if (m) {
      keys.push({ number: m[1], answer: m[2], explanation: m[3].trim(), reference: m[4].trim() });
    }
  }
  return keys;
}

function validate(questions: ParsedQuestion[], keys: ParsedKey[]) {
  const errors: string[] = [];
  const numbers = new Set<string>();
  for (const q of questions) {
    if (numbers.has(q.number)) errors.push(`Domanda ${q.number} duplicata`);
    numbers.add(q.number);
    if (q.options.length < 2) errors.push(`Domanda ${q.number}: solo ${q.options.length} opzioni`);
    const labels = q.options.map((o) => o.label);
    if (new Set(labels).size !== labels.length) errors.push(`Domanda ${q.number}: opzioni duplicate`);
    const key = keys.find((k) => k.number === q.number);
    if (!key) errors.push(`Domanda ${q.number}: manca la risposta nella chiave`);
    else if (!labels.includes(key.answer)) errors.push(`Domanda ${q.number}: la chiave indica ${key.answer} che non esiste`);
  }
  for (const k of keys) if (!numbers.has(k.number)) errors.push(`Chiave ${k.number}: domanda inesistente`);
  return errors;
}

const DURATION_MINUTES: Record<string, number> = { functional: 60, technical: 60, angular: 20 };

async function main() {
  const [code, testFile, keyFile, ...flags] = process.argv.slice(2);
  if (!["functional", "technical", "angular"].includes(code) || !testFile || !keyFile) {
    console.error("Uso: npm run import:test -- <functional|technical|angular> <file_test.md> <file_chiave.md> [--publish]");
    process.exit(1);
  }
  const publish = flags.includes("--publish");

  const { title, instructions, questions } = parseTest(readFileSync(testFile, "utf8"));
  const keys = parseKey(readFileSync(keyFile, "utf8"));
  const errors = validate(questions, keys);
  if (errors.length) {
    console.error("Validazione fallita:\n - " + errors.join("\n - "));
    process.exit(1);
  }
  console.log(`✓ "${title}": ${questions.length} domande, ${keys.length} risposte nella chiave`);
  if (flags.includes("--dry-run")) {
    console.log("  (dry-run: nessuna scrittura a DB)");
    return;
  }

  const db = serviceClient();
  const { data: test, error: testErr } = await db.from("tests").select("id").eq("code", code).single();
  if (testErr || !test) throw new Error(`Test "${code}" non trovato: hai eseguito la migrazione?`);

  const { data: last } = await db
    .from("test_versions")
    .select("version_number")
    .eq("test_id", test.id)
    .order("version_number", { ascending: false })
    .limit(1)
    .maybeSingle();
  const versionNumber = (last?.version_number ?? 0) + 1;

  const { data: version, error: verErr } = await db
    .from("test_versions")
    .insert({
      test_id: test.id,
      version_number: versionNumber,
      title,
      instructions,
      duration_minutes: DURATION_MINUTES[code] ?? 60,
      points_correct: 1,
      penalty_wrong: 0.2,
    })
    .select("id")
    .single();
  if (verErr || !version) throw verErr;

  try {
    for (const [i, q] of questions.entries()) {
      const { data: qRow, error: qErr } = await db
        .from("questions")
        .insert({ test_version_id: version.id, position: i + 1, section: q.section, text: q.text })
        .select("id")
        .single();
      if (qErr || !qRow) throw qErr;

      const { data: oRows, error: oErr } = await db
        .from("options")
        .insert(q.options.map((o, i) => ({ question_id: qRow.id, label: o.label, text: o.text, position: i + 1 })))
        .select("id, label");
      if (oErr || !oRows) throw oErr;

      const key = keys.find((k) => k.number === q.number)!;
      const correct = oRows.find((o) => o.label === key.answer)!;
      const { error: kErr } = await db.from("answer_keys").insert({
        question_id: qRow.id,
        correct_option_id: correct.id,
        explanation: key.explanation || null,
        reference: key.reference || null,
      });
      if (kErr) throw kErr;
    }
  } catch (e) {
    await db.from("test_versions").delete().eq("id", version.id);
    throw e;
  }

  console.log(`✓ Creata versione ${versionNumber} (id ${version.id}) in bozza`);

  if (publish) {
    const { error } = await db.rpc("publish_test_version", { p_version_id: version.id });
    if (error) throw error;
    console.log(`✓ Versione ${versionNumber} pubblicata: i nuovi tentativi useranno questa versione`);
  } else {
    console.log(`  Per pubblicarla: npm run publish:test -- ${version.id}`);
  }
}

main().catch((e) => {
  console.error("Errore:", e?.message ?? e);
  process.exit(1);
});
