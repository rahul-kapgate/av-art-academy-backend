CREATE TABLE "pyq_test_attempt_questions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"attempt_id" uuid NOT NULL,
	"source_question_id" uuid,
	"position" integer NOT NULL,
	"question_text" text NOT NULL,
	"options" jsonb NOT NULL,
	"correct_option_id" integer NOT NULL,
	"difficulty" varchar(20) NOT NULL,
	"marks" integer NOT NULL,
	"explanation" text,
	"storage_provider" varchar(40),
	"storage_bucket" varchar(255),
	"object_key" text,
	"selected_option_id" integer,
	"marked_for_review" boolean DEFAULT false NOT NULL,
	"answered_at" timestamp with time zone,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "pyq_attempt_question_position_unique" UNIQUE("attempt_id","position"),
	CONSTRAINT "pyq_attempt_question_source_unique" UNIQUE("attempt_id","source_question_id"),
	CONSTRAINT "pyq_attempt_question_position_check" CHECK (position > 0),
	CONSTRAINT "pyq_attempt_question_difficulty_check" CHECK (difficulty IN ('easy','medium','hard') AND marks BETWEEN 1 AND 100),
	CONSTRAINT "pyq_attempt_question_options_check" CHECK (CASE WHEN jsonb_typeof(options) = 'array' THEN jsonb_array_length(options) BETWEEN 2 AND 8 AND options @> jsonb_build_array(jsonb_build_object('id', correct_option_id)) AND (selected_option_id IS NULL OR options @> jsonb_build_array(jsonb_build_object('id', selected_option_id))) ELSE false END),
	CONSTRAINT "pyq_attempt_question_answer_check" CHECK ((selected_option_id IS NULL) = (answered_at IS NULL)),
	CONSTRAINT "pyq_attempt_question_image_check" CHECK ((storage_provider IS NULL AND storage_bucket IS NULL AND object_key IS NULL) OR (storage_provider IS NOT NULL AND storage_bucket IS NOT NULL AND object_key IS NOT NULL))
);
--> statement-breakpoint
ALTER TABLE "pyq_test_attempt_questions" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "pyq_test_attempts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid,
	"course_id" uuid NOT NULL,
	"paper_id" uuid,
	"paper_title" varchar(180) NOT NULL,
	"paper_year" integer NOT NULL,
	"exam_day" integer,
	"total_marks" integer NOT NULL,
	"status" varchar(20) DEFAULT 'in_progress' NOT NULL,
	"total_questions" integer NOT NULL,
	"duration_minutes" integer NOT NULL,
	"started_at" timestamp with time zone NOT NULL,
	"deadline_at" timestamp with time zone NOT NULL,
	"completed_at" timestamp with time zone,
	"score" integer,
	"correct_count" integer,
	"incorrect_count" integer,
	"unanswered_count" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "pyq_attempt_status_check" CHECK (status IN ('in_progress','submitted','expired')),
	CONSTRAINT "pyq_attempt_config_check" CHECK (total_questions BETWEEN 1 AND 500 AND duration_minutes BETWEEN 1 AND 600 AND deadline_at > started_at AND total_marks BETWEEN total_questions AND total_questions * 100 AND paper_year BETWEEN 1900 AND 2200 AND (exam_day IS NULL OR exam_day BETWEEN 1 AND 31)),
	CONSTRAINT "pyq_attempt_result_check" CHECK (
    (status = 'in_progress' AND completed_at IS NULL AND score IS NULL AND correct_count IS NULL AND incorrect_count IS NULL AND unanswered_count IS NULL)
    OR (status IN ('submitted','expired') AND completed_at IS NOT NULL AND completed_at >= started_at AND completed_at <= deadline_at
      AND score IS NOT NULL AND correct_count IS NOT NULL AND incorrect_count IS NOT NULL AND unanswered_count IS NOT NULL
      AND score BETWEEN correct_count AND total_marks AND correct_count >= 0 AND incorrect_count >= 0 AND unanswered_count >= 0
      AND correct_count + incorrect_count + unanswered_count = total_questions)
  )
);
--> statement-breakpoint
ALTER TABLE "pyq_test_attempts" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "pyq_test_attempt_questions" ADD CONSTRAINT "fk_pyq_attempt_question_attempt" FOREIGN KEY ("attempt_id") REFERENCES "public"."pyq_test_attempts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pyq_test_attempt_questions" ADD CONSTRAINT "fk_pyq_attempt_source_question" FOREIGN KEY ("source_question_id") REFERENCES "public"."pyq_questions"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pyq_test_attempts" ADD CONSTRAINT "fk_pyq_attempt_user" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pyq_test_attempts" ADD CONSTRAINT "fk_pyq_attempt_course" FOREIGN KEY ("course_id") REFERENCES "public"."courses"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pyq_test_attempts" ADD CONSTRAINT "fk_pyq_attempt_paper" FOREIGN KEY ("paper_id") REFERENCES "public"."pyq_papers"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "idx_pyq_attempt_question_source" ON "pyq_test_attempt_questions" USING btree ("source_question_id");--> statement-breakpoint
CREATE INDEX "idx_pyq_attempt_question_object" ON "pyq_test_attempt_questions" USING btree ("storage_provider","storage_bucket","object_key") WHERE object_key IS NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "pyq_attempt_one_active" ON "pyq_test_attempts" USING btree ("user_id","course_id") WHERE status = 'in_progress' AND user_id IS NOT NULL;--> statement-breakpoint
CREATE INDEX "idx_pyq_attempt_user_course_created" ON "pyq_test_attempts" USING btree ("user_id","course_id","created_at");--> statement-breakpoint
CREATE INDEX "idx_pyq_attempt_course" ON "pyq_test_attempts" USING btree ("course_id");--> statement-breakpoint
CREATE INDEX "idx_pyq_attempt_deadline" ON "pyq_test_attempts" USING btree ("deadline_at") WHERE status = 'in_progress';
--> statement-breakpoint
REVOKE ALL PRIVILEGES ON TABLE public.pyq_test_attempts, public.pyq_test_attempt_questions FROM PUBLIC;
--> statement-breakpoint
DO $$
DECLARE api_role text;
BEGIN
  FOREACH api_role IN ARRAY ARRAY['anon', 'authenticated']
  LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = api_role) THEN
      EXECUTE format('REVOKE ALL PRIVILEGES ON TABLE public.pyq_test_attempts, public.pyq_test_attempt_questions FROM %I', api_role);
    END IF;
  END LOOP;
END $$;
