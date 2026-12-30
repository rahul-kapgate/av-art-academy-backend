CREATE TABLE "assessment_criteria" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"assessment_id" uuid NOT NULL,
	"label" text NOT NULL,
	"marks" integer NOT NULL,
	"position" integer NOT NULL,
	CONSTRAINT "assessment_criteria_valid" CHECK (marks>0)
);
--> statement-breakpoint
ALTER TABLE "assessment_criteria" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "assessment_evaluation_scores" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"evaluation_id" uuid NOT NULL,
	"criterion_id" uuid NOT NULL,
	"score" integer NOT NULL,
	CONSTRAINT "assessment_evaluation_scores_evaluation_id_criterion_id_unique" UNIQUE("evaluation_id","criterion_id"),
	CONSTRAINT "assessment_evaluation_scores_valid" CHECK (score>=0)
);
--> statement-breakpoint
ALTER TABLE "assessment_evaluation_scores" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "assessment_evaluations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"submission_id" uuid NOT NULL,
	"reviewer" uuid,
	"feedback" text NOT NULL,
	"score" integer NOT NULL,
	"correction" jsonb,
	"created_at" timestamp with time zone NOT NULL,
	"notified_at" timestamp with time zone,
	CONSTRAINT "assessment_evaluations_submission_id_unique" UNIQUE("submission_id"),
	CONSTRAINT "assessment_evaluations_valid" CHECK (score>=0)
);
--> statement-breakpoint
ALTER TABLE "assessment_evaluations" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "assessment_files" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"assessment_id" uuid NOT NULL,
	"name" text NOT NULL,
	"mime" text NOT NULL,
	"location" jsonb NOT NULL
);
--> statement-breakpoint
ALTER TABLE "assessment_files" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "assessment_submission_files" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"submission_id" uuid NOT NULL,
	"name" text NOT NULL,
	"mime" text NOT NULL,
	"location" jsonb NOT NULL
);
--> statement-breakpoint
ALTER TABLE "assessment_submission_files" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "assessment_submissions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"assignment_id" uuid NOT NULL,
	"user_id" uuid,
	"attempt" integer NOT NULL,
	"status" text NOT NULL,
	"note" text,
	"started_at" timestamp with time zone NOT NULL,
	"deadline" timestamp with time zone,
	"submitted_at" timestamp with time zone,
	CONSTRAINT "assessment_submissions_assignment_id_user_id_attempt_unique" UNIQUE("assignment_id","user_id","attempt"),
	CONSTRAINT "assessment_submissions_valid" CHECK (attempt>0 AND status in ('draft','submitted','reviewing','revision','evaluated'))
);
--> statement-breakpoint
ALTER TABLE "assessment_submissions" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "assessments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"title" text NOT NULL,
	"category" text NOT NULL,
	"instructions" text NOT NULL,
	"marks" integer NOT NULL,
	"minutes" integer,
	"attempts" integer,
	"status" text NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	CONSTRAINT "assessments_valid" CHECK (marks>0 AND minutes>0 AND attempts>0 AND status in ('draft','published','archived'))
);
--> statement-breakpoint
ALTER TABLE "assessments" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "course_assessments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"course_id" uuid NOT NULL,
	"assessment_id" uuid NOT NULL,
	"position" integer NOT NULL,
	"due_at" timestamp with time zone,
	"enabled" boolean NOT NULL,
	CONSTRAINT "course_assessments_course_id_assessment_id_unique" UNIQUE("course_id","assessment_id"),
	CONSTRAINT "course_assessments_valid" CHECK (position>0)
);
--> statement-breakpoint
ALTER TABLE "course_assessments" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "assessment_criteria" ADD CONSTRAINT "assessment_criteria_assessment_id_assessments_id_fk" FOREIGN KEY ("assessment_id") REFERENCES "public"."assessments"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "assessment_evaluation_scores" ADD CONSTRAINT "assessment_evaluation_scores_evaluation_id_assessment_evaluations_id_fk" FOREIGN KEY ("evaluation_id") REFERENCES "public"."assessment_evaluations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "assessment_evaluation_scores" ADD CONSTRAINT "assessment_evaluation_scores_criterion_id_assessment_criteria_id_fk" FOREIGN KEY ("criterion_id") REFERENCES "public"."assessment_criteria"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "assessment_evaluations" ADD CONSTRAINT "assessment_evaluations_submission_id_assessment_submissions_id_fk" FOREIGN KEY ("submission_id") REFERENCES "public"."assessment_submissions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "assessment_evaluations" ADD CONSTRAINT "assessment_evaluations_reviewer_users_id_fk" FOREIGN KEY ("reviewer") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "assessment_files" ADD CONSTRAINT "assessment_files_assessment_id_assessments_id_fk" FOREIGN KEY ("assessment_id") REFERENCES "public"."assessments"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "assessment_submission_files" ADD CONSTRAINT "assessment_submission_files_submission_id_assessment_submissions_id_fk" FOREIGN KEY ("submission_id") REFERENCES "public"."assessment_submissions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "assessment_submissions" ADD CONSTRAINT "assessment_submissions_assignment_id_course_assessments_id_fk" FOREIGN KEY ("assignment_id") REFERENCES "public"."course_assessments"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "assessment_submissions" ADD CONSTRAINT "assessment_submissions_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "course_assessments" ADD CONSTRAINT "course_assessments_course_id_courses_id_fk" FOREIGN KEY ("course_id") REFERENCES "public"."courses"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "course_assessments" ADD CONSTRAINT "course_assessments_assessment_id_assessments_id_fk" FOREIGN KEY ("assessment_id") REFERENCES "public"."assessments"("id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
INSERT INTO modules(name,slug,display_order) VALUES ('Assessments','assessments',(SELECT coalesce(max(display_order),0)+1 FROM modules)) ON CONFLICT(slug) DO NOTHING;
--> statement-breakpoint
INSERT INTO course_modules(course_id,module_id,is_enabled,display_order)
SELECT c.id,m.id,false,coalesce((SELECT max(display_order) FROM course_modules WHERE course_id=c.id),0)+1
FROM courses c CROSS JOIN modules m WHERE m.slug='assessments' ON CONFLICT(course_id,module_id) DO NOTHING;
