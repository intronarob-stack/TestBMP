/**
 * Carica partecipanti e amministratori.
 *
 *   data/participants.csv   colonne: email;full_name;role   (role = functional | technical)
 *   data/admins.csv         colonne: email
 *
 * Uso:
 *   npm run seed                     → inserisce/aggiorna partecipanti e admin
 *   npm run seed -- --reset-passwords → reimposta anche la password degli admin già esistenti
 *
 * La password admin viene letta da ADMIN_INITIAL_PASSWORD (.env.local): non va mai scritta nel codice.
 */
import { existsSync, readFileSync } from "node:fs";
import { parseCsv, serviceClient } from "./lib";

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

async function seedParticipants(db: ReturnType<typeof serviceClient>) {
  const file = "data/participants.csv";
  if (!existsSync(file)) {
    console.log(`- ${file} non trovato: partecipanti saltati`);
    return;
  }
  const rows = parseCsv(readFileSync(file, "utf8"));
  const records = [];
  for (const [i, r] of rows.entries()) {
    const email = (r.email ?? "").toLowerCase();
    const role = (r.role ?? "").toLowerCase();
    const fullName = r.full_name ?? r.nome ?? "";
    if (!EMAIL.test(email) || !fullName || !["functional", "technical"].includes(role)) {
      console.error(`  Riga ${i + 2} non valida, saltata: ${JSON.stringify(r)}`);
      continue;
    }
    records.push({ email, full_name: fullName, role });
  }
  if (records.length === 0) return;
  const { error } = await db.from("participants").upsert(records, { onConflict: "email" });
  if (error) throw error;
  console.log(`✓ ${records.length} partecipanti inseriti/aggiornati`);
}

async function findAuthUser(db: ReturnType<typeof serviceClient>, email: string) {
  for (let page = 1; page < 50; page++) {
    const { data, error } = await db.auth.admin.listUsers({ page, perPage: 200 });
    if (error) throw error;
    const user = data.users.find((u) => u.email?.toLowerCase() === email);
    if (user) return user;
    if (data.users.length < 200) return null;
  }
  return null;
}

async function seedAdmins(db: ReturnType<typeof serviceClient>, resetPasswords: boolean) {
  const file = "data/admins.csv";
  if (!existsSync(file)) {
    console.log(`- ${file} non trovato: admin saltati`);
    return;
  }
  const password = process.env.ADMIN_INITIAL_PASSWORD;
  if (!password || password.length < 8) {
    console.error("ADMIN_INITIAL_PASSWORD mancante o più corta di 8 caratteri in .env.local");
    process.exit(1);
  }
  const rows = parseCsv(readFileSync(file, "utf8"));
  for (const r of rows) {
    const email = (r.email ?? "").toLowerCase();
    if (!EMAIL.test(email)) continue;

    const { error: insErr } = await db.from("admin_emails").upsert({ email }, { onConflict: "email" });
    if (insErr) throw insErr;

    const existing = await findAuthUser(db, email);
    if (!existing) {
      const { error } = await db.auth.admin.createUser({ email, password, email_confirm: true });
      if (error) throw error;
      console.log(`✓ Admin creato: ${email}`);
    } else if (resetPasswords) {
      const { error } = await db.auth.admin.updateUserById(existing.id, { password });
      if (error) throw error;
      console.log(`✓ Password reimpostata: ${email}`);
    } else {
      console.log(`= Admin già presente: ${email}`);
    }
  }
}

async function main() {
  const db = serviceClient();
  await seedParticipants(db);
  await seedAdmins(db, process.argv.includes("--reset-passwords"));
}

main().catch((e) => {
  console.error("Errore:", e?.message ?? e);
  process.exit(1);
});
