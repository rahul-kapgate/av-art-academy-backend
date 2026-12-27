ALTER TABLE "otp_verifications" DROP CONSTRAINT "otp_purpose_check";--> statement-breakpoint
ALTER TABLE "otp_verifications" ADD COLUMN "target_email" varchar(255);--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "avatar_storage_provider" varchar(40);--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "avatar_storage_bucket" varchar(255);--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "avatar_object_key" text;--> statement-breakpoint
CREATE INDEX "idx_otp_email_change_user" ON "otp_verifications" USING btree ("user_id","created_at") WHERE purpose = 'email_change';--> statement-breakpoint
ALTER TABLE "otp_verifications" ADD CONSTRAINT "otp_target_email_check" CHECK ((purpose = 'email_change') = (target_email IS NOT NULL));--> statement-breakpoint
ALTER TABLE "otp_verifications" ADD CONSTRAINT "otp_purpose_check" CHECK ((purpose)::text = ANY ((ARRAY['registration'::character varying, 'forgot_password'::character varying, 'account_deletion'::character varying, 'email_change'::character varying])::text[]));--> statement-breakpoint
ALTER TABLE "users" ADD CONSTRAINT "users_avatar_check" CHECK (num_nonnulls(avatar_storage_provider, avatar_storage_bucket, avatar_object_key) IN (0, 3));