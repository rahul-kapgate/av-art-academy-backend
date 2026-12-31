CREATE TABLE "free_mock_tests" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"course_id" uuid NOT NULL,
	"bank_id" uuid NOT NULL,
	"title" varchar(180) NOT NULL,
	"slug" varchar(200) NOT NULL,
	"description" text NOT NULL,
	"questions_per_test" integer NOT NULL,
	"duration_minutes" integer NOT NULL,
	"difficulty" jsonb NOT NULL,
	"max_attempts" integer NOT NULL,
	"status" varchar(20) DEFAULT 'draft' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "free_mock_slug_unique" UNIQUE("slug"),
	CONSTRAINT "free_mock_status_check" CHECK (status IN ('draft','published','archived')),
	CONSTRAINT "free_mock_limits_check" CHECK (questions_per_test BETWEEN 1 AND 100 AND duration_minutes BETWEEN 1 AND 180 AND max_attempts BETWEEN 1 AND 20),
	CONSTRAINT "free_mock_difficulty_check" CHECK (CASE WHEN jsonb_typeof(difficulty)='object' AND difficulty ?& ARRAY['easy','medium','hard'] AND jsonb_typeof(difficulty->'easy')='number' AND jsonb_typeof(difficulty->'medium')='number' AND jsonb_typeof(difficulty->'hard')='number' THEN (difficulty->>'easy')::numeric >= 0 AND (difficulty->>'medium')::numeric >= 0 AND (difficulty->>'hard')::numeric >= 0 AND (difficulty->>'easy')::numeric = trunc((difficulty->>'easy')::numeric) AND (difficulty->>'medium')::numeric = trunc((difficulty->>'medium')::numeric) AND (difficulty->>'hard')::numeric = trunc((difficulty->>'hard')::numeric) AND (difficulty->>'easy')::numeric+(difficulty->>'medium')::numeric+(difficulty->>'hard')::numeric=questions_per_test ELSE false END)
);
--> statement-breakpoint
ALTER TABLE "free_mock_tests" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
DROP INDEX "mock_attempt_one_active";--> statement-breakpoint
ALTER TABLE "mock_test_attempts" ADD COLUMN "attempt_type" varchar(10) DEFAULT 'course' NOT NULL;--> statement-breakpoint
ALTER TABLE "mock_test_attempts" ADD COLUMN "free_mock_test_id" uuid;--> statement-breakpoint
ALTER TABLE "free_mock_tests" ADD CONSTRAINT "fk_free_mock_course" FOREIGN KEY ("course_id") REFERENCES "public"."courses"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "free_mock_tests" ADD CONSTRAINT "fk_free_mock_bank" FOREIGN KEY ("bank_id") REFERENCES "public"."mock_question_banks"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mock_test_attempts" ADD CONSTRAINT "fk_mock_attempt_free_test" FOREIGN KEY ("free_mock_test_id") REFERENCES "public"."free_mock_tests"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "mock_free_attempt_one_active" ON "mock_test_attempts" USING btree ("user_id","free_mock_test_id") WHERE status='in_progress' AND user_id IS NOT NULL AND attempt_type='free';--> statement-breakpoint
CREATE INDEX "idx_mock_free_attempt_user_test" ON "mock_test_attempts" USING btree ("user_id","free_mock_test_id") WHERE attempt_type='free';--> statement-breakpoint
CREATE UNIQUE INDEX "mock_attempt_one_active" ON "mock_test_attempts" USING btree ("user_id","course_id") WHERE status = 'in_progress' AND user_id IS NOT NULL AND attempt_type='course';--> statement-breakpoint
ALTER TABLE "mock_test_attempts" ADD CONSTRAINT "mock_attempt_type_check" CHECK ((attempt_type='course' AND free_mock_test_id IS NULL) OR (attempt_type='free' AND free_mock_test_id IS NOT NULL));
--> statement-breakpoint
REVOKE ALL PRIVILEGES ON TABLE public.free_mock_tests FROM PUBLIC;
--> statement-breakpoint
DO $$
DECLARE api_role text;
BEGIN
  FOREACH api_role IN ARRAY ARRAY['anon','authenticated']
  LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname=api_role) THEN
      EXECUTE format('REVOKE ALL PRIVILEGES ON TABLE public.free_mock_tests FROM %I',api_role);
    END IF;
  END LOOP;
END $$;
