import "server-only";
import type { TenantScope } from "./scope";
import { and, eq, inArray, isNull } from "drizzle-orm";
import type { AnyPgColumn, PgTable } from "drizzle-orm/pg-core";
import { db, schema as s } from "./db";

// Everything you put into AliOS, as one JSON object. A new table must be listed
// here or under NOT_EXPORTED: lib/export-data.test.ts fails otherwise.

type Owned = PgTable & { workspaceId: AnyPgColumn };

/** Tables with their own owner column, by their name in the export. */
export const OWNED_TABLES = {
  clients: s.clients,
  deals: s.deals,
  decisions: s.decisions,
  tasks: s.tasks,
  goals: s.goals,
  reviews: s.reviews,
  templates: s.templates,
  documents: s.documents,
  invoices: s.invoices,
  payments: s.payments,
  retainers: s.retainers,
  expenses: s.expenses,
  workTypes: s.workTypes,
  timeEntries: s.timeEntries,
  followUps: s.followUps,
  focusWaits: s.focusWaits,
  content: s.contentPieces,
  contentResources: s.contentResources,
  contentHooks: s.contentHooks,
  contentTemplates: s.contentTemplates,
  contentWinsSnapshots: s.contentWinsSnapshots,
  contentSignals: s.contentSignals,
  checkins: s.checkins,
  processTemplates: s.processTemplates,
  pipelineStages: s.pipelineStages,
  customFields: s.customFields,
  projects: s.projects,
  projectRevenue: s.projectRevenue,
  projectRules: s.projectRules,
  notifications: s.notifications,
  aiChanges: s.aiChanges,
} as unknown as Record<string, Owned>;

/** Tables with no owner column: their rows are found through a parent's ids. */
const CHILD_TABLES = {
  activities: { table: s.activities, column: s.activities.dealId, parent: "deals" },
  meetings: { table: s.meetings, column: s.meetings.dealId, parent: "deals" },
  milestones: { table: s.milestones, column: s.milestones.dealId, parent: "deals" },
  documentVersions: { table: s.documentVersions, column: s.documentVersions.documentId, parent: "documents" },
  scriptVersions: { table: s.scriptVersions, column: s.scriptVersions.pieceId, parent: "content" },
  contentStats: { table: s.contentStats, column: s.contentStats.pieceId, parent: "content" },
  contentStatSnapshots: { table: s.contentStatSnapshots, column: s.contentStatSnapshots.pieceId, parent: "content" },
  contentCtas: { table: s.contentCtas, column: s.contentCtas.pieceId, parent: "content" },
  contentWinsFindings: { table: s.contentWinsFindings, column: s.contentWinsFindings.snapshotId, parent: "contentWinsSnapshots" },
  templateStages: { table: s.templateStages, column: s.templateStages.templateId, parent: "processTemplates" },
  projectStages: { table: s.projectStages, column: s.projectStages.projectId, parent: "projects" },
  projectActivity: { table: s.projectActivity, column: s.projectActivity.projectId, parent: "projects" },
  ruleRuns: { table: s.ruleRuns, column: s.ruleRuns.projectId, parent: "projects" },
} as const;

/** Exported separately in buildExport, with their own rules. */
export const SPECIAL_TABLES = [s.settings, s.attachments, s.templateStageTasks] as PgTable[];

/** Never exported: secrets, or sign-in records that aren't your work. */
export const NOT_EXPORTED = [
  s.users,
  s.recoveryCodes,
  s.authSessions,
  s.passkeys,
  s.userIdentities, // which Google account signs in: a way in, not your work (P2.10)
  s.authEvents,
  s.authThrottle,
  s.vaultItems,
  s.vaultLog,
  s.apiTokens,
  s.oauthClients,
  s.oauthCodes,
  // Sign-in links, and the workspace and its members: account records, not your work.
  s.emailTokens,
  s.workspaces,
  s.memberships,
  s.invites,
  s.accessRequests, // who asked to join (PQA.9): membership records too
  // A person's own preferences and Google token: theirs, not the workspace's.
  s.userSettings,
  // The plan and paid period (P5): the service's billing record, not your work.
  s.subscriptions,
  // Who joined the waitlist: the service's list, not a workspace's.
  s.waitlistEmails,
  // Feedback sent to the service (2026-12-07): a person's words to the service, not the workspace's work.
  s.feedback,
  // The service's own records: what its admins did, and what it was paid.
  s.adminAudit,
  s.billingPayments,
  // Payments started from Plan and billing (P5.4): the service's billing records, with receipts.
  s.billingCheckouts,
  // Minutes of use per day (P7.8): the service's usage count, not your work.
  s.activityDays,
  // Offers, promo codes and what affiliates earned (P7.9): the service's billing records.
  s.offers,
  s.promoCodes,
  s.offerRedemptions,
  s.commissions,
  // Who may make their own codes (2026-12-06): an account-level grant by the service's admins.
  s.commissionAccess,
  // Who the service invited (P7.10): its own records.
  s.platformInvites,
  // Referrals and the service's settings (P7.11): account and service records, not your work.
  s.referralCodes,
  s.referrals,
  s.platformSettings,
  // Launch: campaign links and the emails sent about a trial: the service's own records.
  s.campaignLinks,
  s.lifecycleEmails,
  s.limitHits,
  // The workspace's own bucket: its keys open every file. A connection, not your work.
  s.workspaceStorage,
] as PgTable[];

export const EXPORTED_TABLES: PgTable[] = [...Object.values(OWNED_TABLES), ...Object.values(CHILD_TABLES).map((c) => c.table as PgTable), ...SPECIAL_TABLES];

export const EXCLUDED_NOTE = ["vault items", "password hash", "2FA secret", "recovery codes", "passkeys", "linked Google sign-in", "sign-in history", "API tokens", "Google Calendar token", "your own bucket's keys"];

export async function buildExport(scope: TenantScope): Promise<Record<string, unknown>> {
  const d = await db(scope);
  const out: Record<string, { id?: string }[]> = {};

  await Promise.all(
    Object.entries(OWNED_TABLES).map(async ([name, table]) => {
      out[name] = (await d.select().from(table as PgTable).where(eq(table.workspaceId, scope.workspaceId))) as { id?: string }[];
    }),
  );
  await Promise.all(
    Object.entries(CHILD_TABLES).map(async ([name, { table, column, parent }]) => {
      const ids = out[parent].map((r) => r.id!);
      out[name] = ids.length ? ((await d.select().from(table as PgTable).where(inArray(column, ids))) as { id?: string }[]) : [];
    }),
  );
  const stageIds = out.templateStages.map((r) => r.id!);
  const templateStageTasks = stageIds.length ? await d.select().from(s.templateStageTasks).where(inArray(s.templateStageTasks.stageId, stageIds)) : [];
  // What was uploaded and where; the files themselves stay in the R2 bucket.
  const attachments = await d.select().from(s.attachments).where(and(eq(s.attachments.workspaceId, scope.workspaceId), isNull(s.attachments.deletedAt)));

  // The workspace's settings as typed in. The Google token lives in the person's
  // own user_settings, which a workspace export leaves out.
  const [settingsRow] = await d.select().from(s.settings).where(eq(s.settings.workspaceId, scope.workspaceId));
  const settings: Record<string, unknown> | null = settingsRow ?? null;

  return { ...out, templateStageTasks, attachments, settings };
}
