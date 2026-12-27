CREATE TABLE "student_account_actions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"student_id" uuid NOT NULL,
	"admin_id" uuid,
	"action" varchar(30) NOT NULL,
	"reason" varchar(500) NOT NULL,
	"revoked_sessions" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "student_account_actions_action_check" CHECK (action IN ('suspended','reactivated','sessions_revoked')),
	CONSTRAINT "student_account_actions_reason_check" CHECK (length(btrim(reason)) > 0),
	CONSTRAINT "student_account_actions_count_check" CHECK (revoked_sessions >= 0)
);
--> statement-breakpoint
ALTER TABLE "student_account_actions" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "users" DROP CONSTRAINT "users_account_deletion_check";--> statement-breakpoint
ALTER TABLE "student_account_actions" ADD CONSTRAINT "student_account_actions_student_id_users_id_fk" FOREIGN KEY ("student_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "student_account_actions" ADD CONSTRAINT "student_account_actions_admin_id_users_id_fk" FOREIGN KEY ("admin_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "idx_student_account_actions_student" ON "student_account_actions" USING btree ("student_id","created_at" DESC NULLS LAST);--> statement-breakpoint
ALTER TABLE "users" ADD CONSTRAINT "users_account_deletion_check" CHECK ((account_status IN ('active','suspended') AND deletion_requested_at IS NULL AND deletion_scheduled_at IS NULL) OR (account_status = 'pending_deletion' AND deletion_requested_at IS NOT NULL AND deletion_scheduled_at IS NOT NULL AND deletion_scheduled_at > deletion_requested_at));
--> statement-breakpoint
REVOKE ALL PRIVILEGES ON TABLE public.student_account_actions FROM PUBLIC;
--> statement-breakpoint
DO $$
DECLARE api_role text;
BEGIN
  FOREACH api_role IN ARRAY ARRAY['anon','authenticated']
  LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname=api_role) THEN
      EXECUTE format('REVOKE ALL PRIVILEGES ON TABLE public.student_account_actions FROM %I',api_role);
    END IF;
  END LOOP;
END $$;
