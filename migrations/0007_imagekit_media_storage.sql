ALTER TABLE "mock_questions" ADD COLUMN "imagekit_file_id" text;--> statement-breakpoint
ALTER TABLE "mock_questions" ADD COLUMN "image_url" text;--> statement-breakpoint
ALTER TABLE "resources" ADD COLUMN "imagekit_file_id" text;--> statement-breakpoint
ALTER TABLE "resources" ADD COLUMN "image_url" text;--> statement-breakpoint
ALTER TABLE "mock_questions" ADD CONSTRAINT "mock_questions_imagekit_metadata_check" CHECK (
		(storage_provider IS NOT DISTINCT FROM 'imagekit' AND imagekit_file_id IS NOT NULL AND image_url IS NOT NULL)
		OR (storage_provider IS DISTINCT FROM 'imagekit' AND imagekit_file_id IS NULL AND image_url IS NULL)
	);--> statement-breakpoint
ALTER TABLE "resources" ADD CONSTRAINT "resources_imagekit_metadata_check" CHECK (
		(storage_provider IS NOT DISTINCT FROM 'imagekit' AND resource_type = 'image' AND imagekit_file_id IS NOT NULL AND image_url IS NOT NULL)
		OR (storage_provider IS DISTINCT FROM 'imagekit' AND imagekit_file_id IS NULL AND image_url IS NULL)
	);