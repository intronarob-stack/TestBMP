import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { Header } from "@/components/Header";
import { RichText } from "@/components/RichText";
import { computeAway, getParticipantDetail } from "@/lib/server/admin-data";
import { getAdmin } from "@/lib/server/session";
import { formatDateTime, formatDuration, formatScore } from "@/lib/format";
import { STATUS_LABEL, TEST_LABEL } from "@/lib/types";
import { ParticipantActions } from "./ParticipantActions";

const OUTCOME = {
  correct: ["Correct", "bg-brand-soft text-brand-dark"],
  wrong: ["Wrong", "bg-red-50 text-red-700"],
  blank: ["Unanswered", "bg-neutral-100 text-neutral-600"],
} as const;

export default async function ParticipantDetailPage({ params, searchParams }: PageProps<"/admin/participants/[id]">) {
  const admin = await getAdmin();
  if (!admin) redirect("/");

  const { id } = await params;
  const sp = await searchParams;
  const testCode = typeof sp.test === "string" ? sp.test : undefined;
  const detail = await getParticipantDetail(id, testCode);
  if (!detail) notFound();
  const { row, questions, events } = detail;
  const away = computeAway(events, row.completedAt ?? new Date().toISOString());

  return (
    <>
      <Header user={admin.email} href="/admin" />
      <main className="mx-auto max-w-5xl px-6 py-8">
        <Link href="/admin" className="text-sm text-brand-dark hover:underline">← All participants</Link>
        <h1 className="mt-3 text-3xl font-bold">{row.fullName}</h1>
        <p className="text-neutral-600">
          {row.email} · {TEST_LABEL[row.testCode]}
          {row.versionNumber && ` · version ${row.versionNumber}`} · {STATUS_LABEL[row.status]}
          {!row.active && " · disabled"}
        </p>

        <div className="mt-6 grid grid-cols-2 gap-4 md:grid-cols-5">
          <Box label="Score" value={formatScore(row.totalScore)} strong />
          <Box label="Correct" value={row.correct ?? "—"} />
          <Box label="Wrong" value={row.wrong ?? "—"} />
          <Box label="Unanswered" value={row.blank ?? "—"} />
          <Box label="Penalty" value={row.penalty === null ? "—" : `−${formatScore(row.penalty)}`} />
        </div>

        <div className="card mt-6 grid gap-2 p-5 text-sm md:grid-cols-2">
          <p>Started: <b>{formatDateTime(row.startedAt)}</b></p>
          <p>
            Completed: <b>{formatDateTime(row.completedAt)}</b>
            {row.finalizedBy && ` (${row.finalizedBy === "timeout" ? "due to timeout" : "manual submission"})`}
          </p>
          <p>Page exits: <b>{away.count}</b> · time away from page <b>{formatDuration(away.seconds)}</b></p>
          <p>
            Anomalies:{" "}
            <b className={row.flagged ? "text-red-600" : ""}>
              {row.flagged ? `yes (${events.filter((e) => e.type === "rate_limited").length} anti-scraping blocks)` : "none"}
            </b>
          </p>
        </div>

        <ParticipantActions
          participantId={row.participantId}
          testCode={row.testCode}
          active={row.active}
          hasAttempt={Boolean(row.attemptId)}
        />

        <h2 className="mt-10 text-2xl font-bold">Answer detail</h2>
        {questions.length === 0 && <p className="mt-3 text-neutral-500">The participant hasn&apos;t started the test yet.</p>}
        <div className="mt-4 space-y-4">
          {questions.map((q) => {
            const [label, cls] = OUTCOME[q.outcome];
            return (
              <div key={q.questionId} className="rounded-md border border-neutral-200 bg-white p-5">
                <div className="flex items-start justify-between gap-4">
                  <div className="font-semibold">
                    {q.position}. <RichText text={q.text} />
                  </div>
                  <span className={`shrink-0 rounded-full px-2.5 py-1 text-xs font-semibold ${cls}`}>{label}</span>
                </div>
                <ul className="mt-3 space-y-1 text-sm">
                  {q.options.map((o) => {
                    const isCorrect = o.id === q.correctOptionId;
                    const isGiven = o.id === q.selectedOptionId;
                    return (
                      <li
                        key={o.id}
                        className={`rounded px-2 py-1 ${isCorrect ? "bg-brand-soft" : isGiven ? "bg-red-50" : ""}`}
                      >
                        <b>{o.label}.</b> <RichText text={o.text} />
                        {isCorrect && <span className="ml-2 text-xs font-semibold text-brand-dark">✓ correct</span>}
                        {isGiven && <span className="ml-2 text-xs font-semibold text-neutral-700">← answer given</span>}
                      </li>
                    );
                  })}
                </ul>
                {q.explanation && (
                  <p className="mt-2 text-xs text-neutral-500">
                    <RichText text={q.explanation} /> {q.reference && `(${q.reference})`}
                  </p>
                )}
                {q.note && <p className="mt-2 rounded bg-neutral-50 p-2 text-sm italic">Note: {q.note}</p>}
              </div>
            );
          })}
        </div>
      </main>
    </>
  );
}

function Box({ label, value, strong }: { label: string; value: React.ReactNode; strong?: boolean }) {
  return (
    <div className="card p-4">
      <p className="label-caps text-neutral-500">{label}</p>
      <p className={`mt-1 ${strong ? "text-3xl" : "text-2xl"} font-bold tabular-nums`}>{value}</p>
    </div>
  );
}
