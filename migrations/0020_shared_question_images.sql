ALTER TABLE "public"."mock_questions" DROP CONSTRAINT IF EXISTS "mock_questions_object_unique";
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "mock_questions_object_unique" ON "public"."mock_questions" USING btree ("storage_provider","storage_bucket","object_key") WHERE object_key NOT LIKE '/question-images/%';
--> statement-breakpoint
ALTER TABLE "public"."pyq_questions" DROP CONSTRAINT IF EXISTS "pyq_questions_object_unique";
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "pyq_questions_object_unique" ON "public"."pyq_questions" USING btree ("storage_provider","storage_bucket","object_key") WHERE object_key NOT LIKE '/question-images/%';
--> statement-breakpoint
ALTER TABLE IF EXISTS "public"."av_image_backup_v1" ENABLE ROW LEVEL SECURITY;
