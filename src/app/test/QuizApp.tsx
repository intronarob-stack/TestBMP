"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { formatDuration, formatScore } from "@/lib/format";
import { RichText } from "@/components/RichText";
import type { AttemptStateResponse, QuestionResponse, TestInfo } from "@/lib/types";

type View = "quiz" | "review";
type SaveState = "idle" | "saving" | "saved" | "error";
type InProgress = Extract<AttemptStateResponse, { status: "in_progress" }>;

const LETTERS = ["A", "B", "C", "D", "E", "F"];
const JSON_HEADERS = { "Content-Type": "application/json" };

export function QuizApp() {
  const router = useRouter();
  const [state, setState] = useState<AttemptStateResponse | null>(null);
  const [fatal, setFatal] = useState<string | null>(null);
  const [starting, setStarting] = useState(false);

  const loadState = useCallback(async () => {
    const res = await fetch("/api/attempt", { cache: "no-store" });
    if (res.status === 401) {
      router.replace("/");
      return null;
    }
    const data = await res.json();
    if (!res.ok) {
      setFatal(data.error ?? "Errore imprevisto");
      return null;
    }
    setState(data);
    return data as AttemptStateResponse;
  }, [router]);

  useEffect(() => {
    // Caricamento iniziale dello stato dal server.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void loadState();
  }, [loadState]);

  async function start() {
    setStarting(true);
    const res = await fetch("/api/attempt/start", { method: "POST" });
    const data = await res.json();
    setStarting(false);
    if (!res.ok) return setFatal(data.error ?? "Impossibile avviare il test");
    setState(data);
  }

  if (fatal) {
    return (
      <CenteredCard>
        <h1 className="text-2xl font-bold">Attenzione</h1>
        <p className="mt-3 text-neutral-700">{fatal}</p>
      </CenteredCard>
    );
  }
  if (!state) return <CenteredCard><p className="text-neutral-500">Caricamento…</p></CenteredCard>;
  if (state.status === "not_started") return <Instructions name={state.name} test={state.test} onStart={start} busy={starting} />;
  if (state.status === "completed") return <Completed title={state.test.title} score={state.totalScore} timeout={state.finalizedBy === "timeout"} />;
  return <Quiz initial={state} reload={loadState} />;
}

/* ============================== Schermate ============================== */

function CenteredCard({ children }: { children: React.ReactNode }) {
  return (
    <main className="mx-auto max-w-2xl px-6 py-16">
      <div className="card p-10">{children}</div>
    </main>
  );
}

function Instructions({ name, test, onStart, busy }: { name: string; test: TestInfo; onStart: () => void; busy: boolean }) {
  const [confirmed, setConfirmed] = useState(false);
  return (
    <main className="mx-auto max-w-3xl px-6 py-12">
      <h1 className="text-4xl font-bold">Benvenuto, {name}</h1>
      <p className="mt-2 text-neutral-600">{test.title}</p>
      <div className="card mt-8 p-8">
        <p className="label-caps text-brand-dark">Istruzioni</p>
        <ul className="mt-4 space-y-3 text-neutral-800">
          <li>• Il test contiene <b>{test.totalQuestions} domande</b> a risposta singola.</li>
          <li>• Hai <b>{test.durationMinutes} minuti</b> di tempo dal momento in cui premi «Avvia il test».</li>
          <li>
            • Punteggio: risposta corretta <b>+{formatScore(test.pointsCorrect)}</b>, risposta errata{" "}
            <b>−{formatScore(test.penaltyWrong)}</b>, risposta non data <b>0</b>. Il totale può essere negativo.
          </li>
          <li>• Ogni risposta viene salvata automaticamente. Puoi cambiarla o toglierla finché non invii il test.</li>
          <li>
            • <b>Il timer non si ferma</b>: se chiudi la pagina o perdi la connessione puoi rientrare con la stessa email e
            riprendere, ma il tempo continua a scorrere.
          </li>
          <li>• Allo scadere del tempo il test viene inviato automaticamente con le risposte già date.</li>
          <li>• Il test può essere svolto <b>una sola volta</b>. Dopo l&apos;invio vedrai solo il tuo punteggio.</li>
          <li>• L&apos;uscita dalla pagina del test (cambio scheda o finestra) viene registrata.</li>
        </ul>
        <label className="mt-6 flex items-center gap-3 text-sm">
          <input type="checkbox" className="h-4 w-4 accent-[#86bc25]" checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} />
          Ho letto le istruzioni e sono pronto a iniziare.
        </label>
        <button type="button" className="btn-primary mt-6 w-full py-3 text-base" disabled={!confirmed || busy} onClick={onStart}>
          {busy ? "Avvio…" : "Avvia il test"}
        </button>
      </div>
    </main>
  );
}

function Completed({ title, score, timeout }: { title: string; score: number; timeout: boolean }) {
  return (
    <CenteredCard>
      <p className="label-caps text-brand-dark">{title}</p>
      <h1 className="mt-2 text-3xl font-bold">Test completato</h1>
      {timeout && <p className="mt-2 text-sm text-neutral-600">Il tempo a disposizione è terminato: il test è stato inviato automaticamente.</p>}
      <div className="mt-8 rounded-md bg-brand-soft p-8 text-center">
        <p className="text-sm text-neutral-600">Il tuo punteggio</p>
        <p className="mt-1 text-6xl font-bold">{formatScore(score)}</p>
      </div>
      <p className="mt-6 text-sm text-neutral-600">
        Grazie per aver svolto il test. Le risposte corrette saranno condivise dal team al termine della sessione di
        onboarding.
      </p>
    </CenteredCard>
  );
}

/* ================================ Quiz ================================ */

function Quiz({ initial, reload }: { initial: InProgress; reload: () => Promise<AttemptStateResponse | null> }) {
  const total = initial.test.totalQuestions;
  const [view, setView] = useState<View>("quiz");
  const [retry, setRetry] = useState(0);
  const [index, setIndex] = useState(() => Math.max(1, initial.answered.indexOf(false) + 1) || 1);
  const [answered, setAnswered] = useState<boolean[]>(initial.answered);
  const [question, setQuestion] = useState<QuestionResponse | null>(null);
  const [qError, setQError] = useState<string | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [note, setNote] = useState("");
  const [noteDirty, setNoteDirty] = useState(false);
  const [saveState, setSaveState] = useState<SaveState>("idle");
  const [expiresAt, setExpiresAt] = useState(() => new Date(initial.expiresAt).getTime());
  const [offset, setOffset] = useState(() => new Date(initial.serverNow).getTime() - Date.now());
  const [remaining, setRemaining] = useState(() => new Date(initial.expiresAt).getTime() - new Date(initial.serverNow).getTime());
  const [confirmOpen, setConfirmOpen] = useState(false);
  const submittingRef = useRef(false);

  /* ---------- Caricamento di una domanda (una per volta) ---------- */
  const loadQuestion = useCallback(
    async (i: number) => {
      setQError(null);
      setQuestion(null);
      const res = await fetch(`/api/attempt/questions/${i}`, { cache: "no-store" });
      if (res.status === 429) {
        setQError("Troppe richieste ravvicinate: attendi qualche secondo…");
        setTimeout(() => setRetry((r) => r + 1), 4000);
        return;
      }
      if (!res.ok) {
        await reload();
        return;
      }
      const q = (await res.json()) as QuestionResponse;
      setQuestion(q);
      setSelected(q.selectedOptionId);
      setNote(q.note);
      setNoteDirty(false);
      setSaveState(q.selectedOptionId ? "saved" : "idle");
    },
    [reload],
  );

  useEffect(() => {
    // Il caricamento della domanda corrente è un effetto voluto al cambio di indice.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void loadQuestion(index);
  }, [index, retry, loadQuestion]);

  /* ---------- Salvataggio ---------- */
  const save = useCallback(
    async (optionId: string | null, noteText: string): Promise<boolean> => {
      if (!question) return false;
      setSaveState("saving");
      try {
        const res = await fetch("/api/attempt/answers", {
          method: "PUT",
          headers: JSON_HEADERS,
          body: JSON.stringify({ questionId: question.questionId, optionId, note: noteText }),
        });
        if (res.status === 409 || res.status === 401) {
          await reload();
          return false;
        }
        if (!res.ok) throw new Error();
        setAnswered((prev) => prev.map((v, i) => (i === question.index - 1 ? optionId !== null : v)));
        setNoteDirty(false);
        setSaveState(optionId ? "saved" : "idle");
        return true;
      } catch {
        setSaveState("error");
        return false;
      }
    },
    [question, reload],
  );

  function choose(optionId: string) {
    if (optionId === selected) return;
    setSelected(optionId);
    void save(optionId, note);
  }

  async function goTo(i: number, nextView: View = "quiz") {
    if (noteDirty) await save(selected, note);
    setView(nextView);
    if (nextView === "quiz" && i !== index) setIndex(i);
  }

  /* ---------- Invio ---------- */
  const submit = useCallback(async () => {
    if (submittingRef.current) return;
    submittingRef.current = true;
    try {
      if (noteDirty) await save(selected, note);
      await fetch("/api/attempt/submit", { method: "POST" });
    } finally {
      const s = await reload().catch(() => null);
      // Se l'invio non è andato a buon fine (es. rete assente) si potrà ritentare.
      if (!s || s.status !== "completed") {
        submittingRef.current = false;
        setConfirmOpen(false);
      }
    }
  }, [noteDirty, save, selected, note, reload]);

  /* ---------- Timer (riferito all'orologio del server) ---------- */
  useEffect(() => {
    const tick = () => setRemaining(expiresAt - (Date.now() + offset));
    tick();
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, [expiresAt, offset]);

  useEffect(() => {
    if (remaining <= 0) void submit();
  }, [remaining, submit]);

  useEffect(() => {
    const id = setInterval(async () => {
      const s = await reload();
      if (s && s.status === "in_progress") {
        setOffset(new Date(s.serverNow).getTime() - Date.now());
        setExpiresAt(new Date(s.expiresAt).getTime());
      }
    }, 60_000);
    return () => clearInterval(id);
  }, [reload]);

  /* ---------- Uscite dalla pagina ---------- */
  useEffect(() => {
    let away = false;
    const check = () => {
      const nowAway = document.hidden || !document.hasFocus();
      if (nowAway === away) return;
      away = nowAway;
      void fetch("/api/attempt/events", {
        method: "POST",
        headers: JSON_HEADERS,
        body: JSON.stringify({ type: away ? "blur" : "focus" }),
        keepalive: true,
      });
    };
    document.addEventListener("visibilitychange", check);
    window.addEventListener("blur", check);
    window.addEventListener("focus", check);
    return () => {
      document.removeEventListener("visibilitychange", check);
      window.removeEventListener("blur", check);
      window.removeEventListener("focus", check);
    };
  }, []);

  /* ---------- Deterrenti copia/stampa ---------- */
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey)) return;
      const key = e.key.toLowerCase();
      const inTextarea = (e.target as HTMLElement)?.tagName === "TEXTAREA";
      if (["p", "s", "u"].includes(key) || (!inTextarea && ["c", "x", "a"].includes(key))) e.preventDefault();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);

  const answeredCount = answered.filter(Boolean).length;
  const block = (e: React.SyntheticEvent) => e.preventDefault();

  return (
    <>
      <div className="print-message p-10 text-center">La stampa del test non è consentita.</div>
      <div
        className="protected no-print flex min-h-[calc(100vh-3.5rem)]"
        onCopy={block}
        onCut={block}
        onContextMenu={block}
        onDragStart={block}
      >
        {/* Sidebar */}
        <aside className="hidden w-56 shrink-0 flex-col gap-1 bg-white py-4 lg:flex">
          <SideItem active={view === "quiz"} onClick={() => void goTo(index, "quiz")} icon="?">
            Quiz
          </SideItem>
          <SideItem active={view === "review"} onClick={() => void goTo(index, "review")} icon="≡">
            Riepilogo e revisione
          </SideItem>
          <div className="mx-4 mt-6 rounded-md bg-brand-soft p-4 text-xs text-neutral-700">
            <p className="label-caps mb-2 text-brand-dark">Punteggio</p>
            <p>Corretta: +{formatScore(initial.test.pointsCorrect)}</p>
            <p>Errata: −{formatScore(initial.test.penaltyWrong)}</p>
            <p>Non data: 0</p>
            <p className="mt-2">Le risposte sono salvate automaticamente sul server.</p>
          </div>
        </aside>

        {/* Contenuto */}
        <main className="flex-1 px-6 py-8 lg:px-10">
          <h1 className="text-4xl font-bold">{view === "quiz" ? "Quiz" : "Riepilogo e revisione"}</h1>
          <p className="mt-1 text-neutral-600">
            {initial.test.title} · {total} domande a scelta multipla · {initial.test.durationMinutes} minuti
          </p>

          <div className="mt-6 grid gap-6 xl:grid-cols-[1fr_380px]">
            {view === "quiz" ? (
              <section className="card p-8">
                <div className="flex items-center justify-between">
                  <p className="label-caps text-brand-dark">
                    Domanda {index} di {total}
                  </p>
                  <SaveBadge state={saveState} />
                </div>

                {qError && <p className="mt-6 text-sm text-amber-700">{qError}</p>}
                {!question && !qError && <p className="mt-6 text-neutral-400">Caricamento domanda…</p>}

                {question && (
                  <>
                    {question.section && <p className="mt-4 text-xs text-neutral-500">{question.section}</p>}
                    <div className="mt-2 text-2xl leading-snug font-bold">
                      <RichText text={question.text} />
                    </div>
                    <div className="mt-6 space-y-3">
                      {question.options.map((o, i) => {
                        const isSel = o.id === selected;
                        return (
                          <button
                            key={o.id}
                            type="button"
                            onClick={() => choose(o.id)}
                            className={`flex w-full items-center gap-4 rounded-md border px-4 py-4 text-left transition ${
                              isSel ? "border-brand bg-brand-soft" : "border-neutral-200 bg-white hover:border-neutral-400"
                            }`}
                          >
                            <span
                              className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-sm font-bold ${
                                isSel ? "bg-brand-dark text-white" : "bg-neutral-100 text-neutral-600"
                              }`}
                            >
                              {LETTERS[i]}
                            </span>
                            <span className="text-[15px]">
                              <RichText text={o.text} />
                            </span>
                          </button>
                        );
                      })}
                    </div>
                    {selected && (
                      <button type="button" className="mt-3 text-xs text-neutral-500 underline" onClick={() => {
                        setSelected(null);
                        void save(null, note);
                      }}>
                        Rimuovi risposta (conterà come non data)
                      </button>
                    )}

                    <div className="mt-6 flex flex-wrap items-center justify-between gap-3">
                      <button type="button" className="btn-outline" disabled={index === 1} onClick={() => void goTo(index - 1)}>
                        ← Indietro
                      </button>
                      <div className="flex gap-3">
                        {!selected && (
                          <button type="button" className="btn-outline" onClick={() => void goTo(index < total ? index + 1 : index, index < total ? "quiz" : "review")}>
                            Salta
                          </button>
                        )}
                        <button
                          type="button"
                          className="btn-primary"
                          onClick={() => void goTo(index < total ? index + 1 : index, index < total ? "quiz" : "review")}
                        >
                          {index < total ? "Salva e continua →" : "Vai al riepilogo →"}
                        </button>
                      </div>
                    </div>
                  </>
                )}
              </section>
            ) : (
              <section className="card p-8">
                <p className="label-caps text-brand-dark">Stato delle risposte</p>
                <p className="mt-4 text-neutral-700">
                  Hai risposto a <b>{answeredCount}</b> domande su {total}.{" "}
                  {total - answeredCount > 0 && (
                    <>
                      <b>{total - answeredCount}</b> risultano non date e varranno 0 punti.
                    </>
                  )}
                </p>
                <p className="mt-2 text-sm text-neutral-500">Seleziona un numero per tornare alla domanda.</p>
                <div className="mt-6 grid grid-cols-10 gap-2">
                  {answered.map((a, i) => (
                    <button
                      key={i}
                      type="button"
                      onClick={() => void goTo(i + 1)}
                      className={`h-10 rounded-md border text-sm font-medium ${
                        a ? "border-brand bg-brand-soft text-brand-dark" : "border-neutral-200 bg-neutral-50 text-neutral-600"
                      }`}
                    >
                      {i + 1}
                    </button>
                  ))}
                </div>
                <div className="mt-8 flex justify-between gap-3">
                  <button type="button" className="btn-outline" onClick={() => void goTo(index)}>
                    ← Torna al quiz
                  </button>
                  <button type="button" className="btn-primary" onClick={() => setConfirmOpen(true)}>
                    Invia definitivamente
                  </button>
                </div>
              </section>
            )}

            {/* Colonna destra */}
            <div className="space-y-6">
              <TimerCard remainingMs={remaining} />
              <section className="card p-6">
                <h3 className="text-xl font-bold">Avanzamento</h3>
                <div className="mt-4 flex items-center gap-6">
                  <ProgressRing value={total ? answeredCount / total : 0} />
                  <div>
                    <p className="text-5xl font-bold">{total ? Math.round((answeredCount / total) * 100) : 0}%</p>
                    <p className="text-sm text-neutral-600">
                      {answeredCount} di {total} risposte
                    </p>
                  </div>
                </div>
              </section>
              <section className="card p-6">
                <h3 className="text-xl font-bold">Navigatore domande</h3>
                <div className="mt-4 grid grid-cols-10 gap-1.5">
                  {answered.map((a, i) => {
                    const current = view === "quiz" && i + 1 === index;
                    return (
                      <button
                        key={i}
                        type="button"
                        onClick={() => void goTo(i + 1)}
                        className={`h-9 rounded text-xs font-medium ${
                          current
                            ? "bg-ink text-white"
                            : a
                              ? "border border-brand bg-brand-soft text-brand-dark"
                              : "bg-neutral-100 text-neutral-600 hover:bg-neutral-200"
                        }`}
                      >
                        {i + 1}
                      </button>
                    );
                  })}
                </div>
                <div className="mt-4 flex gap-4 text-xs text-neutral-600">
                  <Legend className="bg-ink">Corrente</Legend>
                  <Legend className="border border-brand bg-brand-soft">Risposta</Legend>
                  <Legend className="bg-neutral-100">Da fare</Legend>
                </div>
              </section>
              <section className="card p-6">
                <button type="button" className="btn-dark w-full py-3" onClick={() => void goTo(index, "review")}>
                  ≡ Vai al riepilogo finale
                </button>
              </section>
            </div>
          </div>
        </main>
      </div>

      {confirmOpen && (
        <div className="no-print fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-6">
          <div className="card w-full max-w-md p-8">
            <h2 className="text-xl font-bold">Confermi l&apos;invio definitivo?</h2>
            <p className="mt-3 text-sm text-neutral-700">
              Hai risposto a {answeredCount} domande su {total}. Dopo l&apos;invio non potrai più modificare le risposte.
            </p>
            <div className="mt-6 flex justify-end gap-3">
              <button type="button" className="btn-outline" onClick={() => setConfirmOpen(false)}>
                Annulla
              </button>
              <button type="button" className="btn-primary" onClick={() => void submit()}>
                Sì, invia
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}

/* ============================ Componenti UI ============================ */

function SideItem({ active, onClick, icon, children }: { active: boolean; onClick: () => void; icon: string; children: React.ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`flex items-center gap-3 border-l-4 px-5 py-3 text-left text-sm ${
        active ? "border-brand bg-brand-soft font-semibold" : "border-transparent text-neutral-700 hover:bg-neutral-50"
      }`}
    >
      <span className="flex h-6 w-6 items-center justify-center rounded border border-neutral-500 text-xs">{icon}</span>
      {children}
    </button>
  );
}

function SaveBadge({ state }: { state: SaveState }) {
  if (state === "idle") return null;
  const map = {
    saving: ["Salvataggio…", "bg-neutral-100 text-neutral-600"],
    saved: ["Salvata", "bg-brand-soft text-brand-dark"],
    error: ["Non salvata – riprova", "bg-red-50 text-red-700"],
  } as const;
  const [label, cls] = map[state];
  return <span className={`rounded-full px-3 py-1 text-xs font-semibold ${cls}`}>{label}</span>;
}

function TimerCard({ remainingMs }: { remainingMs: number }) {
  const seconds = Math.max(0, Math.ceil(remainingMs / 1000));
  const color = seconds <= 60 ? "text-red-600" : seconds <= 600 ? "text-amber-600" : "text-ink";
  return (
    <section className="card p-6">
      <h3 className="text-xl font-bold">Tempo residuo</h3>
      <p className={`mt-2 font-mono text-5xl font-bold tabular-nums ${color}`}>{formatDuration(seconds)}</p>
      {seconds <= 600 && seconds > 0 && (
        <p className="mt-2 text-xs text-neutral-600">Allo scadere il test verrà inviato automaticamente.</p>
      )}
    </section>
  );
}

function ProgressRing({ value }: { value: number }) {
  const r = 40;
  const c = 2 * Math.PI * r;
  return (
    <svg width="100" height="100" viewBox="0 0 100 100" aria-hidden>
      <circle cx="50" cy="50" r={r} fill="none" stroke="#e5e5e5" strokeWidth="10" />
      <circle
        cx="50"
        cy="50"
        r={r}
        fill="none"
        stroke="#86bc25"
        strokeWidth="10"
        strokeLinecap="round"
        strokeDasharray={c}
        strokeDashoffset={c * (1 - value)}
        transform="rotate(-90 50 50)"
      />
    </svg>
  );
}

function Legend({ className, children }: { className: string; children: React.ReactNode }) {
  return (
    <span className="flex items-center gap-1.5">
      <span className={`inline-block h-3 w-3 rounded-sm ${className}`} />
      {children}
    </span>
  );
}
