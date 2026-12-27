CREATE TABLE "video_lecture_progress" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"course_id" uuid NOT NULL,
	"lecture_id" uuid NOT NULL,
	"media_version" char(64) NOT NULL,
	"position_seconds" integer DEFAULT 0 NOT NULL,
	"observed_duration_seconds" integer,
	"completed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "video_progress_owner_lecture_unique" UNIQUE("user_id","course_id","lecture_id"),
	CONSTRAINT "video_progress_values_check" CHECK (position_seconds >= 0 AND (observed_duration_seconds IS NULL OR observed_duration_seconds > 0) AND media_version ~ '^[a-f0-9]{64}$')
);
--> statement-breakpoint
ALTER TABLE "video_lecture_progress" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "video_lecture_progress" ADD CONSTRAINT "fk_video_progress_user" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "video_lecture_progress" ADD CONSTRAINT "fk_video_progress_course" FOREIGN KEY ("course_id") REFERENCES "public"."courses"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "video_lecture_progress" ADD CONSTRAINT "fk_video_progress_lecture" FOREIGN KEY ("lecture_id") REFERENCES "public"."video_lectures"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "idx_video_progress_lecture" ON "video_lecture_progress" USING btree ("lecture_id");--> statement-breakpoint
CREATE INDEX "idx_video_progress_course" ON "video_lecture_progress" USING btree ("course_id");
--> statement-breakpoint
REVOKE ALL PRIVILEGES ON TABLE public.video_lecture_progress FROM PUBLIC;
--> statement-breakpoint
DO $$
DECLARE api_role text;
BEGIN
  FOREACH api_role IN ARRAY ARRAY['anon','authenticated']
  LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname=api_role) THEN
      EXECUTE format('REVOKE ALL PRIVILEGES ON TABLE public.video_lecture_progress FROM %I',api_role);
    END IF;
  END LOOP;
END $$;
