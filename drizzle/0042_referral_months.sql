DROP TABLE "referral_credits" CASCADE;--> statement-breakpoint
ALTER TABLE "referrals" ADD COLUMN "reward_months" integer;--> statement-breakpoint
ALTER TABLE "referrals" ADD COLUMN "flag_reason" text;