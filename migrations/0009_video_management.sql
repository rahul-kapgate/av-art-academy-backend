CREATE TABLE "course_video_sections" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"course_id" uuid NOT NULL,
	"section_id" uuid NOT NULL,
	"display_order" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "course_video_sections_unique" UNIQUE("course_id","section_id"),
	CONSTRAINT "course_video_sections_order_check" CHECK (display_order > 0)
);
--> statement-breakpoint
ALTER TABLE "course_video_sections" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "video_lectures" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"section_id" uuid NOT NULL,
	"title" varchar(180) NOT NULL,
	"description" text,
	"video_provider" varchar(40) DEFAULT 'youtube' NOT NULL,
	"video_id" text NOT NULL,
	"duration_seconds" integer,
	"is_free_preview" boolean DEFAULT false NOT NULL,
	"status" varchar(20) DEFAULT 'draft' NOT NULL,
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
	CONSTRAINT "video_lectures_order_unique" UNIQUE("section_id","display_order"),
	CONSTRAINT "video_lectures_object_unique" UNIQUE("storage_provider","storage_bucket","object_key"),
	CONSTRAINT "video_lectures_fields_check" CHECK (display_order > 0 AND (duration_seconds IS NULL OR duration_seconds > 0) AND status IN ('draft','published','archived') AND length(video_provider) > 0 AND length(video_id) > 0),
	CONSTRAINT "video_lectures_image_check" CHECK (
    (storage_provider IS NULL AND storage_bucket IS NULL AND object_key IS NULL AND imagekit_file_id IS NULL AND image_url IS NULL AND file_name IS NULL AND file_size IS NULL AND mime_type IS NULL)
    OR (storage_provider IS NOT DISTINCT FROM 'imagekit' AND storage_bucket IS NOT NULL AND object_key IS NOT NULL AND imagekit_file_id IS NOT NULL AND image_url IS NOT NULL AND file_name IS NOT NULL AND file_size IS NOT NULL AND file_size BETWEEN 1 AND 5242880 AND mime_type IS NOT NULL AND mime_type IN ('image/jpeg','image/png','image/webp'))
  )
);
--> statement-breakpoint
ALTER TABLE "video_lectures" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "video_sections" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"title" varchar(180) NOT NULL,
	"description" text,
	"status" varchar(20) DEFAULT 'draft' NOT NULL,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "video_sections_status_check" CHECK (status IN ('draft','published','archived'))
);
--> statement-breakpoint
ALTER TABLE "video_sections" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "course_video_sections" ADD CONSTRAINT "fk_course_video_sections_course" FOREIGN KEY ("course_id") REFERENCES "public"."courses"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "course_video_sections" ADD CONSTRAINT "fk_course_video_sections_section" FOREIGN KEY ("section_id") REFERENCES "public"."video_sections"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "video_lectures" ADD CONSTRAINT "fk_video_lectures_section" FOREIGN KEY ("section_id") REFERENCES "public"."video_sections"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "video_sections" ADD CONSTRAINT "fk_video_sections_creator" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "idx_course_video_sections_order" ON "course_video_sections" USING btree ("course_id","display_order");--> statement-breakpoint
CREATE INDEX "idx_course_video_sections_section" ON "course_video_sections" USING btree ("section_id");
--> statement-breakpoint
REVOKE ALL PRIVILEGES ON TABLE public.video_sections, public.video_lectures, public.course_video_sections FROM PUBLIC;
--> statement-breakpoint
DO $$
DECLARE api_role text;
BEGIN
  FOREACH api_role IN ARRAY ARRAY['anon','authenticated']
  LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname=api_role) THEN
      EXECUTE format('REVOKE ALL PRIVILEGES ON TABLE public.video_sections, public.video_lectures, public.course_video_sections FROM %I',api_role);
    END IF;
  END LOOP;
END $$;
