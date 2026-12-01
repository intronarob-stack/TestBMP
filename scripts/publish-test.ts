/** Pubblica una versione in bozza. Uso: npm run publish:test -- <id_versione> */
import { serviceClient } from "./lib";

async function main() {
  const id = process.argv[2];
  if (!id) {
    console.error("Uso: npm run publish:test -- <id_versione>");
    process.exit(1);
  }
  const { error } = await serviceClient().rpc("publish_test_version", { p_version_id: id });
  if (error) throw error;
  console.log("✓ Versione pubblicata");
}

main().catch((e) => {
  console.error("Errore:", e?.message ?? e);
  process.exit(1);
});
