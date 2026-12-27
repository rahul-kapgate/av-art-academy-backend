CREATE TABLE "course_live_tests" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"course_id" uuid NOT NULL,
	"live_test_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "course_live_tests_unique" UNIQUE("course_id","live_test_id")
);
--> statement-breakpoint
ALTER TABLE "course_live_tests" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "live_test_questions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"live_test_id" uuid NOT NULL,
	"source_question_id" uuid,
	"position" integer NOT NULL,
	"question_text" text NOT NULL,
	"options" jsonb NOT NULL,
	"correct_option_id" integer NOT NULL,
	"difficulty" varchar(20) NOT NULL,
	"explanation" text,
	"storage_provider" varchar(40),
	"storage_bucket" varchar(255),
	"object_key" text,
	CONSTRAINT "live_questions_position_unique" UNIQUE("live_test_id","position"),
	CONSTRAINT "live_questions_source_unique" UNIQUE("live_test_id","source_question_id"),
	CONSTRAINT "live_questions_values_check" CHECK (position BETWEEN 1 AND 100 AND difficulty IN ('easy','medium','hard')),
	CONSTRAINT "live_questions_options_check" CHECK (CASE WHEN jsonb_typeof(options) = 'array' THEN jsonb_array_length(options) BETWEEN 2 AND 8 AND options @> jsonb_build_array(jsonb_build_object('id', correct_option_id)) ELSE false END),
	CONSTRAINT "live_questions_image_check" CHECK ((storage_provider IS NULL AND storage_bucket IS NULL AND object_key IS NULL) OR (storage_provider IS NOT NULL AND storage_bucket IS NOT NULL AND object_key IS NOT NULL))
);
--> statement-breakpoint
ALTER TABLE "live_test_questions" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "live_tests" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"bank_id" uuid NOT NULL,
	"title" varchar(180) NOT NULL,
	"description" text,
	"status" varchar(20) DEFAULT 'draft' NOT NULL,
	"starts_at" timestamp with time zone NOT NULL,
	"ends_at" timestamp with time zone NOT NULL,
	"duration_minutes" integer NOT NULL,
	"easy_count" integer NOT NULL,
	"medium_count" integer NOT NULL,
	"hard_count" integer NOT NULL,
	"analysis_at" timestamp with time zone,
	"analysis_url" text,
	"published_at" timestamp with time zone,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "live_tests_status_check" CHECK (status IN ('draft','published','cancelled') AND ((status='draft' AND published_at IS NULL) OR (status IN ('published','cancelled') AND published_at IS NOT NULL AND published_at < starts_at))),
	CONSTRAINT "live_tests_schedule_check" CHECK (duration_minutes BETWEEN 1 AND 600 AND ends_at = starts_at + duration_minutes * interval '1 minute' AND (analysis_at IS NULL OR analysis_at >= ends_at) AND (analysis_url IS NULL OR analysis_at IS NOT NULL)),
	CONSTRAINT "live_tests_counts_check" CHECK (easy_count >= 0 AND medium_count >= 0 AND hard_count >= 0 AND easy_count <= 100 AND medium_count <= 100 AND hard_count <= 100 AND easy_count + medium_count + hard_count BETWEEN 1 AND 100)
);
--> statement-breakpoint
ALTER TABLE "live_tests" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "course_live_tests" ADD CONSTRAINT "fk_course_live_tests_course" FOREIGN KEY ("course_id") REFERENCES "public"."courses"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "course_live_tests" ADD CONSTRAINT "fk_course_live_tests_test" FOREIGN KEY ("live_test_id") REFERENCES "public"."live_tests"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "live_test_questions" ADD CONSTRAINT "fk_live_questions_test" FOREIGN KEY ("live_test_id") REFERENCES "public"."live_tests"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "live_test_questions" ADD CONSTRAINT "fk_live_questions_source" FOREIGN KEY ("source_question_id") REFERENCES "public"."mock_questions"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "live_tests" ADD CONSTRAINT "fk_live_tests_bank" FOREIGN KEY ("bank_id") REFERENCES "public"."mock_question_banks"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "live_tests" ADD CONSTRAINT "fk_live_tests_creator" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "idx_course_live_tests_test" ON "course_live_tests" USING btree ("live_test_id");--> statement-breakpoint
CREATE INDEX "idx_live_questions_source" ON "live_test_questions" USING btree ("source_question_id");--> statement-breakpoint
CREATE INDEX "idx_live_questions_object" ON "live_test_questions" USING btree ("storage_provider","storage_bucket","object_key") WHERE object_key IS NOT NULL;--> statement-breakpoint
CREATE INDEX "idx_live_tests_bank" ON "live_tests" USING btree ("bank_id");--> statement-breakpoint
CREATE INDEX "idx_live_tests_schedule" ON "live_tests" USING btree ("status","starts_at");
--> statement-breakpoint
REVOKE ALL PRIVILEGES ON TABLE public.live_tests, public.course_live_tests, public.live_test_questions FROM PUBLIC;
--> statement-breakpoint
DO $$
DECLARE api_role text;
BEGIN
  FOREACH api_role IN ARRAY ARRAY['anon','authenticated']
  LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname=api_role) THEN
      EXECUTE format('REVOKE ALL PRIVILEGES ON TABLE public.live_tests, public.course_live_tests, public.live_test_questions FROM %I',api_role);
    END IF;
  END LOOP;
END $$;
