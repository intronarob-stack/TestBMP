"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

type Step = "email" | "password";

export function LoginForm({ test }: { test?: "angular" } = {}) {
  const router = useRouter();
  const [step, setStep] = useState<Step>("email");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submitEmail(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/login/identify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(test ? { email, test } : { email }),
      });
      const data = await res.json();
      if (!res.ok) return setError(data.error ?? "Errore imprevisto");
      if (data.kind === "participant") return router.push("/test");
      if (data.kind === "admin") return setStep("password");
      setError("Email non abilitata al test. Verifica di averla scritta correttamente o contatta l'organizzatore.");
    } catch {
      setError("Connessione non riuscita. Riprova.");
    } finally {
      setBusy(false);
    }
  }

  async function submitPassword(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/login/admin", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password }),
      });
      const data = await res.json();
      if (!res.ok) return setError(data.error ?? "Credenziali non valide");
      router.push("/admin");
    } catch {
      setError("Connessione non riuscita. Riprova.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={step === "email" ? submitEmail : submitPassword} className="space-y-5">
      <div>
        <label htmlFor="email" className="label-caps text-brand-dark">
          Email
        </label>
        <input
          id="email"
          type="email"
          required
          autoComplete="email"
          className="input mt-2"
          value={email}
          disabled={step === "password"}
          onChange={(e) => setEmail(e.target.value)}
          placeholder="nome.cognome@azienda.it"
        />
      </div>

      {step === "password" && (
        <div>
          <label htmlFor="password" className="label-caps text-brand-dark">
            Password amministratore
          </label>
          <input
            id="password"
            type="password"
            required
            autoFocus
            autoComplete="current-password"
            className="input mt-2"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
        </div>
      )}

      {error && <p className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}

      <div className="flex items-center gap-3">
        <button type="submit" className="btn-primary flex-1" disabled={busy}>
          {busy ? "Verifica…" : step === "email" ? "Continua" : "Accedi"}
        </button>
        {step === "password" && (
          <button
            type="button"
            className="btn-outline"
            onClick={() => {
              setStep("email");
              setPassword("");
              setError(null);
            }}
          >
            Cambia email
          </button>
        )}
      </div>
    </form>
  );
}
