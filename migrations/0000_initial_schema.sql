CREATE TABLE "course_details" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"course_id" uuid NOT NULL,
	"subtitle" varchar(255),
	"description" text,
	"banner_path" text,
	"category" varchar(100),
	"level" varchar(50),
	"language" varchar(100),
	"what_you_will_learn" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"course_includes" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"course_highlights" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"estimated_duration_minutes" integer,
	"certificate_available" boolean DEFAULT false NOT NULL,
	"live_classes_available" boolean DEFAULT false NOT NULL,
	"whatsapp_contact" varchar(20),
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"banner_file_id" text,
	"banner_url" text,
	CONSTRAINT "course_details_course_unique" UNIQUE("course_id"),
	CONSTRAINT "course_details_duration_check" CHECK ((estimated_duration_minutes IS NULL) OR (estimated_duration_minutes >= 0)),
	CONSTRAINT "course_details_highlights_array_check" CHECK (jsonb_typeof(course_highlights) = 'array'::text),
	CONSTRAINT "course_details_includes_array_check" CHECK (jsonb_typeof(course_includes) = 'array'::text),
	CONSTRAINT "course_details_learning_array_check" CHECK (jsonb_typeof(what_you_will_learn) = 'array'::text)
);
--> statement-breakpoint
ALTER TABLE "course_details" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "courses" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"title" varchar(180) NOT NULL,
	"slug" varchar(200) NOT NULL,
	"short_description" varchar(500),
	"thumbnail_path" text,
	"status" varchar(20) DEFAULT 'draft' NOT NULL,
	"visibility" varchar(20) DEFAULT 'public' NOT NULL,
	"is_free" boolean DEFAULT false NOT NULL,
	"price_amount" bigint DEFAULT 0 NOT NULL,
	"sale_price_amount" bigint,
	"currency" char(3) DEFAULT 'INR' NOT NULL,
	"access_type" varchar(20) DEFAULT 'lifetime' NOT NULL,
	"access_duration_days" integer,
	"access_end_at" timestamp with time zone,
	"created_by" uuid NOT NULL,
	"published_at" timestamp with time zone,
	"archived_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"thumbnail_file_id" text,
	"thumbnail_url" text,
	CONSTRAINT "courses_slug_unique" UNIQUE("slug"),
	CONSTRAINT "courses_access_configuration_check" CHECK ((((access_type)::text = 'lifetime'::text) AND (access_duration_days IS NULL) AND (access_end_at IS NULL)) OR (((access_type)::text = 'duration'::text) AND (access_duration_days IS NOT NULL) AND (access_duration_days > 0) AND (access_end_at IS NULL)) OR (((access_type)::text = 'fixed_date'::text) AND (access_duration_days IS NULL) AND (access_end_at IS NOT NULL))),
	CONSTRAINT "courses_access_type_check" CHECK ((access_type)::text = ANY ((ARRAY['lifetime'::character varying, 'duration'::character varying, 'fixed_date'::character varying])::text[])),
	CONSTRAINT "courses_currency_check" CHECK (currency ~ '^[A-Z]{3}$'::text),
	CONSTRAINT "courses_free_paid_price_check" CHECK (((is_free = true) AND (price_amount = 0) AND (sale_price_amount IS NULL)) OR ((is_free = false) AND (price_amount > 0))),
	CONSTRAINT "courses_price_non_negative_check" CHECK (price_amount >= 0),
	CONSTRAINT "courses_sale_price_check" CHECK ((sale_price_amount IS NULL) OR ((sale_price_amount > 0) AND (sale_price_amount < price_amount))),
	CONSTRAINT "courses_sale_price_non_negative_check" CHECK ((sale_price_amount IS NULL) OR (sale_price_amount >= 0)),
	CONSTRAINT "courses_slug_format_check" CHECK ((slug)::text ~ '^[a-z0-9]+(-[a-z0-9]+)*$'::text),
	CONSTRAINT "courses_status_check" CHECK ((status)::text = ANY ((ARRAY['draft'::character varying, 'published'::character varying, 'archived'::character varying])::text[])),
	CONSTRAINT "courses_visibility_check" CHECK ((visibility)::text = ANY ((ARRAY['public'::character varying, 'unlisted'::character varying])::text[]))
);
--> statement-breakpoint
ALTER TABLE "courses" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "otp_verifications" (
	"otp_id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"pending_user_id" uuid,
	"purpose" varchar(50) NOT NULL,
	"otp_hash" text NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"attempts" integer DEFAULT 0 NOT NULL,
	"verified_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"user_id" uuid,
	CONSTRAINT "otp_owner_check" CHECK (((user_id IS NOT NULL) AND (pending_user_id IS NULL)) OR ((user_id IS NULL) AND (pending_user_id IS NOT NULL))),
	CONSTRAINT "otp_purpose_check" CHECK ((purpose)::text = ANY ((ARRAY['registration'::character varying, 'forgot_password'::character varying])::text[]))
);
--> statement-breakpoint
ALTER TABLE "otp_verifications" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "password_reset_sessions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"token_hash" text NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"consumed_at" timestamp with time zone,
	"revoked_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "password_reset_sessions_token_unique" UNIQUE("token_hash")
);
--> statement-breakpoint
ALTER TABLE "password_reset_sessions" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "pending_users" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" varchar(100) NOT NULL,
	"email" varchar(255) NOT NULL,
	"mobile" varchar(15),
	"password_hash" text NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "pending_users_email_unique" UNIQUE("email")
);
--> statement-breakpoint
ALTER TABLE "pending_users" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "roles" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" varchar(50) NOT NULL,
	"slug" varchar(50) NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "roles_name_unique" UNIQUE("name"),
	CONSTRAINT "roles_slug_unique" UNIQUE("slug")
);
--> statement-breakpoint
ALTER TABLE "roles" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "user_sessions" (
	"session_id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"refresh_token_hash" text NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"revoked_at" timestamp with time zone,
	"ip_address" "inet",
	"user_agent" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"device_id" uuid,
	"device_name" varchar(150),
	"platform" varchar(20),
	"last_used_at" timestamp with time zone,
	"revoked_reason" varchar(50),
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "user_sessions_platform_check" CHECK ((platform IS NULL) OR ((platform)::text = ANY ((ARRAY['web'::character varying, 'android'::character varying, 'ios'::character varying])::text[])))
);
--> statement-breakpoint
ALTER TABLE "user_sessions" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "users" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" varchar(100) NOT NULL,
	"email" varchar(255) NOT NULL,
	"mobile" varchar(15),
	"profile_picture" text,
	"google_id" varchar(255),
	"auth_provider" varchar(20) DEFAULT 'email' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"password_hash" text,
	"password_changed_at" timestamp with time zone,
	"role_id" uuid NOT NULL,
	CONSTRAINT "users_email_unique" UNIQUE("email"),
	CONSTRAINT "users_mobile_unique" UNIQUE("mobile"),
	CONSTRAINT "users_google_id_unique" UNIQUE("google_id"),
	CONSTRAINT "users_auth_provider_check" CHECK ((auth_provider)::text = ANY ((ARRAY['email'::character varying, 'google'::character varying, 'both'::character varying])::text[]))
);
--> statement-breakpoint
ALTER TABLE "users" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "course_details" ADD CONSTRAINT "fk_course_details_course" FOREIGN KEY ("course_id") REFERENCES "public"."courses"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "courses" ADD CONSTRAINT "fk_courses_created_by" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "otp_verifications" ADD CONSTRAINT "fk_otp_pending_user" FOREIGN KEY ("pending_user_id") REFERENCES "public"."pending_users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "otp_verifications" ADD CONSTRAINT "fk_otp_user" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "password_reset_sessions" ADD CONSTRAINT "fk_password_reset_user" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_sessions" ADD CONSTRAINT "fk_user_sessions_user" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "users" ADD CONSTRAINT "fk_users_role" FOREIGN KEY ("role_id") REFERENCES "public"."roles"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "idx_course_details_category" ON "course_details" USING btree ("category" text_ops);--> statement-breakpoint
CREATE INDEX "idx_course_details_course_id" ON "course_details" USING btree ("course_id" uuid_ops);--> statement-breakpoint
CREATE INDEX "idx_courses_created_by" ON "courses" USING btree ("created_by" uuid_ops);--> statement-breakpoint
CREATE INDEX "idx_courses_public_catalog" ON "courses" USING btree ("published_at" timestamptz_ops) WHERE (((status)::text = 'published'::text) AND ((visibility)::text = 'public'::text));--> statement-breakpoint
CREATE INDEX "idx_courses_published_at" ON "courses" USING btree ("published_at" timestamptz_ops);--> statement-breakpoint
CREATE INDEX "idx_courses_status" ON "courses" USING btree ("status" text_ops);--> statement-breakpoint
CREATE INDEX "idx_courses_status_visibility" ON "courses" USING btree ("status" text_ops,"visibility" text_ops);--> statement-breakpoint
CREATE INDEX "idx_courses_visibility" ON "courses" USING btree ("visibility" text_ops);--> statement-breakpoint
CREATE INDEX "idx_otp_forgot_password_user" ON "otp_verifications" USING btree ("user_id" uuid_ops,"created_at" timestamptz_ops) WHERE ((purpose)::text = 'forgot_password'::text);--> statement-breakpoint
CREATE INDEX "idx_password_reset_sessions_active" ON "password_reset_sessions" USING btree ("user_id" uuid_ops,"expires_at" timestamptz_ops) WHERE ((consumed_at IS NULL) AND (revoked_at IS NULL));--> statement-breakpoint
CREATE INDEX "idx_password_reset_sessions_user" ON "password_reset_sessions" USING btree ("user_id" uuid_ops);--> statement-breakpoint
CREATE UNIQUE INDEX "idx_user_sessions_active_device" ON "user_sessions" USING btree ("user_id" uuid_ops,"device_id" uuid_ops) WHERE ((revoked_at IS NULL) AND (device_id IS NOT NULL));--> statement-breakpoint
CREATE INDEX "idx_user_sessions_active_user" ON "user_sessions" USING btree ("user_id" uuid_ops,"expires_at" timestamptz_ops) WHERE (revoked_at IS NULL);--> statement-breakpoint
CREATE INDEX "idx_user_sessions_device_id" ON "user_sessions" USING btree ("device_id" uuid_ops);--> statement-breakpoint
CREATE INDEX "idx_user_sessions_expires_at" ON "user_sessions" USING btree ("expires_at" timestamptz_ops);--> statement-breakpoint
CREATE UNIQUE INDEX "idx_user_sessions_refresh_token_hash" ON "user_sessions" USING btree ("refresh_token_hash" text_ops);--> statement-breakpoint
CREATE INDEX "idx_user_sessions_user_id" ON "user_sessions" USING btree ("user_id" uuid_ops);