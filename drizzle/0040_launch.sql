SET LOCAL app.bypass_rls = 'on';--> statement-breakpoint
CREATE TABLE "campaign_links" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"slug" text NOT NULL,
	"label" text NOT NULL,
	"offer_id" uuid,
	"affiliate_user_id" uuid,
	"commission_pct" integer DEFAULT 0 NOT NULL,
	"max_uses" integer,
	"uses" integer DEFAULT 0 NOT NULL,
	"expires_at" timestamp with time zone,
	"disabled_at" timestamp with time zone,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "campaign_links_slug_unique" UNIQUE("slug")
);
--> statement-breakpoint
CREATE TABLE "lifecycle_emails" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"sent_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "referral_credits" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"referrer_id" uuid NOT NULL,
	"referral_id" uuid NOT NULL,
	"payment_id" uuid NOT NULL,
	"amount" integer NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"flag_reason" text,
	"available_at" timestamp with time zone NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"checkout_id" uuid,
	"used_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "referral_credits_referral_id_unique" UNIQUE("referral_id")
);
--> statement-breakpoint
ALTER TABLE "commissions" ALTER COLUMN "promo_code_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "commissions" ADD COLUMN "campaign_link_id" uuid;--> statement-breakpoint
ALTER TABLE "offer_redemptions" ADD COLUMN "source_label" text;--> statement-breakpoint
ALTER TABLE "offer_redemptions" ADD COLUMN "seen_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "subscriptions" ADD COLUMN "custom_price_plan" text;--> statement-breakpoint
ALTER TABLE "subscriptions" ADD COLUMN "founder_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "signup_source" text;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "intended_plan" text;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "intended_period" text;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "signup_utm" jsonb;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "signup_fingerprint" text;--> statement-breakpoint
ALTER TABLE "campaign_links" ADD CONSTRAINT "campaign_links_offer_id_offers_id_fk" FOREIGN KEY ("offer_id") REFERENCES "public"."offers"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "campaign_links" ADD CONSTRAINT "campaign_links_affiliate_user_id_users_id_fk" FOREIGN KEY ("affiliate_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "campaign_links" ADD CONSTRAINT "campaign_links_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "lifecycle_emails" ADD CONSTRAINT "lifecycle_emails_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "referral_credits" ADD CONSTRAINT "referral_credits_referrer_id_users_id_fk" FOREIGN KEY ("referrer_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "referral_credits" ADD CONSTRAINT "referral_credits_referral_id_referrals_id_fk" FOREIGN KEY ("referral_id") REFERENCES "public"."referrals"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "referral_credits" ADD CONSTRAINT "referral_credits_payment_id_billing_payments_id_fk" FOREIGN KEY ("payment_id") REFERENCES "public"."billing_payments"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "referral_credits" ADD CONSTRAINT "referral_credits_checkout_id_billing_checkouts_id_fk" FOREIGN KEY ("checkout_id") REFERENCES "public"."billing_checkouts"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "lifecycle_emails_user_kind_idx" ON "lifecycle_emails" USING btree ("user_id","kind");--> statement-breakpoint
CREATE INDEX "referral_credits_referrer_idx" ON "referral_credits" USING btree ("referrer_id","status");--> statement-breakpoint
CREATE INDEX "referral_credits_status_idx" ON "referral_credits" USING btree ("status","available_at");--> statement-breakpoint
ALTER TABLE "commissions" ADD CONSTRAINT "commissions_campaign_link_id_campaign_links_id_fk" FOREIGN KEY ("campaign_link_id") REFERENCES "public"."campaign_links"("id") ON DELETE no action ON UPDATE no action;;--> statement-breakpoint
-- A commission comes from a promo code or a campaign link, never both or neither.
ALTER TABLE "commissions" ADD CONSTRAINT "commissions_one_source" CHECK (("promo_code_id" IS NULL) <> ("campaign_link_id" IS NULL));--> statement-breakpoint
-- The founder bug: a locked price only counts on the plan it was given on. Existing ones keep theirs.
UPDATE "subscriptions" SET "custom_price_plan" = "plan" WHERE "custom_price" IS NOT NULL;--> statement-breakpoint
-- Offers received before Oli announced them are not announced now.
UPDATE "offer_redemptions" SET "seen_at" = "applied_at" WHERE "seen_at" IS NULL;--> statement-breakpoint
-- Two offers the service gives on its own (lib/offers.ts SYSTEM_OFFERS), recorded so Oli can announce them.
-- Archived: admins never hand them out, and the database trigger (0020) still sets the waitlist's 30 days.
INSERT INTO "offers" ("id", "name", "kind", "plan", "value", "months", "archived_at") VALUES
  ('a1105000-0000-4000-8000-000000000001', 'Waitlist: 30-day trial', 'trial_days', NULL, 30, NULL, now()),
  ('a1105000-0000-4000-8000-000000000002', 'Founder price', 'fixed_price', NULL, 0, NULL, now())
ON CONFLICT ("id") DO NOTHING;