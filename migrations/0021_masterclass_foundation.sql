CREATE TABLE "masterclasses" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"title" varchar(180) NOT NULL,
	"slug" varchar(200) NOT NULL,
	"short_description" varchar(500),
	"description" text,
	"instructor_name" varchar(120) NOT NULL,
	"language" varchar(100) NOT NULL,
	"highlights" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"thumbnail_url" text,
	"thumbnail_path" text,
	"thumbnail_file_id" text,
	"banner_url" text,
	"banner_path" text,
	"banner_file_id" text,
	"is_free" boolean DEFAULT false NOT NULL,
	"price_amount" bigint DEFAULT 0 NOT NULL,
	"sale_price_amount" bigint,
	"currency" char(3) DEFAULT 'INR' NOT NULL,
	"starts_at" timestamp with time zone NOT NULL,
	"ends_at" timestamp with time zone NOT NULL,
	"registration_closes_at" timestamp with time zone NOT NULL,
	"meeting_provider" varchar(20),
	"meeting_url" text,
	"recording_url" text,
	"access_end_at" timestamp with time zone,
	"status" varchar(20) DEFAULT 'draft' NOT NULL,
	"created_by" uuid,
	"published_at" timestamp with time zone,
	"cancelled_at" timestamp with time zone,
	"archived_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "masterclasses_slug_unique" UNIQUE("slug"),
	CONSTRAINT "masterclasses_slug_check" CHECK (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
	CONSTRAINT "masterclasses_status_check" CHECK (status IN ('draft','published','cancelled','archived') AND (status <> 'published' OR published_at IS NOT NULL) AND (status <> 'cancelled' OR cancelled_at IS NOT NULL) AND (status <> 'archived' OR archived_at IS NOT NULL)),
	CONSTRAINT "masterclasses_price_check" CHECK (currency = 'INR' AND price_amount BETWEEN 0 AND 90000000000 AND ((is_free AND price_amount = 0 AND sale_price_amount IS NULL) OR (NOT is_free AND price_amount > 0 AND (sale_price_amount IS NULL OR (sale_price_amount > 0 AND sale_price_amount < price_amount))))),
	CONSTRAINT "masterclasses_schedule_check" CHECK (ends_at > starts_at AND registration_closes_at <= starts_at AND (access_end_at IS NULL OR access_end_at > ends_at)),
	CONSTRAINT "masterclasses_meeting_check" CHECK ((meeting_provider IS NULL AND meeting_url IS NULL) OR (meeting_provider IS NOT NULL AND meeting_provider IN ('google_meet','zoom','custom') AND meeting_url IS NOT NULL AND meeting_url LIKE 'https://%')),
	CONSTRAINT "masterclasses_recording_check" CHECK (recording_url IS NULL OR recording_url LIKE 'https://%'),
	CONSTRAINT "masterclasses_highlights_check" CHECK (jsonb_typeof(highlights) = 'array'),
	CONSTRAINT "masterclasses_thumbnail_check" CHECK ((thumbnail_url IS NULL AND thumbnail_path IS NULL AND thumbnail_file_id IS NULL) OR (thumbnail_url IS NOT NULL AND thumbnail_path IS NOT NULL AND thumbnail_file_id IS NOT NULL)),
	CONSTRAINT "masterclasses_banner_check" CHECK ((banner_url IS NULL AND banner_path IS NULL AND banner_file_id IS NULL) OR (banner_url IS NOT NULL AND banner_path IS NOT NULL AND banner_file_id IS NOT NULL)),
	CONSTRAINT "masterclasses_publish_content_check" CHECK (status <> 'published' OR (short_description IS NOT NULL AND btrim(short_description) <> '' AND description IS NOT NULL AND btrim(description) <> '' AND thumbnail_url IS NOT NULL AND banner_url IS NOT NULL AND meeting_url IS NOT NULL))
);
--> statement-breakpoint
ALTER TABLE "masterclasses" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "course_enrollments" ALTER COLUMN "course_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "course_enrollments" ADD COLUMN "masterclass_id" uuid;--> statement-breakpoint
ALTER TABLE "masterclasses" ADD CONSTRAINT "fk_masterclasses_creator" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "idx_masterclasses_status_start" ON "masterclasses" USING btree ("status","starts_at");--> statement-breakpoint
ALTER TABLE "course_enrollments" ADD CONSTRAINT "fk_enrollment_masterclass" FOREIGN KEY ("masterclass_id") REFERENCES "public"."masterclasses"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "idx_enrollment_masterclass_status" ON "course_enrollments" USING btree ("masterclass_id","status");--> statement-breakpoint
ALTER TABLE "course_enrollments" ADD CONSTRAINT "enrollment_user_masterclass_unique" UNIQUE("user_id","masterclass_id");--> statement-breakpoint
ALTER TABLE "course_enrollments" ADD CONSTRAINT "enrollment_target_check" CHECK ((course_id IS NULL) <> (masterclass_id IS NULL));