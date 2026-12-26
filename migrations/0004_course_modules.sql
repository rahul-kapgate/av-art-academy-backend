CREATE TABLE "course_modules" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"course_id" uuid NOT NULL,
	"module_id" uuid NOT NULL,
	"is_enabled" boolean DEFAULT false NOT NULL,
	"display_order" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "course_modules_course_module_unique" UNIQUE("course_id","module_id"),
	CONSTRAINT "course_modules_display_order_check" CHECK (display_order > 0)
);
--> statement-breakpoint
ALTER TABLE "course_modules" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "modules" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" varchar(100) NOT NULL,
	"slug" varchar(100) NOT NULL,
	"display_order" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "modules_slug_unique" UNIQUE("slug"),
	CONSTRAINT "modules_slug_check" CHECK (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
	CONSTRAINT "modules_display_order_check" CHECK (display_order > 0)
);
--> statement-breakpoint
ALTER TABLE "modules" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "course_modules" ADD CONSTRAINT "fk_course_modules_course" FOREIGN KEY ("course_id") REFERENCES "public"."courses"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "course_modules" ADD CONSTRAINT "fk_course_modules_module" FOREIGN KEY ("module_id") REFERENCES "public"."modules"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "idx_course_modules_module" ON "course_modules" USING btree ("module_id");--> statement-breakpoint
CREATE INDEX "idx_course_modules_enabled_order" ON "course_modules" USING btree ("course_id","display_order") WHERE is_enabled = true;
--> statement-breakpoint
INSERT INTO public.modules (name, slug, display_order)
VALUES ('Resources', 'resources', 1), ('Mock Tests', 'mock-tests', 2),
       ('PYQ Tests', 'pyq-tests', 3), ('Video Lessons', 'video-lessons', 4),
       ('Live Tests', 'live-tests', 5)
ON CONFLICT (slug) DO NOTHING;
--> statement-breakpoint
REVOKE ALL PRIVILEGES ON TABLE public.modules, public.course_modules FROM PUBLIC;
--> statement-breakpoint
DO $$
DECLARE
  api_role text;
BEGIN
  FOREACH api_role IN ARRAY ARRAY['anon', 'authenticated']
  LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = api_role) THEN
      EXECUTE format('REVOKE ALL PRIVILEGES ON TABLE public.modules, public.course_modules FROM %I', api_role);
    END IF;
  END LOOP;
END $$;
