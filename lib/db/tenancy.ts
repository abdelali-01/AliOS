// Which tenant each table belongs to. See docs/tenancy.md for what each level means.
// lib/db/tenancy.test.ts fails if a table in schema.ts is missing here, so every new
// table has to be placed in one of these levels.

/** Belongs to a person, whatever workspace they're in: sign-in, security, and their plan (subscriptions, migration 0033). */
export const USER_TABLES = ["users", "auth_sessions", "auth_events", "passkeys", "recovery_codes", "email_tokens", "user_settings", "user_identities", "referral_codes", "referrals", "subscriptions", "lifecycle_emails"] as const;

/** Belongs to the service itself, shared by everyone (later also the Library; plans are config in lib/plans.ts). */
export const PLATFORM_TABLES = ["oauth_clients", "auth_throttle", "waitlist_emails", "admin_audit", "billing_payments", "billing_checkouts", "offers", "promo_codes", "commissions", "platform_invites", "platform_settings", "campaign_links", "limit_hits", "commission_access", "feedback"] as const;

/** In one workspace, but private to one member of it: workspace_id and user_id. */
export const MEMBER_TABLES = ["api_tokens", "oauth_codes", "notifications", "checkins", "reviews", "focus_waits", "activity_days"] as const;

/** Business data, shared by everyone in the workspace: workspace_id. */
export const WORKSPACE_TABLES = [
  "activities", "ai_changes", "attachments", "clients",
  "content_ctas", "content_hooks", "content_pieces", "content_resources", "content_signals",
  "content_stat_snapshots", "content_stats", "content_templates", "content_wins_findings", "content_wins_snapshots", "custom_fields",
  "deals", "decisions", "document_versions", "documents", "expenses", "follow_ups", "goals",
  "invoices", "meetings", "milestones", "payments", "pipeline_stages",
  "process_templates", "project_activity", "project_revenue", "project_rules", "project_stages", "projects",
  "retainers", "rule_runs", "script_versions", "tasks",
  "template_stage_tasks", "template_stages", "templates", "time_entries",
  "vault_items", "vault_log", "work_types",
  "invites", "access_requests", "offer_redemptions",
] as const;

/** Keyed by the workspace itself (workspace_id is the primary key): one row per workspace. P2.7 split the personal columns into user_settings. */
export const SPLIT_TABLES = ["settings", "workspace_storage"] as const;

/** Tables P2.3 adds; they define tenancy rather than belong to it. */
export const TENANCY_TABLES = ["workspaces", "memberships"] as const;
