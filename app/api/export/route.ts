import { redirect } from "next/navigation";
import { requireSudo } from "@/lib/sudo";
import { todayISO } from "@/lib/dates";
import { EXCLUDED_NOTE, buildExport } from "@/lib/export-data";
import { canSeeMoney } from "@/lib/team";
import { t } from "@/lib/i18n";

// Everything you put into AliOS, as one JSON file (see lib/export-data.ts).

export async function GET() {
  // A full copy of your data needs a recent "confirm it's you".
  const auth = await requireSudo();
  if (!auth) redirect("/settings/data");
  const { user, scope, workspace } = auth;
  // A copy of the whole workspace is for its owners and admins (PQA.F1).
  if (!canSeeMoney(workspace.role)) return new Response(t("team.notAllowed"), { status: 403 });

  const body = {
    exportedAt: new Date().toISOString(),
    app: "AliOS",
    account: { name: user.name, email: user.email },
    excluded: EXCLUDED_NOTE,
    ...(await buildExport(scope)),
  };

  return new Response(JSON.stringify(body, null, 2), {
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Content-Disposition": `attachment; filename="alios-export-${todayISO()}.json"`,
      "Cache-Control": "no-store",
    },
  });
}
