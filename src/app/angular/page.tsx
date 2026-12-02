import { Header } from "@/components/Header";
import { LoginForm } from "../LoginForm";

/**
 * Dedicated link for the Angular test: accessible to anyone who is already a
 * registered participant (whatever their main test, functional or technical).
 * Identification is still by email, same as the main login: no new table or
 * account, just an additional test independent of the role.
 */
export default function AngularLoginPage() {
  return (
    <>
      <Header />
      <main className="mx-auto flex max-w-md flex-col px-6 py-16">
        <h1 className="text-4xl font-bold">Angular test</h1>
        <p className="mt-2 text-neutral-600">
          Enter your work email to access the Angular test (12 questions, 20 minutes).
        </p>
        <div className="card mt-8 p-8">
          <LoginForm test="angular" />
        </div>
      </main>
    </>
  );
}
