import "server-only";
import type { TenantScope } from "../scope";
import { and, asc, eq } from "drizzle-orm";
import type { ReactElement } from "react";
import { renderToBuffer, type DocumentProps } from "@react-pdf/renderer";
import { db, schema } from "../db";
import type { Deal } from "../db/schema";
import type { CurrentUser } from "../auth";
import { getSettings } from "../data-docs";
import type { PdfContext } from "./context";

/** Settings and milestones around a deal, for rendering its documents. */
export async function pdfContext(user: CurrentUser, scope: TenantScope, deal: Deal | null, language: string): Promise<PdfContext> {
  const d = await db(scope);
  const [profile, milestones] = await Promise.all([
    getSettings(scope),
    deal
      ? d.select().from(schema.milestones).where(and(eq(schema.milestones.dealId, deal.id), eq(schema.milestones.workspaceId, scope.workspaceId))).orderBy(asc(schema.milestones.position), asc(schema.milestones.createdAt))
      : Promise.resolve([]),
  ]);
  return { lang: language === "en" ? "en" : "fr", profile, ownerName: user.name, ownerEmail: user.email, deal, milestones };
}

/** "Contrat de prestation: Le Jardin" -> "Contrat-de-prestation-Le-Jardin". */
export function pdfFilename(...parts: (string | number | null | undefined)[]) {
  const name = parts
    .filter((p) => p !== null && p !== undefined && p !== "")
    .join(" ")
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .replace(/[^A-Za-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 90);
  return `${name || "document"}.pdf`;
}

/** Renders a react-pdf document and answers with it, inline or as a download. */
export async function pdfResponse(element: ReactElement, filename: string, download: boolean) {
  // The element is a component that returns <Document>, which react-pdf's types can't see.
  const buffer = await renderToBuffer(element as ReactElement<DocumentProps>);
  return new Response(new Uint8Array(buffer), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `${download ? "attachment" : "inline"}; filename="${filename}"`,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
