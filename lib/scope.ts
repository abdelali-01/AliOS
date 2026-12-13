import type { Role } from "./db/schema";

/**
 * What every workspace-scoped query is given: which workspace, who is acting in
 * it, and with which role. Pages and actions get it from requireWorkspace()
 * (lib/auth.ts); tokens, cron and other side doors build it from what they
 * authenticated. Filter on workspaceId; write userId into owner_id ("created
 * by", or the member a member-table row belongs to). See docs/tenancy.md.
 *
 * The role reaches the database (app.role): money and vault tables only show
 * rows to owners and admins (P3.3). Left out, it counts as "member", the least.
 */
export type TenantScope = { readonly workspaceId: string; readonly userId: string; readonly role?: Role };
