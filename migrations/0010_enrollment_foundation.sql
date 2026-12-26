CREATE TABLE "coupon_courses" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"coupon_id" uuid NOT NULL,
	"course_id" uuid NOT NULL,
	CONSTRAINT "coupon_course_unique" UNIQUE("coupon_id","course_id")
);
--> statement-breakpoint
ALTER TABLE "coupon_courses" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "coupon_redemptions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"coupon_id" uuid NOT NULL,
	"order_id" uuid NOT NULL,
	"status" varchar(20) DEFAULT 'reserved' NOT NULL,
	"reserved_until" timestamp with time zone NOT NULL,
	"redeemed_at" timestamp with time zone,
	"released_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "redemption_order_unique" UNIQUE("order_id"),
	CONSTRAINT "redemption_state_check" CHECK (reserved_until > created_at AND ((status = 'reserved' AND redeemed_at IS NULL AND released_at IS NULL) OR (status = 'redeemed' AND redeemed_at IS NOT NULL AND released_at IS NULL) OR (status = 'released' AND redeemed_at IS NULL AND released_at IS NOT NULL)))
);
--> statement-breakpoint
ALTER TABLE "coupon_redemptions" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "coupons" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"code" varchar(50) NOT NULL,
	"description" text,
	"discount_type" varchar(20) NOT NULL,
	"percentage_bps" integer,
	"fixed_discount_paise" bigint,
	"max_discount_paise" bigint,
	"min_purchase_paise" bigint DEFAULT 0 NOT NULL,
	"scope" varchar(20) DEFAULT 'all_courses' NOT NULL,
	"total_usage_limit" integer,
	"per_user_limit" integer DEFAULT 1 NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"valid_from" timestamp with time zone DEFAULT now() NOT NULL,
	"valid_until" timestamp with time zone,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "coupon_code_unique" UNIQUE("code"),
	CONSTRAINT "coupon_code_check" CHECK (code ~ '^[A-Z0-9][A-Z0-9_-]{0,49}$'),
	CONSTRAINT "coupon_discount_check" CHECK ((discount_type = 'percentage' AND percentage_bps IS NOT NULL AND percentage_bps BETWEEN 1 AND 10000 AND fixed_discount_paise IS NULL AND (max_discount_paise IS NULL OR max_discount_paise BETWEEN 1 AND 9000000000000)) OR (discount_type = 'fixed' AND fixed_discount_paise IS NOT NULL AND fixed_discount_paise BETWEEN 1 AND 9000000000000 AND percentage_bps IS NULL AND max_discount_paise IS NULL)),
	CONSTRAINT "coupon_rules_check" CHECK (scope IN ('all_courses','selected_courses') AND min_purchase_paise BETWEEN 0 AND 9000000000000 AND per_user_limit > 0 AND (total_usage_limit IS NULL OR total_usage_limit > 0) AND (valid_until IS NULL OR valid_until > valid_from))
);
--> statement-breakpoint
ALTER TABLE "coupons" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "course_enrollments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid,
	"course_id" uuid NOT NULL,
	"source" varchar(20) NOT NULL,
	"status" varchar(20) DEFAULT 'pending' NOT NULL,
	"enrolled_at" timestamp with time zone DEFAULT now() NOT NULL,
	"starts_at" timestamp with time zone,
	"expires_at" timestamp with time zone,
	"enrolled_by" uuid,
	"revoked_at" timestamp with time zone,
	"revoked_by" uuid,
	"revocation_reason" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "enrollment_user_course_unique" UNIQUE("user_id","course_id"),
	CONSTRAINT "enrollment_source_check" CHECK (source IN ('free','manual','purchase')),
	CONSTRAINT "enrollment_status_check" CHECK (status IN ('pending','active','revoked')),
	CONSTRAINT "enrollment_access_check" CHECK ((status <> 'active' OR starts_at IS NOT NULL) AND (expires_at IS NULL OR (starts_at IS NOT NULL AND expires_at > starts_at))),
	CONSTRAINT "enrollment_revocation_check" CHECK ((status = 'revoked' AND revoked_at IS NOT NULL AND revocation_reason IS NOT NULL AND length(trim(revocation_reason)) > 0) OR (status <> 'revoked' AND revoked_at IS NULL AND revoked_by IS NULL AND revocation_reason IS NULL))
);
--> statement-breakpoint
ALTER TABLE "course_enrollments" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "enrollment_orders" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"enrollment_id" uuid NOT NULL,
	"source" varchar(20) NOT NULL,
	"collection_mode" varchar(20) NOT NULL,
	"environment" varchar(10) NOT NULL,
	"status" varchar(20) DEFAULT 'pending' NOT NULL,
	"currency" char(3) DEFAULT 'INR' NOT NULL,
	"list_price_paise" bigint NOT NULL,
	"sale_discount_paise" bigint DEFAULT 0 NOT NULL,
	"manual_discount_paise" bigint DEFAULT 0 NOT NULL,
	"coupon_discount_paise" bigint DEFAULT 0 NOT NULL,
	"final_amount_paise" bigint NOT NULL,
	"coupon_code_snapshot" varchar(50),
	"coupon_stack_override" boolean DEFAULT false NOT NULL,
	"negotiation_reason" text,
	"created_by" uuid,
	"confirmed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "enrollment_order_environment_unique" UNIQUE("id","environment"),
	CONSTRAINT "enrollment_order_state_check" CHECK (status IN ('pending','confirmed','cancelled') AND environment IN ('test','live') AND currency = 'INR' AND ((status = 'confirmed') = (confirmed_at IS NOT NULL))),
	CONSTRAINT "enrollment_order_amount_check" CHECK (list_price_paise BETWEEN 0 AND 9000000000000 AND sale_discount_paise BETWEEN 0 AND list_price_paise AND manual_discount_paise BETWEEN 0 AND list_price_paise-sale_discount_paise AND coupon_discount_paise BETWEEN 0 AND list_price_paise-sale_discount_paise-manual_discount_paise AND final_amount_paise = list_price_paise-sale_discount_paise-manual_discount_paise-coupon_discount_paise),
	CONSTRAINT "enrollment_order_source_check" CHECK ((source = 'free' AND collection_mode = 'free' AND list_price_paise = 0) OR (source = 'manual' AND ((collection_mode = 'free' AND final_amount_paise = 0) OR (collection_mode IN ('full','installments') AND final_amount_paise > 0))) OR (source = 'purchase' AND list_price_paise > 0 AND ((collection_mode = 'full' AND final_amount_paise > 0) OR (collection_mode = 'free' AND final_amount_paise = 0)))),
	CONSTRAINT "enrollment_order_manual_check" CHECK ((manual_discount_paise = 0 OR (source = 'manual' AND negotiation_reason IS NOT NULL AND length(trim(negotiation_reason)) > 0)) AND (NOT coupon_stack_override OR (source = 'manual' AND manual_discount_paise > 0 AND coupon_discount_paise > 0)) AND (manual_discount_paise = 0 OR coupon_discount_paise = 0 OR coupon_stack_override)),
	CONSTRAINT "enrollment_order_coupon_check" CHECK ((coupon_discount_paise > 0 AND coupon_code_snapshot IS NOT NULL AND length(trim(coupon_code_snapshot)) > 0) OR (coupon_discount_paise = 0 AND coupon_code_snapshot IS NULL))
);
--> statement-breakpoint
ALTER TABLE "enrollment_orders" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "installments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"order_id" uuid NOT NULL,
	"installment_number" integer NOT NULL,
	"amount_paise" bigint NOT NULL,
	"due_date" date NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "installment_order_number_unique" UNIQUE("order_id","installment_number"),
	CONSTRAINT "installment_id_order_unique" UNIQUE("id","order_id"),
	CONSTRAINT "installment_amount_check" CHECK (installment_number > 0 AND amount_paise BETWEEN 1 AND 9000000000000)
);
--> statement-breakpoint
ALTER TABLE "installments" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "payment_webhook_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"provider" varchar(20) DEFAULT 'razorpay' NOT NULL,
	"environment" varchar(10) NOT NULL,
	"event_id" varchar(180) NOT NULL,
	"event_type" varchar(100) NOT NULL,
	"payload_hash" char(64) NOT NULL,
	"status" varchar(20) DEFAULT 'received' NOT NULL,
	"attempts" integer DEFAULT 0 NOT NULL,
	"received_at" timestamp with time zone DEFAULT now() NOT NULL,
	"processed_at" timestamp with time zone,
	CONSTRAINT "webhook_event_unique" UNIQUE("provider","environment","event_id"),
	CONSTRAINT "webhook_event_check" CHECK (provider = 'razorpay' AND environment IN ('test','live') AND status IN ('received','processed','failed') AND attempts >= 0 AND payload_hash ~ '^[a-f0-9]{64}$' AND ((status = 'processed') = (processed_at IS NOT NULL)))
);
--> statement-breakpoint
ALTER TABLE "payment_webhook_events" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "payments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"order_id" uuid NOT NULL,
	"installment_id" uuid,
	"original_payment_id" uuid,
	"environment" varchar(10) NOT NULL,
	"transaction_type" varchar(20) DEFAULT 'collection' NOT NULL,
	"provider" varchar(20) NOT NULL,
	"method" varchar(20),
	"status" varchar(20) DEFAULT 'pending' NOT NULL,
	"amount_paise" bigint NOT NULL,
	"currency" char(3) DEFAULT 'INR' NOT NULL,
	"gateway_order_id" varchar(100),
	"gateway_payment_id" varchar(100),
	"gateway_refund_id" varchar(100),
	"offline_reference" varchar(180),
	"recorded_by" uuid,
	"settled_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "payment_id_order_unique" UNIQUE("id","order_id"),
	CONSTRAINT "payment_base_check" CHECK (environment IN ('test','live') AND status IN ('pending','succeeded','failed','cancelled') AND currency = 'INR' AND amount_paise BETWEEN 1 AND 9000000000000 AND ((status = 'succeeded') = (settled_at IS NOT NULL))),
	CONSTRAINT "payment_kind_check" CHECK ((transaction_type = 'collection' AND original_payment_id IS NULL AND gateway_refund_id IS NULL) OR (transaction_type = 'refund' AND original_payment_id IS NOT NULL AND original_payment_id <> id AND gateway_order_id IS NULL)),
	CONSTRAINT "payment_provider_check" CHECK ((provider = 'offline' AND method IS NOT NULL AND method IN ('cash','upi','bank_transfer','other') AND gateway_order_id IS NULL AND gateway_payment_id IS NULL AND gateway_refund_id IS NULL AND (status <> 'succeeded' OR method NOT IN ('upi','bank_transfer') OR (offline_reference IS NOT NULL AND length(trim(offline_reference)) > 0))) OR (provider = 'razorpay' AND offline_reference IS NULL AND (status <> 'succeeded' OR (transaction_type = 'collection' AND gateway_order_id IS NOT NULL AND gateway_payment_id IS NOT NULL) OR (transaction_type = 'refund' AND gateway_payment_id IS NOT NULL AND gateway_refund_id IS NOT NULL))))
);
--> statement-breakpoint
ALTER TABLE "payments" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "coupon_courses" ADD CONSTRAINT "fk_coupon_course_coupon" FOREIGN KEY ("coupon_id") REFERENCES "public"."coupons"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "coupon_courses" ADD CONSTRAINT "fk_coupon_course_course" FOREIGN KEY ("course_id") REFERENCES "public"."courses"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "coupon_redemptions" ADD CONSTRAINT "fk_redemption_coupon" FOREIGN KEY ("coupon_id") REFERENCES "public"."coupons"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "coupon_redemptions" ADD CONSTRAINT "fk_redemption_order" FOREIGN KEY ("order_id") REFERENCES "public"."enrollment_orders"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "coupons" ADD CONSTRAINT "fk_coupon_creator" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "course_enrollments" ADD CONSTRAINT "fk_enrollment_user" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "course_enrollments" ADD CONSTRAINT "fk_enrollment_course" FOREIGN KEY ("course_id") REFERENCES "public"."courses"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "course_enrollments" ADD CONSTRAINT "fk_enrollment_creator" FOREIGN KEY ("enrolled_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "course_enrollments" ADD CONSTRAINT "fk_enrollment_revoker" FOREIGN KEY ("revoked_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "enrollment_orders" ADD CONSTRAINT "fk_enrollment_order_enrollment" FOREIGN KEY ("enrollment_id") REFERENCES "public"."course_enrollments"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "enrollment_orders" ADD CONSTRAINT "fk_enrollment_order_creator" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "installments" ADD CONSTRAINT "fk_installment_order" FOREIGN KEY ("order_id") REFERENCES "public"."enrollment_orders"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payments" ADD CONSTRAINT "fk_payment_order_environment" FOREIGN KEY ("order_id","environment") REFERENCES "public"."enrollment_orders"("id","environment") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payments" ADD CONSTRAINT "fk_payment_installment_order" FOREIGN KEY ("installment_id","order_id") REFERENCES "public"."installments"("id","order_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payments" ADD CONSTRAINT "fk_refund_original_payment" FOREIGN KEY ("original_payment_id","order_id") REFERENCES "public"."payments"("id","order_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payments" ADD CONSTRAINT "fk_payment_recorder" FOREIGN KEY ("recorded_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "idx_coupon_course_course" ON "coupon_courses" USING btree ("course_id");--> statement-breakpoint
CREATE INDEX "idx_redemption_usage" ON "coupon_redemptions" USING btree ("coupon_id","status","reserved_until");--> statement-breakpoint
CREATE INDEX "idx_enrollment_course_status" ON "course_enrollments" USING btree ("course_id","status");--> statement-breakpoint
CREATE INDEX "idx_enrollment_expiry" ON "course_enrollments" USING btree ("expires_at");--> statement-breakpoint
CREATE UNIQUE INDEX "enrollment_order_one_pending" ON "enrollment_orders" USING btree ("enrollment_id") WHERE status = 'pending';--> statement-breakpoint
CREATE INDEX "idx_enrollment_orders_enrollment" ON "enrollment_orders" USING btree ("enrollment_id","created_at");--> statement-breakpoint
CREATE INDEX "idx_installment_due" ON "installments" USING btree ("due_date");--> statement-breakpoint
CREATE INDEX "idx_webhook_event_state" ON "payment_webhook_events" USING btree ("status","received_at");--> statement-breakpoint
CREATE UNIQUE INDEX "payment_gateway_order_unique" ON "payments" USING btree ("environment","gateway_order_id") WHERE transaction_type = 'collection' AND gateway_order_id IS NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "payment_gateway_payment_unique" ON "payments" USING btree ("environment","gateway_payment_id") WHERE transaction_type = 'collection' AND gateway_payment_id IS NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "payment_gateway_refund_unique" ON "payments" USING btree ("environment","gateway_refund_id") WHERE gateway_refund_id IS NOT NULL;--> statement-breakpoint
CREATE INDEX "idx_payment_order_status" ON "payments" USING btree ("order_id","status");--> statement-breakpoint
CREATE INDEX "idx_payment_installment" ON "payments" USING btree ("installment_id");--> statement-breakpoint
CREATE INDEX "idx_payment_original" ON "payments" USING btree ("original_payment_id");
--> statement-breakpoint
REVOKE ALL PRIVILEGES ON TABLE public.course_enrollments, public.enrollment_orders, public.installments, public.payments, public.coupons, public.coupon_courses, public.coupon_redemptions, public.payment_webhook_events FROM PUBLIC;
--> statement-breakpoint
DO $$
DECLARE api_role text;
BEGIN
  FOREACH api_role IN ARRAY ARRAY['anon','authenticated']
  LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname=api_role) THEN
      EXECUTE format('REVOKE ALL PRIVILEGES ON TABLE public.course_enrollments, public.enrollment_orders, public.installments, public.payments, public.coupons, public.coupon_courses, public.coupon_redemptions, public.payment_webhook_events FROM %I',api_role);
    END IF;
  END LOOP;
END $$;
