ALTER TABLE "otp_verifications" DROP CONSTRAINT "otp_purpose_check";--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "account_status" varchar(20) DEFAULT 'active' NOT NULL;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "deletion_requested_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "deletion_scheduled_at" timestamp with time zone;--> statement-breakpoint
CREATE INDEX "idx_otp_account_deletion_user" ON "otp_verifications" USING btree ("user_id","created_at") WHERE purpose = 'account_deletion';--> statement-breakpoint
CREATE INDEX "idx_users_due_deletion" ON "users" USING btree ("deletion_scheduled_at") WHERE account_status = 'pending_deletion';--> statement-breakpoint
ALTER TABLE "otp_verifications" ADD CONSTRAINT "otp_purpose_check" CHECK ((purpose)::text = ANY ((ARRAY['registration'::character varying, 'forgot_password'::character varying, 'account_deletion'::character varying])::text[]));--> statement-breakpoint
ALTER TABLE "users" ADD CONSTRAINT "users_account_deletion_check" CHECK ((account_status = 'active' AND deletion_requested_at IS NULL AND deletion_scheduled_at IS NULL) OR (account_status = 'pending_deletion' AND deletion_requested_at IS NOT NULL AND deletion_scheduled_at IS NOT NULL AND deletion_scheduled_at > deletion_requested_at));