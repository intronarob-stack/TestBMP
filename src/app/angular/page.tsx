import { Header } from "@/components/Header";
import { LoginForm } from "../LoginForm";

/**
 * Link dedicato al test Angular: accessibile a chiunque sia già un partecipante
 * registrato (qualunque sia il suo test principale, funzionale o tecnico).
 * L'identificazione resta via email, come il login principale: nessuna nuova
 * tabella o account, solo un test aggiuntivo e indipendente dal ruolo.
 */
export default function AngularLoginPage() {
  return (
    <>
      <Header />
      <main className="mx-auto flex max-w-md flex-col px-6 py-16">
        <h1 className="text-4xl font-bold">Test Angular</h1>
        <p className="mt-2 text-neutral-600">
          Inserisci la tua email aziendale per accedere al test Angular (12 domande, 20 minuti).
        </p>
        <div className="card mt-8 p-8">
          <LoginForm test="angular" />
        </div>
      </main>
    </>
  );
}
