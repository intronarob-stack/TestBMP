"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

export function AddParticipantForm() {
  const router = useRouter();
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const fd = new FormData(form);
    setBusy(true);
    const res = await fetch("/api/admin/participants", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: fd.get("email"), fullName: fd.get("fullName"), role: fd.get("role") }),
    });
    const data = await res.json();
    setBusy(false);
    if (!res.ok) return setMsg({ ok: false, text: data.error ?? "Errore" });
    form.reset();
    setMsg({ ok: true, text: "Partecipante aggiunto" });
    router.refresh();
  }

  return (
    <form onSubmit={onSubmit} className="mt-4 flex flex-wrap items-end gap-4">
      <div className="min-w-60 flex-1">
        <label className="label-caps text-neutral-600" htmlFor="new-email">Email</label>
        <input id="new-email" name="email" type="email" required className="input mt-1" />
      </div>
      <div className="min-w-60 flex-1">
        <label className="label-caps text-neutral-600" htmlFor="new-name">Nome e cognome</label>
        <input id="new-name" name="fullName" required className="input mt-1" />
      </div>
      <div>
        <label className="label-caps text-neutral-600" htmlFor="new-role">Tipologia</label>
        <select id="new-role" name="role" required className="input mt-1" defaultValue="functional">
          <option value="functional">Funzionale</option>
          <option value="technical">Tecnico</option>
        </select>
      </div>
      <button type="submit" className="btn-primary" disabled={busy}>Aggiungi</button>
      {msg && <p className={`w-full text-sm ${msg.ok ? "text-brand-dark" : "text-red-700"}`}>{msg.text}</p>}
    </form>
  );
}
