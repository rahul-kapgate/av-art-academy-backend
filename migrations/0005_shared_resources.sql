CREATE TABLE "course_resources" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"course_id" uuid NOT NULL,
	"resource_id" uuid NOT NULL,
	"display_order" integer NOT NULL,
	"is_free" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "course_resources_course_resource_unique" UNIQUE("course_id","resource_id"),
	CONSTRAINT "course_resources_order_check" CHECK (display_order > 0)
);
--> statement-breakpoint
ALTER TABLE "course_resources" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "resources" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"title" varchar(180) NOT NULL,
	"description" text,
	"resource_type" varchar(20) NOT NULL,
	"status" varchar(20) DEFAULT 'draft' NOT NULL,
	"storage_provider" varchar(40),
	"storage_bucket" varchar(255),
	"object_key" text,
	"file_name" varchar(255),
	"file_size" integer,
	"mime_type" varchar(100),
	"external_url" text,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "resources_object_unique" UNIQUE("storage_provider","storage_bucket","object_key"),
	CONSTRAINT "resources_type_check" CHECK (resource_type IN ('pdf', 'image', 'link')),
	CONSTRAINT "resources_status_check" CHECK (status IN ('draft', 'published', 'archived')),
	CONSTRAINT "resources_file_size_check" CHECK (file_size IS NULL OR file_size > 0),
	CONSTRAINT "resources_location_check" CHECK (
		(resource_type = 'link' AND external_url IS NOT NULL AND storage_provider IS NULL AND storage_bucket IS NULL AND object_key IS NULL AND file_name IS NULL AND file_size IS NULL AND mime_type IS NULL)
		OR (resource_type IN ('pdf', 'image') AND external_url IS NULL AND (
			(storage_provider IS NULL AND storage_bucket IS NULL AND object_key IS NULL AND file_name IS NULL AND file_size IS NULL AND mime_type IS NULL)
			OR (storage_provider IS NOT NULL AND storage_bucket IS NOT NULL AND object_key IS NOT NULL AND file_name IS NOT NULL AND file_size IS NOT NULL AND mime_type IS NOT NULL)
		))
	),
	CONSTRAINT "resources_publish_check" CHECK (status <> 'published' OR resource_type = 'link' OR object_key IS NOT NULL)
);
--> statement-breakpoint
ALTER TABLE "resources" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "storage_cleanup_jobs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"storage_provider" varchar(40) NOT NULL,
	"storage_bucket" varchar(255) NOT NULL,
	"object_key" text NOT NULL,
	"available_at" timestamp with time zone DEFAULT now() NOT NULL,
	"attempts" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "storage_cleanup_location_unique" UNIQUE("storage_provider","storage_bucket","object_key"),
	CONSTRAINT "storage_cleanup_attempts_check" CHECK (attempts >= 0)
);
--> statement-breakpoint
ALTER TABLE "storage_cleanup_jobs" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "course_resources" ADD CONSTRAINT "fk_course_resources_course" FOREIGN KEY ("course_id") REFERENCES "public"."courses"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "course_resources" ADD CONSTRAINT "fk_course_resources_resource" FOREIGN KEY ("resource_id") REFERENCES "public"."resources"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "resources" ADD CONSTRAINT "fk_resources_created_by" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "idx_course_resources_resource" ON "course_resources" USING btree ("resource_id");--> statement-breakpoint
CREATE INDEX "idx_course_resources_order" ON "course_resources" USING btree ("course_id","display_order");--> statement-breakpoint
CREATE INDEX "idx_resources_status" ON "resources" USING btree ("status","created_at");--> statement-breakpoint
CREATE INDEX "idx_storage_cleanup_due" ON "storage_cleanup_jobs" USING btree ("available_at");
--> statement-breakpoint
REVOKE ALL PRIVILEGES ON TABLE public.resources, public.course_resources, public.storage_cleanup_jobs FROM PUBLIC;
--> statement-breakpoint
DO $$
DECLARE api_role text;
BEGIN
  FOREACH api_role IN ARRAY ARRAY['anon', 'authenticated']
  LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = api_role) THEN
      EXECUTE format('REVOKE ALL PRIVILEGES ON TABLE public.resources, public.course_resources, public.storage_cleanup_jobs FROM %I', api_role);
    END IF;
  END LOOP;
END $$;
