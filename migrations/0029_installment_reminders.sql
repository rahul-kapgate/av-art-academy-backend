CREATE TABLE "installment_reminders" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"installment_id" uuid NOT NULL,
	"due_date" date NOT NULL,
	"sent_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "installment_reminder_due_unique" UNIQUE("installment_id","due_date")
);
--> statement-breakpoint
ALTER TABLE "installment_reminders" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "installment_reminders" ADD CONSTRAINT "fk_installment_reminder_installment" FOREIGN KEY ("installment_id") REFERENCES "public"."installments"("id") ON DELETE cascade ON UPDATE no action;