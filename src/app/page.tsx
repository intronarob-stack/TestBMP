import { Header } from "@/components/Header";
import { LoginForm } from "./LoginForm";

export default function LoginPage() {
  return (
    <>
      <Header />
      <main className="mx-auto flex max-w-md flex-col px-6 py-16">
        <h1 className="text-4xl font-bold">Onboarding test</h1>
        <p className="mt-2 text-neutral-600">Enter your work email to access your assigned test.</p>
        <div className="card mt-8 p-8">
          <LoginForm />
        </div>
      </main>
    </>
  );
}
