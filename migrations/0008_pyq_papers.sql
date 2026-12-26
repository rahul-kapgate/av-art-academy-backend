CREATE TABLE "course_pyq_papers" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"course_id" uuid NOT NULL,
	"paper_id" uuid NOT NULL,
	"display_order" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "course_pyq_papers_unique" UNIQUE("course_id","paper_id"),
	CONSTRAINT "course_pyq_papers_order_check" CHECK (display_order > 0)
);
--> statement-breakpoint
ALTER TABLE "course_pyq_papers" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "pyq_papers" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"title" varchar(180) NOT NULL,
	"year" integer NOT NULL,
	"exam_day" integer,
	"total_questions" integer NOT NULL,
	"duration_minutes" integer NOT NULL,
	"status" varchar(20) DEFAULT 'draft' NOT NULL,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "pyq_papers_config_check" CHECK (year BETWEEN 1900 AND 2200 AND (exam_day IS NULL OR exam_day BETWEEN 1 AND 31) AND total_questions BETWEEN 1 AND 500 AND duration_minutes BETWEEN 1 AND 600),
	CONSTRAINT "pyq_papers_status_check" CHECK (status IN ('draft','published','archived'))
);
--> statement-breakpoint
ALTER TABLE "pyq_papers" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "pyq_questions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"paper_id" uuid NOT NULL,
	"question_text" text NOT NULL,
	"options" jsonb NOT NULL,
	"correct_option_id" integer NOT NULL,
	"difficulty" varchar(20) NOT NULL,
	"marks" integer DEFAULT 1 NOT NULL,
	"explanation" text,
	"display_order" integer NOT NULL,
	"storage_provider" varchar(40),
	"storage_bucket" varchar(255),
	"object_key" text,
	"imagekit_file_id" text,
	"image_url" text,
	"file_name" varchar(255),
	"file_size" integer,
	"mime_type" varchar(100),
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "pyq_questions_order_unique" UNIQUE("paper_id","display_order"),
	CONSTRAINT "pyq_questions_object_unique" UNIQUE("storage_provider","storage_bucket","object_key"),
	CONSTRAINT "pyq_questions_fields_check" CHECK (difficulty IN ('easy','medium','hard') AND marks BETWEEN 1 AND 100 AND display_order > 0),
	CONSTRAINT "pyq_questions_options_check" CHECK (CASE WHEN jsonb_typeof(options) = 'array' THEN jsonb_array_length(options) BETWEEN 2 AND 8 AND options @> jsonb_build_array(jsonb_build_object('id', correct_option_id)) ELSE false END),
	CONSTRAINT "pyq_questions_image_check" CHECK (
    (storage_provider IS NULL AND storage_bucket IS NULL AND object_key IS NULL AND imagekit_file_id IS NULL AND image_url IS NULL AND file_name IS NULL AND file_size IS NULL AND mime_type IS NULL)
    OR (storage_provider IS NOT DISTINCT FROM 'imagekit' AND storage_bucket IS NOT NULL AND object_key IS NOT NULL AND imagekit_file_id IS NOT NULL AND image_url IS NOT NULL AND file_name IS NOT NULL AND file_size IS NOT NULL AND file_size BETWEEN 1 AND 5242880 AND mime_type IS NOT NULL AND mime_type IN ('image/jpeg','image/png','image/webp'))
  )
);
--> statement-breakpoint
ALTER TABLE "pyq_questions" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "course_pyq_papers" ADD CONSTRAINT "fk_course_pyq_papers_course" FOREIGN KEY ("course_id") REFERENCES "public"."courses"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "course_pyq_papers" ADD CONSTRAINT "fk_course_pyq_papers_paper" FOREIGN KEY ("paper_id") REFERENCES "public"."pyq_papers"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pyq_papers" ADD CONSTRAINT "fk_pyq_papers_creator" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pyq_questions" ADD CONSTRAINT "fk_pyq_questions_paper" FOREIGN KEY ("paper_id") REFERENCES "public"."pyq_papers"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "idx_course_pyq_papers_order" ON "course_pyq_papers" USING btree ("course_id","display_order");--> statement-breakpoint
CREATE INDEX "idx_course_pyq_papers_paper" ON "course_pyq_papers" USING btree ("paper_id");--> statement-breakpoint
CREATE INDEX "idx_pyq_papers_year" ON "pyq_papers" USING btree ("year","exam_day");
--> statement-breakpoint
REVOKE ALL PRIVILEGES ON TABLE public.pyq_papers, public.pyq_questions, public.course_pyq_papers FROM PUBLIC;
--> statement-breakpoint
DO $$
DECLARE api_role text;
BEGIN
  FOREACH api_role IN ARRAY ARRAY['anon','authenticated']
  LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname=api_role) THEN
      EXECUTE format('REVOKE ALL PRIVILEGES ON TABLE public.pyq_papers, public.pyq_questions, public.course_pyq_papers FROM %I',api_role);
    END IF;
  END LOOP;
END $$;
