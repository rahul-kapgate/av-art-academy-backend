CREATE TABLE "course_reviews" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"course_id" uuid NOT NULL,
	"user_id" uuid,
	"rating" integer NOT NULL,
	"review_text" varchar(2000) NOT NULL,
	"status" varchar(20) DEFAULT 'pending' NOT NULL,
	"show_on_home" boolean DEFAULT false NOT NULL,
	"moderated_by" uuid,
	"moderated_at" timestamp with time zone,
	"rejection_reason" varchar(1000),
	"legacy_id" varchar(80),
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "course_reviews_course_user_unique" UNIQUE("course_id","user_id"),
	CONSTRAINT "course_reviews_legacy_id_unique" UNIQUE("legacy_id"),
	CONSTRAINT "course_reviews_rating_check" CHECK (rating BETWEEN 1 AND 5),
	CONSTRAINT "course_reviews_text_check" CHECK (length(btrim(review_text)) BETWEEN 1 AND 2000),
	CONSTRAINT "course_reviews_status_check" CHECK (status IN ('pending','approved','rejected')),
	CONSTRAINT "course_reviews_home_check" CHECK (NOT show_on_home OR status = 'approved'),
	CONSTRAINT "course_reviews_reason_check" CHECK (rejection_reason IS NULL OR status = 'rejected')
);
--> statement-breakpoint
ALTER TABLE "course_reviews" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "course_reviews" ADD CONSTRAINT "course_reviews_course_id_courses_id_fk" FOREIGN KEY ("course_id") REFERENCES "public"."courses"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "course_reviews" ADD CONSTRAINT "course_reviews_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "course_reviews" ADD CONSTRAINT "course_reviews_moderated_by_users_id_fk" FOREIGN KEY ("moderated_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "course_reviews_public_idx" ON "course_reviews" USING btree ("course_id","created_at" DESC NULLS LAST,"id") WHERE status = 'approved';--> statement-breakpoint
CREATE INDEX "course_reviews_home_idx" ON "course_reviews" USING btree ("created_at" DESC NULLS LAST,"id") WHERE status = 'approved' AND show_on_home;--> statement-breakpoint
CREATE INDEX "course_reviews_status_idx" ON "course_reviews" USING btree ("status","created_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "course_reviews_user_idx" ON "course_reviews" USING btree ("user_id");