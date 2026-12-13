import type { SceneState } from "../buddy/scenes";
import {
  boolean,
  check,
  date,
  index,
  integer,
  jsonb,
  numeric,
  pgTable,
  primaryKey,
  real,
  uniqueIndex,
  text,
  timestamp,
  uuid,
  type AnyPgColumn,
} from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import type { RuleAction, RuleConditions, RuleTrigger } from "../rules/types";

const id = () => uuid("id").primaryKey().defaultRandom();
/** The workspace a row belongs to (docs/tenancy.md). Every workspace and member table has one. */
const workspaceRef = () =>
  uuid("workspace_id")
    .notNull()
    .references((): AnyPgColumn => workspaces.id, { onDelete: "cascade" });
const createdAt = () =>
  timestamp("created_at", { withTimezone: true }).notNull().defaultNow();

export const users = pgTable("users", {
  id: id(),
  email: text("email").notNull().unique(),
  name: text("name").notNull(),
  /** Null for an account made with Google (P2.10) until its owner sets a password. */
  passwordHash: text("password_hash"),
  totpSecret: text("totp_secret"),
  totpEnabled: boolean("totp_enabled").notNull().default(false),
  /** Time step of the last accepted code, so a code can't be used twice. */
  totpLastStep: integer("totp_last_step"),
  /** Bumped when the password or 2FA changes, so half-finished sign-ins from before stop working. */
  authEpoch: integer("auth_epoch").notNull().default(0),
  /** When the person clicked the link we emailed them. Null: not confirmed yet. */
  emailVerifiedAt: timestamp("email_verified_at", { withTimezone: true }),
  /**
   * When this person's one free trial ends (P5.3). Set by the database when they
   * create their first workspace: 30 days if their email is on the waitlist, 7
   * otherwise. Every workspace they create later shares this date.
   */
  trialEndsAt: timestamp("trial_ends_at", { withTimezone: true }),
  /**
   * Runs the service (P7.1, P7.7): "owner" or "admin" opens /admin; null is
   * everyone else. Nothing to do with workspace roles. Only an owner grants or
   * revokes it (lib/platform-admin.ts); `npm run admin:grant` bootstraps the first.
   */
  adminRole: text("admin_role").$type<"owner" | "admin">(),
  /**
   * Blocked by a platform admin (P7.3): every session ends, and no sign-in,
   * page or token works until it's lifted. The reason is shown to admins only.
   */
  blockedAt: timestamp("blocked_at", { withTimezone: true }),
  blockedReason: text("blocked_reason"),
  /**
   * When the person finished (or skipped through) the first-run setup at
   * /welcome. Null sends a new account there from Home. Everyone who existed
   * before onboarding was built was backfilled (migration 0038).
   */
  onboardedAt: timestamp("onboarded_at", { withTimezone: true }),
  /**
   * Where the account came from (launch B1): landing, waitlist, campaign:<slug>,
   * referral, invite or direct. Set once, at sign-up (lib/signup-perks.ts).
   */
  signupSource: text("signup_source"),
  /** The plan and period picked on the landing before signing up, preselected at the first checkout. */
  intendedPlan: text("intended_plan"),
  intendedPeriod: text("intended_period"),
  /** utm_* tags the landing passed on (source, medium, campaign, content, term). */
  signupUtm: jsonb("signup_utm").$type<Record<string, string>>(),
  /** SHA-256 of the sign-up IP and browser, to flag self-referrals (B4). Never shown. */
  signupFingerprint: text("signup_fingerprint"),
  createdAt: createdAt(),
});

/**
 * Everything a platform admin did (P7.4): one row per action, written in the
 * same transaction as the action itself (lib/admin-audit.ts). Append-only: the
 * database refuses to change or delete a row (migration 0017).
 */
export const adminAudit = pgTable(
  "admin_audit",
  {
    id: id(),
    /** Who acted. Not a foreign key: the log is append-only, so it can't follow an account being deleted. */
    actorId: uuid("actor_id"),
    /** Kept as written, so the log still says who even if the account goes. "cli" for the operator's scripts. */
    actorEmail: text("actor_email").notNull(),
    action: text("action").notNull(), // e.g. workspace.open, trial.extend, admin.grant
    targetType: text("target_type"), // user | workspace
    targetId: text("target_id"),
    /** Why, in the admin's words. Required to open a workspace's data. */
    reason: text("reason"),
    detail: jsonb("detail").$type<Record<string, unknown>>(),
    createdAt: createdAt(),
  },
  (t) => [index("admin_audit_created_idx").on(t.createdAt), index("admin_audit_target_idx").on(t.targetType, t.targetId, t.createdAt)],
);

/**
 * Money paid to AliOS for a plan (P7.2): the service's ledger, written by the
 * payment provider's webhook (P5.5) once payments exist. Revenue by month is
 * summed from it. user_id is the person who paid (plans are per person);
 * workspace_id is the workspace it was taken in, if any. The row is the
 * service's, so it outlives both.
 */
export const billingPayments = pgTable(
  "billing_payments",
  {
    id: id(),
    userId: uuid("user_id").references((): AnyPgColumn => users.id, { onDelete: "set null" }),
    workspaceId: uuid("workspace_id").references(() => workspaces.id, { onDelete: "set null" }),
    /** In DZD. */
    amount: integer("amount").notNull(),
    plan: text("plan").notNull(),
    period: text("period").notNull(), // month | year
    seats: integer("seats").notNull().default(1),
    paidAt: timestamp("paid_at", { withTimezone: true }).notNull(),
    provider: text("provider").notNull(),
    /** The provider's id for the payment: each is recorded once. */
    providerRef: text("provider_ref").notNull(),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("billing_payments_ref_idx").on(t.provider, t.providerRef), index("billing_payments_paid_idx").on(t.paidAt)],
);

/**
 * A payment someone started from Plan and billing (P5.4), before it's in the
 * ledger: by card through SlickPay (SATIM), or by hand (BaridiMob or a CCP
 * transfer, with the receipt uploaded). Once paid, it becomes one
 * billing_payments row (provider "slickpay" or "manual", providerRef the ref).
 *
 * pending:   card: sent to SATIM, waiting; manual: waiting for the receipt
 * submitted: manual: receipt uploaded, waiting for an admin
 * paid | rejected (manual, can upload again) | failed (card) | expired | cancelled
 */
export const CHECKOUT_METHODS = ["slickpay", "manual"] as const;
export type CheckoutMethod = (typeof CHECKOUT_METHODS)[number];
export const CHECKOUT_STATUSES = ["pending", "submitted", "paid", "rejected", "failed", "expired", "cancelled"] as const;
export type CheckoutStatus = (typeof CHECKOUT_STATUSES)[number];
export const billingCheckouts = pgTable(
  "billing_checkouts",
  {
    id: id(),
    /** What people read and type: AL-261129-1A2B. */
    ref: text("ref").notNull(),
    userId: uuid("user_id")
      .notNull()
      .references((): AnyPgColumn => users.id, { onDelete: "cascade" }),
    workspaceId: uuid("workspace_id").references(() => workspaces.id, { onDelete: "set null" }),
    plan: text("plan").notNull(),
    period: text("period").notNull(),
    seats: integer("seats").notNull().default(1),
    /** In DZD, worked out on the server when the checkout starts. */
    amount: integer("amount").notNull(),
    /** The waiting promo code taken off this amount (lib/promo.ts); paying this checkout spends that one only. */
    promoRedemptionId: uuid("promo_redemption_id"),
    method: text("method").$type<CheckoutMethod>().notNull(),
    status: text("status").$type<CheckoutStatus>().notNull().default("pending"),
    /** SlickPay's invoice id. */
    providerRef: text("provider_ref"),
    /** SATIM's payment page, to send the person back to while it's pending. */
    payUrl: text("pay_url"),
    /** SHA-256 of the per-checkout secret given to SlickPay as webhook_signature. */
    webhookSecretHash: text("webhook_secret_hash"),
    /** Who paid and how to reach them, as on mystore's order form: the name on the transfer, and a phone. */
    payerName: text("payer_name"),
    payerPhone: text("payer_phone"),
    /** The uploaded receipt, in AliOS storage. */
    receiptKey: text("receipt_key"),
    receiptType: text("receipt_type"),
    rejectReason: text("reject_reason"),
    decidedBy: uuid("decided_by").references((): AnyPgColumn => users.id, { onDelete: "set null" }),
    createdAt: createdAt(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
    submittedAt: timestamp("submitted_at", { withTimezone: true }),
    paidAt: timestamp("paid_at", { withTimezone: true }),
  },
  (t) => [
    uniqueIndex("billing_checkouts_ref_idx").on(t.ref),
    uniqueIndex("billing_checkouts_provider_idx").on(t.method, t.providerRef),
    index("billing_checkouts_user_idx").on(t.userId, t.createdAt),
    index("billing_checkouts_status_idx").on(t.status, t.createdAt),
  ],
);
export type BillingCheckout = typeof billingCheckouts.$inferSelect;

/**
 * Emails from the mystore waitlist (P5.3), which earn a 30-day trial. Filled by
 * `npm run waitlist:import` from the waitlist's CSV export; lowercase.
 */
export const waitlistEmails = pgTable("waitlist_emails", {
  email: text("email").primaryKey(),
  source: text("source").notNull().default("mystore"),
  addedAt: timestamp("added_at", { withTimezone: true }).notNull().defaultNow(),
});

/**
 * An admin's invitation to AliOS (P7.10): an emailed sign-up link, maybe with
 * an offer applied when they sign up with that email. Only a SHA-256 of the
 * token is stored. Sent, then opened, then joined; or revoked, or expired.
 */
export const platformInvites = pgTable(
  "platform_invites",
  {
    id: id(),
    email: text("email").notNull(),
    offerId: uuid("offer_id").references(() => offers.id),
    tokenHash: text("token_hash").notNull().unique(),
    sentBy: uuid("sent_by").references(() => users.id, { onDelete: "set null" }),
    sentAt: timestamp("sent_at", { withTimezone: true }).notNull().defaultNow(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    openedAt: timestamp("opened_at", { withTimezone: true }),
    acceptedUserId: uuid("accepted_user_id").references(() => users.id, { onDelete: "set null" }),
    acceptedAt: timestamp("accepted_at", { withTimezone: true }),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
  },
  (t) => [index("platform_invites_email_idx").on(t.email), index("platform_invites_sent_idx").on(t.sentAt)],
);

/** A person's referral code (P7.11), made the first time they open Invite friends. */
export const referralCodes = pgTable("referral_codes", {
  userId: uuid("user_id")
    .primaryKey()
    .references(() => users.id, { onDelete: "cascade" }),
  code: text("code").notNull().unique(),
  createdAt: createdAt(),
});

/**
 * Someone who signed up through a person's referral link (P7.11). Pending
 * until a workspace the new person created first pays; then the referrer is
 * rewarded once.
 */
export type ReferralStatus = "pending" | "rewarded" | "flagged" | "void";
export const referrals = pgTable(
  "referrals",
  {
    id: id(),
    referrerId: uuid("referrer_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    referredUserId: uuid("referred_user_id")
      .notNull()
      .unique()
      .references(() => users.id, { onDelete: "cascade" }),
    /** pending until the friend first pays; then rewarded, or flagged for an admin (who approves or voids it). */
    status: text("status").$type<ReferralStatus>().notNull().default("pending"),
    createdAt: createdAt(),
    rewardedAt: timestamp("rewarded_at", { withTimezone: true }),
    /** Months the referrer earned (or would, if flagged): 1 for a monthly first payment, 3 for a year (2026-12-06). */
    rewardMonths: integer("reward_months"),
    /** Why it was flagged: same-email, same-device, same-payer. */
    flagReason: text("flag_reason"),
  },
  (t) => [index("referrals_referrer_idx").on(t.referrerId, t.createdAt)],
);

/** The service's own settings, set in the admin console (P7.11: the referral rules). */
export const platformSettings = pgTable("platform_settings", {
  key: text("key").primaryKey(),
  value: jsonb("value").notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

/** Single-use links we email: confirm an address, or reset a password. Only a SHA-256 hash is stored. */
export const EMAIL_TOKEN_PURPOSES = ["verify", "reset"] as const;
export type EmailTokenPurpose = (typeof EMAIL_TOKEN_PURPOSES)[number];
export const emailTokens = pgTable(
  "email_tokens",
  {
    id: id(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    purpose: text("purpose").$type<EmailTokenPurpose>().notNull(),
    tokenHash: text("token_hash").notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    usedAt: timestamp("used_at", { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("email_tokens_hash_idx").on(t.tokenHash), index("email_tokens_user_idx").on(t.userId, t.purpose)],
);

/* ---------------------------------------------------------------------------
 * Tenancy (docs/tenancy.md). A workspace owns all business data; people reach
 * it through a membership. Everyone gets a personal workspace at sign-up.
 * ------------------------------------------------------------------------- */

export const WORKSPACE_KINDS = ["personal", "team"] as const;
export type WorkspaceKind = (typeof WORKSPACE_KINDS)[number];
export const ROLES = ["owner", "admin", "member"] as const;
export type Role = (typeof ROLES)[number];

export const workspaces = pgTable("workspaces", {
  id: id(),
  name: text("name").notNull(),
  kind: text("kind").$type<WorkspaceKind>().notNull().default("personal"),
  /** Tints the workspace's icon and accent in the shell, so you can tell where you are. */
  color: text("color").notNull().default("#6366f1"),
  createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
  /**
   * Whose plan this workspace runs on (migration 0033): its owner for a
   * personal workspace, the Team subscriber for a team. Set to created_by by a
   * trigger when not given. lib/subscriptions.ts planState() reads it.
   */
  billedTo: uuid("billed_to").references((): AnyPgColumn => users.id, { onDelete: "set null" }),
  createdAt: createdAt(),
  /**
   * Deleted by its owner: gone from everyone's lists at once, restorable for
   * 30 days, then erased with everything in it (lib/workspace-lifecycle.ts).
   */
  deletedAt: timestamp("deleted_at", { withTimezone: true }),
  deletedBy: uuid("deleted_by").references(() => users.id, { onDelete: "set null" }),
});

export const memberships = pgTable(
  "memberships",
  {
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    role: text("role").$type<Role>().notNull().default("member"),
    createdAt: createdAt(),
  },
  (t) => [primaryKey({ columns: [t.workspaceId, t.userId] }), index("memberships_user_idx").on(t.userId)],
);

/**
 * An invitation to join a team workspace, sent by email. The link carries a
 * token (only its SHA-256 hash is stored); it works once, until it expires,
 * and only for the person signed in with the invited address.
 */
export const invites = pgTable(
  "invites",
  {
    id: id(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references((): AnyPgColumn => workspaces.id, { onDelete: "cascade" }),
    email: text("email").notNull(),
    role: text("role").$type<Role>().notNull().default("member"),
    tokenHash: text("token_hash").notNull(),
    invitedBy: uuid("invited_by").references(() => users.id, { onDelete: "set null" }),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    acceptedAt: timestamp("accepted_at", { withTimezone: true }),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [index("invites_ws_idx").on(t.workspaceId, t.createdAt), uniqueIndex("invites_token_idx").on(t.tokenHash)],
);

/**
 * Someone outside a team workspace opened one of its links and asked to join
 * (PQA.9). Owners and admins approve (a seat is checked) or decline. The
 * requester isn't a member, so their side is read and written in system mode.
 */
export const accessRequests = pgTable(
  "access_requests",
  {
    id: id(),
    workspaceId: workspaceRef(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    /** Where they were going: they land there once approved. */
    path: text("path").notNull(),
    status: text("status").$type<"pending" | "approved" | "declined">().notNull().default("pending"),
    decidedBy: uuid("decided_by").references(() => users.id, { onDelete: "set null" }),
    decidedAt: timestamp("decided_at", { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [
    index("access_requests_ws_idx").on(t.workspaceId, t.status, t.createdAt),
    // One open request per person and workspace.
    uniqueIndex("access_requests_pending_idx").on(t.workspaceId, t.userId).where(sql`${t.status} = 'pending'`),
  ],
);
export type AccessRequest = typeof accessRequests.$inferSelect;

export type Workspace = typeof workspaces.$inferSelect;
export type Membership = typeof memberships.$inferSelect;
export type Invite = typeof invites.$inferSelect;

/** Single-use codes for a lost password or phone. Only a SHA-256 hash is stored. */
export const recoveryCodes = pgTable(
  "recovery_codes",
  {
    id: id(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    codeHash: text("code_hash").notNull(),
    usedAt: timestamp("used_at", { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("recovery_codes_hash_idx").on(t.codeHash), index("recovery_codes_user_idx").on(t.userId)],
);

/**
 * One row per signed-in browser. The cookie carries the id; revoking the row
 * signs that browser out on its next request.
 */
export const authSessions = pgTable(
  "auth_sessions",
  {
    id: id(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    userAgent: text("user_agent"),
    ip: text("ip"),
    createdAt: createdAt(),
    lastSeenAt: timestamp("last_seen_at", { withTimezone: true }).notNull().defaultNow(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    /** Security changes are allowed until this moment ("confirm it's you"). */
    sudoUntil: timestamp("sudo_until", { withTimezone: true }),
    /** Vault secrets can be revealed until this moment. */
    vaultUntil: timestamp("vault_until", { withTimezone: true }),
    /** The workspace this browser is in. Checked against memberships on every request. */
    workspaceId: uuid("workspace_id").references(() => workspaces.id, { onDelete: "set null" }),
  },
  (t) => [index("auth_sessions_user_idx").on(t.userId)],
);

/** WebAuthn credentials. A passkey signs in on its own, with no password or code. */
export const passkeys = pgTable(
  "passkeys",
  {
    id: id(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    /** Base64url credential id, as the browser reports it. */
    credentialId: text("credential_id").notNull(),
    /** Base64url COSE public key. */
    publicKey: text("public_key").notNull(),
    counter: integer("counter").notNull().default(0),
    transports: text("transports").array(),
    deviceType: text("device_type"),
    backedUp: boolean("backed_up").notNull().default(false),
    name: text("name").notNull(),
    lastUsedAt: timestamp("last_used_at", { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("passkeys_credential_idx").on(t.credentialId), index("passkeys_user_idx").on(t.userId)],
);

/**
 * Other ways to sign in to an account (P2.10): today, Google. One row per
 * provider account; `subject` is the provider's stable id for the person (the
 * ID token's `sub`), never the email, which can change.
 */
export const userIdentities = pgTable(
  "user_identities",
  {
    id: id(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    provider: text("provider").notNull(), // google
    subject: text("subject").notNull(),
    /** The provider's email when last seen, for display. */
    email: text("email").notNull(),
    lastUsedAt: timestamp("last_used_at", { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("user_identities_subject_idx").on(t.provider, t.subject), index("user_identities_user_idx").on(t.userId)],
);
export type UserIdentity = typeof userIdentities.$inferSelect;

/** Sign-ins and security changes, shown under Settings → Security. */
export const authEvents = pgTable(
  "auth_events",
  {
    id: id(),
    userId: uuid("user_id").references(() => users.id, { onDelete: "cascade" }),
    type: text("type").notNull(),
    ip: text("ip"),
    userAgent: text("user_agent"),
    meta: jsonb("meta").$type<Record<string, string>>(),
    createdAt: createdAt(),
  },
  (t) => [index("auth_events_user_idx").on(t.userId, t.createdAt)],
);

/** Failed-attempt counters for sign-in and security checks; survives restarts. */
export const authThrottle = pgTable("auth_throttle", {
  key: text("key").primaryKey(),
  count: integer("count").notNull().default(0),
  until: timestamp("until", { withTimezone: true }).notNull(),
});

/**
 * A client: the person or company, whatever number of jobs they bring. It owns
 * the contact and legal details; each deal carries a synced copy of them.
 */
export const clients = pgTable(
  "clients",
  {
    id: id(),
    workspaceId: workspaceRef(),
    ownerId: uuid("owner_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    /** The company, else the person: what the client goes by. */
    name: text("name").notNull(),
    contactName: text("contact_name"),
    email: text("email"),
    phone: text("phone"),
    whatsapp: text("whatsapp"),
    country: text("country"),
    language: text("language").notNull().default("fr"),
    /** The client's legal identity, printed on contracts and invoices. */
    address: text("address"),
    nif: text("nif"),
    nis: text("nis"),
    rc: text("rc"),
    ai: text("ai"),
    notes: text("notes"),
    /** Custom field values (P4.4), by custom_fields.id. */
    custom: jsonb("custom").$type<CustomValues>().notNull().default({}),
    createdAt: createdAt(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("clients_ws_name_idx").on(t.workspaceId, sql`lower(${t.name})`)],
);

/**
 * A deal is the single record that follows a relationship from first contact
 * to maintenance. Lead stages and client stages live on the same row.
 */
export const deals = pgTable(
  "deals",
  {
    id: id(),
    workspaceId: workspaceRef(),
    ownerId: uuid("owner_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    stage: text("stage").notNull().default("new"),
    priority: text("priority").notNull().default("medium"),

    contactName: text("contact_name"),
    company: text("company"),
    email: text("email"),
    phone: text("phone"),
    whatsapp: text("whatsapp"),
    country: text("country"),
    language: text("language").notNull().default("fr"),
    /** The client's legal identity, printed on contracts and invoices. */
    clientAddress: text("client_address"),
    clientNif: text("client_nif"),
    clientNis: text("client_nis"),
    clientRc: text("client_rc"),
    clientAi: text("client_ai"),

    source: text("source"),
    sourceDetail: text("source_detail"),
    /** inbound | outbound (P4.5): the track the lead started on. Never changes, so outbound stays reportable after the hand-off. */
    origin: text("origin").notNull().default("inbound"),
    /** The post that brought this lead, for content attribution. */
    contentPieceId: uuid("content_piece_id").references((): AnyPgColumn => contentPieces.id, { onDelete: "set null" }),

    idea: text("idea"),
    description: text("description"),
    projectType: text("project_type"),
    budgetMin: integer("budget_min"),
    budgetMax: integer("budget_max"),
    currency: text("currency").notNull().default("DZD"),
    deadline: date("deadline", { mode: "string" }),
    lostReason: text("lost_reason"),

    lastContactAt: timestamp("last_contact_at", { withTimezone: true }),
    nextFollowUpAt: date("next_follow_up_at", { mode: "string" }),

    repoUrl: text("repo_url"),
    stagingUrl: text("staging_url"),
    prodUrl: text("prod_url"),
    stack: text("stack"),
    hosting: text("hosting"),
    domain: text("domain"),
    domainRenewal: date("domain_renewal", { mode: "string" }),
    techNotes: text("tech_notes"),
    /** The delivery project this deal feeds: its money events reach the project's rules. */
    projectId: uuid("project_id").references((): AnyPgColumn => projects.id, { onDelete: "set null" }),
    /** Who it's for. The contact and legal columns above are a copy of this client's. */
    clientId: uuid("client_id").references((): AnyPgColumn => clients.id, { onDelete: "set null" }),

    createdAt: createdAt(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [index("deals_ws_stage_idx").on(t.workspaceId, t.stage), index("deals_client_idx").on(t.clientId)],
);

export const activities = pgTable(
  "activities",
  {
    id: id(),
    workspaceId: workspaceRef(),
    dealId: uuid("deal_id")
      .notNull()
      .references(() => deals.id, { onDelete: "cascade" }),
    kind: text("kind").notNull(), // created | stage | note | followup | meeting | decision | task
    /** Who did it (P3.7). Null: AliOS itself (a rule), or an entry from before actors were recorded. */
    actorId: uuid("actor_id").references(() => users.id, { onDelete: "set null" }),
    body: text("body").notNull(),
    createdAt: createdAt(),
  },
  (t) => [index("activities_ws_idx").on(t.workspaceId), index("activities_deal_idx").on(t.dealId, t.createdAt)],
);

/**
 * A planned touch with a lead. Several can be open at once; each is ticked done
 * with how it went. `deals.nextFollowUpAt` mirrors the earliest open one.
 */
export const followUps = pgTable(
  "follow_ups",
  {
    id: id(),
    workspaceId: workspaceRef(),
    ownerId: uuid("owner_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    dealId: uuid("deal_id")
      .notNull()
      .references(() => deals.id, { onDelete: "cascade" }),
    dueOn: date("due_on", { mode: "string" }).notNull(),
    channel: text("channel").notNull().default("whatsapp"), // call | whatsapp | email | meet | other
    /** What to say or ask. */
    plan: text("plan"),
    doneAt: timestamp("done_at", { withTimezone: true }),
    outcome: text("outcome"), // replied | no_answer | interested | not_now | lost
    feedback: text("feedback"),
    createdAt: createdAt(),
  },
  (t) => [index("follow_ups_deal_idx").on(t.dealId, t.doneAt), index("follow_ups_ws_due_idx").on(t.workspaceId, t.dueOn)],
);

export const meetings = pgTable(
  "meetings",
  {
    id: id(),
    workspaceId: workspaceRef(),
    /** Who it's assigned to (P3.4): a member of the workspace, or nobody. */
    assigneeId: uuid("assignee_id").references((): AnyPgColumn => users.id, { onDelete: "set null" }),
    dealId: uuid("deal_id")
      .notNull()
      .references(() => deals.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    startsAt: timestamp("starts_at", { withTimezone: true }).notNull(),
    durationMin: integer("duration_min").notNull().default(30),
    link: text("link"),
    agenda: text("agenda"),
    notes: text("notes"),
    /** Set when the meeting is mirrored to Google Calendar. */
    googleEventId: text("google_event_id"),
    createdAt: createdAt(),
  },
  (t) => [index("meetings_assignee_idx").on(t.workspaceId, t.assigneeId), index("meetings_ws_idx").on(t.workspaceId), index("meetings_deal_idx").on(t.dealId, t.startsAt)],
);

/** A decision on a deal, or a standalone one from planning (no deal). */
export const decisions = pgTable(
  "decisions",
  {
    id: id(),
    workspaceId: workspaceRef(),
    ownerId: uuid("owner_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    dealId: uuid("deal_id").references(() => deals.id, { onDelete: "cascade" }),
    decidedOn: date("decided_on", { mode: "string" }).notNull(),
    summary: text("summary").notNull(),
    decidedBy: text("decided_by"),
    why: text("why"),
    createdAt: createdAt(),
  },
  (t) => [index("decisions_deal_idx").on(t.dealId), index("decisions_ws_idx").on(t.workspaceId, t.decidedOn)],
);

export const tasks = pgTable(
  "tasks",
  {
    id: id(),
    workspaceId: workspaceRef(),
    /** Who it's assigned to (P3.4): a member of the workspace, or nobody. */
    assigneeId: uuid("assignee_id").references((): AnyPgColumn => users.id, { onDelete: "set null" }),
    ownerId: uuid("owner_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    dealId: uuid("deal_id").references(() => deals.id, {
      onDelete: "cascade",
    }),
    meetingId: uuid("meeting_id").references(() => meetings.id, {
      onDelete: "set null",
    }),
    title: text("title").notNull(),
    done: boolean("done").notNull().default(false),
    priority: text("priority").notNull().default("medium"),
    dueDate: date("due_date", { mode: "string" }),
    pinnedToday: boolean("pinned_today").notNull().default(false),
    /** The day I plan to work on it. Separate from the deadline (dueDate). */
    plannedOn: date("planned_on", { mode: "string" }),
    goalId: uuid("goal_id").references((): AnyPgColumn => goals.id, { onDelete: "set null" }),
    projectId: uuid("project_id").references((): AnyPgColumn => projects.id, { onDelete: "cascade" }),
    /** The project stage this task belongs to. */
    stageId: uuid("stage_id").references((): AnyPgColumn => projectStages.id, { onDelete: "set null" }),
    /** Order within the stage. */
    position: integer("position").notNull().default(0),
    /** Order within a planned day, among tasks of the same priority. */
    planOrder: integer("plan_order").notNull().default(0),
    completedAt: timestamp("completed_at", { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [index("tasks_assignee_idx").on(t.workspaceId, t.assigneeId), 
    index("tasks_ws_idx").on(t.workspaceId, t.done),
    index("tasks_project_idx").on(t.projectId, t.stageId),
    index("tasks_deal_idx").on(t.dealId),
    index("tasks_planned_idx").on(t.workspaceId, t.plannedOn),
    index("tasks_goal_idx").on(t.goalId),
  ],
);

/**
 * A goal for a quarter, month or week. periodStart is the period's first day
 * (quarter: Jan/Apr/Jul/Oct 1st, month: the 1st, week: Monday). A goal can
 * support a goal one level up through parentId.
 */
export const goals = pgTable(
  "goals",
  {
    id: id(),
    workspaceId: workspaceRef(),
    ownerId: uuid("owner_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    period: text("period").notNull(), // quarter | month | week
    periodStart: date("period_start", { mode: "string" }).notNull(),
    parentId: uuid("parent_id").references((): AnyPgColumn => goals.id, { onDelete: "set null" }),
    title: text("title").notNull(),
    why: text("why"),
    done: boolean("done").notNull().default(false),
    completedAt: timestamp("completed_at", { withTimezone: true }),
    position: integer("position").notNull().default(0),
    createdAt: createdAt(),
  },
  (t) => [index("goals_ws_period_idx").on(t.workspaceId, t.period, t.periodStart)],
);

/** End-of-period review: what worked, what didn't, and the top 3 for next. */
export const reviews = pgTable(
  "reviews",
  {
    id: id(),
    workspaceId: workspaceRef(),
    ownerId: uuid("owner_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    period: text("period").notNull(),
    periodStart: date("period_start", { mode: "string" }).notNull(),
    wins: text("wins"),
    misses: text("misses"),
    lessons: text("lessons"),
    priorities: jsonb("priorities").$type<string[]>().notNull().default([]),
    createdAt: createdAt(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("reviews_ws_period_idx").on(t.workspaceId, t.ownerId, t.period, t.periodStart)],
);

/**
 * A person's plan and paid period (P5): the plan belongs to whoever pays, not
 * to a workspace (Ali, 2026-11-29). Exactly one row per person: a trigger on
 * users makes it (migration 0033). Each workspace runs on the plan of the
 * person it's billed to (workspaces.billed_to): its owner for a personal
 * workspace, the Team subscriber for a team. Members of a workspace read that
 * row; only billing code (db("system")) writes it, which RLS enforces.
 * Plans, prices and limits are in lib/plans.ts.
 */
export const subscriptions = pgTable("subscriptions", {
  userId: uuid("user_id")
    .primaryKey()
    .references((): AnyPgColumn => users.id, { onDelete: "cascade" }),
  plan: text("plan").notNull().default("solo"), // solo | pro | team
  period: text("period").notNull().default("month"), // month | year
  status: text("status").notNull().default("trialing"), // trialing | active | grace | locked
  seats: integer("seats").notNull().default(1),
  /** When the trial ends; null once paid or for no trial. */
  trialEndsAt: timestamp("trial_ends_at", { withTimezone: true }),
  /** When the paid period ends. Renewals are manual (P5.7). */
  currentPeriodEnd: timestamp("current_period_end", { withTimezone: true }),
  /** An offer's discount (P7.9): this percentage off the price, until discountUntil (null: for good). */
  discountPct: integer("discount_pct"),
  discountUntil: timestamp("discount_until", { withTimezone: true }),
  /** An offer's locked price (P7.9): DZD a month, whatever the plan's list price. */
  customPrice: integer("custom_price"),
  /** The plan customPrice was given for: on any other plan the list price applies (the founder bug, launch B2). */
  customPricePlan: text("custom_price_plan"),
  /**
   * When this person became a founder (launch B2): their first payment whose
   * checkout started before the founder window closed. Founders pay the founder
   * price of whatever plan they're on, as long as they never stop for more than
   * 30 days (lib/founder.ts).
   */
  founderAt: timestamp("founder_at", { withTimezone: true }),
  createdAt: createdAt(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});
export type Subscription = typeof subscriptions.$inferSelect;

/**
 * What the service can give a workspace (P7.9), set up in the admin console:
 * - trial_days: a trial of `value` days from when it's applied (never shorter than what's left)
 * - free_period: `value` months of `plan`, paid for by the service
 * - percent_off: `value` % off for `months` months (null: for good)
 * - fixed_price: a locked price of `value` DZD a month, for good
 * It reaches a workspace through a promo code, an invite, a referral or an admin.
 */
export const OFFER_KINDS = ["trial_days", "free_period", "percent_off", "fixed_price"] as const;
export type OfferKind = (typeof OFFER_KINDS)[number];
export const offers = pgTable("offers", {
  id: id(),
  name: text("name").notNull(),
  kind: text("kind").$type<OfferKind>().notNull(),
  plan: text("plan"),
  value: integer("value").notNull(),
  months: integer("months"),
  createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
  createdAt: createdAt(),
  archivedAt: timestamp("archived_at", { withTimezone: true }),
});
export type Offer = typeof offers.$inferSelect;

/**
 * A code people type at sign-up or in Billing (P7.9). It may belong to an admin
 * (affiliateId), who earns commissionPct of every payment from a workspace
 * that used it (commissions).
 */
export const promoCodes = pgTable("promo_codes", {
  id: id(),
  /** Upper case, letters, digits and dashes. */
  code: text("code").notNull().unique(),
  offerId: uuid("offer_id")
    .notNull()
    .references(() => offers.id),
  affiliateId: uuid("affiliate_id").references(() => users.id, { onDelete: "set null" }),
  commissionPct: integer("commission_pct").notNull().default(0),
  /** Null: no limit. */
  maxUses: integer("max_uses"),
  uses: integer("uses").notNull().default(0),
  expiresAt: timestamp("expires_at", { withTimezone: true }),
  disabledAt: timestamp("disabled_at", { withTimezone: true }),
  createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
  createdAt: createdAt(),
  /** Made by its owner from their commission access (2026-12-06), not by an admin. */
  selfServe: boolean("self_serve").notNull().default(false),
  /** Paused by its owner (an admin turns a code off with disabledAt). */
  pausedAt: timestamp("paused_at", { withTimezone: true }),
});
export type PromoCode = typeof promoCodes.$inferSelect;

/**
 * Who may make their own promo codes (2026-12-06), granted by an admin: a
 * total percentage the person splits, per code, between the customer's
 * discount and their own commission. Null revokedAt: live.
 */
export const commissionAccess = pgTable("commission_access", {
  id: id(),
  userId: uuid("user_id")
    .notNull()
    .unique()
    .references(() => users.id, { onDelete: "cascade" }),
  totalPct: integer("total_pct").notNull(),
  grantedBy: uuid("granted_by").references(() => users.id, { onDelete: "set null" }),
  grantedAt: timestamp("granted_at", { withTimezone: true }).notNull().defaultNow(),
  revokedAt: timestamp("revoked_at", { withTimezone: true }),
  /** When Oli celebrated the access with them (D4). Null: still to celebrate. */
  celebratedAt: timestamp("celebrated_at", { withTimezone: true }),
});

/** Every offer a workspace received, and how (P7.9). A workspace uses each promo code once, and each one on one payment. */
export const OFFER_SOURCES = ["promo", "invite", "referral", "admin", "campaign", "waitlist", "founder"] as const;
export type OfferSource = (typeof OFFER_SOURCES)[number];
export const offerRedemptions = pgTable(
  "offer_redemptions",
  {
    id: id(),
    workspaceId: workspaceRef(),
    offerId: uuid("offer_id")
      .notNull()
      .references(() => offers.id),
    source: text("source").$type<OfferSource>().notNull(),
    promoCodeId: uuid("promo_code_id").references(() => promoCodes.id),
    /** Who applied it: the admin, or the person who typed the code or signed up. */
    appliedBy: uuid("applied_by").references(() => users.id, { onDelete: "set null" }),
    appliedAt: timestamp("applied_at", { withTimezone: true }).notNull().defaultNow(),
    /** Who or what it came from, as Oli says it (launch B3): the creator, the referrer's first name, the code. */
    sourceLabel: text("source_label"),
    /** When the person saw Oli announce it. Null: still to show. */
    seenAt: timestamp("seen_at", { withTimezone: true }),
    /**
     * A promo code is good for one payment (2026-12-06): the paid payment that
     * used it, and when. Null: still waiting for the next payment. A percent
     * code's discount comes off that payment's checkout (lib/checkout.ts).
     */
    paymentId: uuid("payment_id").references((): AnyPgColumn => billingPayments.id),
    consumedAt: timestamp("consumed_at", { withTimezone: true }),
  },
  (t) => [index("offer_redemptions_ws_idx").on(t.workspaceId, t.appliedAt), uniqueIndex("offer_redemptions_ws_promo_idx").on(t.workspaceId, t.promoCodeId)],
);

/**
 * What an admin earned from their promo code (P7.9): commissionPct of a payment
 * by a workspace that used it. Written with the payment (lib/payments.ts);
 * paid out by hand, then marked.
 */
export const commissions = pgTable(
  "commissions",
  {
    id: id(),
    affiliateId: uuid("affiliate_id")
      .notNull()
      .references(() => users.id),
    /** The code or the campaign link that brought the payer: exactly one is set. */
    promoCodeId: uuid("promo_code_id").references(() => promoCodes.id),
    campaignLinkId: uuid("campaign_link_id").references((): AnyPgColumn => campaignLinks.id),
    paymentId: uuid("payment_id")
      .notNull()
      .unique()
      .references(() => billingPayments.id),
    /** In DZD. */
    amount: integer("amount").notNull(),
    pct: integer("pct").notNull(),
    createdAt: createdAt(),
    paidOutAt: timestamp("paid_out_at", { withTimezone: true }),
  },
  (t) => [index("commissions_affiliate_idx").on(t.affiliateId, t.createdAt)],
);

/**
 * Workspace settings: business profile, legal identity, branding and money.
 * One row per workspace. A person's own preferences live in user_settings.
 */
export const settings = pgTable("settings", {
  workspaceId: uuid("workspace_id")
    .primaryKey()
    .references((): AnyPgColumn => workspaces.id, { onDelete: "cascade" }),
  businessName: text("business_name"),
  legalName: text("legal_name"),
  tagline: text("tagline"),
  address: text("address"),
  /** auto_entrepreneur | personne_physique | eurl | sarl | spa | other */
  legalStatus: text("legal_status"),
  nif: text("nif"),
  nis: text("nis"),
  rc: text("rc"),
  articleImposition: text("article_imposition"),
  aeCard: text("ae_card"),
  /** Anything else to print with the legal identity. */
  legalIds: text("legal_ids"),
  email: text("email"),
  phone: text("phone"),
  website: text("website"),
  bankName: text("bank_name"),
  rib: text("rib"),
  ccp: text("ccp"),
  ccpKey: text("ccp_key"),
  iban: text("iban"),
  swift: text("swift"),
  /** Other ways to pay: BaridiMob, Wise… */
  paymentDetails: text("payment_details"),
  invoiceFooter: text("invoice_footer"),
  /** Tax wording printed under invoice totals, e.g. a VAT exemption. Left empty until verified. */
  taxMention: text("tax_mention"),
  brandColor: text("brand_color").notNull().default("#2443c9"),
  /** Your signature as a PNG data URL, drawn or uploaded in Profile. Copied into a document when you sign it. */
  signature: text("signature"),
  /** The workspace's logo (P4.1): a PNG or JPEG data URL, shown in the app and on its PDFs. */
  logo: text("logo"),
  invoicePrefix: text("invoice_prefix").notNull().default("AOS"),
  baseCurrency: text("base_currency").notNull().default("DZD"),
  /** How many DZD one unit of each currency is worth. */
  rates: jsonb("rates").$type<Record<string, number>>().notNull().default({ DZD: 1, EUR: 250, USD: 230 }),
  templatesSeeded: boolean("templates_seeded").notNull().default(false),
  /** Starter process templates were added once; deleting them all keeps them gone. */
  processesSeeded: boolean("processes_seeded").notNull().default(false),
  /** When the time and metric rules were last checked (throttles the sweep). */
  lastSweepAt: timestamp("last_sweep_at", { withTimezone: true }),
  /** Content: show what the weekly pipeline stores (rejected ideas, What wins, Ideas log, Signals). Off by default. */
  showPipelineData: boolean("show_pipeline_data").notNull().default(false),
  /** How the workspace works, asked at first run: freelancer | agency | other. Shapes suggestions, never limits. */
  workKind: text("work_kind").$type<WorkKind>(),
  /** The fields it works in (lib/onboarding.ts WORK_FIELDS), main one first, up to 3. Projects will be shaped by it later. */
  workFields: text("work_fields").array().$type<WorkField[]>().notNull().default(sql`'{}'::text[]`),
  /** Their own words, when they picked "other". */
  workFieldOther: text("work_field_other"),
  /** How many people work in it (lib/onboarding.ts TEAM_SIZES); asked of agencies, "solo" for freelancers. */
  teamSize: text("team_size").$type<TeamSize>(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

/** A person's own preferences, the same in every workspace they're in (docs/tenancy.md). */
export const userSettings = pgTable("user_settings", {
  userId: uuid("user_id")
    .primaryKey()
    .references(() => users.id, { onDelete: "cascade" }),
  /** Google Calendar connection: the person's own calendar. The refresh token is encrypted. */
  googleRefreshToken: text("google_refresh_token"),
  googleEmail: text("google_email"),
  googleCalendarId: text("google_calendar_id").notNull().default("primary"),
  /** Focus: daily deep-work goal, whether weekends count, default block length. */
  focusGoalMinutes: integer("focus_goal_minutes").notNull().default(240),
  focusWeekdaysOnly: boolean("focus_weekdays_only").notNull().default(true),
  focusBlockMinutes: integer("focus_block_minutes").notNull().default(50),
  /** UI language (lib/i18n). Only "en" exists for now. */
  language: text("language").notNull().default("en"),
  /** "light" | "dark", or null to follow the device. The toggle still also remembers it in the browser. */
  theme: text("theme"),
  /** The AliOS buddy (components/buddy): when you met (friendship grows from here), calm mode, and its small memory. */
  buddyMetAt: timestamp("buddy_met_at", { withTimezone: true }),
  buddyCalm: boolean("buddy_calm").notNull().default(false),
  buddyMemory: jsonb("buddy_memory").$type<BuddyMemory>().notNull().default({}),
  /** The name you gave it; null is the default, Oli (lib/buddy/name.ts). */
  buddyName: text("buddy_name"),
  /** Oli's scenes (lib/buddy/scenes.ts): when each was shown, snoozed, turned off or done. */
  buddyScenes: jsonb("buddy_scenes").$type<SceneState>().notNull().default({}),
  /** Where the person is in first-run setup, the tour and the checklist (lib/onboarding.ts). */
  onboarding: jsonb("onboarding").$type<OnboardingState>().notNull().default({}),
  /** Their own sidebar: hidden items and order per group, keyed by href (lib/nav.ts applySidebarPrefs). */
  sidebar: jsonb("sidebar").$type<SidebarPrefs>().notNull().default({}),
  /** When they stopped trial and founder-price reminder emails (lib/email/unsubscribe.ts); null means they get them. */
  reminderEmailsOffAt: timestamp("reminder_emails_off_at", { withTimezone: true }),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export type WorkKind = "freelancer" | "agency" | "other";
export type WorkField =
  | "developer"
  | "uiux"
  | "graphic"
  | "video"
  | "film"
  | "photo"
  | "motion"
  | "3d"
  | "writer"
  | "marketing"
  | "consulting"
  | "translation"
  | "audio"
  | "architecture"
  | "other";
export type TeamSize = "solo" | "2-5" | "6-15" | "16-50" | "50+";

/** First-run progress. Dates are ISO strings. */
export type OnboardingState = {
  step?: string;
  skippedAt?: string;
  tourDoneAt?: string;
  /** Ended the tour before its last stop. */
  tourDismissedAt?: string;
  /** The tour stop they reached, so it resumes there. */
  tourStep?: string;
  checklistDismissedAt?: string;
  celebratedAt?: string;
  /** Setup items put off with "Later". */
  later?: string[];
};

/** A person's sidebar: hrefs they hid, and their order within each nav group. */
export type SidebarPrefs = { hidden?: string[]; order?: Record<string, string[]> };

/** What the buddy remembers about you. Nothing here is new data about your work, only its own milestones. */
export type BuddyMemory = { bestWin?: number; firstClientAt?: string; lastGreetedOn?: string; streak?: number };

export type UserSettings = typeof userSettings.$inferSelect;

export type RichDoc = { type: "doc"; content?: unknown[] };

export const templates = pgTable(
  "templates",
  {
    id: id(),
    workspaceId: workspaceRef(),
    ownerId: uuid("owner_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    kind: text("kind").notNull(), // proposal | contract | cahier | other
    language: text("language").notNull().default("fr"),
    name: text("name").notNull(),
    content: jsonb("content").$type<RichDoc>().notNull(),
    createdAt: createdAt(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("templates_ws_idx").on(t.workspaceId, t.kind)],
);

export const documents = pgTable(
  "documents",
  {
    id: id(),
    workspaceId: workspaceRef(),
    ownerId: uuid("owner_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    dealId: uuid("deal_id")
      .notNull()
      .references(() => deals.id, { onDelete: "cascade" }),
    templateId: uuid("template_id").references(() => templates.id, {
      onDelete: "set null",
    }),
    kind: text("kind").notNull(),
    language: text("language").notNull().default("fr"),
    title: text("title").notNull(),
    content: jsonb("content").$type<RichDoc>().notNull(),
    status: text("status").notNull().default("draft"), // draft | sent | accepted | signed | declined
    version: integer("version").notNull().default(1),
    sentAt: timestamp("sent_at", { withTimezone: true }),
    createdAt: createdAt(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("documents_ws_idx").on(t.workspaceId), index("documents_deal_idx").on(t.dealId)],
);

export const documentVersions = pgTable(
  "document_versions",
  {
    id: id(),
    workspaceId: workspaceRef(),
    documentId: uuid("document_id")
      .notNull()
      .references(() => documents.id, { onDelete: "cascade" }),
    version: integer("version").notNull(),
    title: text("title").notNull(),
    content: jsonb("content").$type<RichDoc>().notNull(),
    createdAt: createdAt(),
  },
  (t) => [index("document_versions_ws_idx").on(t.workspaceId), index("document_versions_doc_idx").on(t.documentId, t.version)],
);

/**
 * A file you uploaded: a client's spec, an old contract, a logo, a screenshot.
 * The bytes live in a private bucket (AliOS storage, or the workspace's own);
 * this row is what points to them.
 * It belongs to exactly one lead, project or client.
 */
export const attachments = pgTable(
  "attachments",
  {
    id: id(),
    workspaceId: workspaceRef(),
    ownerId: uuid("owner_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    dealId: uuid("deal_id").references(() => deals.id, { onDelete: "cascade" }),
    projectId: uuid("project_id").references(() => projects.id, { onDelete: "cascade" }),
    clientId: uuid("client_id").references(() => clients.id, { onDelete: "cascade" }),
    /** Raw footage, covers and B-roll of a content piece. */
    contentPieceId: uuid("content_piece_id").references((): AnyPgColumn => contentPieces.id, { onDelete: "cascade" }),
    /** The file a lead magnet hands out (a PDF guide, a template). */
    resourceId: uuid("resource_id").references((): AnyPgColumn => contentResources.id, { onDelete: "cascade" }),
    /** The object's key in the bucket: alios/<owner>/<leads|projects|clients|content|resources>/<record>/<random>-<name>. */
    key: text("storage_key").notNull(),
    /** A small WebP the browser made of an image before uploading it. */
    thumbKey: text("thumb_key"),
    bytes: integer("bytes").notNull(),
    width: integer("width"),
    height: integer("height"),
    /** The file's name as uploaded; renaming changes only this. */
    name: text("name").notNull(),
    mime: text("mime"),
    label: text("label").notNull().default("other"), // spec | brief | contract | design | asset | other
    /** Set on delete; the object leaves the bucket once Undo has passed (UNDO_GRACE_MS). */
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
    /**
     * Which bucket holds the bytes: AliOS storage, or the workspace's own
     * (workspace_storage). Each file says so itself, so a move between them can
     * stop and resume at any file (lib/storage-move.ts).
     */
    location: text("location").$type<FileLocation>().notNull().default("managed"),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex("attachments_key_idx").on(t.key),
    index("attachments_deal_idx").on(t.dealId),
    index("attachments_project_idx").on(t.projectId),
    index("attachments_client_idx").on(t.clientId),
    index("attachments_content_idx").on(t.contentPieceId),
    index("attachments_resource_idx").on(t.resourceId),
    index("attachments_ws_idx").on(t.workspaceId, t.createdAt),
    check(
      "attachments_one_owner",
      sql`num_nonnulls(${t.dealId}, ${t.projectId}, ${t.clientId}, ${t.contentPieceId}, ${t.resourceId}) = 1`,
    ),
  ],
);

export const FILE_LOCATIONS = ["managed", "own"] as const;
export type FileLocation = (typeof FILE_LOCATIONS)[number];
export const STORAGE_PROVIDERS = ["r2", "s3", "b2", "wasabi", "custom"] as const;
export type StorageProvider = (typeof STORAGE_PROVIDERS)[number];
/** moving_in: files are being copied into the bucket; active: all there; moving_out: copied back to AliOS storage, then the row goes. */
export type OwnStorageStatus = "moving_in" | "active" | "moving_out";

/**
 * The workspace's own S3-compatible bucket, when its owners or admins connect
 * one: files then live there, with no plan limit. Keys are encrypted with
 * APP_ENCRYPTION_KEY and never leave the server. One row per workspace.
 */
export const workspaceStorage = pgTable("workspace_storage", {
  workspaceId: uuid("workspace_id")
    .primaryKey()
    .references((): AnyPgColumn => workspaces.id, { onDelete: "cascade" }),
  provider: text("provider").$type<StorageProvider>().notNull(),
  /** The S3 endpoint, worked out from the provider when the form was saved. */
  endpoint: text("endpoint").notNull(),
  region: text("region").notNull(),
  bucket: text("bucket").notNull(),
  /** R2's account ID, kept so the form can show it again. */
  accountId: text("account_id"),
  accessKeyId: text("access_key_id").notNull(),
  secretAccessKey: text("secret_access_key").notNull(),
  /** The access key's last 4 characters, the only part ever shown again. */
  keyHint: text("key_hint").notNull(),
  status: text("status").$type<OwnStorageStatus>().notNull().default("moving_in"),
  /** Why the last move or check failed, in words to show; null when all is well. */
  lastError: text("last_error"),
  connectedBy: uuid("connected_by").references(() => users.id, { onDelete: "set null" }),
  connectedAt: timestamp("connected_at", { withTimezone: true }).notNull().defaultNow(),
  checkedAt: timestamp("checked_at", { withTimezone: true }),
});

export type WorkspaceStorage = typeof workspaceStorage.$inferSelect;

const money = (name: string) =>
  numeric(name, { precision: 14, scale: 2, mode: "number" });

export const milestones = pgTable(
  "milestones",
  {
    id: id(),
    workspaceId: workspaceRef(),
    dealId: uuid("deal_id")
      .notNull()
      .references(() => deals.id, { onDelete: "cascade" }),
    label: text("label").notNull(),
    amount: money("amount").notNull(),
    dueDate: date("due_date", { mode: "string" }),
    position: integer("position").notNull().default(0),
    invoiceId: uuid("invoice_id").references(() => invoices.id, {
      onDelete: "set null",
    }),
    createdAt: createdAt(),
  },
  (t) => [index("milestones_ws_idx").on(t.workspaceId), index("milestones_deal_idx").on(t.dealId)],
);

export type InvoiceLine = { description: string; quantity: number; unitPrice: number };

export const invoices = pgTable(
  "invoices",
  {
    id: id(),
    workspaceId: workspaceRef(),
    ownerId: uuid("owner_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    dealId: uuid("deal_id")
      .notNull()
      .references(() => deals.id, { onDelete: "cascade" }),
    number: text("number").notNull(),
    issueDate: date("issue_date", { mode: "string" }).notNull(),
    dueDate: date("due_date", { mode: "string" }),
    currency: text("currency").notNull(),
    lines: jsonb("lines").$type<InvoiceLine[]>().notNull().default([]),
    total: money("total").notNull().default(0),
    /** standard | deposit (facture d'acompte) | final (facture de solde) */
    kind: text("kind").notNull().default("standard"),
    /** The whole project's price, for deposit and final invoices. Never inferred from the deposit itself. */
    projectTotal: money("project_total"),
    status: text("status").notNull().default("draft"), // draft | sent | paid | void
    language: text("language").notNull().default("fr"),
    notes: text("notes"),
    /** The invoice template it was sent with (P4.2), so editing the template never changes an issued invoice. Null while a draft. */
    template: jsonb("template").$type<RichDoc>(),
    sentAt: timestamp("sent_at", { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex("invoices_ws_number_idx").on(t.workspaceId, t.number),
    index("invoices_deal_idx").on(t.dealId),
  ],
);

export const payments = pgTable(
  "payments",
  {
    id: id(),
    workspaceId: workspaceRef(),
    ownerId: uuid("owner_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    dealId: uuid("deal_id")
      .notNull()
      .references(() => deals.id, { onDelete: "cascade" }),
    invoiceId: uuid("invoice_id").references(() => invoices.id, {
      onDelete: "set null",
    }),
    retainerId: uuid("retainer_id").references(() => retainers.id, {
      onDelete: "set null",
    }),
    amount: money("amount").notNull(),
    currency: text("currency").notNull(),
    paidOn: date("paid_on", { mode: "string" }).notNull(),
    method: text("method"),
    note: text("note"),
    createdAt: createdAt(),
  },
  (t) => [
    index("payments_ws_idx").on(t.workspaceId, t.paidOn),
    index("payments_invoice_idx").on(t.invoiceId),
  ],
);

export const retainers = pgTable(
  "retainers",
  {
    id: id(),
    workspaceId: workspaceRef(),
    ownerId: uuid("owner_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    /** The client this is billed to. Null for your own: a product's subscribers, a domain you pay for. */
    dealId: uuid("deal_id").references(() => deals.id, { onDelete: "cascade" }),
    projectId: uuid("project_id").references((): AnyPgColumn => projects.id, { onDelete: "cascade" }),
    direction: text("direction").notNull().default("income"), // income | cost
    category: text("category"),
    label: text("label").notNull(),
    amount: money("amount").notNull(),
    currency: text("currency").notNull(),
    interval: text("interval").notNull().default("monthly"), // monthly | yearly
    nextDueDate: date("next_due_date", { mode: "string" }).notNull(),
    active: boolean("active").notNull().default(true),
    createdAt: createdAt(),
  },
  (t) => [index("retainers_ws_idx").on(t.workspaceId), index("retainers_project_idx").on(t.projectId)],
);

export const expenses = pgTable(
  "expenses",
  {
    id: id(),
    workspaceId: workspaceRef(),
    ownerId: uuid("owner_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    dealId: uuid("deal_id").references(() => deals.id, { onDelete: "set null" }),
    projectId: uuid("project_id").references((): AnyPgColumn => projects.id, { onDelete: "set null" }),
    label: text("label").notNull(),
    category: text("category"),
    amount: money("amount").notNull(),
    currency: text("currency").notNull(),
    spentOn: date("spent_on", { mode: "string" }).notNull(),
    createdAt: createdAt(),
  },
  (t) => [index("expenses_ws_idx").on(t.workspaceId, t.spentOn)],
);

/**
 * Client credentials. `secret` and `notes` are AES-256-GCM ciphertext
 * (lib/crypto.ts) and never leave the server unless revealed.
 */
export const vaultItems = pgTable(
  "vault_items",
  {
    id: id(),
    workspaceId: workspaceRef(),
    ownerId: uuid("owner_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    dealId: uuid("deal_id").references(() => deals.id, { onDelete: "set null" }),
    label: text("label").notNull(),
    kind: text("kind").notNull().default("Other"),
    url: text("url"),
    username: text("username"),
    secret: text("secret").notNull(),
    notes: text("notes"),
    lastRevealedAt: timestamp("last_revealed_at", { withTimezone: true }),
    /** When a domain or hosting plan renews. */
    renewsOn: date("renews_on", { mode: "string" }),
    createdAt: createdAt(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("vault_ws_idx").on(t.workspaceId, t.dealId)],
);

/** Every reveal, copy, change and delete in the vault. */
export const vaultLog = pgTable(
  "vault_log",
  {
    id: id(),
    workspaceId: workspaceRef(),
    ownerId: uuid("owner_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    itemId: uuid("item_id").references(() => vaultItems.id, { onDelete: "set null" }),
    itemLabel: text("item_label").notNull(),
    action: text("action").notNull(), // create | update | reveal | copy | delete | unlock
    createdAt: createdAt(),
  },
  (t) => [index("vault_log_ws_idx").on(t.workspaceId, t.createdAt)],
);

/** What a session was for: Client work, Content, Learning… Editable per owner. */
export const workTypes = pgTable(
  "work_types",
  {
    id: id(),
    workspaceId: workspaceRef(),
    ownerId: uuid("owner_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    /** A palette key, t1 to t8 (app/globals.css). */
    color: text("color").notNull().default("t1"),
    /** "client" or "content": picked automatically for sessions on a deal or a content piece. */
    role: text("role"),
    position: integer("position").notNull().default(0),
    archived: boolean("archived").notNull().default(false),
    createdAt: createdAt(),
  },
  (t) => [index("work_types_ws_idx").on(t.workspaceId, t.position)],
);

export const timeEntries = pgTable(
  "time_entries",
  {
    id: id(),
    workspaceId: workspaceRef(),
    ownerId: uuid("owner_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    dealId: uuid("deal_id").references(() => deals.id, { onDelete: "set null" }),
    projectId: uuid("project_id").references((): AnyPgColumn => projects.id, { onDelete: "set null" }),
    taskId: uuid("task_id").references(() => tasks.id, { onDelete: "set null" }),
    contentPieceId: uuid("content_piece_id").references(() => contentPieces.id, { onDelete: "set null" }),
    workTypeId: uuid("work_type_id").references(() => workTypes.id, { onDelete: "set null" }),
    /** "free" (plain timer) or "focus" (a countdown block). */
    mode: text("mode").notNull().default("free"),
    plannedMinutes: integer("planned_minutes"),
    /** The check after a session: 1 to 5, and how often it was broken. */
    focusScore: integer("focus_score"),
    interruptions: integer("interruptions"),
    description: text("description"),
    startedAt: timestamp("started_at", { withTimezone: true }).notNull(),
    /** Null while the timer is running. */
    endedAt: timestamp("ended_at", { withTimezone: true }),
    /** Set while the timer is paused. */
    pausedAt: timestamp("paused_at", { withTimezone: true }),
    /** Paused time already over, in ms. Not counted as work. */
    pausedMs: integer("paused_ms").notNull().default(0),
    createdAt: createdAt(),
  },
  (t) => [index("time_ws_idx").on(t.workspaceId, t.startedAt), index("time_deal_idx").on(t.dealId)],
);

export type WaitCardKind = "predict" | "review" | "plan" | "recall" | "read";
/** Something to do about the task while an AI works on it; `answer` is the person's one line. */
export type WaitCard = { kind: WaitCardKind; question: string; hint?: string | null; answer?: string | null };

/**
 * A stretch of a focus block spent waiting on an AI (Claude Code, through its
 * hooks, or a chat the person started by hand), with the cards to keep the
 * mind on the task meanwhile. Open while `endedAt` is null.
 */
export const focusWaits = pgTable(
  "focus_waits",
  {
    id: id(),
    workspaceId: workspaceRef(),
    ownerId: uuid("owner_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    timeEntryId: uuid("time_entry_id")
      .notNull()
      .references(() => timeEntries.id, { onDelete: "cascade" }),
    /** "claude-code" (hooks) or "manual" (the person pressed W). */
    source: text("source").notNull().default("claude-code"),
    cards: jsonb("cards").$type<WaitCard[]>().notNull().default([]),
    startedAt: timestamp("started_at", { withTimezone: true }).notNull().defaultNow(),
    endedAt: timestamp("ended_at", { withTimezone: true }),
  },
  (t) => [index("focus_waits_ws_idx").on(t.workspaceId, t.ownerId, t.startedAt)],
);

/**
 * Time a person actually spends in the app (P7.8), one row per person,
 * workspace and UTC day. The open tab pings /api/heartbeat about once a minute
 * while it's visible and in use; each ping at least PING_GAP apart adds a
 * minute (lib/activity-time.ts). Read by the admin console only as totals.
 */
export const activityDays = pgTable(
  "activity_days",
  {
    workspaceId: workspaceRef(),
    ownerId: uuid("owner_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    day: date("day").notNull(),
    activeMinutes: integer("active_minutes").notNull().default(0),
    lastPingAt: timestamp("last_ping_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.workspaceId, t.ownerId, t.day] }), index("activity_days_owner_idx").on(t.ownerId, t.day)],
);

/** A Reel, Short, carousel or post, from idea to published. */
export const contentPieces = pgTable(
  "content_pieces",
  {
    id: id(),
    workspaceId: workspaceRef(),
    /** Who it's assigned to (P3.4): a member of the workspace, or nobody. */
    assigneeId: uuid("assignee_id").references((): AnyPgColumn => users.id, { onDelete: "set null" }),
    ownerId: uuid("owner_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    hook: text("hook"),
    pillar: text("pillar"),
    format: text("format").notNull().default("Reel"),
    language: text("language").notNull().default("darija"),
    status: text("status").notNull().default("idea"),
    platforms: jsonb("platforms").$type<string[]>().notNull().default([]),
    scriptHook: text("script_hook"),
    scriptBody: text("script_body"),
    scriptCta: text("script_cta"),
    notes: text("notes"),
    scheduledFor: date("scheduled_for", { mode: "string" }),
    /** "HH:MM", local time, when it goes out on its scheduled day. */
    scheduledTime: text("scheduled_time"),
    publishedOn: date("published_on", { mode: "string" }),
    /** Link to the post per platform. */
    links: jsonb("links").$type<Record<string, string>>().notNull().default({}),
    /** shared: one caption everywhere. per_platform: `captions` holds one per platform. */
    captionMode: text("caption_mode").notNull().default("shared"),
    caption: text("caption"),
    captions: jsonb("captions").$type<Record<string, string>>().notNull().default({}),
    coverAttachmentId: uuid("cover_attachment_id").references((): AnyPgColumn => attachments.id, { onDelete: "set null" }),
    audio: text("audio"),
    onScreenText: text("on_screen_text"),
    shotList: jsonb("shot_list").$type<ShotItem[]>().notNull().default([]),
    /** Accounts tagged or invited as collaborators. */
    collab: text("collab"),
    /** The piece this one was repurposed from. */
    parentId: uuid("parent_id").references((): AnyPgColumn => contentPieces.id, { onDelete: "set null" }),
    series: text("series"),
    /** Set when the status becomes "rejected"; cleared when it leaves it. */
    rejectedReason: text("rejected_reason"),
    rejectedOn: date("rejected_on", { mode: "string" }),
    /*
     * Pipeline metadata (the Ideas log). All optional; enums are checked in lib/content.ts.
     */
    /** developers | business_owners | both */
    audience: text("audience"),
    /** wech | kifach | 3lach | chkoun: what / how / why / who of the 8-post rotation. */
    rotation: text("rotation"),
    /** e.g. decoder, myth-buster, tier list */
    angle: text("angle"),
    /** e.g. name-drop, number first, contrarian */
    hookType: text("hook_type"),
    /** winner_remix | comment | dm | objection | trend | calendar | own */
    source: text("source"),
    /** The audience signal the idea came from. */
    sourceSignalId: uuid("source_signal_id").references((): AnyPgColumn => contentSignals.id, { onDelete: "set null" }),
    /** 0 to 100. */
    score: integer("score"),
    /** e.g. {"hook":8,"specific":9,"stakes":7,"filmable":9,"fresh":10} */
    scoreBreakdown: jsonb("score_breakdown").$type<Record<string, number>>(),
    /** The evidence behind the idea. */
    why: text("why"),
    /** claude | me */
    proposedBy: text("proposed_by"),
    /** The weekly run that proposed it, e.g. 2026-W44. */
    runId: text("run_id"),
    /** Final video length in seconds, to turn watch time into a share. */
    durationSec: integer("duration_sec"),
    createdAt: createdAt(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("content_pieces_assignee_idx").on(t.workspaceId, t.assigneeId), 
    index("content_ws_idx").on(t.workspaceId, t.status),
    index("content_parent_idx").on(t.parentId),
    index("content_run_idx").on(t.workspaceId, t.runId),
    check("content_score_range", sql`${t.score} between 0 and 100`),
  ],
);

export type ShotItem = { text: string; done: boolean };
export type CtaCounts = { comments?: number; dms?: number; clicks?: number; follows?: number };

/** What a call to action hands out: a guide, a template, a link. Reused across posts. */
export const contentResources = pgTable(
  "content_resources",
  {
    id: id(),
    workspaceId: workspaceRef(),
    ownerId: uuid("owner_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    kind: text("kind").notNull().default("link"), // file | link | notion | template | course | other
    url: text("url"),
    description: text("description"),
    archivedAt: timestamp("archived_at", { withTimezone: true }),
    createdAt: createdAt(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("content_resources_ws_idx").on(t.workspaceId)],
);

/** One thing a piece asks the viewer to do. A piece has several, in order; one is primary. */
export const contentCtas = pgTable(
  "content_ctas",
  {
    id: id(),
    workspaceId: workspaceRef(),
    pieceId: uuid("piece_id")
      .notNull()
      .references(() => contentPieces.id, { onDelete: "cascade" }),
    position: integer("position").notNull().default(0),
    isPrimary: boolean("is_primary").notNull().default(false),
    type: text("type").notNull(), // see CTA_TYPES in lib/content.ts
    /** The word people comment or DM. */
    keyword: text("keyword"),
    /** The line said on camera; the script's call to action is made of these. */
    spoken: text("spoken"),
    onScreen: text("on_screen"),
    inCaption: text("in_caption"),
    resourceId: uuid("resource_id").references(() => contentResources.id, { onDelete: "set null" }),
    targetUrl: text("target_url"),
    targetPieceId: uuid("target_piece_id").references((): AnyPgColumn => contentPieces.id, { onDelete: "set null" }),
    /** The message sent back in DM, to paste into Zamili or send by hand. */
    dmReply: text("dm_reply"),
    triggerTool: text("trigger_tool"), // zamili | manychat | manual | other
    flowReady: boolean("flow_ready").notNull().default(false),
    counts: jsonb("counts").$type<CtaCounts>().notNull().default({}),
    createdAt: createdAt(),
  },
  (t) => [index("content_ctas_ws_idx").on(t.workspaceId), index("content_ctas_piece_idx").on(t.pieceId, t.position), index("content_ctas_resource_idx").on(t.resourceId)],
);

/** Hook variants of a piece (one chosen), and the bank of hooks not tied to a piece. */
export const contentHooks = pgTable(
  "content_hooks",
  {
    id: id(),
    workspaceId: workspaceRef(),
    ownerId: uuid("owner_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    pieceId: uuid("piece_id").references(() => contentPieces.id, { onDelete: "set null" }),
    text: text("text").notNull(),
    style: text("style"), // see HOOK_STYLES
    chosen: boolean("chosen").notNull().default(false),
    createdAt: createdAt(),
  },
  (t) => [index("content_hooks_ws_idx").on(t.workspaceId), index("content_hooks_piece_idx").on(t.pieceId)],
);

/** A script skeleton or a set of CTAs, to start a piece from. */
export const contentTemplates = pgTable(
  "content_templates",
  {
    id: id(),
    workspaceId: workspaceRef(),
    ownerId: uuid("owner_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    kind: text("kind").notNull(), // script | cta_set
    name: text("name").notNull(),
    format: text("format"),
    scriptHook: text("script_hook"),
    scriptBody: text("script_body"),
    ctas: jsonb("ctas").$type<CtaPreset[]>().notNull().default([]),
    createdAt: createdAt(),
  },
  (t) => [index("content_templates_ws_idx").on(t.workspaceId, t.kind)],
);

export type CtaPreset = {
  type: string;
  keyword?: string | null;
  spoken?: string | null;
  onScreen?: string | null;
  inCaption?: string | null;
  resourceId?: string | null;
  targetUrl?: string | null;
  dmReply?: string | null;
  triggerTool?: string | null;
  isPrimary?: boolean;
};

/** Numbers at a moment (24h, 7 days…), so growth can be seen. The latest also fill content_stats. */
export const contentStatSnapshots = pgTable(
  "content_stat_snapshots",
  {
    id: id(),
    workspaceId: workspaceRef(),
    pieceId: uuid("piece_id")
      .notNull()
      .references(() => contentPieces.id, { onDelete: "cascade" }),
    platform: text("platform").notNull(),
    label: text("label").notNull().default("custom"), // 24h | 7d | 30d | custom
    takenAt: timestamp("taken_at", { withTimezone: true }).notNull().defaultNow(),
    views: integer("views").notNull().default(0),
    reach: integer("reach").notNull().default(0),
    likes: integer("likes").notNull().default(0),
    comments: integer("comments").notNull().default(0),
    saves: integer("saves").notNull().default(0),
    shares: integer("shares").notNull().default(0),
    follows: integer("follows").notNull().default(0),
    /** Average share of the video watched, 0 to 100. */
    avgWatchPct: integer("avg_watch_pct"),
  },
  (t) => [index("content_stat_snapshots_ws_idx").on(t.workspaceId), index("content_snapshots_piece_idx").on(t.pieceId, t.takenAt)],
);

export const scriptVersions = pgTable(
  "script_versions",
  {
    id: id(),
    workspaceId: workspaceRef(),
    pieceId: uuid("piece_id")
      .notNull()
      .references(() => contentPieces.id, { onDelete: "cascade" }),
    scriptHook: text("script_hook"),
    scriptBody: text("script_body"),
    scriptCta: text("script_cta"),
    createdAt: createdAt(),
  },
  (t) => [index("script_versions_ws_idx").on(t.workspaceId), index("script_versions_piece_idx").on(t.pieceId, t.createdAt)],
);

/** Latest numbers for one piece on one platform, entered by hand. */
export const contentStats = pgTable(
  "content_stats",
  {
    id: id(),
    workspaceId: workspaceRef(),
    pieceId: uuid("piece_id")
      .notNull()
      .references(() => contentPieces.id, { onDelete: "cascade" }),
    platform: text("platform").notNull(),
    views: integer("views").notNull().default(0),
    likes: integer("likes").notNull().default(0),
    comments: integer("comments").notNull().default(0),
    saves: integer("saves").notNull().default(0),
    shares: integer("shares").notNull().default(0),
    follows: integer("follows").notNull().default(0),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("content_stats_ws_idx").on(t.workspaceId), uniqueIndex("content_stats_piece_platform_idx").on(t.pieceId, t.platform)],
);

/** Patterns found in the real numbers, replaced weekly by the pipeline. The newest snapshot is the current one. */
export const contentWinsSnapshots = pgTable(
  "content_wins_snapshots",
  {
    id: id(),
    workspaceId: workspaceRef(),
    ownerId: uuid("owner_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    windowStart: date("window_start", { mode: "string" }).notNull(),
    windowEnd: date("window_end", { mode: "string" }).notNull(),
    postsAnalyzed: integer("posts_analyzed").notNull().default(0),
    /** The account's median per metric, e.g. {"share_rate":0.012,"save_rate":0.018,"hold":0.41}. */
    baseline: jsonb("baseline").$type<Record<string, number>>().notNull().default({}),
    summaryMd: text("summary_md"),
    createdAt: createdAt(),
  },
  (t) => [index("content_wins_ws_idx").on(t.workspaceId, t.createdAt)],
);

/** One pattern in a snapshot: posts sharing a trait, and how they did against the baseline. */
export const contentWinsFindings = pgTable(
  "content_wins_findings",
  {
    id: id(),
    workspaceId: workspaceRef(),
    snapshotId: uuid("snapshot_id")
      .notNull()
      .references(() => contentWinsSnapshots.id, { onDelete: "cascade" }),
    position: integer("position").notNull().default(0),
    /** hook_type | angle | rotation | audience | format | length_bucket | topic | cta | other */
    dimension: text("dimension").notNull(),
    value: text("value").notNull(),
    /** share_rate | save_rate | comment_rate | follow_rate | hold | views */
    metric: text("metric").notNull(),
    groupMedian: real("group_median"),
    /** Group median divided by the baseline: 2.1 reads "2.1× median". */
    lift: real("lift").notNull(),
    n: integer("n").notNull(),
    /** low | medium | high */
    confidence: text("confidence").notNull(),
    /** make_more | test | stop */
    verdict: text("verdict").notNull(),
    note: text("note"),
    examplePieceIds: jsonb("example_piece_ids").$type<string[]>().notNull().default([]),
  },
  (t) => [index("content_wins_findings_ws_idx").on(t.workspaceId), index("content_wins_findings_snapshot_idx").on(t.snapshotId, t.position)],
);

/** Real questions and objections from the audience. No usernames or profile links are kept. */
export const contentSignals = pgTable(
  "content_signals",
  {
    id: id(),
    workspaceId: workspaceRef(),
    ownerId: uuid("owner_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    text: text("text").notNull(),
    /** question | objection | request | pain | praise | other */
    kind: text("kind").notNull().default("question"),
    /** ig_comment | ig_dm | tiktok_comment | other */
    source: text("source").notNull(),
    /** The post it was found on. */
    pieceId: uuid("piece_id").references((): AnyPgColumn => contentPieces.id, { onDelete: "set null" }),
    /** e.g. the Instagram comment id, so imports skip what they already brought in. */
    externalId: text("external_id"),
    timesSeen: integer("times_seen").notNull().default(1),
    /** new | used | dismissed */
    status: text("status").notNull().default("new"),
    /** The idea it turned into. */
    usedInPieceId: uuid("used_in_piece_id").references((): AnyPgColumn => contentPieces.id, { onDelete: "set null" }),
    seenOn: date("seen_on", { mode: "string" }),
    createdAt: createdAt(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("content_signals_external_idx").on(t.workspaceId, t.source, t.externalId),
    index("content_signals_ws_idx").on(t.workspaceId, t.status, t.timesSeen),
  ],
);

/**
 * Personal access tokens for the MCP endpoint (Claude Desktop / Claude Code).
 * Only a SHA-256 hash is stored; the token is shown once when created.
 */
export const apiTokens = pgTable(
  "api_tokens",
  {
    id: id(),
    workspaceId: workspaceRef(),
    ownerId: uuid("owner_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    tokenHash: text("token_hash").notNull(),
    /** First characters, to recognise a token in the list. */
    prefix: text("prefix").notNull(),
    lastUsedAt: timestamp("last_used_at", { withTimezone: true }),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    /** Set for tokens issued through OAuth (claude.ai connectors): the client, its refresh token and the expiry. */
    oauthClientId: text("oauth_client_id"),
    refreshHash: text("refresh_hash"),
    /** The refresh token before the current one: seeing it again means a copy is in other hands. */
    previousRefreshHash: text("previous_refresh_hash"),
    refreshedAt: timestamp("refreshed_at", { withTimezone: true }),
    refreshExpiresAt: timestamp("refresh_expires_at", { withTimezone: true }),
    expiresAt: timestamp("expires_at", { withTimezone: true }),
    /** What the token may do over MCP: read | write | delete. */
    scopes: text("scopes").array().notNull().default(sql`'{read,write}'::text[]`),
    /** Which assistant uses it ("Claude", "ChatGPT"), shown on its changes. */
    clientLabel: text("client_label"),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex("api_tokens_hash_idx").on(t.tokenHash),
    uniqueIndex("api_tokens_refresh_idx").on(t.refreshHash),
    index("api_tokens_previous_refresh_idx").on(t.previousRefreshHash),
    index("api_tokens_ws_idx").on(t.workspaceId, t.ownerId),
  ],
);

/** OAuth clients registered through Dynamic Client Registration (claude.ai, MCP Inspector). */
export const oauthClients = pgTable("oauth_clients", {
  id: id(),
  clientId: text("client_id").notNull().unique(),
  name: text("name").notNull(),
  redirectUris: jsonb("redirect_uris").$type<string[]>().notNull(),
  createdAt: createdAt(),
});

/** Authorization codes waiting to be exchanged. Single use, a few minutes long. */
export const oauthCodes = pgTable(
  "oauth_codes",
  {
    id: id(),
    workspaceId: workspaceRef(),
    codeHash: text("code_hash").notNull(),
    clientId: text("client_id").notNull(),
    ownerId: uuid("owner_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    redirectUri: text("redirect_uri").notNull(),
    codeChallenge: text("code_challenge").notNull(),
    /** The scopes allowed on the consent screen, passed on to the token. */
    scopes: text("scopes").array().notNull().default(sql`'{read,write}'::text[]`),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    usedAt: timestamp("used_at", { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [index("oauth_codes_ws_idx").on(t.workspaceId), uniqueIndex("oauth_codes_hash_idx").on(t.codeHash)],
);

export type ApiToken = typeof apiTokens.$inferSelect;
export type ContentPiece = typeof contentPieces.$inferSelect;
export type ContentStat = typeof contentStats.$inferSelect;
export type ContentCta = typeof contentCtas.$inferSelect;
export type ContentResource = typeof contentResources.$inferSelect;
export type ContentHook = typeof contentHooks.$inferSelect;
export type ContentTemplate = typeof contentTemplates.$inferSelect;
export type ContentStatSnapshot = typeof contentStatSnapshots.$inferSelect;
export type ContentWinsSnapshot = typeof contentWinsSnapshots.$inferSelect;
export type ContentWinsFinding = typeof contentWinsFindings.$inferSelect;
export type ContentSignal = typeof contentSignals.$inferSelect;
export type VaultItem = typeof vaultItems.$inferSelect;
export type TimeEntry = typeof timeEntries.$inferSelect;
export type FocusWait = typeof focusWaits.$inferSelect;
export type Settings = typeof settings.$inferSelect;
export type Template = typeof templates.$inferSelect;
export type Document = typeof documents.$inferSelect;
export type Attachment = typeof attachments.$inferSelect;
export type Milestone = typeof milestones.$inferSelect;
export type Invoice = typeof invoices.$inferSelect;
export type Payment = typeof payments.$inferSelect;
export type Retainer = typeof retainers.$inferSelect;
export type Expense = typeof expenses.$inferSelect;
export type User = typeof users.$inferSelect;
export type Client = typeof clients.$inferSelect;
export type Deal = typeof deals.$inferSelect;
export type Activity = typeof activities.$inferSelect;
export type Meeting = typeof meetings.$inferSelect;
export type Decision = typeof decisions.$inferSelect;
export type Task = typeof tasks.$inferSelect;
export type Goal = typeof goals.$inferSelect;
export type Review = typeof reviews.$inferSelect;

/** The end-of-day check-in: energy, mood, one win, one idea. One per day. */
export const checkins = pgTable(
  "checkins",
  {
    id: id(),
    workspaceId: workspaceRef(),
    ownerId: uuid("owner_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    date: date("date", { mode: "string" }).notNull(),
    energy: integer("energy").notNull(),
    mood: text("mood"),
    win: text("win"),
    idea: text("idea"),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("checkins_ws_date_idx").on(t.workspaceId, t.ownerId, t.date)],
);

export type WorkType = typeof workTypes.$inferSelect;
export type Checkin = typeof checkins.$inferSelect;

/**
 * A reusable process: ordered stages, each with a starter checklist. A project
 * copies its template when created, then owns that copy.
 */
export const processTemplates = pgTable(
  "process_templates",
  {
    id: id(),
    workspaceId: workspaceRef(),
    ownerId: uuid("owner_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    kind: text("kind").notNull().default("other"), // product | ops | client | other
    description: text("description"),
    position: integer("position").notNull().default(0),
    createdAt: createdAt(),
  },
  (t) => [index("process_templates_ws_idx").on(t.workspaceId)],
);

export const templateStages = pgTable(
  "template_stages",
  {
    id: id(),
    workspaceId: workspaceRef(),
    templateId: uuid("template_id")
      .notNull()
      .references(() => processTemplates.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    position: integer("position").notNull().default(0),
  },
  (t) => [index("template_stages_ws_idx").on(t.workspaceId), index("template_stages_template_idx").on(t.templateId, t.position)],
);

/**
 * A workspace's lead pipeline (P4.3): one row per stage, open ones in order,
 * then Won, On hold and Lost (kind). A workspace with no rows uses
 * DEFAULT_PIPELINE (lib/stages.ts); the first edit writes all of them.
 * deals.stage holds the key, which never changes once made.
 */
/** A field a workspace adds to its clients or projects (P4.4). Values live in each record's `custom` column. */
export const customFields = pgTable(
  "custom_fields",
  {
    id: id(),
    workspaceId: workspaceRef(),
    entity: text("entity").notNull(), // client | project
    label: text("label").notNull(),
    kind: text("kind").notNull(), // text | number | date | select
    /** The choices of a select field. */
    options: jsonb("options").$type<string[]>().notNull().default([]),
    /** Shown in the clients or projects list, not only on the record. */
    inList: boolean("in_list").notNull().default(true),
    position: integer("position").notNull().default(0),
    createdAt: createdAt(),
  },
  (t) => [index("custom_fields_ws_idx").on(t.workspaceId, t.entity, t.position)],
);
/** A record's custom values: text, ISO date or select choice as strings, numbers as numbers. */
export type CustomValues = Record<string, string | number>;

export const pipelineStages = pgTable(
  "pipeline_stages",
  {
    id: id(),
    workspaceId: workspaceRef(),
    key: text("key").notNull(),
    label: text("label").notNull(),
    kind: text("kind").notNull().default("open"), // open | won | on_hold | lost
    /** Chance of closing, in percent, to weight pipeline value. */
    chance: integer("chance").notNull().default(0),
    position: integer("position").notNull().default(0),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("pipeline_stages_ws_key_idx").on(t.workspaceId, t.key), index("pipeline_stages_ws_idx").on(t.workspaceId, t.position)],
);

export const templateStageTasks = pgTable(
  "template_stage_tasks",
  {
    id: id(),
    workspaceId: workspaceRef(),
    stageId: uuid("stage_id")
      .notNull()
      .references(() => templateStages.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    priority: text("priority").notNull().default("medium"),
    /** Due this many days after the stage is entered. Null: no due date. */
    dueOffsetDays: integer("due_offset_days"),
    position: integer("position").notNull().default(0),
  },
  (t) => [index("template_stage_tasks_ws_idx").on(t.workspaceId), index("template_stage_tasks_stage_idx").on(t.stageId, t.position)],
);

/** Anything I run: my own products, business operations, goals, client delivery. */
export const projects = pgTable(
  "projects",
  {
    id: id(),
    workspaceId: workspaceRef(),
    /** Who it's assigned to (P3.4): a member of the workspace, or nobody. */
    assigneeId: uuid("assignee_id").references((): AnyPgColumn => users.id, { onDelete: "set null" }),
    ownerId: uuid("owner_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    kind: text("kind").notNull().default("product"), // product | ops | client | other
    /** Custom field values (P4.4), by custom_fields.id. */
    custom: jsonb("custom").$type<CustomValues>().notNull().default({}),
    status: text("status").notNull().default("planning"), // planning | in_progress | on_hold | done (Delivered) | maintenance | archived
    currentStageId: uuid("current_stage_id").references((): AnyPgColumn => projectStages.id, { onDelete: "set null" }),
    templateId: uuid("template_id").references(() => processTemplates.id, { onDelete: "set null" }),
    description: text("description"),
    startDate: date("start_date", { mode: "string" }),
    deadline: date("deadline", { mode: "string" }),
    currency: text("currency").notNull().default("DZD"),
    budget: money("budget"),
    estimateHours: integer("estimate_hours"),
    repoUrl: text("repo_url"),
    prodUrl: text("prod_url"),
    /** The client this job is for. Null for your own products and goals. */
    clientId: uuid("client_id").references((): AnyPgColumn => clients.id, { onDelete: "set null" }),
    /** What the client pays for the job, in `currency`. (`budget` is the spending limit.) */
    price: money("price"),
    stagingUrl: text("staging_url"),
    stack: text("stack"),
    hosting: text("hosting"),
    domain: text("domain"),
    domainRenewal: date("domain_renewal", { mode: "string" }),
    techNotes: text("tech_notes"),
    position: integer("position").notNull().default(0),
    createdAt: createdAt(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("projects_assignee_idx").on(t.workspaceId, t.assigneeId), index("projects_ws_status_idx").on(t.workspaceId, t.status), index("projects_client_idx").on(t.clientId)],
);

/** A project's own copy of its process stages. */
export const projectStages = pgTable(
  "project_stages",
  {
    id: id(),
    workspaceId: workspaceRef(),
    projectId: uuid("project_id")
      .notNull()
      .references((): AnyPgColumn => projects.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    position: integer("position").notNull().default(0),
    /** The template stage it came from, to add its checklist when entered. */
    templateStageId: uuid("template_stage_id").references(() => templateStages.id, { onDelete: "set null" }),
    enteredAt: timestamp("entered_at", { withTimezone: true }),
    completedAt: timestamp("completed_at", { withTimezone: true }),
  },
  (t) => [index("project_stages_ws_idx").on(t.workspaceId), index("project_stages_project_idx").on(t.projectId, t.position)],
);

/** Income from a project that isn't invoiced to a client: sales, subscriptions. */
export const projectRevenue = pgTable(
  "project_revenue",
  {
    id: id(),
    workspaceId: workspaceRef(),
    ownerId: uuid("owner_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    projectId: uuid("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    amount: money("amount").notNull(),
    currency: text("currency").notNull(),
    receivedOn: date("received_on", { mode: "string" }).notNull(),
    kind: text("kind").notNull().default("one_off"), // one_off | subscription
    note: text("note"),
    createdAt: createdAt(),
  },
  (t) => [index("project_revenue_ws_idx").on(t.workspaceId), index("project_revenue_project_idx").on(t.projectId, t.receivedOn)],
);

export const projectActivity = pgTable(
  "project_activity",
  {
    id: id(),
    workspaceId: workspaceRef(),
    projectId: uuid("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    kind: text("kind").notNull(), // created | stage | status | note | rule | revenue
    /** Who did it (P3.7). Null: AliOS itself (a rule), or an entry from before actors were recorded. */
    actorId: uuid("actor_id").references(() => users.id, { onDelete: "set null" }),
    body: text("body").notNull(),
    createdAt: createdAt(),
  },
  (t) => [index("project_activity_ws_idx").on(t.workspaceId), index("project_activity_project_idx").on(t.projectId, t.createdAt)],
);

export type ProcessTemplate = typeof processTemplates.$inferSelect;
export type TemplateStage = typeof templateStages.$inferSelect;
export type TemplateStageTask = typeof templateStageTasks.$inferSelect;
export type Project = typeof projects.$inferSelect;
export type ProjectStage = typeof projectStages.$inferSelect;
export type ProjectRevenue = typeof projectRevenue.$inferSelect;
export type ProjectActivity = typeof projectActivity.$inferSelect;

/**
 * "When this happens, if that's true, do these things." A rule belongs to a
 * process template (copied to each new project) or to one project.
 */
export const projectRules = pgTable(
  "project_rules",
  {
    id: id(),
    workspaceId: workspaceRef(),
    ownerId: uuid("owner_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    projectId: uuid("project_id").references(() => projects.id, { onDelete: "cascade" }),
    templateId: uuid("template_id").references(() => processTemplates.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    enabled: boolean("enabled").notNull().default(true),
    trigger: jsonb("trigger").$type<RuleTrigger>().notNull(),
    conditions: jsonb("conditions").$type<RuleConditions>().notNull().default({}),
    actions: jsonb("actions").$type<RuleAction[]>().notNull().default([]),
    lastFiredAt: timestamp("last_fired_at", { withTimezone: true }),
    position: integer("position").notNull().default(0),
    createdAt: createdAt(),
  },
  (t) => [index("project_rules_ws_idx").on(t.workspaceId), index("project_rules_project_idx").on(t.projectId), index("project_rules_template_idx").on(t.templateId)],
);

/** Each time a rule fired. The event key makes a rule fire once per event. */
export const ruleRuns = pgTable(
  "rule_runs",
  {
    id: id(),
    workspaceId: workspaceRef(),
    ruleId: uuid("rule_id")
      .notNull()
      .references(() => projectRules.id, { onDelete: "cascade" }),
    projectId: uuid("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    eventKey: text("event_key").notNull(),
    /** What it did, in words. */
    result: text("result").notNull().default(""),
    firedAt: timestamp("fired_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("rule_runs_ws_idx").on(t.workspaceId), uniqueIndex("rule_runs_rule_event_idx").on(t.ruleId, t.eventKey), index("rule_runs_project_idx").on(t.projectId, t.firedAt)],
);

/** In-app alerts, from rules and reminders. */
export const notifications = pgTable(
  "notifications",
  {
    id: id(),
    workspaceId: workspaceRef(),
    ownerId: uuid("owner_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    projectId: uuid("project_id").references(() => projects.id, { onDelete: "cascade" }),
    /** rule | followup | invoice | retainer | deadline | renewal | meeting */
    kind: text("kind").notNull().default("rule"),
    /** Due-date reminders: one per thing per due date. Null for rule alerts. */
    dedupeKey: text("dedupe_key"),
    title: text("title").notNull(),
    body: text("body"),
    href: text("href"),
    readAt: timestamp("read_at", { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [
    index("notifications_ws_idx").on(t.workspaceId, t.ownerId, t.readAt, t.createdAt),
    uniqueIndex("notifications_dedupe_idx").on(t.workspaceId, t.ownerId, t.dedupeKey),
  ],
);

/**
 * Every change an assistant made over MCP, with what it replaced, so it can be
 * reviewed and undone from Settings → AI connections.
 */
export const aiChanges = pgTable(
  "ai_changes",
  {
    id: id(),
    workspaceId: workspaceRef(),
    ownerId: uuid("owner_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    tokenId: uuid("token_id").references(() => apiTokens.id, { onDelete: "set null" }),
    /** "Claude", "ChatGPT"… */
    clientLabel: text("client_label").notNull(),
    tool: text("tool").notNull(),
    /** task | meeting | decision | goal | review | time_entry | lead | lead_note | project | project_note | document | content | signal | what_wins */
    entityKind: text("entity_kind").notNull(),
    entityId: uuid("entity_id"),
    /** create | update | delete */
    action: text("action").notNull(),
    /** The changed fields as they were (update), or the whole row (delete). */
    before: jsonb("before").$type<Record<string, unknown>>(),
    /** The changed fields as they became (update), or the whole row (create). */
    after: jsonb("after").$type<Record<string, unknown>>(),
    summary: text("summary").notNull(),
    /** Set when undone; the row stays as history. */
    undoneAt: timestamp("undone_at", { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [index("ai_changes_ws_idx").on(t.workspaceId, t.createdAt)],
);

export type ProjectRule = typeof projectRules.$inferSelect;
export type RuleRun = typeof ruleRuns.$inferSelect;
export type Notification = typeof notifications.$inferSelect;
export type AiChange = typeof aiChanges.$inferSelect;

/**
 * A named sign-up link for a campaign, a creator or an event (launch B5):
 * /r/<slug>. Its offer applies at sign-up, labelled for Oli's announcement, and
 * an affiliate (any account) may earn commissionPct of the payments that follow.
 */
export const campaignLinks = pgTable("campaign_links", {
  id: id(),
  /** Lower case letters, digits and dashes: /r/dm, /r/sara-design. */
  slug: text("slug").notNull().unique(),
  /** Shown to the new person: "from {label}". */
  label: text("label").notNull(),
  offerId: uuid("offer_id").references(() => offers.id),
  affiliateUserId: uuid("affiliate_user_id").references(() => users.id, { onDelete: "set null" }),
  commissionPct: integer("commission_pct").notNull().default(0),
  /** Null: no limit. */
  maxUses: integer("max_uses"),
  uses: integer("uses").notNull().default(0),
  expiresAt: timestamp("expires_at", { withTimezone: true }),
  disabledAt: timestamp("disabled_at", { withTimezone: true }),
  createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
  createdAt: createdAt(),
});
export type CampaignLink = typeof campaignLinks.$inferSelect;

/** Lifecycle emails sent (launch B8): one row per person and kind, so the cron never sends one twice. */
export const lifecycleEmails = pgTable(
  "lifecycle_emails",
  {
    id: id(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    /** trial-3d, trial-1d, founder-28dec, founder-31dec, locked, and welcome (lib/auth-emails.ts) */
    kind: text("kind").notNull(),
    sentAt: timestamp("sent_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("lifecycle_emails_user_kind_idx").on(t.userId, t.kind)],
);

/**
 * A plan limit someone ran into (admin C2): which workspace, which limit and on
 * which plan, when. The console counts how many Solo trials hit 3 projects and
 * what they did next. The service's record: no workspace content.
 */
export const limitHits = pgTable(
  "limit_hits",
  {
    id: id(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    /** Who tried, and who pays for the workspace. */
    userId: uuid("user_id").references(() => users.id, { onDelete: "set null" }),
    payerId: uuid("payer_id").references(() => users.id, { onDelete: "set null" }),
    /** projects | storage | seats */
    limit: text("limit").notNull(),
    /** The plan id it ran on, or "trial". */
    plan: text("plan").notNull(),
    at: timestamp("at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("limit_hits_at_idx").on(t.at), index("limit_hits_payer_idx").on(t.payerId, t.limit)],
);

/**
 * Feedback someone sent the service (2026-12-07): an idea, a problem, other, or
 * just a score from Oli's card. Sent to the service's admins, not workspace
 * content: workspace_id is only where it was sent from.
 */
export const feedback = pgTable(
  "feedback",
  {
    id: id(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    workspaceId: uuid("workspace_id").references(() => workspaces.id, { onDelete: "set null" }),
    /** idea | problem | other | score (a face with no words) */
    kind: text("kind").notNull(),
    /** 1 (very bad) to 5 (great); optional from the menu. */
    score: integer("score"),
    body: text("body"),
    /** oli | menu */
    source: text("source").notNull(),
    /** Where and on what it was sent: path (no query), browser, screen, version, locale. */
    context: jsonb("context").$type<FeedbackContext>().notNull().default({}),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("feedback_created_idx").on(t.createdAt), index("feedback_user_idx").on(t.userId, t.createdAt)],
);

export type FeedbackContext = { path?: string; userAgent?: string; viewport?: string; appVersion?: string; locale?: string };
