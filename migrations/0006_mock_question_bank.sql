CREATE TABLE "course_mock_banks" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"course_id" uuid NOT NULL,
	"bank_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "course_mock_banks_course_unique" UNIQUE("course_id")
);
--> statement-breakpoint
ALTER TABLE "course_mock_banks" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "mock_question_banks" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" varchar(180) NOT NULL,
	"description" text,
	"status" varchar(20) DEFAULT 'active' NOT NULL,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "mock_banks_status_check" CHECK (status IN ('active', 'archived'))
);
--> statement-breakpoint
ALTER TABLE "mock_question_banks" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "mock_questions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"bank_id" uuid NOT NULL,
	"question_text" text NOT NULL,
	"question_hash" char(64) NOT NULL,
	"options" jsonb NOT NULL,
	"correct_option_id" integer NOT NULL,
	"difficulty" varchar(20) NOT NULL,
	"explanation" text,
	"status" varchar(20) DEFAULT 'draft' NOT NULL,
	"storage_provider" varchar(40),
	"storage_bucket" varchar(255),
	"object_key" text,
	"file_name" varchar(255),
	"file_size" integer,
	"mime_type" varchar(100),
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "mock_questions_bank_hash_unique" UNIQUE("bank_id","question_hash"),
	CONSTRAINT "mock_questions_object_unique" UNIQUE("storage_provider","storage_bucket","object_key"),
	CONSTRAINT "mock_questions_difficulty_check" CHECK (difficulty IN ('easy', 'medium', 'hard')),
	CONSTRAINT "mock_questions_status_check" CHECK (status IN ('draft', 'published', 'archived')),
	CONSTRAINT "mock_questions_options_check" CHECK (CASE WHEN jsonb_typeof(options) = 'array' THEN jsonb_array_length(options) BETWEEN 2 AND 8 AND options @> jsonb_build_array(jsonb_build_object('id', correct_option_id)) ELSE false END),
	CONSTRAINT "mock_questions_image_check" CHECK (
		(storage_provider IS NULL AND storage_bucket IS NULL AND object_key IS NULL AND file_name IS NULL AND file_size IS NULL AND mime_type IS NULL)
		OR (storage_provider IS NOT NULL AND storage_bucket IS NOT NULL AND object_key IS NOT NULL AND file_name IS NOT NULL AND file_size IS NOT NULL AND file_size > 0 AND mime_type IN ('image/jpeg', 'image/png', 'image/webp') AND mime_type IS NOT NULL)
	)
);
--> statement-breakpoint
ALTER TABLE "mock_questions" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "course_mock_banks" ADD CONSTRAINT "fk_course_mock_banks_course" FOREIGN KEY ("course_id") REFERENCES "public"."courses"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "course_mock_banks" ADD CONSTRAINT "fk_course_mock_banks_bank" FOREIGN KEY ("bank_id") REFERENCES "public"."mock_question_banks"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mock_question_banks" ADD CONSTRAINT "fk_mock_banks_created_by" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mock_questions" ADD CONSTRAINT "fk_mock_questions_bank" FOREIGN KEY ("bank_id") REFERENCES "public"."mock_question_banks"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "idx_course_mock_banks_bank" ON "course_mock_banks" USING btree ("bank_id");--> statement-breakpoint
CREATE UNIQUE INDEX "mock_banks_name_unique" ON "mock_question_banks" USING btree (lower("name"));--> statement-breakpoint
CREATE INDEX "idx_mock_questions_bank_status_difficulty" ON "mock_questions" USING btree ("bank_id","status","difficulty");
--> statement-breakpoint
REVOKE ALL PRIVILEGES ON TABLE public.mock_question_banks, public.mock_questions, public.course_mock_banks FROM PUBLIC;
--> statement-breakpoint
DO $$
DECLARE api_role text;
BEGIN
  FOREACH api_role IN ARRAY ARRAY['anon','authenticated']
  LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname=api_role) THEN
      EXECUTE format('REVOKE ALL PRIVILEGES ON TABLE public.mock_question_banks, public.mock_questions, public.course_mock_banks FROM %I',api_role);
    END IF;
  END LOOP;
END $$;
