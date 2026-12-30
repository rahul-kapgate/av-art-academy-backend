CREATE TABLE "affiliate_product_categories" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" varchar(100) NOT NULL,
	"slug" varchar(100) NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "affiliate_categories_slug_unique" UNIQUE("slug"),
	CONSTRAINT "affiliate_categories_valid" CHECK (length(btrim(name)) > 0 AND slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' AND sort_order >= 0)
);
--> statement-breakpoint
ALTER TABLE "affiliate_product_categories" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "affiliate_products" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"category_id" uuid NOT NULL,
	"name" varchar(150) NOT NULL,
	"description" varchar(2000) DEFAULT '' NOT NULL,
	"affiliate_url" varchar(2048) NOT NULL,
	"platform" varchar(80) NOT NULL,
	"image_url" text,
	"imagekit_file_id" text,
	"is_active" boolean DEFAULT false NOT NULL,
	"is_featured" boolean DEFAULT false NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"click_count" bigint DEFAULT 0 NOT NULL,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "affiliate_products_valid" CHECK (length(btrim(name)) > 0 AND length(btrim(platform)) > 0 AND affiliate_url ~* '^https://' AND sort_order >= 0 AND click_count >= 0),
	CONSTRAINT "affiliate_products_image_check" CHECK ((image_url IS NULL) = (imagekit_file_id IS NULL) AND (NOT is_active OR image_url IS NOT NULL))
);
--> statement-breakpoint
ALTER TABLE "affiliate_products" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "affiliate_products" ADD CONSTRAINT "affiliate_products_category_id_affiliate_product_categories_id_fk" FOREIGN KEY ("category_id") REFERENCES "public"."affiliate_product_categories"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "affiliate_products" ADD CONSTRAINT "affiliate_products_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "affiliate_categories_catalog_idx" ON "affiliate_product_categories" USING btree ("is_active","sort_order","name");--> statement-breakpoint
CREATE INDEX "affiliate_products_category_idx" ON "affiliate_products" USING btree ("category_id");--> statement-breakpoint
CREATE INDEX "affiliate_products_catalog_idx" ON "affiliate_products" USING btree ("is_active","is_featured" DESC NULLS LAST,"sort_order","created_at" DESC NULLS LAST,"id");