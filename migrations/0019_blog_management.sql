CREATE TABLE "blog_categories" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" varchar(100) NOT NULL,
	"slug" varchar(120) NOT NULL,
	"description" varchar(500),
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "blog_categories_slug_unique" UNIQUE("slug"),
	CONSTRAINT "blog_categories_slug_check" CHECK (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
	CONSTRAINT "blog_categories_name_check" CHECK (length(btrim(name)) > 0)
);
--> statement-breakpoint
ALTER TABLE "blog_categories" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "blog_course_assignments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"blog_id" uuid NOT NULL,
	"course_id" uuid NOT NULL,
	"display_order" integer NOT NULL,
	CONSTRAINT "blog_course_assignments_pair_unique" UNIQUE("blog_id","course_id"),
	CONSTRAINT "blog_course_assignments_order_unique" UNIQUE("blog_id","display_order"),
	CONSTRAINT "blog_course_assignments_order_check" CHECK (display_order > 0)
);
--> statement-breakpoint
ALTER TABLE "blog_course_assignments" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "blogs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"category_id" uuid NOT NULL,
	"title" varchar(180) NOT NULL,
	"slug" varchar(200) NOT NULL,
	"excerpt" varchar(500) DEFAULT '' NOT NULL,
	"content_markdown" text DEFAULT '' NOT NULL,
	"author_name" varchar(100) DEFAULT 'AV Art Academy' NOT NULL,
	"cover_url" text,
	"cover_file_id" text,
	"cover_path" text,
	"cover_alt" varchar(180) DEFAULT '' NOT NULL,
	"seo_title" varchar(70),
	"seo_description" varchar(160),
	"status" varchar(20) DEFAULT 'draft' NOT NULL,
	"created_by" uuid,
	"published_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "blogs_slug_unique" UNIQUE("slug"),
	CONSTRAINT "blogs_slug_check" CHECK (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
	CONSTRAINT "blogs_status_check" CHECK (status IN ('draft','published','archived')),
	CONSTRAINT "blogs_content_check" CHECK (length(content_markdown) <= 30000 AND length(btrim(title)) > 0 AND length(btrim(author_name)) > 0),
	CONSTRAINT "blogs_cover_check" CHECK (num_nonnulls(cover_url,cover_file_id,cover_path) IN (0,3)),
	CONSTRAINT "blogs_publish_check" CHECK (status <> 'published' OR (published_at IS NOT NULL AND cover_url IS NOT NULL AND length(btrim(cover_alt)) > 0 AND length(btrim(excerpt)) > 0 AND length(btrim(content_markdown)) > 0))
);
--> statement-breakpoint
ALTER TABLE "blogs" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "blog_course_assignments" ADD CONSTRAINT "blog_course_assignments_blog_id_blogs_id_fk" FOREIGN KEY ("blog_id") REFERENCES "public"."blogs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "blog_course_assignments" ADD CONSTRAINT "blog_course_assignments_course_id_courses_id_fk" FOREIGN KEY ("course_id") REFERENCES "public"."courses"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "blogs" ADD CONSTRAINT "blogs_category_id_blog_categories_id_fk" FOREIGN KEY ("category_id") REFERENCES "public"."blog_categories"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "blogs" ADD CONSTRAINT "blogs_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "idx_blog_course_assignments_course" ON "blog_course_assignments" USING btree ("course_id");--> statement-breakpoint
CREATE INDEX "idx_blogs_category" ON "blogs" USING btree ("category_id");--> statement-breakpoint
CREATE INDEX "idx_blogs_created_by" ON "blogs" USING btree ("created_by");--> statement-breakpoint
CREATE INDEX "idx_blogs_public" ON "blogs" USING btree ("published_at" DESC NULLS LAST,"id") WHERE status = 'published';--> statement-breakpoint
CREATE INDEX "idx_blogs_status_created" ON "blogs" USING btree ("status","created_at" DESC NULLS LAST);
--> statement-breakpoint
REVOKE ALL PRIVILEGES ON TABLE public.blog_categories, public.blogs, public.blog_course_assignments FROM PUBLIC;
--> statement-breakpoint
DO $$
DECLARE api_role text;
BEGIN
  FOREACH api_role IN ARRAY ARRAY['anon','authenticated']
  LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname=api_role) THEN
      EXECUTE format('REVOKE ALL PRIVILEGES ON TABLE public.blog_categories, public.blogs, public.blog_course_assignments FROM %I',api_role);
    END IF;
  END LOOP;
END $$;
