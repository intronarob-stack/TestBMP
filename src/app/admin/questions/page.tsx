import Link from "next/link";
import { redirect } from "next/navigation";
import { Header } from "@/components/Header";
import { RichText } from "@/components/RichText";
import { getQuestionStats, listTestsWithVersions } from "@/lib/server/admin-data";
import { getAdmin } from "@/lib/server/session";
import { TEST_LABEL } from "@/lib/types";

const STATUS_NOTE = { draft: "bozza", published: "pubblicata", archived: "archiviata" } as const;

export default async function QuestionStatsPage({ searchParams }: PageProps<"/admin/questions">) {
  const admin = await getAdmin();
  if (!admin) redirect("/");

  const tests = await listTestsWithVersions();
  const allVersions = tests.flatMap((t) => t.versions.map((v) => ({ ...v, testCode: t.code })));

  const sp = await searchParams;
  const requested = typeof sp.version === "string" ? sp.version : undefined;
  const fallback = tests.find((t) => t.versions.some((v) => v.status === "published"))?.versions.find(
    (v) => v.status === "published",
  );
  const versionId = requested ?? fallback?.id;
  const currentVersion = allVersions.find((v) => v.id === versionId);

  const stats = versionId ? await getQuestionStats(versionId) : [];
  const totalCompleted = stats[0] ? stats[0].correct + stats[0].wrong + stats[0].blank : 0;
  const sorted = [...stats].sort((a, b) => {
    const totalA = a.correct + a.wrong + a.blank || 1;
    const totalB = b.correct + b.wrong + b.blank || 1;
    return b.wrong / totalB - a.wrong / totalA;
  });

  return (
    <>
      <Header user={admin.email} href="/admin" />
      <main className="mx-auto max-w-4xl px-6 py-8">
        <Link href="/admin" className="text-sm text-brand-dark hover:underline">← Tutti i partecipanti</Link>
        <h1 className="mt-3 text-3xl font-bold">Statistiche per domanda</h1>
        <p className="mt-1 text-neutral-600">
          Calcolate sui soli tentativi <b>completati</b>. Ordinate dalla domanda più sbagliata. Utile per individuare
          domande ambigue o sezioni da approfondire.
        </p>

        <form className="card mt-6 flex flex-wrap items-end gap-4 p-5" method="get">
          <div className="min-w-72">
            <label className="label-caps text-neutral-600" htmlFor="version">Test e versione</label>
            <select id="version" name="version" defaultValue={versionId} className="input mt-1">
              {tests.map((t) => (
                <optgroup key={t.code} label={TEST_LABEL[t.code]}>
                  {t.versions.map((v) => (
                    <option key={v.id} value={v.id}>
                      v{v.versionNumber} ({STATUS_NOTE[v.status]})
                    </option>
                  ))}
                </optgroup>
              ))}
            </select>
          </div>
          <button className="btn-dark" type="submit">Vedi</button>
        </form>

        {!currentVersion && <p className="mt-6 text-neutral-500">Nessuna versione trovata.</p>}

        {currentVersion && totalCompleted === 0 && (
          <p className="mt-6 text-neutral-500">
            Nessun tentativo completato per {TEST_LABEL[currentVersion.testCode]} v{currentVersion.versionNumber} finora.
          </p>
        )}

        {currentVersion && totalCompleted > 0 && (
          <>
            <p className="mt-6 text-sm text-neutral-500">
              Calcolate su <b>{totalCompleted}</b> tentativi completati di {TEST_LABEL[currentVersion.testCode]} v
              {currentVersion.versionNumber}.
            </p>
            <div className="mt-4 space-y-3">
              {sorted.map((q) => {
                const total = q.correct + q.wrong + q.blank;
                const wrongPct = total ? Math.round((q.wrong / total) * 100) : 0;
                return (
                  <details key={q.questionId} className="card p-5">
                    <summary className="flex cursor-pointer items-start justify-between gap-4">
                      <div>
                        <p className="text-xs text-neutral-500">
                          Domanda {q.position}
                          {q.section && ` · ${q.section}`}
                        </p>
                        <div className="mt-1 font-semibold">
                          <RichText text={q.text} />
                        </div>
                      </div>
                      <div className="shrink-0 text-right">
                        <p className={`text-2xl font-bold ${wrongPct >= 50 ? "text-red-700" : "text-ink"}`}>{wrongPct}%</p>
                        <p className="text-xs text-neutral-500">errate su {total}</p>
                      </div>
                    </summary>

                    <div className="mt-4 grid grid-cols-3 gap-3 text-center text-sm">
                      <div className="rounded bg-brand-soft p-2">
                        <p className="text-lg font-bold">{q.correct}</p>
                        <p className="text-xs text-neutral-600">Corrette</p>
                      </div>
                      <div className="rounded bg-red-50 p-2">
                        <p className="text-lg font-bold">{q.wrong}</p>
                        <p className="text-xs text-neutral-600">Errate</p>
                      </div>
                      <div className="rounded bg-neutral-100 p-2">
                        <p className="text-lg font-bold">{q.blank}</p>
                        <p className="text-xs text-neutral-600">Non date</p>
                      </div>
                    </div>

                    <ul className="mt-4 space-y-1 text-sm">
                      {q.options.map((o) => (
                        <li
                          key={o.id}
                          className={`flex items-center justify-between gap-4 rounded px-2 py-1 ${o.isCorrect ? "bg-brand-soft" : ""}`}
                        >
                          <span>
                            <b>{o.label}.</b> <RichText text={o.text} />
                            {o.isCorrect && <span className="ml-2 text-xs font-semibold text-brand-dark">✓ corretta</span>}
                          </span>
                          <span className="shrink-0 font-mono text-xs text-neutral-600">{o.count}</span>
                        </li>
                      ))}
                    </ul>
                  </details>
                );
              })}
            </div>
          </>
        )}
      </main>
    </>
  );
}
