ALTER TABLE "courses" ADD COLUMN "display_order" integer;--> statement-breakpoint
ALTER TABLE "courses" ADD CONSTRAINT "courses_display_order_check" CHECK (display_order IS NULL OR display_order > 0);