"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

export function ParticipantActions({
  participantId,
  testCode,
  active,
  hasAttempt,
}: {
  participantId: string;
  testCode: string;
  active: boolean;
  hasAttempt: boolean;
}) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);

  async function patch(body: object) {
    setError(null);
    const res = await fetch(`/api/admin/participants/${participantId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    if (!res.ok) setError((await res.json()).error ?? "Errore");
    router.refresh();
  }

  return (
    <div className="mt-4 flex flex-wrap items-center gap-3">
      <button type="button" className="btn-outline" onClick={() => patch({ active: !active })}>
        {active ? "Disattiva partecipante" : "Riattiva partecipante"}
      </button>
      {hasAttempt && (
        <button
          type="button"
          className="btn-outline text-red-700"
          onClick={() => {
            if (
              confirm(
                "Azzerare il tentativo? Risposte e punteggio verranno eliminati e il partecipante potrà rifare il test da capo. L'operazione è registrata e non è reversibile.",
              )
            ) {
              void patch({ resetAttempt: true, testCode });
            }
          }}
        >
          Azzera tentativo
        </button>
      )}
      {error && <p className="text-sm text-red-700">{error}</p>}
    </div>
  );
}
