CREATE TABLE "resource_categories" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" varchar(100) NOT NULL,
	"slug" varchar(120) NOT NULL,
	"display_order" integer DEFAULT 1 NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "resource_category_slug_unique" UNIQUE("slug"),
	CONSTRAINT "resource_category_name_check" CHECK (length(trim(name)) > 0 AND lower(trim(name)) NOT IN ('uncategorized','all resources')),
	CONSTRAINT "resource_category_order_check" CHECK (display_order > 0),
	CONSTRAINT "resource_category_slug_check" CHECK (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$')
);
--> statement-breakpoint
ALTER TABLE "resource_categories" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "resources" ADD COLUMN "category_id" uuid;--> statement-breakpoint
CREATE UNIQUE INDEX "resource_category_name_unique" ON "resource_categories" USING btree (lower(trim("name")));--> statement-breakpoint
ALTER TABLE "resources" ADD CONSTRAINT "fk_resources_category" FOREIGN KEY ("category_id") REFERENCES "public"."resource_categories"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "idx_resources_category" ON "resources" USING btree ("category_id");
--> statement-breakpoint
INSERT INTO "resource_categories" ("name","slug","display_order") VALUES
  ('Previous Year Papers','previous-year-papers',1),
  ('Study Notes','study-notes',2),
  ('Object Drawing','object-drawing',3),
  ('Memory Drawing','memory-drawing',4),
  ('Perspective Drawing','perspective-drawing',5),
  ('2D Design','2d-design',6),
  ('Colour Theory','colour-theory',7),
  ('Art Awareness','art-awareness',8),
  ('Practice Sheets','practice-sheets',9);
