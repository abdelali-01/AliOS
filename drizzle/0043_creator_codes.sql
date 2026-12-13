SET LOCAL app.bypass_rls = 'on';--> statement-breakpoint
CREATE TABLE "commission_access" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"total_pct" integer NOT NULL,
	"granted_by" uuid,
	"granted_at" timestamp with time zone DEFAULT now() NOT NULL,
	"revoked_at" timestamp with time zone,
	"celebrated_at" timestamp with time zone,
	CONSTRAINT "commission_access_user_id_unique" UNIQUE("user_id")
);
--> statement-breakpoint
DROP INDEX "offer_redemptions_one_promo_idx";--> statement-breakpoint
ALTER TABLE "offer_redemptions" ADD COLUMN "payment_id" uuid;--> statement-breakpoint
ALTER TABLE "offer_redemptions" ADD COLUMN "consumed_at" timestamp with time zone;--> statement-breakpoint
-- Codes used before 2026-12-06 count as spent: a code is good for one payment now.
UPDATE "offer_redemptions" SET "consumed_at" = "applied_at" WHERE "source" = 'promo';--> statement-breakpoint
ALTER TABLE "promo_codes" ADD COLUMN "self_serve" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "promo_codes" ADD COLUMN "paused_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "commission_access" ADD CONSTRAINT "commission_access_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "commission_access" ADD CONSTRAINT "commission_access_granted_by_users_id_fk" FOREIGN KEY ("granted_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "offer_redemptions" ADD CONSTRAINT "offer_redemptions_payment_id_billing_payments_id_fk" FOREIGN KEY ("payment_id") REFERENCES "public"."billing_payments"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "offer_redemptions_ws_promo_idx" ON "offer_redemptions" USING btree ("workspace_id","promo_code_id");