import { buildResultsWorkbook } from "@/lib/server/export";
import { fail } from "@/lib/server/http";
import { audit } from "@/lib/server/ratelimit";
import { getAdmin } from "@/lib/server/session";

export async function GET() {
  const admin = await getAdmin();
  if (!admin) return fail("Non autorizzato", 401);

  const buffer = await buildResultsWorkbook();
  await audit("export_xlsx", admin.email);

  const stamp = new Date().toISOString().slice(0, 16).replace(/[-:T]/g, "");
  return new Response(new Uint8Array(buffer), {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="risultati-onboarding-${stamp}.xlsx"`,
      "Cache-Control": "no-store",
    },
  });
}
