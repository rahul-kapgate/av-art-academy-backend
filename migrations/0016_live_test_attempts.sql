ALTER TABLE "live_test_questions" ADD CONSTRAINT "live_questions_id_test_unique" UNIQUE("id","live_test_id");--> statement-breakpoint
CREATE TABLE "live_test_answers" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"attempt_id" uuid NOT NULL,
	"live_test_id" uuid NOT NULL,
	"question_id" uuid NOT NULL,
	"selected_option_id" integer,
	"marked_for_review" boolean DEFAULT false NOT NULL,
	"answered_at" timestamp with time zone,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "live_answer_attempt_question_unique" UNIQUE("attempt_id","question_id"),
	CONSTRAINT "live_answer_value_check" CHECK ((selected_option_id IS NULL) = (answered_at IS NULL) AND (selected_option_id IS NULL OR selected_option_id > 0))
);
--> statement-breakpoint
ALTER TABLE "live_test_answers" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "live_test_attempts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"live_test_id" uuid NOT NULL,
	"user_id" uuid,
	"course_id" uuid NOT NULL,
	"status" varchar(20) DEFAULT 'in_progress' NOT NULL,
	"total_questions" integer NOT NULL,
	"started_at" timestamp with time zone NOT NULL,
	"deadline_at" timestamp with time zone NOT NULL,
	"completed_at" timestamp with time zone,
	"score" integer,
	"correct_count" integer,
	"incorrect_count" integer,
	"unanswered_count" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "live_attempt_student_test_unique" UNIQUE("user_id","live_test_id"),
	CONSTRAINT "live_attempt_id_test_unique" UNIQUE("id","live_test_id"),
	CONSTRAINT "live_attempt_config_check" CHECK (total_questions BETWEEN 1 AND 100 AND deadline_at > started_at),
	CONSTRAINT "live_attempt_status_check" CHECK (
    (status='in_progress' AND completed_at IS NULL AND score IS NULL AND correct_count IS NULL AND incorrect_count IS NULL AND unanswered_count IS NULL)
    OR (status IN ('submitted','expired') AND completed_at IS NOT NULL AND completed_at >= started_at AND completed_at <= deadline_at
      AND (status <> 'expired' OR completed_at = deadline_at)
      AND score IS NOT NULL AND correct_count IS NOT NULL AND incorrect_count IS NOT NULL AND unanswered_count IS NOT NULL
      AND score = correct_count AND correct_count >= 0 AND incorrect_count >= 0 AND unanswered_count >= 0
      AND correct_count + incorrect_count + unanswered_count = total_questions)
  )
);
--> statement-breakpoint
ALTER TABLE "live_test_attempts" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "live_test_answers" ADD CONSTRAINT "fk_live_answer_attempt_test" FOREIGN KEY ("attempt_id","live_test_id") REFERENCES "public"."live_test_attempts"("id","live_test_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "live_test_answers" ADD CONSTRAINT "fk_live_answer_question_test" FOREIGN KEY ("question_id","live_test_id") REFERENCES "public"."live_test_questions"("id","live_test_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "live_test_attempts" ADD CONSTRAINT "fk_live_attempt_test" FOREIGN KEY ("live_test_id") REFERENCES "public"."live_tests"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "live_test_attempts" ADD CONSTRAINT "fk_live_attempt_user" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "live_test_attempts" ADD CONSTRAINT "fk_live_attempt_course" FOREIGN KEY ("course_id") REFERENCES "public"."courses"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "idx_live_answer_question" ON "live_test_answers" USING btree ("question_id","live_test_id");--> statement-breakpoint
CREATE INDEX "idx_live_attempt_test" ON "live_test_attempts" USING btree ("live_test_id");--> statement-breakpoint
CREATE INDEX "idx_live_attempt_course" ON "live_test_attempts" USING btree ("course_id");--> statement-breakpoint
CREATE INDEX "idx_live_attempt_deadline" ON "live_test_attempts" USING btree ("deadline_at") WHERE status='in_progress';--> statement-breakpoint
REVOKE ALL PRIVILEGES ON TABLE public.live_test_attempts, public.live_test_answers FROM PUBLIC;
--> statement-breakpoint
DO $$
DECLARE api_role text;
BEGIN
  FOREACH api_role IN ARRAY ARRAY['anon','authenticated']
  LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname=api_role) THEN
      EXECUTE format('REVOKE ALL PRIVILEGES ON TABLE public.live_test_attempts, public.live_test_answers FROM %I',api_role);
    END IF;
  END LOOP;
END $$;
