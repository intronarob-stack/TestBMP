import { Header } from "@/components/Header";
import { LoginForm } from "./LoginForm";

export default function LoginPage() {
  return (
    <>
      <Header />
      <main className="mx-auto flex max-w-md flex-col px-6 py-16">
        <h1 className="text-4xl font-bold">Test di onboarding</h1>
        <p className="mt-2 text-neutral-600">Inserisci la tua email aziendale per accedere al test assegnato.</p>
        <div className="card mt-8 p-8">
          <LoginForm />
        </div>
      </main>
    </>
  );
}
