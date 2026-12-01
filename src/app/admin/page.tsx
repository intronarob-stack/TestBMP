import Link from "next/link";
import { redirect } from "next/navigation";
import { Header } from "@/components/Header";
import { listParticipants } from "@/lib/server/admin-data";
import { getAdmin } from "@/lib/server/session";
import { formatDateTime, formatDuration, formatScore } from "@/lib/format";
import { STATUS_LABEL, TEST_LABEL } from "@/lib/types";
import { AddParticipantForm } from "./AddParticipantForm";

const STATUS_STYLE = {
  not_started: "bg-neutral-100 text-neutral-700",
  in_progress: "bg-amber-100 text-amber-800",
  completed: "bg-brand-soft text-brand-dark",
} as const;

export default async function AdminPage({ searchParams }: PageProps<"/admin">) {
  const admin = await getAdmin();
  if (!admin) redirect("/");

  const sp = await searchParams;
  const pick = (k: string) => (typeof sp[k] === "string" ? (sp[k] as string) : "");
  const filters = { q: pick("q"), test: pick("test"), status: pick("status") };

  const [rows, all] = await Promise.all([listParticipants(filters), listParticipants()]);
  const totals = {
    total: new Set(all.map((r) => r.participantId)).size,
    notStarted: all.filter((r) => r.status === "not_started").length,
    inProgress: all.filter((r) => r.status === "in_progress").length,
    completed: all.filter((r) => r.status === "completed").length,
  };

  return (
    <>
      <Header user={admin.email} href="/admin" />
      <main className="mx-auto max-w-[1400px] px-6 py-8">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="text-4xl font-bold">Risultati</h1>
            <p className="mt-1 text-neutral-600">Monitoraggio dei test di onboarding</p>
          </div>
          <div className="flex gap-3">
            <Link href="/admin/questions" className="btn-outline">
              📊 Statistiche domande
            </Link>
            <a href="/api/admin/export" className="btn-primary">
              ⬇ Scarica xlsx
            </a>
          </div>
        </div>

        <div className="mt-6 grid grid-cols-2 gap-4 md:grid-cols-4">
          <Stat label="Partecipanti" value={totals.total} />
          <Stat label="Da iniziare" value={totals.notStarted} />
          <Stat label="In corso" value={totals.inProgress} />
          <Stat label="Completati" value={totals.completed} />
        </div>

        <form className="card mt-6 flex flex-wrap items-end gap-4 p-5" method="get">
          <div className="min-w-60 flex-1">
            <label className="label-caps text-neutral-600" htmlFor="q">Partecipante</label>
            <input id="q" name="q" defaultValue={filters.q} className="input mt-1" placeholder="Nome o email" />
          </div>
          <div>
            <label className="label-caps text-neutral-600" htmlFor="test">Test</label>
            <select id="test" name="test" defaultValue={filters.test} className="input mt-1">
              <option value="">Tutti</option>
              <option value="functional">Funzionale</option>
              <option value="technical">Tecnico</option>
              <option value="angular">Angular</option>
            </select>
          </div>
          <div>
            <label className="label-caps text-neutral-600" htmlFor="status">Stato</label>
            <select id="status" name="status" defaultValue={filters.status} className="input mt-1">
              <option value="">Tutti</option>
              <option value="not_started">Non iniziato</option>
              <option value="in_progress">In corso</option>
              <option value="completed">Completato</option>
            </select>
          </div>
          <button className="btn-dark" type="submit">Filtra</button>
          <Link href="/admin" className="btn-outline">Azzera</Link>
        </form>

        <div className="card mt-6 overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-neutral-50 text-left text-xs text-neutral-600 uppercase">
              <tr>
                <th className="px-4 py-3">Partecipante</th>
                <th className="px-4 py-3">Test</th>
                <th className="px-4 py-3">Stato</th>
                <th className="px-4 py-3 text-center">Corrette</th>
                <th className="px-4 py-3 text-center">Errate</th>
                <th className="px-4 py-3 text-center">Non date</th>
                <th className="px-4 py-3 text-center">Penalità</th>
                <th className="px-4 py-3 text-center">Punteggio</th>
                <th className="px-4 py-3 text-center">Completato il</th>
                <th className="px-4 py-3 text-center">Uscite pagina</th>
                <th className="px-4 py-3" />
              </tr>
            </thead>
            <tbody>
              {rows.length === 0 && (
                <tr>
                  <td colSpan={11} className="px-4 py-8 text-center text-neutral-500">Nessun partecipante trovato.</td>
                </tr>
              )}
              {rows.map((r) => (
                <tr key={`${r.participantId}-${r.testCode}`} className={`border-t border-neutral-100 ${r.active ? "" : "opacity-50"}`}>
                  <td className="px-4 py-3">
                    <div className="font-medium">{r.fullName}</div>
                    <div className="text-xs text-neutral-500">{r.email}{!r.active && " · disattivato"}</div>
                  </td>
                  <td className="px-4 py-3">
                    {TEST_LABEL[r.testCode]}
                    {r.versionNumber && <span className="text-xs text-neutral-500"> · v{r.versionNumber}</span>}
                  </td>
                  <td className="px-4 py-3">
                    <span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${STATUS_STYLE[r.status]}`}>
                      {STATUS_LABEL[r.status]}
                    </span>
                    {r.status === "in_progress" && r.expiresAt && (
                      <div className="mt-1 text-xs text-neutral-500">scade {formatDateTime(r.expiresAt)}</div>
                    )}
                    {r.finalizedBy === "timeout" && <div className="mt-1 text-xs text-neutral-500">per scadenza</div>}
                    {r.flagged && <div className="mt-1 text-xs font-semibold text-red-600">⚠ anomalia</div>}
                  </td>
                  <td className="px-4 py-3 text-center tabular-nums">{r.correct ?? "—"}</td>
                  <td className="px-4 py-3 text-center tabular-nums">{r.wrong ?? "—"}</td>
                  <td className="px-4 py-3 text-center tabular-nums">{r.blank ?? "—"}</td>
                  <td className="px-4 py-3 text-center tabular-nums">{r.penalty === null ? "—" : `−${formatScore(r.penalty)}`}</td>
                  <td className="px-4 py-3 text-center text-base font-bold tabular-nums">{formatScore(r.totalScore)}</td>
                  <td className="px-4 py-3 text-center">{formatDateTime(r.completedAt)}</td>
                  <td className="px-4 py-3 text-center">
                    {r.attemptId ? `${r.awayCount} (${formatDuration(r.awaySeconds)})` : "—"}
                  </td>
                  <td className="px-4 py-3 text-right">
                    <Link href={`/admin/participants/${r.participantId}?test=${r.testCode}`} className="font-semibold text-brand-dark hover:underline">
                      Dettaglio →
                    </Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="card mt-8 p-6">
          <h2 className="text-xl font-bold">Aggiungi partecipante</h2>
          <AddParticipantForm />
        </div>
      </main>
    </>
  );
}

function Stat({ label, value }: { label: string; value: number }) {
  return (
    <div className="card p-5">
      <p className="label-caps text-neutral-500">{label}</p>
      <p className="mt-1 text-3xl font-bold">{value}</p>
    </div>
  );
}
