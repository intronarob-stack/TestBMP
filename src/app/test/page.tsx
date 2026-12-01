import { redirect } from "next/navigation";
import { Header } from "@/components/Header";
import { getParticipant } from "@/lib/server/session";
import { QuizApp } from "./QuizApp";

/**
 * Guscio della pagina del test: NON contiene domande. I contenuti arrivano
 * una domanda alla volta dalle API, solo durante un tentativo in corso.
 */
export default async function TestPage() {
  const participant = await getParticipant();
  if (!participant) redirect("/");

  return (
    <>
      <Header user={participant.full_name} href="/test" />
      <QuizApp />
    </>
  );
}
