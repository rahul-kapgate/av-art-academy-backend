import { pgTable, index, foreignKey, check, uuid, varchar, text, timestamp, integer, unique, uniqueIndex, inet, boolean, bigint, char, jsonb, date } from "drizzle-orm/pg-core"
import { sql } from "drizzle-orm"



export const otpVerifications = pgTable("otp_verifications", {
	otpId: uuid("otp_id").defaultRandom().primaryKey().notNull(),
	pendingUserId: uuid("pending_user_id"),
	purpose: varchar({ length: 50 }).notNull(),
	otpHash: text("otp_hash").notNull(),
	expiresAt: timestamp("expires_at", { withTimezone: true, mode: 'date' }).notNull(),
	attempts: integer().default(0).notNull(),
	verifiedAt: timestamp("verified_at", { withTimezone: true, mode: 'date' }),
	createdAt: timestamp("created_at", { withTimezone: true, mode: 'date' }).defaultNow().notNull(),
	userId: uuid("user_id"),
	targetEmail: varchar("target_email", { length: 255 }),
}, (table) => [
	index("idx_otp_email_change_user").on(table.userId, table.createdAt).where(sql`purpose = 'email_change'`),
	index("idx_otp_account_deletion_user").on(table.userId, table.createdAt).where(sql`purpose = 'account_deletion'`),
	index("idx_otp_forgot_password_user").using("btree", table.userId.asc().nullsLast().op("uuid_ops"), table.createdAt.desc().nullsFirst().op("timestamptz_ops")).where(sql`((purpose)::text = 'forgot_password'::text)`),
	foreignKey({
			columns: [table.pendingUserId],
			foreignColumns: [pendingUsers.id],
			name: "fk_otp_pending_user"
		}).onDelete("cascade"),
	foreignKey({
			columns: [table.userId],
			foreignColumns: [users.id],
			name: "fk_otp_user"
		}).onDelete("cascade"),
	check("otp_owner_check", sql`((user_id IS NOT NULL) AND (pending_user_id IS NULL)) OR ((user_id IS NULL) AND (pending_user_id IS NOT NULL))`),
	check("otp_purpose_check", sql`(purpose)::text = ANY ((ARRAY['registration'::character varying, 'forgot_password'::character varying, 'account_deletion'::character varying, 'email_change'::character varying])::text[])`),
	check("otp_target_email_check", sql`(purpose = 'email_change') = (target_email IS NOT NULL)`),
]).enableRLS();

export const pendingUsers = pgTable("pending_users", {
	id: uuid().defaultRandom().primaryKey().notNull(),
	name: varchar({ length: 100 }).notNull(),
	email: varchar({ length: 255 }).notNull(),
	mobile: varchar({ length: 15 }),
	passwordHash: text("password_hash").notNull(),
	expiresAt: timestamp("expires_at", { withTimezone: true, mode: 'date' }).notNull(),
	createdAt: timestamp("created_at", { withTimezone: true, mode: 'date' }).defaultNow().notNull(),
}, (table) => [
	unique("pending_users_email_unique").on(table.email),
]).enableRLS();

export const passwordResetSessions = pgTable("password_reset_sessions", {
	id: uuid().defaultRandom().primaryKey().notNull(),
	userId: uuid("user_id").notNull(),
	tokenHash: text("token_hash").notNull(),
	expiresAt: timestamp("expires_at", { withTimezone: true, mode: 'date' }).notNull(),
	consumedAt: timestamp("consumed_at", { withTimezone: true, mode: 'date' }),
	revokedAt: timestamp("revoked_at", { withTimezone: true, mode: 'date' }),
	createdAt: timestamp("created_at", { withTimezone: true, mode: 'date' }).defaultNow().notNull(),
}, (table) => [
	index("idx_password_reset_sessions_active").using("btree", table.userId.asc().nullsLast().op("uuid_ops"), table.expiresAt.asc().nullsLast().op("timestamptz_ops")).where(sql`((consumed_at IS NULL) AND (revoked_at IS NULL))`),
	index("idx_password_reset_sessions_user").using("btree", table.userId.asc().nullsLast().op("uuid_ops")),
	foreignKey({
			columns: [table.userId],
			foreignColumns: [users.id],
			name: "fk_password_reset_user"
		}).onDelete("cascade"),
	unique("password_reset_sessions_token_unique").on(table.tokenHash),
]).enableRLS();

export const userSessions = pgTable("user_sessions", {
	sessionId: uuid("session_id").defaultRandom().primaryKey().notNull(),
	userId: uuid("user_id").notNull(),
	refreshTokenHash: text("refresh_token_hash").notNull(),
	expiresAt: timestamp("expires_at", { withTimezone: true, mode: 'date' }).notNull(),
	revokedAt: timestamp("revoked_at", { withTimezone: true, mode: 'date' }),
	ipAddress: inet("ip_address"),
	userAgent: text("user_agent"),
	createdAt: timestamp("created_at", { withTimezone: true, mode: 'date' }).defaultNow().notNull(),
	deviceId: uuid("device_id"),
	deviceName: varchar("device_name", { length: 150 }),
	platform: varchar({ length: 20 }),
	lastUsedAt: timestamp("last_used_at", { withTimezone: true, mode: 'date' }),
	revokedReason: varchar("revoked_reason", { length: 50 }),
	updatedAt: timestamp("updated_at", { withTimezone: true, mode: 'date' }).defaultNow().notNull(),
}, (table) => [
	uniqueIndex("idx_user_sessions_active_device").using("btree", table.userId.asc().nullsLast().op("uuid_ops"), table.deviceId.asc().nullsLast().op("uuid_ops")).where(sql`((revoked_at IS NULL) AND (device_id IS NOT NULL))`),
	index("idx_user_sessions_active_user").using("btree", table.userId.asc().nullsLast().op("uuid_ops"), table.expiresAt.asc().nullsLast().op("timestamptz_ops")).where(sql`(revoked_at IS NULL)`),
	index("idx_user_sessions_device_id").using("btree", table.deviceId.asc().nullsLast().op("uuid_ops")),
	index("idx_user_sessions_expires_at").using("btree", table.expiresAt.asc().nullsLast().op("timestamptz_ops")),
	uniqueIndex("idx_user_sessions_refresh_token_hash").using("btree", table.refreshTokenHash.asc().nullsLast().op("text_ops")),
	index("idx_user_sessions_user_id").using("btree", table.userId.asc().nullsLast().op("uuid_ops")),
	foreignKey({
			columns: [table.userId],
			foreignColumns: [users.id],
			name: "fk_user_sessions_user"
		}).onDelete("cascade"),
	check("user_sessions_platform_check", sql`(platform IS NULL) OR ((platform)::text = ANY ((ARRAY['web'::character varying, 'android'::character varying, 'ios'::character varying])::text[]))`),
]).enableRLS();

export const users = pgTable("users", {
	id: uuid().defaultRandom().primaryKey().notNull(),
	name: varchar({ length: 100 }).notNull(),
	email: varchar({ length: 255 }).notNull(),
	mobile: varchar({ length: 15 }),
	profilePicture: text("profile_picture"),
	avatarStorageProvider: varchar("avatar_storage_provider", { length: 40 }),
	avatarStorageBucket: varchar("avatar_storage_bucket", { length: 255 }),
	avatarObjectKey: text("avatar_object_key"),
	googleId: varchar("google_id", { length: 255 }),
	authProvider: varchar("auth_provider", { length: 20 }).default('email').notNull(),
	createdAt: timestamp("created_at", { withTimezone: true, mode: 'date' }).defaultNow().notNull(),
	updatedAt: timestamp("updated_at", { withTimezone: true, mode: 'date' }).defaultNow().notNull(),
	passwordHash: text("password_hash"),
	passwordChangedAt: timestamp("password_changed_at", { withTimezone: true, mode: 'date' }),
	roleId: uuid("role_id").notNull(),
	accountStatus: varchar("account_status", { length: 20 }).default("active").notNull(),
	deletionRequestedAt: timestamp("deletion_requested_at", { withTimezone: true, mode: "date" }),
	deletionScheduledAt: timestamp("deletion_scheduled_at", { withTimezone: true, mode: "date" }),
}, (table) => [
	foreignKey({
			columns: [table.roleId],
			foreignColumns: [roles.id],
			name: "fk_users_role"
		}),
	index("idx_users_due_deletion").on(table.deletionScheduledAt).where(sql`account_status = 'pending_deletion'`),
	check("users_account_deletion_check", sql`(account_status IN ('active','suspended') AND deletion_requested_at IS NULL AND deletion_scheduled_at IS NULL) OR (account_status = 'pending_deletion' AND deletion_requested_at IS NOT NULL AND deletion_scheduled_at IS NOT NULL AND deletion_scheduled_at > deletion_requested_at)`),
	check("users_avatar_check", sql`num_nonnulls(avatar_storage_provider, avatar_storage_bucket, avatar_object_key) IN (0, 3)`),
	unique("users_email_unique").on(table.email),
	unique("users_mobile_unique").on(table.mobile),
	unique("users_google_id_unique").on(table.googleId),
	check("users_auth_provider_check", sql`(auth_provider)::text = ANY ((ARRAY['email'::character varying, 'google'::character varying, 'both'::character varying])::text[])`),
]).enableRLS();

export const roles = pgTable("roles", {
	id: uuid().defaultRandom().primaryKey().notNull(),
	name: varchar({ length: 50 }).notNull(),
	slug: varchar({ length: 50 }).notNull(),
	createdAt: timestamp("created_at", { withTimezone: true, mode: 'date' }).defaultNow().notNull(),
}, (table) => [
	unique("roles_name_unique").on(table.name),
	unique("roles_slug_unique").on(table.slug),
]).enableRLS();

export const courses = pgTable("courses", {
	id: uuid().defaultRandom().primaryKey().notNull(),
	title: varchar({ length: 180 }).notNull(),
	slug: varchar({ length: 200 }).notNull(),
	shortDescription: varchar("short_description", { length: 500 }),
	thumbnailPath: text("thumbnail_path"),
	status: varchar({ length: 20 }).default('draft').notNull(),
	displayOrder: integer("display_order"),
	visibility: varchar({ length: 20 }).default('public').notNull(),
	isFree: boolean("is_free").default(false).notNull(),
	// Preserve PostgreSQL bigint precision.
	priceAmount: bigint("price_amount", { mode: "bigint" }).default(0).notNull(),
	// Preserve PostgreSQL bigint precision.
	salePriceAmount: bigint("sale_price_amount", { mode: "bigint" }),
	currency: char({ length: 3 }).default('INR').notNull(),
	accessType: varchar("access_type", { length: 20 }).default('lifetime').notNull(),
	accessDurationDays: integer("access_duration_days"),
	accessEndAt: timestamp("access_end_at", { withTimezone: true, mode: 'date' }),
	createdBy: uuid("created_by").notNull(),
	publishedAt: timestamp("published_at", { withTimezone: true, mode: 'date' }),
	archivedAt: timestamp("archived_at", { withTimezone: true, mode: 'date' }),
	createdAt: timestamp("created_at", { withTimezone: true, mode: 'date' }).defaultNow().notNull(),
	updatedAt: timestamp("updated_at", { withTimezone: true, mode: 'date' }).defaultNow().notNull(),
	thumbnailFileId: text("thumbnail_file_id"),
	thumbnailUrl: text("thumbnail_url"),
}, (table) => [
	index("idx_courses_created_by").using("btree", table.createdBy.asc().nullsLast().op("uuid_ops")),
	index("idx_courses_public_catalog").using("btree", table.publishedAt.desc().nullsFirst().op("timestamptz_ops")).where(sql`(((status)::text = 'published'::text) AND ((visibility)::text = 'public'::text))`),
	index("idx_courses_published_at").using("btree", table.publishedAt.desc().nullsFirst().op("timestamptz_ops")),
	index("idx_courses_status").using("btree", table.status.asc().nullsLast().op("text_ops")),
	index("idx_courses_status_visibility").using("btree", table.status.asc().nullsLast().op("text_ops"), table.visibility.asc().nullsLast().op("text_ops")),
	index("idx_courses_visibility").using("btree", table.visibility.asc().nullsLast().op("text_ops")),
	foreignKey({
			columns: [table.createdBy],
			foreignColumns: [users.id],
			name: "fk_courses_created_by"
		}).onDelete("restrict"),
	unique("courses_slug_unique").on(table.slug),
	check("courses_access_configuration_check", sql`(((access_type)::text = 'lifetime'::text) AND (access_duration_days IS NULL) AND (access_end_at IS NULL)) OR (((access_type)::text = 'duration'::text) AND (access_duration_days IS NOT NULL) AND (access_duration_days > 0) AND (access_end_at IS NULL)) OR (((access_type)::text = 'fixed_date'::text) AND (access_duration_days IS NULL) AND (access_end_at IS NOT NULL))`),
	check("courses_access_type_check", sql`(access_type)::text = ANY ((ARRAY['lifetime'::character varying, 'duration'::character varying, 'fixed_date'::character varying])::text[])`),
	check("courses_display_order_check", sql`display_order IS NULL OR display_order > 0`),
	check("courses_currency_check", sql`currency ~ '^[A-Z]{3}$'::text`),
	check("courses_free_paid_price_check", sql`((is_free = true) AND (price_amount = 0) AND (sale_price_amount IS NULL)) OR ((is_free = false) AND (price_amount > 0))`),
	check("courses_price_non_negative_check", sql`price_amount >= 0`),
	check("courses_sale_price_check", sql`(sale_price_amount IS NULL) OR ((sale_price_amount > 0) AND (sale_price_amount < price_amount))`),
	check("courses_sale_price_non_negative_check", sql`(sale_price_amount IS NULL) OR (sale_price_amount >= 0)`),
	check("courses_slug_format_check", sql`(slug)::text ~ '^[a-z0-9]+(-[a-z0-9]+)*$'::text`),
	check("courses_status_check", sql`(status)::text = ANY ((ARRAY['draft'::character varying, 'published'::character varying, 'archived'::character varying])::text[])`),
	check("courses_visibility_check", sql`(visibility)::text = ANY ((ARRAY['public'::character varying, 'unlisted'::character varying])::text[])`),
]).enableRLS();

export const courseDetails = pgTable("course_details", {
	id: uuid().defaultRandom().primaryKey().notNull(),
	courseId: uuid("course_id").notNull(),
	subtitle: varchar({ length: 255 }),
	description: text(),
	bannerPath: text("banner_path"),
	category: varchar({ length: 100 }),
	level: varchar({ length: 50 }),
	language: varchar({ length: 100 }),
	whatYouWillLearn: jsonb("what_you_will_learn").default([]).notNull(),
	courseIncludes: jsonb("course_includes").default([]).notNull(),
	courseHighlights: jsonb("course_highlights").default([]).notNull(),
	estimatedDurationMinutes: integer("estimated_duration_minutes"),
	certificateAvailable: boolean("certificate_available").default(false).notNull(),
	liveClassesAvailable: boolean("live_classes_available").default(false).notNull(),
	whatsappContact: varchar("whatsapp_contact", { length: 255 }),
	createdAt: timestamp("created_at", { withTimezone: true, mode: 'date' }).defaultNow().notNull(),
	updatedAt: timestamp("updated_at", { withTimezone: true, mode: 'date' }).defaultNow().notNull(),
	bannerFileId: text("banner_file_id"),
	bannerUrl: text("banner_url"),
}, (table) => [
	index("idx_course_details_category").using("btree", table.category.asc().nullsLast().op("text_ops")),
	index("idx_course_details_course_id").using("btree", table.courseId.asc().nullsLast().op("uuid_ops")),
	foreignKey({
			columns: [table.courseId],
			foreignColumns: [courses.id],
			name: "fk_course_details_course"
		}).onDelete("cascade"),
	unique("course_details_course_unique").on(table.courseId),
	check("course_details_duration_check", sql`(estimated_duration_minutes IS NULL) OR (estimated_duration_minutes >= 0)`),
	check("course_details_highlights_array_check", sql`jsonb_typeof(course_highlights) = 'array'::text`),
	check("course_details_includes_array_check", sql`jsonb_typeof(course_includes) = 'array'::text`),
	check("course_details_learning_array_check", sql`jsonb_typeof(what_you_will_learn) = 'array'::text`),
]).enableRLS();

export const modules = pgTable("modules", {
	id: uuid().defaultRandom().primaryKey().notNull(),
	name: varchar({ length: 100 }).notNull(),
	slug: varchar({ length: 100 }).notNull(),
	displayOrder: integer("display_order").notNull(),
	createdAt: timestamp("created_at", { withTimezone: true, mode: "date" }).defaultNow().notNull(),
}, (table) => [
	unique("modules_slug_unique").on(table.slug),
	check("modules_slug_check", sql`slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'`),
	check("modules_display_order_check", sql`display_order > 0`),
]).enableRLS();

export const courseModules = pgTable("course_modules", {
	id: uuid().defaultRandom().primaryKey().notNull(),
	courseId: uuid("course_id").notNull(),
	moduleId: uuid("module_id").notNull(),
	isEnabled: boolean("is_enabled").default(false).notNull(),
	displayOrder: integer("display_order").notNull(),
	createdAt: timestamp("created_at", { withTimezone: true, mode: "date" }).defaultNow().notNull(),
	updatedAt: timestamp("updated_at", { withTimezone: true, mode: "date" }).defaultNow().notNull(),
}, (table) => [
	foreignKey({ columns: [table.courseId], foreignColumns: [courses.id], name: "fk_course_modules_course" }).onDelete("cascade"),
	foreignKey({ columns: [table.moduleId], foreignColumns: [modules.id], name: "fk_course_modules_module" }).onDelete("restrict"),
	unique("course_modules_course_module_unique").on(table.courseId, table.moduleId),
	index("idx_course_modules_module").on(table.moduleId),
	index("idx_course_modules_enabled_order").on(table.courseId, table.displayOrder).where(sql`is_enabled = true`),
	check("course_modules_display_order_check", sql`display_order > 0`),
]).enableRLS();

// Shared resource taxonomy. An unassigned resource remains accessible.
export const resourceCategories = pgTable("resource_categories", {
  id: uuid().defaultRandom().primaryKey().notNull(),
  name: varchar({length:100}).notNull(),
  slug: varchar({length:120}).notNull(),
  displayOrder: integer("display_order").default(1).notNull(),
  isActive: boolean("is_active").default(true).notNull(),
  createdAt: timestamp("created_at",{withTimezone:true,mode:"date"}).defaultNow().notNull(),
  updatedAt: timestamp("updated_at",{withTimezone:true,mode:"date"}).defaultNow().notNull(),
}, t=>[
  unique("resource_category_slug_unique").on(t.slug),
  uniqueIndex("resource_category_name_unique").on(sql`lower(trim(${t.name}))`),
  check("resource_category_name_check",sql`length(trim(name)) > 0 AND lower(trim(name)) NOT IN ('uncategorized','all resources')`),
  check("resource_category_order_check",sql`display_order > 0`),
  check("resource_category_slug_check",sql`slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'`),
]).enableRLS();

export const resources = pgTable("resources", {
	id: uuid().defaultRandom().primaryKey().notNull(),
	title: varchar({ length: 180 }).notNull(),
	categoryId: uuid("category_id"),
	description: text(),
	resourceType: varchar("resource_type", { length: 20 }).notNull(),
	status: varchar({ length: 20 }).default("draft").notNull(),
	storageProvider: varchar("storage_provider", { length: 40 }),
	storageBucket: varchar("storage_bucket", { length: 255 }),
	objectKey: text("object_key"),
	imagekitFileId: text("imagekit_file_id"),
	imageUrl: text("image_url"),
	fileName: varchar("file_name", { length: 255 }),
	fileSize: integer("file_size"),
	mimeType: varchar("mime_type", { length: 100 }),
	externalUrl: text("external_url"),
	createdBy: uuid("created_by"),
	createdAt: timestamp("created_at", { withTimezone: true, mode: "date" }).defaultNow().notNull(),
	updatedAt: timestamp("updated_at", { withTimezone: true, mode: "date" }).defaultNow().notNull(),
}, (table) => [
	foreignKey({ columns: [table.createdBy], foreignColumns: [users.id], name: "fk_resources_created_by" }).onDelete("set null"),
	foreignKey({ columns: [table.categoryId], foreignColumns: [resourceCategories.id], name: "fk_resources_category" }).onDelete("set null"),
	index("idx_resources_category").on(table.categoryId),
	index("idx_resources_status").on(table.status, table.createdAt),
	unique("resources_object_unique").on(table.storageProvider, table.storageBucket, table.objectKey),
	check("resources_type_check", sql`resource_type IN ('pdf', 'image', 'link')`),
	check("resources_status_check", sql`status IN ('draft', 'published', 'archived')`),
	check("resources_file_size_check", sql`file_size IS NULL OR file_size > 0`),
	check("resources_location_check", sql`
		(resource_type = 'link' AND external_url IS NOT NULL AND storage_provider IS NULL AND storage_bucket IS NULL AND object_key IS NULL AND file_name IS NULL AND file_size IS NULL AND mime_type IS NULL)
		OR (resource_type IN ('pdf', 'image') AND external_url IS NULL AND (
			(storage_provider IS NULL AND storage_bucket IS NULL AND object_key IS NULL AND file_name IS NULL AND file_size IS NULL AND mime_type IS NULL)
			OR (storage_provider IS NOT NULL AND storage_bucket IS NOT NULL AND object_key IS NOT NULL AND file_name IS NOT NULL AND file_size IS NOT NULL AND mime_type IS NOT NULL)
		))
	`),
	check("resources_publish_check", sql`status <> 'published' OR resource_type = 'link' OR object_key IS NOT NULL`),
	check("resources_imagekit_metadata_check", sql`
		(storage_provider IS NOT DISTINCT FROM 'imagekit' AND resource_type = 'image' AND imagekit_file_id IS NOT NULL AND image_url IS NOT NULL)
		OR (storage_provider IS DISTINCT FROM 'imagekit' AND imagekit_file_id IS NULL AND image_url IS NULL)
	`),
]).enableRLS();

export const courseResources = pgTable("course_resources", {
	id: uuid().defaultRandom().primaryKey().notNull(),
	courseId: uuid("course_id").notNull(),
	resourceId: uuid("resource_id").notNull(),
	displayOrder: integer("display_order").notNull(),
	isFree: boolean("is_free").default(false).notNull(),
	createdAt: timestamp("created_at", { withTimezone: true, mode: "date" }).defaultNow().notNull(),
	updatedAt: timestamp("updated_at", { withTimezone: true, mode: "date" }).defaultNow().notNull(),
}, (table) => [
	foreignKey({ columns: [table.courseId], foreignColumns: [courses.id], name: "fk_course_resources_course" }).onDelete("cascade"),
	foreignKey({ columns: [table.resourceId], foreignColumns: [resources.id], name: "fk_course_resources_resource" }).onDelete("restrict"),
	unique("course_resources_course_resource_unique").on(table.courseId, table.resourceId),
	index("idx_course_resources_resource").on(table.resourceId),
	index("idx_course_resources_order").on(table.courseId, table.displayOrder),
	check("course_resources_order_check", sql`display_order > 0`),
]).enableRLS();

// Durable deletion queue: old objects and failed uploads are retried independently
// of committed database updates.
export const storageCleanupJobs = pgTable("storage_cleanup_jobs", {
	id: uuid().defaultRandom().primaryKey().notNull(),
	storageProvider: varchar("storage_provider", { length: 40 }).notNull(),
	storageBucket: varchar("storage_bucket", { length: 255 }).notNull(),
	objectKey: text("object_key").notNull(),
	availableAt: timestamp("available_at", { withTimezone: true, mode: "date" }).defaultNow().notNull(),
	attempts: integer().default(0).notNull(),
	createdAt: timestamp("created_at", { withTimezone: true, mode: "date" }).defaultNow().notNull(),
}, (table) => [
	unique("storage_cleanup_location_unique").on(table.storageProvider, table.storageBucket, table.objectKey),
	index("idx_storage_cleanup_due").on(table.availableAt),
	check("storage_cleanup_attempts_check", sql`attempts >= 0`),
]).enableRLS();

export const mockQuestionBanks = pgTable("mock_question_banks", {
	id: uuid().defaultRandom().primaryKey().notNull(),
	name: varchar({ length: 180 }).notNull(),
	description: text(),
	status: varchar({ length: 20 }).default("active").notNull(),
	createdBy: uuid("created_by"),
	createdAt: timestamp("created_at", { withTimezone: true, mode: "date" }).defaultNow().notNull(),
	updatedAt: timestamp("updated_at", { withTimezone: true, mode: "date" }).defaultNow().notNull(),
}, (table) => [
	foreignKey({ columns: [table.createdBy], foreignColumns: [users.id], name: "fk_mock_banks_created_by" }).onDelete("set null"),
	uniqueIndex("mock_banks_name_unique").on(sql`lower(${table.name})`),
	check("mock_banks_status_check", sql`status IN ('active', 'archived')`),
]).enableRLS();

export const mockQuestions = pgTable("mock_questions", {
	id: uuid().defaultRandom().primaryKey().notNull(),
	bankId: uuid("bank_id").notNull(),
	questionText: text("question_text").notNull(),
	questionHash: char("question_hash", { length: 64 }).notNull(),
	options: jsonb().notNull(),
	correctOptionId: integer("correct_option_id").notNull(),
	difficulty: varchar({ length: 20 }).notNull(),
	explanation: text(),
	status: varchar({ length: 20 }).default("draft").notNull(),
	storageProvider: varchar("storage_provider", { length: 40 }),
	storageBucket: varchar("storage_bucket", { length: 255 }),
	objectKey: text("object_key"),
	imagekitFileId: text("imagekit_file_id"),
	imageUrl: text("image_url"),
	fileName: varchar("file_name", { length: 255 }),
	fileSize: integer("file_size"),
	mimeType: varchar("mime_type", { length: 100 }),
	createdAt: timestamp("created_at", { withTimezone: true, mode: "date" }).defaultNow().notNull(),
	updatedAt: timestamp("updated_at", { withTimezone: true, mode: "date" }).defaultNow().notNull(),
}, (table) => [
	foreignKey({ columns: [table.bankId], foreignColumns: [mockQuestionBanks.id], name: "fk_mock_questions_bank" }).onDelete("restrict"),
	unique("mock_questions_bank_hash_unique").on(table.bankId, table.questionHash),
	uniqueIndex("mock_questions_object_unique").on(table.storageProvider, table.storageBucket, table.objectKey).where(sql`object_key NOT LIKE '/question-images/%'`),
	index("idx_mock_questions_bank_status_difficulty").on(table.bankId, table.status, table.difficulty),
	check("mock_questions_difficulty_check", sql`difficulty IN ('easy', 'medium', 'hard')`),
	check("mock_questions_status_check", sql`status IN ('draft', 'published', 'archived')`),
	check("mock_questions_options_check", sql`CASE WHEN jsonb_typeof(options) = 'array' THEN jsonb_array_length(options) BETWEEN 2 AND 8 AND options @> jsonb_build_array(jsonb_build_object('id', correct_option_id)) ELSE false END`),
	check("mock_questions_image_check", sql`
		(storage_provider IS NULL AND storage_bucket IS NULL AND object_key IS NULL AND file_name IS NULL AND file_size IS NULL AND mime_type IS NULL)
		OR (storage_provider IS NOT NULL AND storage_bucket IS NOT NULL AND object_key IS NOT NULL AND file_name IS NOT NULL AND file_size IS NOT NULL AND file_size > 0 AND mime_type IN ('image/jpeg', 'image/png', 'image/webp') AND mime_type IS NOT NULL)
	`),
	check("mock_questions_imagekit_metadata_check", sql`
		(storage_provider IS NOT DISTINCT FROM 'imagekit' AND imagekit_file_id IS NOT NULL AND image_url IS NOT NULL)
		OR (storage_provider IS DISTINCT FROM 'imagekit' AND imagekit_file_id IS NULL AND image_url IS NULL)
	`),
]).enableRLS();

export const courseMockBanks = pgTable("course_mock_banks", {
	id: uuid().defaultRandom().primaryKey().notNull(),
	courseId: uuid("course_id").notNull(),
	bankId: uuid("bank_id").notNull(),
	createdAt: timestamp("created_at", { withTimezone: true, mode: "date" }).defaultNow().notNull(),
	updatedAt: timestamp("updated_at", { withTimezone: true, mode: "date" }).defaultNow().notNull(),
}, (table) => [
	foreignKey({ columns: [table.courseId], foreignColumns: [courses.id], name: "fk_course_mock_banks_course" }).onDelete("cascade"),
	foreignKey({ columns: [table.bankId], foreignColumns: [mockQuestionBanks.id], name: "fk_course_mock_banks_bank" }).onDelete("restrict"),
	unique("course_mock_banks_course_unique").on(table.courseId),
	index("idx_course_mock_banks_bank").on(table.bankId),
]).enableRLS();

export const pyqPapers = pgTable("pyq_papers", {
  id: uuid().defaultRandom().primaryKey().notNull(),
  title: varchar({length:180}).notNull(),
  year: integer().notNull(),
  examDay: integer("exam_day"),
  totalQuestions: integer("total_questions").notNull(),
  durationMinutes: integer("duration_minutes").notNull(),
  status: varchar({length:20}).default("draft").notNull(),
  createdBy: uuid("created_by"),
  createdAt: timestamp("created_at",{withTimezone:true,mode:"date"}).defaultNow().notNull(),
  updatedAt: timestamp("updated_at",{withTimezone:true,mode:"date"}).defaultNow().notNull(),
}, t=>[
  foreignKey({columns:[t.createdBy],foreignColumns:[users.id],name:"fk_pyq_papers_creator"}).onDelete("set null"),
  index("idx_pyq_papers_year").on(t.year,t.examDay),
  check("pyq_papers_config_check",sql`year BETWEEN 1900 AND 2200 AND (exam_day IS NULL OR exam_day BETWEEN 1 AND 31) AND total_questions BETWEEN 1 AND 500 AND duration_minutes BETWEEN 1 AND 600`),
  check("pyq_papers_status_check",sql`status IN ('draft','published','archived')`),
]).enableRLS();

export const pyqQuestions = pgTable("pyq_questions", {
  id: uuid().defaultRandom().primaryKey().notNull(),
  paperId: uuid("paper_id").notNull(),
  questionText: text("question_text").notNull(),
  options: jsonb().notNull(),
  correctOptionId: integer("correct_option_id").notNull(),
  difficulty: varchar({length:20}).notNull(),
  marks: integer().default(1).notNull(),
  explanation: text(),
  displayOrder: integer("display_order").notNull(),
  storageProvider: varchar("storage_provider",{length:40}),
  storageBucket: varchar("storage_bucket",{length:255}),
  objectKey: text("object_key"),
  imagekitFileId: text("imagekit_file_id"),
  imageUrl: text("image_url"),
  fileName: varchar("file_name",{length:255}),
  fileSize: integer("file_size"),
  mimeType: varchar("mime_type",{length:100}),
  createdAt: timestamp("created_at",{withTimezone:true,mode:"date"}).defaultNow().notNull(),
  updatedAt: timestamp("updated_at",{withTimezone:true,mode:"date"}).defaultNow().notNull(),
}, t=>[
  foreignKey({columns:[t.paperId],foreignColumns:[pyqPapers.id],name:"fk_pyq_questions_paper"}).onDelete("restrict"),
  unique("pyq_questions_order_unique").on(t.paperId,t.displayOrder),
  uniqueIndex("pyq_questions_object_unique").on(t.storageProvider,t.storageBucket,t.objectKey).where(sql`object_key NOT LIKE '/question-images/%'`),
  check("pyq_questions_fields_check",sql`difficulty IN ('easy','medium','hard') AND marks BETWEEN 1 AND 100 AND display_order > 0`),
  check("pyq_questions_options_check",sql`CASE WHEN jsonb_typeof(options) = 'array' THEN jsonb_array_length(options) BETWEEN 2 AND 8 AND options @> jsonb_build_array(jsonb_build_object('id', correct_option_id)) ELSE false END`),
  check("pyq_questions_image_check",sql`
    (storage_provider IS NULL AND storage_bucket IS NULL AND object_key IS NULL AND imagekit_file_id IS NULL AND image_url IS NULL AND file_name IS NULL AND file_size IS NULL AND mime_type IS NULL)
    OR (storage_provider IS NOT DISTINCT FROM 'imagekit' AND storage_bucket IS NOT NULL AND object_key IS NOT NULL AND imagekit_file_id IS NOT NULL AND image_url IS NOT NULL AND file_name IS NOT NULL AND file_size IS NOT NULL AND file_size BETWEEN 1 AND 5242880 AND mime_type IS NOT NULL AND mime_type IN ('image/jpeg','image/png','image/webp'))
  `),
]).enableRLS();

export const coursePyqPapers = pgTable("course_pyq_papers", {
  id: uuid().defaultRandom().primaryKey().notNull(),
  courseId: uuid("course_id").notNull(),
  paperId: uuid("paper_id").notNull(),
  displayOrder: integer("display_order").notNull(),
  createdAt: timestamp("created_at",{withTimezone:true,mode:"date"}).defaultNow().notNull(),
}, t=>[
  foreignKey({columns:[t.courseId],foreignColumns:[courses.id],name:"fk_course_pyq_papers_course"}).onDelete("cascade"),
  foreignKey({columns:[t.paperId],foreignColumns:[pyqPapers.id],name:"fk_course_pyq_papers_paper"}).onDelete("restrict"),
  unique("course_pyq_papers_unique").on(t.courseId,t.paperId),
  index("idx_course_pyq_papers_order").on(t.courseId,t.displayOrder),
  index("idx_course_pyq_papers_paper").on(t.paperId),
  check("course_pyq_papers_order_check",sql`display_order > 0`),
]).enableRLS();

export const videoSections = pgTable("video_sections", {
  id: uuid().defaultRandom().primaryKey().notNull(),
  title: varchar({length:180}).notNull(),
  description: text(),
  status: varchar({length:20}).default("draft").notNull(),
  createdBy: uuid("created_by"),
  createdAt: timestamp("created_at",{withTimezone:true,mode:"date"}).defaultNow().notNull(),
  updatedAt: timestamp("updated_at",{withTimezone:true,mode:"date"}).defaultNow().notNull(),
}, t=>[
  foreignKey({columns:[t.createdBy],foreignColumns:[users.id],name:"fk_video_sections_creator"}).onDelete("set null"),
  check("video_sections_status_check",sql`status IN ('draft','published','archived')`),
]).enableRLS();

export const videoLectures = pgTable("video_lectures", {
  id: uuid().defaultRandom().primaryKey().notNull(),
  sectionId: uuid("section_id").notNull(),
  title: varchar({length:180}).notNull(),
  description: text(),
  videoProvider: varchar("video_provider",{length:40}).default("youtube").notNull(),
  videoId: text("video_id").notNull(),
  durationSeconds: integer("duration_seconds"),
  isFreePreview: boolean("is_free_preview").default(false).notNull(),
  status: varchar({length:20}).default("draft").notNull(),
  displayOrder: integer("display_order").notNull(),
  storageProvider: varchar("storage_provider",{length:40}),
  storageBucket: varchar("storage_bucket",{length:255}),
  objectKey: text("object_key"),
  imagekitFileId: text("imagekit_file_id"),
  imageUrl: text("image_url"),
  fileName: varchar("file_name",{length:255}),
  fileSize: integer("file_size"),
  mimeType: varchar("mime_type",{length:100}),
  createdAt: timestamp("created_at",{withTimezone:true,mode:"date"}).defaultNow().notNull(),
  updatedAt: timestamp("updated_at",{withTimezone:true,mode:"date"}).defaultNow().notNull(),
}, t=>[
  foreignKey({columns:[t.sectionId],foreignColumns:[videoSections.id],name:"fk_video_lectures_section"}).onDelete("restrict"),
  unique("video_lectures_order_unique").on(t.sectionId,t.displayOrder),
  unique("video_lectures_object_unique").on(t.storageProvider,t.storageBucket,t.objectKey),
  check("video_lectures_fields_check",sql`display_order > 0 AND (duration_seconds IS NULL OR duration_seconds > 0) AND status IN ('draft','published','archived') AND length(video_provider) > 0 AND length(video_id) > 0`),
  check("video_lectures_image_check",sql`
    (storage_provider IS NULL AND storage_bucket IS NULL AND object_key IS NULL AND imagekit_file_id IS NULL AND image_url IS NULL AND file_name IS NULL AND file_size IS NULL AND mime_type IS NULL)
    OR (storage_provider IS NOT DISTINCT FROM 'imagekit' AND storage_bucket IS NOT NULL AND object_key IS NOT NULL AND imagekit_file_id IS NOT NULL AND image_url IS NOT NULL AND file_name IS NOT NULL AND file_size IS NOT NULL AND file_size BETWEEN 1 AND 5242880 AND mime_type IS NOT NULL AND mime_type IN ('image/jpeg','image/png','image/webp'))
  `),
]).enableRLS();

export const courseVideoSections = pgTable("course_video_sections", {
  id: uuid().defaultRandom().primaryKey().notNull(),
  courseId: uuid("course_id").notNull(),
  sectionId: uuid("section_id").notNull(),
  displayOrder: integer("display_order").notNull(),
  createdAt: timestamp("created_at",{withTimezone:true,mode:"date"}).defaultNow().notNull(),
}, t=>[
  foreignKey({columns:[t.courseId],foreignColumns:[courses.id],name:"fk_course_video_sections_course"}).onDelete("cascade"),
  foreignKey({columns:[t.sectionId],foreignColumns:[videoSections.id],name:"fk_course_video_sections_section"}).onDelete("restrict"),
  unique("course_video_sections_unique").on(t.courseId,t.sectionId),
  index("idx_course_video_sections_order").on(t.courseId,t.displayOrder),
  index("idx_course_video_sections_section").on(t.sectionId),
  check("course_video_sections_order_check",sql`display_order > 0`),
]).enableRLS();

// A scheduled masterclass is a standalone sellable item, not a course.
export const masterclasses = pgTable("masterclasses", {
  id: uuid().defaultRandom().primaryKey().notNull(),
  title: varchar({length:180}).notNull(),
  slug: varchar({length:200}).notNull(),
  shortDescription: varchar("short_description",{length:500}),
  description: text(),
  instructorName: varchar("instructor_name",{length:120}).notNull(),
  language: varchar({length:100}).notNull(),
  highlights: jsonb().default([]).notNull(),
  thumbnailUrl: text("thumbnail_url"),
  thumbnailPath: text("thumbnail_path"),
  thumbnailFileId: text("thumbnail_file_id"),
  bannerUrl: text("banner_url"),
  bannerPath: text("banner_path"),
  bannerFileId: text("banner_file_id"),
  isFree: boolean("is_free").default(false).notNull(),
  // Same unit as courses: whole INR rupees. Order snapshots use integer paise.
  priceAmount: bigint("price_amount",{mode:"bigint"}).default(0).notNull(),
  salePriceAmount: bigint("sale_price_amount",{mode:"bigint"}),
  currency: char({length:3}).default("INR").notNull(),
  startsAt: timestamp("starts_at",{withTimezone:true,mode:"date"}).notNull(),
  endsAt: timestamp("ends_at",{withTimezone:true,mode:"date"}).notNull(),
  registrationClosesAt: timestamp("registration_closes_at",{withTimezone:true,mode:"date"}).notNull(),
  meetingProvider: varchar("meeting_provider",{length:20}),
  meetingUrl: text("meeting_url"),
  recordingUrl: text("recording_url"),
  slidesUrl: text("slides_url"),
  accessEndAt: timestamp("access_end_at",{withTimezone:true,mode:"date"}),
  status: varchar({length:20}).default("draft").notNull(),
  createdBy: uuid("created_by"),
  publishedAt: timestamp("published_at",{withTimezone:true,mode:"date"}),
  cancelledAt: timestamp("cancelled_at",{withTimezone:true,mode:"date"}),
  archivedAt: timestamp("archived_at",{withTimezone:true,mode:"date"}),
  createdAt: timestamp("created_at",{withTimezone:true,mode:"date"}).defaultNow().notNull(),
  updatedAt: timestamp("updated_at",{withTimezone:true,mode:"date"}).defaultNow().notNull(),
}, t=>[
  foreignKey({columns:[t.createdBy],foreignColumns:[users.id],name:"fk_masterclasses_creator"}).onDelete("set null"),
  unique("masterclasses_slug_unique").on(t.slug),
  index("idx_masterclasses_status_start").on(t.status,t.startsAt),
  check("masterclasses_slug_check",sql`slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'`),
  check("masterclasses_status_check",sql`status IN ('draft','published','cancelled','archived') AND (status <> 'published' OR published_at IS NOT NULL) AND (status <> 'cancelled' OR cancelled_at IS NOT NULL) AND (status <> 'archived' OR archived_at IS NOT NULL)`),
  check("masterclasses_price_check",sql`currency = 'INR' AND price_amount BETWEEN 0 AND 90000000000 AND ((is_free AND price_amount = 0 AND sale_price_amount IS NULL) OR (NOT is_free AND price_amount > 0 AND (sale_price_amount IS NULL OR (sale_price_amount > 0 AND sale_price_amount < price_amount))))`),
  check("masterclasses_schedule_check",sql`ends_at > starts_at AND registration_closes_at <= starts_at AND (access_end_at IS NULL OR access_end_at > ends_at)`),
  check("masterclasses_meeting_check",sql`(meeting_provider IS NULL AND meeting_url IS NULL) OR (meeting_provider IS NOT NULL AND meeting_provider IN ('google_meet','zoom','custom') AND meeting_url IS NOT NULL AND meeting_url LIKE 'https://%')`),
  check("masterclasses_recording_check",sql`recording_url IS NULL OR recording_url LIKE 'https://%'`),
  check("masterclasses_highlights_check",sql`jsonb_typeof(highlights) = 'array'`),
  check("masterclasses_thumbnail_check",sql`(thumbnail_url IS NULL AND thumbnail_path IS NULL AND thumbnail_file_id IS NULL) OR (thumbnail_url IS NOT NULL AND thumbnail_path IS NOT NULL AND thumbnail_file_id IS NOT NULL)`),
  check("masterclasses_banner_check",sql`(banner_url IS NULL AND banner_path IS NULL AND banner_file_id IS NULL) OR (banner_url IS NOT NULL AND banner_path IS NOT NULL AND banner_file_id IS NOT NULL)`),
  check("masterclasses_publish_content_check",sql`status <> 'published' OR (short_description IS NOT NULL AND btrim(short_description) <> '' AND description IS NOT NULL AND btrim(description) <> '' AND thumbnail_url IS NOT NULL AND banner_url IS NOT NULL AND meeting_url IS NOT NULL)`),
]).enableRLS();

// Enrollment is an entitlement, not a payment record. Expiry is derived from dates.
export const courseEnrollments = pgTable("course_enrollments", {
  id: uuid().defaultRandom().primaryKey().notNull(),
  userId: uuid("user_id"),
  courseId: uuid("course_id"),
  masterclassId: uuid("masterclass_id"),
  reminderSentAt: timestamp("reminder_sent_at",{withTimezone:true,mode:"date"}),
  cancellationSentAt: timestamp("cancellation_sent_at",{withTimezone:true,mode:"date"}),
  source: varchar({length:20}).notNull(),
  status: varchar({length:20}).default("pending").notNull(),
  enrolledAt: timestamp("enrolled_at",{withTimezone:true,mode:"date"}).defaultNow().notNull(),
  startsAt: timestamp("starts_at",{withTimezone:true,mode:"date"}),
  expiresAt: timestamp("expires_at",{withTimezone:true,mode:"date"}),
  enrolledBy: uuid("enrolled_by"),
  revokedAt: timestamp("revoked_at",{withTimezone:true,mode:"date"}),
  revokedBy: uuid("revoked_by"),
  revocationReason: text("revocation_reason"),
  createdAt: timestamp("created_at",{withTimezone:true,mode:"date"}).defaultNow().notNull(),
  updatedAt: timestamp("updated_at",{withTimezone:true,mode:"date"}).defaultNow().notNull(),
}, t=>[
  foreignKey({columns:[t.userId],foreignColumns:[users.id],name:"fk_enrollment_user"}).onDelete("set null"),
  foreignKey({columns:[t.courseId],foreignColumns:[courses.id],name:"fk_enrollment_course"}).onDelete("restrict"),
  foreignKey({columns:[t.masterclassId],foreignColumns:[masterclasses.id],name:"fk_enrollment_masterclass"}).onDelete("restrict"),
  foreignKey({columns:[t.enrolledBy],foreignColumns:[users.id],name:"fk_enrollment_creator"}).onDelete("set null"),
  foreignKey({columns:[t.revokedBy],foreignColumns:[users.id],name:"fk_enrollment_revoker"}).onDelete("set null"),
  unique("enrollment_user_course_unique").on(t.userId,t.courseId),
  unique("enrollment_user_masterclass_unique").on(t.userId,t.masterclassId),
  index("idx_enrollment_masterclass_status").on(t.masterclassId,t.status),
  check("enrollment_target_check",sql`(course_id IS NULL) <> (masterclass_id IS NULL)`),
  index("idx_enrollment_course_status").on(t.courseId,t.status),
  index("idx_enrollment_expiry").on(t.expiresAt),
  check("enrollment_source_check",sql`source IN ('free','manual','purchase')`),
  check("enrollment_status_check",sql`status IN ('pending','active','revoked')`),
  check("enrollment_access_check",sql`(status <> 'active' OR starts_at IS NOT NULL) AND (expires_at IS NULL OR (starts_at IS NOT NULL AND expires_at > starts_at))`),
  check("enrollment_revocation_check",sql`(status = 'revoked' AND revoked_at IS NOT NULL AND revocation_reason IS NOT NULL AND length(trim(revocation_reason)) > 0) OR (status <> 'revoked' AND revoked_at IS NULL AND revoked_by IS NULL AND revocation_reason IS NULL)`),
]).enableRLS();

// Immutable price snapshot once confirmed. Existing course prices remain in rupees;
// new enrollment/payment amounts use integer paise (bigint).
export const enrollmentOrders = pgTable("enrollment_orders", {
  id: uuid().defaultRandom().primaryKey().notNull(),
  enrollmentId: uuid("enrollment_id").notNull(),
  source: varchar({length:20}).notNull(),
  collectionMode: varchar("collection_mode",{length:20}).notNull(),
  environment: varchar({length:10}).notNull(),
  status: varchar({length:20}).default("pending").notNull(),
  currency: char({length:3}).default("INR").notNull(),
  listPricePaise: bigint("list_price_paise",{mode:"bigint"}).notNull(),
  saleDiscountPaise: bigint("sale_discount_paise",{mode:"bigint"}).default(sql`0`).notNull(),
  manualDiscountPaise: bigint("manual_discount_paise",{mode:"bigint"}).default(sql`0`).notNull(),
  couponDiscountPaise: bigint("coupon_discount_paise",{mode:"bigint"}).default(sql`0`).notNull(),
  finalAmountPaise: bigint("final_amount_paise",{mode:"bigint"}).notNull(),
  couponCodeSnapshot: varchar("coupon_code_snapshot",{length:50}),
  couponStackOverride: boolean("coupon_stack_override").default(false).notNull(),
  negotiationReason: text("negotiation_reason"),
  createdBy: uuid("created_by"),
  confirmedAt: timestamp("confirmed_at",{withTimezone:true,mode:"date"}),
  createdAt: timestamp("created_at",{withTimezone:true,mode:"date"}).defaultNow().notNull(),
  updatedAt: timestamp("updated_at",{withTimezone:true,mode:"date"}).defaultNow().notNull(),
}, t=>[
  foreignKey({columns:[t.enrollmentId],foreignColumns:[courseEnrollments.id],name:"fk_enrollment_order_enrollment"}).onDelete("restrict"),
  foreignKey({columns:[t.createdBy],foreignColumns:[users.id],name:"fk_enrollment_order_creator"}).onDelete("set null"),
  unique("enrollment_order_environment_unique").on(t.id,t.environment),
  uniqueIndex("enrollment_order_one_pending").on(t.enrollmentId).where(sql`status = 'pending'`),
  index("idx_enrollment_orders_enrollment").on(t.enrollmentId,t.createdAt),
  check("enrollment_order_state_check",sql`status IN ('pending','confirmed','cancelled') AND environment IN ('test','live') AND currency = 'INR' AND ((status = 'confirmed') = (confirmed_at IS NOT NULL))`),
  check("enrollment_order_amount_check",sql`list_price_paise BETWEEN 0 AND 9000000000000 AND sale_discount_paise BETWEEN 0 AND list_price_paise AND manual_discount_paise BETWEEN 0 AND list_price_paise-sale_discount_paise AND coupon_discount_paise BETWEEN 0 AND list_price_paise-sale_discount_paise-manual_discount_paise AND final_amount_paise = list_price_paise-sale_discount_paise-manual_discount_paise-coupon_discount_paise`),
  check("enrollment_order_source_check",sql`(source = 'free' AND collection_mode = 'free' AND list_price_paise = 0) OR (source = 'manual' AND ((collection_mode = 'free' AND final_amount_paise = 0) OR (collection_mode IN ('full','installments') AND final_amount_paise > 0))) OR (source = 'purchase' AND list_price_paise > 0 AND ((collection_mode = 'full' AND final_amount_paise > 0) OR (collection_mode = 'free' AND final_amount_paise = 0)))`),
  check("enrollment_order_manual_check",sql`(manual_discount_paise = 0 OR (source = 'manual' AND negotiation_reason IS NOT NULL AND length(trim(negotiation_reason)) > 0)) AND (NOT coupon_stack_override OR (source = 'manual' AND manual_discount_paise > 0 AND coupon_discount_paise > 0)) AND (manual_discount_paise = 0 OR coupon_discount_paise = 0 OR coupon_stack_override)`),
  check("enrollment_order_coupon_check",sql`(coupon_discount_paise > 0 AND coupon_code_snapshot IS NOT NULL AND length(trim(coupon_code_snapshot)) > 0) OR (coupon_discount_paise = 0 AND coupon_code_snapshot IS NULL)`),
]).enableRLS();

// Calendar due dates are interpreted in Asia/Kolkata, inclusive of the due day.
export const installments = pgTable("installments", {
  id: uuid().defaultRandom().primaryKey().notNull(),
  orderId: uuid("order_id").notNull(),
  installmentNumber: integer("installment_number").notNull(),
  amountPaise: bigint("amount_paise",{mode:"bigint"}).notNull(),
  dueDate: date("due_date",{mode:"string"}).notNull(),
  createdAt: timestamp("created_at",{withTimezone:true,mode:"date"}).defaultNow().notNull(),
  updatedAt: timestamp("updated_at",{withTimezone:true,mode:"date"}).defaultNow().notNull(),
}, t=>[
  foreignKey({columns:[t.orderId],foreignColumns:[enrollmentOrders.id],name:"fk_installment_order"}).onDelete("restrict"),
  unique("installment_order_number_unique").on(t.orderId,t.installmentNumber),
  unique("installment_id_order_unique").on(t.id,t.orderId),
  index("idx_installment_due").on(t.dueDate),
  check("installment_amount_check",sql`installment_number > 0 AND amount_paise BETWEEN 1 AND 9000000000000`),
]).enableRLS();

// One overdue email per installment and scheduled due date.
export const installmentReminders = pgTable("installment_reminders", {
  id: uuid().defaultRandom().primaryKey().notNull(),
  installmentId: uuid("installment_id").notNull(),
  dueDate: date("due_date",{mode:"string"}).notNull(),
  sentAt: timestamp("sent_at",{withTimezone:true,mode:"date"}).defaultNow().notNull(),
}, t=>[
  foreignKey({columns:[t.installmentId],foreignColumns:[installments.id],name:"fk_installment_reminder_installment"}).onDelete("cascade"),
  unique("installment_reminder_due_unique").on(t.installmentId,t.dueDate),
]).enableRLS();

// One collection intent/receipt per row; refunds are separate linked ledger entries.
// No card details, UPI credentials or raw webhook payloads are retained.
export const payments = pgTable("payments", {
  id: uuid().defaultRandom().primaryKey().notNull(),
  orderId: uuid("order_id").notNull(),
  installmentId: uuid("installment_id"),
  originalPaymentId: uuid("original_payment_id"),
  environment: varchar({length:10}).notNull(),
  transactionType: varchar("transaction_type",{length:20}).default("collection").notNull(),
  provider: varchar({length:20}).notNull(),
  method: varchar({length:20}),
  status: varchar({length:20}).default("pending").notNull(),
  amountPaise: bigint("amount_paise",{mode:"bigint"}).notNull(),
  currency: char({length:3}).default("INR").notNull(),
  gatewayOrderId: varchar("gateway_order_id",{length:100}),
  gatewayPaymentId: varchar("gateway_payment_id",{length:100}),
  gatewayRefundId: varchar("gateway_refund_id",{length:100}),
  offlineReference: varchar("offline_reference",{length:180}),
  recordedBy: uuid("recorded_by"),
  settledAt: timestamp("settled_at",{withTimezone:true,mode:"date"}),
  createdAt: timestamp("created_at",{withTimezone:true,mode:"date"}).defaultNow().notNull(),
  updatedAt: timestamp("updated_at",{withTimezone:true,mode:"date"}).defaultNow().notNull(),
}, t=>[
  foreignKey({columns:[t.orderId,t.environment],foreignColumns:[enrollmentOrders.id,enrollmentOrders.environment],name:"fk_payment_order_environment"}).onDelete("restrict"),
  foreignKey({columns:[t.installmentId,t.orderId],foreignColumns:[installments.id,installments.orderId],name:"fk_payment_installment_order"}).onDelete("restrict"),
  foreignKey({columns:[t.originalPaymentId,t.orderId],foreignColumns:[t.id,t.orderId],name:"fk_refund_original_payment"}).onDelete("restrict"),
  foreignKey({columns:[t.recordedBy],foreignColumns:[users.id],name:"fk_payment_recorder"}).onDelete("set null"),
  unique("payment_id_order_unique").on(t.id,t.orderId),
  uniqueIndex("payment_gateway_order_unique").on(t.environment,t.gatewayOrderId).where(sql`transaction_type = 'collection' AND gateway_order_id IS NOT NULL`),
  uniqueIndex("payment_gateway_payment_unique").on(t.environment,t.gatewayPaymentId).where(sql`transaction_type = 'collection' AND gateway_payment_id IS NOT NULL`),
  uniqueIndex("payment_gateway_refund_unique").on(t.environment,t.gatewayRefundId).where(sql`gateway_refund_id IS NOT NULL`),
  uniqueIndex("payment_offline_transfer_unique").on(t.environment,sql`upper(trim(${t.offlineReference}))`).where(sql`provider = 'offline' AND transaction_type = 'collection' AND status = 'succeeded' AND method IN ('upi','bank_transfer') AND offline_reference IS NOT NULL`),
  index("idx_payment_order_status").on(t.orderId,t.status),
  index("idx_payment_installment").on(t.installmentId),
  index("idx_payment_original").on(t.originalPaymentId),
  check("payment_base_check",sql`environment IN ('test','live') AND status IN ('pending','succeeded','failed','cancelled') AND currency = 'INR' AND amount_paise BETWEEN 1 AND 9000000000000 AND ((status = 'succeeded') = (settled_at IS NOT NULL))`),
  check("payment_kind_check",sql`(transaction_type = 'collection' AND original_payment_id IS NULL AND gateway_refund_id IS NULL) OR (transaction_type = 'refund' AND original_payment_id IS NOT NULL AND original_payment_id <> id AND gateway_order_id IS NULL)`),
  check("payment_provider_check",sql`(provider = 'offline' AND method IS NOT NULL AND method IN ('cash','upi','bank_transfer','other') AND gateway_order_id IS NULL AND gateway_payment_id IS NULL AND gateway_refund_id IS NULL AND (status <> 'succeeded' OR method NOT IN ('upi','bank_transfer') OR (offline_reference IS NOT NULL AND length(trim(offline_reference)) > 0))) OR (provider = 'razorpay' AND offline_reference IS NULL AND (status <> 'succeeded' OR (transaction_type = 'collection' AND gateway_order_id IS NOT NULL AND gateway_payment_id IS NOT NULL) OR (transaction_type = 'refund' AND gateway_payment_id IS NOT NULL AND gateway_refund_id IS NOT NULL)))`),
]).enableRLS();

export const coupons = pgTable("coupons", {
  id: uuid().defaultRandom().primaryKey().notNull(),
  code: varchar({length:50}).notNull(),
  description: text(),
  discountType: varchar("discount_type",{length:20}).notNull(),
  percentageBps: integer("percentage_bps"),
  fixedDiscountPaise: bigint("fixed_discount_paise",{mode:"bigint"}),
  maxDiscountPaise: bigint("max_discount_paise",{mode:"bigint"}),
  minPurchasePaise: bigint("min_purchase_paise",{mode:"bigint"}).default(sql`0`).notNull(),
  scope: varchar({length:20}).default("all_courses").notNull(),
  totalUsageLimit: integer("total_usage_limit"),
  perUserLimit: integer("per_user_limit").default(1).notNull(),
  isActive: boolean("is_active").default(true).notNull(),
  validFrom: timestamp("valid_from",{withTimezone:true,mode:"date"}).defaultNow().notNull(),
  validUntil: timestamp("valid_until",{withTimezone:true,mode:"date"}),
  createdBy: uuid("created_by"),
  createdAt: timestamp("created_at",{withTimezone:true,mode:"date"}).defaultNow().notNull(),
  updatedAt: timestamp("updated_at",{withTimezone:true,mode:"date"}).defaultNow().notNull(),
}, t=>[
  foreignKey({columns:[t.createdBy],foreignColumns:[users.id],name:"fk_coupon_creator"}).onDelete("set null"),
  unique("coupon_code_unique").on(t.code),
  check("coupon_code_check",sql`code ~ '^[A-Z0-9][A-Z0-9_-]{0,49}$'`),
  check("coupon_discount_check",sql`(discount_type = 'percentage' AND percentage_bps IS NOT NULL AND percentage_bps BETWEEN 1 AND 10000 AND fixed_discount_paise IS NULL AND (max_discount_paise IS NULL OR max_discount_paise BETWEEN 1 AND 9000000000000)) OR (discount_type = 'fixed' AND fixed_discount_paise IS NOT NULL AND fixed_discount_paise BETWEEN 1 AND 9000000000000 AND percentage_bps IS NULL AND max_discount_paise IS NULL)`),
  check("coupon_rules_check",sql`scope IN ('all_courses','selected_courses','all_masterclasses') AND min_purchase_paise BETWEEN 0 AND 9000000000000 AND per_user_limit > 0 AND (total_usage_limit IS NULL OR total_usage_limit > 0) AND (valid_until IS NULL OR valid_until > valid_from)`),
]).enableRLS();

// Explicit mapping maintains referential integrity for selected-course coupons.
export const couponCourses = pgTable("coupon_courses", {
  id: uuid().defaultRandom().primaryKey().notNull(),
  couponId: uuid("coupon_id").notNull(),
  courseId: uuid("course_id").notNull(),
}, t=>[
  foreignKey({columns:[t.couponId],foreignColumns:[coupons.id],name:"fk_coupon_course_coupon"}).onDelete("cascade"),
  foreignKey({columns:[t.courseId],foreignColumns:[courses.id],name:"fk_coupon_course_course"}).onDelete("cascade"),
  unique("coupon_course_unique").on(t.couponId,t.courseId),
  index("idx_coupon_course_course").on(t.courseId),
]).enableRLS();

export const couponRedemptions = pgTable("coupon_redemptions", {
  id: uuid().defaultRandom().primaryKey().notNull(),
  couponId: uuid("coupon_id").notNull(),
  orderId: uuid("order_id").notNull(),
  status: varchar({length:20}).default("reserved").notNull(),
  reservedUntil: timestamp("reserved_until",{withTimezone:true,mode:"date"}).notNull(),
  redeemedAt: timestamp("redeemed_at",{withTimezone:true,mode:"date"}),
  releasedAt: timestamp("released_at",{withTimezone:true,mode:"date"}),
  createdAt: timestamp("created_at",{withTimezone:true,mode:"date"}).defaultNow().notNull(),
}, t=>[
  foreignKey({columns:[t.couponId],foreignColumns:[coupons.id],name:"fk_redemption_coupon"}).onDelete("restrict"),
  foreignKey({columns:[t.orderId],foreignColumns:[enrollmentOrders.id],name:"fk_redemption_order"}).onDelete("restrict"),
  unique("redemption_order_unique").on(t.orderId),
  index("idx_redemption_usage").on(t.couponId,t.status,t.reservedUntil),
  check("redemption_state_check",sql`reserved_until > created_at AND ((status = 'reserved' AND redeemed_at IS NULL AND released_at IS NULL) OR (status = 'redeemed' AND redeemed_at IS NOT NULL AND released_at IS NULL) OR (status = 'released' AND redeemed_at IS NULL AND released_at IS NOT NULL))`),
]).enableRLS();

export const paymentWebhookEvents = pgTable("payment_webhook_events", {
  id: uuid().defaultRandom().primaryKey().notNull(),
  provider: varchar({length:20}).default("razorpay").notNull(),
  environment: varchar({length:10}).notNull(),
  eventId: varchar("event_id",{length:180}).notNull(),
  eventType: varchar("event_type",{length:100}).notNull(),
  payloadHash: char("payload_hash",{length:64}).notNull(),
  status: varchar({length:20}).default("received").notNull(),
  attempts: integer().default(0).notNull(),
  receivedAt: timestamp("received_at",{withTimezone:true,mode:"date"}).defaultNow().notNull(),
  processedAt: timestamp("processed_at",{withTimezone:true,mode:"date"}),
}, t=>[
  unique("webhook_event_unique").on(t.provider,t.environment,t.eventId),
  index("idx_webhook_event_state").on(t.status,t.receivedAt),
  check("webhook_event_check",sql`provider = 'razorpay' AND environment IN ('test','live') AND status IN ('received','processed','failed') AND attempts >= 0 AND payload_hash ~ '^[a-f0-9]{64}$' AND ((status = 'processed') = (processed_at IS NOT NULL))`),
]).enableRLS();

// An attempt owns immutable question and scoring snapshots. Source questions may
// later be edited or deleted without changing an existing attempt or its score.
export const freeMockTests = pgTable("free_mock_tests", {
  id: uuid().defaultRandom().primaryKey().notNull(),
  courseId: uuid("course_id").notNull(),
  bankId: uuid("bank_id").notNull(),
  title: varchar({length:180}).notNull(),
  slug: varchar({length:200}).notNull(),
  description: text().notNull(),
  questionsPerTest: integer("questions_per_test").notNull(),
  durationMinutes: integer("duration_minutes").notNull(),
  difficulty: jsonb().notNull(),
  maxAttempts: integer("max_attempts").notNull(),
  status: varchar({length:20}).default("draft").notNull(),
  createdAt: timestamp("created_at",{withTimezone:true,mode:"date"}).defaultNow().notNull(),
  updatedAt: timestamp("updated_at",{withTimezone:true,mode:"date"}).defaultNow().notNull(),
}, t=>[
  foreignKey({columns:[t.courseId],foreignColumns:[courses.id],name:"fk_free_mock_course"}).onDelete("restrict"),
  foreignKey({columns:[t.bankId],foreignColumns:[mockQuestionBanks.id],name:"fk_free_mock_bank"}).onDelete("restrict"),
  unique("free_mock_slug_unique").on(t.slug),
  check("free_mock_status_check",sql`status IN ('draft','published','archived')`),
  check("free_mock_limits_check",sql`questions_per_test BETWEEN 1 AND 100 AND duration_minutes BETWEEN 1 AND 180 AND max_attempts BETWEEN 1 AND 20`),
  check("free_mock_difficulty_check",sql`CASE WHEN jsonb_typeof(difficulty)='object' AND difficulty ?& ARRAY['easy','medium','hard'] AND jsonb_typeof(difficulty->'easy')='number' AND jsonb_typeof(difficulty->'medium')='number' AND jsonb_typeof(difficulty->'hard')='number' THEN (difficulty->>'easy')::numeric >= 0 AND (difficulty->>'medium')::numeric >= 0 AND (difficulty->>'hard')::numeric >= 0 AND (difficulty->>'easy')::numeric = trunc((difficulty->>'easy')::numeric) AND (difficulty->>'medium')::numeric = trunc((difficulty->>'medium')::numeric) AND (difficulty->>'hard')::numeric = trunc((difficulty->>'hard')::numeric) AND (difficulty->>'easy')::numeric+(difficulty->>'medium')::numeric+(difficulty->>'hard')::numeric=questions_per_test ELSE false END`),
]).enableRLS();

export const mockTestAttempts = pgTable("mock_test_attempts", {
  id: uuid().defaultRandom().primaryKey().notNull(),
  userId: uuid("user_id"),
  courseId: uuid("course_id").notNull(),
  bankId: uuid("bank_id"),
  attemptType: varchar("attempt_type",{length:10}).default("course").notNull(),
  freeMockTestId: uuid("free_mock_test_id"),
  status: varchar({length:20}).default("in_progress").notNull(),
  totalQuestions: integer("total_questions").notNull(),
  durationMinutes: integer("duration_minutes").notNull(),
  startedAt: timestamp("started_at",{withTimezone:true,mode:"date"}).notNull(),
  deadlineAt: timestamp("deadline_at",{withTimezone:true,mode:"date"}).notNull(),
  completedAt: timestamp("completed_at",{withTimezone:true,mode:"date"}),
  score: integer(),
  correctCount: integer("correct_count"),
  incorrectCount: integer("incorrect_count"),
  unansweredCount: integer("unanswered_count"),
  createdAt: timestamp("created_at",{withTimezone:true,mode:"date"}).defaultNow().notNull(),
  updatedAt: timestamp("updated_at",{withTimezone:true,mode:"date"}).defaultNow().notNull(),
}, t=>[
  foreignKey({columns:[t.userId],foreignColumns:[users.id],name:"fk_mock_attempt_user"}).onDelete("set null"),
  foreignKey({columns:[t.courseId],foreignColumns:[courses.id],name:"fk_mock_attempt_course"}).onDelete("restrict"),
  foreignKey({columns:[t.bankId],foreignColumns:[mockQuestionBanks.id],name:"fk_mock_attempt_bank"}).onDelete("set null"),
  foreignKey({columns:[t.freeMockTestId],foreignColumns:[freeMockTests.id],name:"fk_mock_attempt_free_test"}).onDelete("restrict"),
  check("mock_attempt_type_check",sql`(attempt_type='course' AND free_mock_test_id IS NULL) OR (attempt_type='free' AND free_mock_test_id IS NOT NULL)`),
  uniqueIndex("mock_attempt_one_active").on(t.userId,t.courseId).where(sql`status = 'in_progress' AND user_id IS NOT NULL AND attempt_type='course'`),
  uniqueIndex("mock_free_attempt_one_active").on(t.userId,t.freeMockTestId).where(sql`status='in_progress' AND user_id IS NOT NULL AND attempt_type='free'`),
  index("idx_mock_free_attempt_user_test").on(t.userId,t.freeMockTestId).where(sql`attempt_type='free'`),
  index("idx_mock_attempt_user_course_created").on(t.userId,t.courseId,t.createdAt),
  index("idx_mock_attempt_course").on(t.courseId),
  index("idx_mock_attempt_deadline").on(t.deadlineAt).where(sql`status = 'in_progress'`),
  check("mock_attempt_status_check",sql`status IN ('in_progress','submitted','expired')`),
  check("mock_attempt_config_check",sql`total_questions > 0 AND duration_minutes > 0 AND deadline_at > started_at`),
  check("mock_attempt_result_check",sql`
    (status = 'in_progress' AND completed_at IS NULL AND score IS NULL AND correct_count IS NULL AND incorrect_count IS NULL AND unanswered_count IS NULL)
    OR (status IN ('submitted','expired') AND completed_at IS NOT NULL AND completed_at >= started_at AND completed_at <= deadline_at
      AND score IS NOT NULL AND correct_count IS NOT NULL AND incorrect_count IS NOT NULL AND unanswered_count IS NOT NULL
      AND score = correct_count AND correct_count >= 0 AND incorrect_count >= 0 AND unanswered_count >= 0
      AND correct_count + incorrect_count + unanswered_count = total_questions)
  `),
]).enableRLS();

export const mockTestAttemptQuestions = pgTable("mock_test_attempt_questions", {
  id: uuid().defaultRandom().primaryKey().notNull(),
  attemptId: uuid("attempt_id").notNull(),
  sourceQuestionId: uuid("source_question_id"),
  position: integer().notNull(),
  questionText: text("question_text").notNull(),
  options: jsonb().notNull(),
  correctOptionId: integer("correct_option_id").notNull(),
  difficulty: varchar({length:20}).notNull(),
  explanation: text(),
  storageProvider: varchar("storage_provider",{length:40}),
  storageBucket: varchar("storage_bucket",{length:255}),
  objectKey: text("object_key"),
  selectedOptionId: integer("selected_option_id"),
  markedForReview: boolean("marked_for_review").default(false).notNull(),
  answeredAt: timestamp("answered_at",{withTimezone:true,mode:"date"}),
  updatedAt: timestamp("updated_at",{withTimezone:true,mode:"date"}).defaultNow().notNull(),
}, t=>[
  foreignKey({columns:[t.attemptId],foreignColumns:[mockTestAttempts.id],name:"fk_mock_attempt_question_attempt"}).onDelete("cascade"),
  foreignKey({columns:[t.sourceQuestionId],foreignColumns:[mockQuestions.id],name:"fk_mock_attempt_source_question"}).onDelete("set null"),
  unique("mock_attempt_question_position_unique").on(t.attemptId,t.position),
  unique("mock_attempt_question_source_unique").on(t.attemptId,t.sourceQuestionId),
  index("idx_mock_attempt_question_source").on(t.sourceQuestionId),
  index("idx_mock_attempt_question_object").on(t.storageProvider,t.storageBucket,t.objectKey).where(sql`object_key IS NOT NULL`),
  check("mock_attempt_question_position_check",sql`position > 0`),
  check("mock_attempt_question_difficulty_check",sql`difficulty IN ('easy','medium','hard')`),
  check("mock_attempt_question_options_check",sql`CASE WHEN jsonb_typeof(options) = 'array' THEN jsonb_array_length(options) BETWEEN 2 AND 8 AND options @> jsonb_build_array(jsonb_build_object('id', correct_option_id)) AND (selected_option_id IS NULL OR options @> jsonb_build_array(jsonb_build_object('id', selected_option_id))) ELSE false END`),
  check("mock_attempt_question_answer_check",sql`(selected_option_id IS NULL) = (answered_at IS NULL)`),
  check("mock_attempt_question_image_check",sql`(storage_provider IS NULL AND storage_bucket IS NULL AND object_key IS NULL) OR (storage_provider IS NOT NULL AND storage_bucket IS NOT NULL AND object_key IS NOT NULL)`),
]).enableRLS();

// Fixed-paper PYQ attempt and historical question snapshots.
export const pyqTestAttempts = pgTable("pyq_test_attempts", {
  id: uuid().defaultRandom().primaryKey().notNull(),
  userId: uuid("user_id"),
  courseId: uuid("course_id").notNull(),
  paperId: uuid("paper_id"),
  paperTitle: varchar("paper_title",{length:180}).notNull(),
  paperYear: integer("paper_year").notNull(),
  examDay: integer("exam_day"),
  totalMarks: integer("total_marks").notNull(),
  status: varchar({length:20}).default("in_progress").notNull(),
  totalQuestions: integer("total_questions").notNull(),
  durationMinutes: integer("duration_minutes").notNull(),
  startedAt: timestamp("started_at",{withTimezone:true,mode:"date"}).notNull(),
  deadlineAt: timestamp("deadline_at",{withTimezone:true,mode:"date"}).notNull(),
  completedAt: timestamp("completed_at",{withTimezone:true,mode:"date"}),
  score: integer(),
  correctCount: integer("correct_count"),
  incorrectCount: integer("incorrect_count"),
  unansweredCount: integer("unanswered_count"),
  createdAt: timestamp("created_at",{withTimezone:true,mode:"date"}).defaultNow().notNull(),
  updatedAt: timestamp("updated_at",{withTimezone:true,mode:"date"}).defaultNow().notNull(),
}, t=>[
  foreignKey({columns:[t.userId],foreignColumns:[users.id],name:"fk_pyq_attempt_user"}).onDelete("set null"),
  foreignKey({columns:[t.courseId],foreignColumns:[courses.id],name:"fk_pyq_attempt_course"}).onDelete("restrict"),
  foreignKey({columns:[t.paperId],foreignColumns:[pyqPapers.id],name:"fk_pyq_attempt_paper"}).onDelete("set null"),
  uniqueIndex("pyq_attempt_one_active").on(t.userId,t.courseId).where(sql`status = 'in_progress' AND user_id IS NOT NULL`),
  index("idx_pyq_attempt_user_course_created").on(t.userId,t.courseId,t.createdAt),
  index("idx_pyq_attempt_course").on(t.courseId),
  index("idx_pyq_attempt_deadline").on(t.deadlineAt).where(sql`status = 'in_progress'`),
  check("pyq_attempt_status_check",sql`status IN ('in_progress','submitted','expired')`),
  check("pyq_attempt_config_check",sql`total_questions BETWEEN 1 AND 500 AND duration_minutes BETWEEN 1 AND 600 AND deadline_at > started_at AND total_marks BETWEEN total_questions AND total_questions * 100 AND paper_year BETWEEN 1900 AND 2200 AND (exam_day IS NULL OR exam_day BETWEEN 1 AND 31)`),
  check("pyq_attempt_result_check",sql`
    (status = 'in_progress' AND completed_at IS NULL AND score IS NULL AND correct_count IS NULL AND incorrect_count IS NULL AND unanswered_count IS NULL)
    OR (status IN ('submitted','expired') AND completed_at IS NOT NULL AND completed_at >= started_at AND completed_at <= deadline_at
      AND score IS NOT NULL AND correct_count IS NOT NULL AND incorrect_count IS NOT NULL AND unanswered_count IS NOT NULL
      AND score BETWEEN correct_count AND total_marks AND correct_count >= 0 AND incorrect_count >= 0 AND unanswered_count >= 0
      AND correct_count + incorrect_count + unanswered_count = total_questions)
  `),
]).enableRLS();

export const pyqTestAttemptQuestions = pgTable("pyq_test_attempt_questions", {
  id: uuid().defaultRandom().primaryKey().notNull(),
  attemptId: uuid("attempt_id").notNull(),
  sourceQuestionId: uuid("source_question_id"),
  position: integer().notNull(),
  questionText: text("question_text").notNull(),
  options: jsonb().notNull(),
  correctOptionId: integer("correct_option_id").notNull(),
  difficulty: varchar({length:20}).notNull(),
  marks: integer().notNull(),
  explanation: text(),
  storageProvider: varchar("storage_provider",{length:40}),
  storageBucket: varchar("storage_bucket",{length:255}),
  objectKey: text("object_key"),
  selectedOptionId: integer("selected_option_id"),
  markedForReview: boolean("marked_for_review").default(false).notNull(),
  answeredAt: timestamp("answered_at",{withTimezone:true,mode:"date"}),
  updatedAt: timestamp("updated_at",{withTimezone:true,mode:"date"}).defaultNow().notNull(),
}, t=>[
  foreignKey({columns:[t.attemptId],foreignColumns:[pyqTestAttempts.id],name:"fk_pyq_attempt_question_attempt"}).onDelete("cascade"),
  foreignKey({columns:[t.sourceQuestionId],foreignColumns:[pyqQuestions.id],name:"fk_pyq_attempt_source_question"}).onDelete("set null"),
  unique("pyq_attempt_question_position_unique").on(t.attemptId,t.position),
  unique("pyq_attempt_question_source_unique").on(t.attemptId,t.sourceQuestionId),
  index("idx_pyq_attempt_question_source").on(t.sourceQuestionId),
  index("idx_pyq_attempt_question_object").on(t.storageProvider,t.storageBucket,t.objectKey).where(sql`object_key IS NOT NULL`),
  check("pyq_attempt_question_position_check",sql`position > 0`),
  check("pyq_attempt_question_difficulty_check",sql`difficulty IN ('easy','medium','hard') AND marks BETWEEN 1 AND 100`),
  check("pyq_attempt_question_options_check",sql`CASE WHEN jsonb_typeof(options) = 'array' THEN jsonb_array_length(options) BETWEEN 2 AND 8 AND options @> jsonb_build_array(jsonb_build_object('id', correct_option_id)) AND (selected_option_id IS NULL OR options @> jsonb_build_array(jsonb_build_object('id', selected_option_id))) ELSE false END`),
  check("pyq_attempt_question_answer_check",sql`(selected_option_id IS NULL) = (answered_at IS NULL)`),
  check("pyq_attempt_question_image_check",sql`(storage_provider IS NULL AND storage_bucket IS NULL AND object_key IS NULL) OR (storage_provider IS NOT NULL AND storage_bucket IS NOT NULL AND object_key IS NOT NULL)`),
]).enableRLS();

// Playback progress belongs to a student, course and shared lecture.
// A media version prevents stale player writes after a video replacement.
export const videoLectureProgress = pgTable("video_lecture_progress", {
  id: uuid().defaultRandom().primaryKey().notNull(),
  userId: uuid("user_id").notNull(),
  courseId: uuid("course_id").notNull(),
  lectureId: uuid("lecture_id").notNull(),
  mediaVersion: char("media_version",{length:64}).notNull(),
  positionSeconds: integer("position_seconds").default(0).notNull(),
  observedDurationSeconds: integer("observed_duration_seconds"),
  completedAt: timestamp("completed_at",{withTimezone:true,mode:"date"}),
  createdAt: timestamp("created_at",{withTimezone:true,mode:"date"}).defaultNow().notNull(),
  updatedAt: timestamp("updated_at",{withTimezone:true,mode:"date"}).defaultNow().notNull(),
}, t=>[
  foreignKey({columns:[t.userId],foreignColumns:[users.id],name:"fk_video_progress_user"}).onDelete("cascade"),
  foreignKey({columns:[t.courseId],foreignColumns:[courses.id],name:"fk_video_progress_course"}).onDelete("cascade"),
  foreignKey({columns:[t.lectureId],foreignColumns:[videoLectures.id],name:"fk_video_progress_lecture"}).onDelete("cascade"),
  unique("video_progress_owner_lecture_unique").on(t.userId,t.courseId,t.lectureId),
  index("idx_video_progress_lecture").on(t.lectureId),
  index("idx_video_progress_course").on(t.courseId),
  check("video_progress_values_check",sql`position_seconds >= 0 AND (observed_duration_seconds IS NULL OR observed_duration_seconds > 0) AND media_version ~ '^[a-f0-9]{64}$'`),
]).enableRLS();

// One scheduled test can be assigned to multiple courses. The paper is frozen
// at publication, independently of later changes to the question bank.
export const liveTests = pgTable("live_tests", {
  id: uuid().defaultRandom().primaryKey().notNull(),
  bankId: uuid("bank_id").notNull(),
  title: varchar({length:180}).notNull(),
  description: text(),
  status: varchar({length:20}).default("draft").notNull(),
  startsAt: timestamp("starts_at",{withTimezone:true,mode:"date"}).notNull(),
  endsAt: timestamp("ends_at",{withTimezone:true,mode:"date"}).notNull(),
  durationMinutes: integer("duration_minutes").notNull(),
  easyCount: integer("easy_count").notNull(),
  mediumCount: integer("medium_count").notNull(),
  hardCount: integer("hard_count").notNull(),
  analysisAt: timestamp("analysis_at",{withTimezone:true,mode:"date"}),
  analysisUrl: text("analysis_url"),
  publishedAt: timestamp("published_at",{withTimezone:true,mode:"date"}),
  createdBy: uuid("created_by"),
  createdAt: timestamp("created_at",{withTimezone:true,mode:"date"}).defaultNow().notNull(),
  updatedAt: timestamp("updated_at",{withTimezone:true,mode:"date"}).defaultNow().notNull(),
}, t=>[
  foreignKey({columns:[t.bankId],foreignColumns:[mockQuestionBanks.id],name:"fk_live_tests_bank"}).onDelete("restrict"),
  foreignKey({columns:[t.createdBy],foreignColumns:[users.id],name:"fk_live_tests_creator"}).onDelete("set null"),
  index("idx_live_tests_bank").on(t.bankId),
  index("idx_live_tests_schedule").on(t.status,t.startsAt),
  check("live_tests_status_check",sql`status IN ('draft','published','cancelled') AND ((status='draft' AND published_at IS NULL) OR (status IN ('published','cancelled') AND published_at IS NOT NULL AND published_at < starts_at))`),
  check("live_tests_schedule_check",sql`duration_minutes BETWEEN 1 AND 600 AND ends_at = starts_at + duration_minutes * interval '1 minute' AND (analysis_at IS NULL OR analysis_at >= ends_at) AND (analysis_url IS NULL OR analysis_at IS NOT NULL)`),
  check("live_tests_counts_check",sql`easy_count >= 0 AND medium_count >= 0 AND hard_count >= 0 AND easy_count <= 100 AND medium_count <= 100 AND hard_count <= 100 AND easy_count + medium_count + hard_count BETWEEN 1 AND 100`),
]).enableRLS();

export const courseLiveTests = pgTable("course_live_tests", {
  id: uuid().defaultRandom().primaryKey().notNull(),
  courseId: uuid("course_id").notNull(),
  liveTestId: uuid("live_test_id").notNull(),
  createdAt: timestamp("created_at",{withTimezone:true,mode:"date"}).defaultNow().notNull(),
}, t=>[
  foreignKey({columns:[t.courseId],foreignColumns:[courses.id],name:"fk_course_live_tests_course"}).onDelete("cascade"),
  foreignKey({columns:[t.liveTestId],foreignColumns:[liveTests.id],name:"fk_course_live_tests_test"}).onDelete("cascade"),
  unique("course_live_tests_unique").on(t.courseId,t.liveTestId),
  index("idx_course_live_tests_test").on(t.liveTestId),
]).enableRLS();

export const liveTestQuestions = pgTable("live_test_questions", {
  id: uuid().defaultRandom().primaryKey().notNull(),
  liveTestId: uuid("live_test_id").notNull(),
  sourceQuestionId: uuid("source_question_id"),
  position: integer().notNull(),
  questionText: text("question_text").notNull(),
  options: jsonb().notNull(),
  correctOptionId: integer("correct_option_id").notNull(),
  difficulty: varchar({length:20}).notNull(),
  explanation: text(),
  storageProvider: varchar("storage_provider",{length:40}),
  storageBucket: varchar("storage_bucket",{length:255}),
  objectKey: text("object_key"),
}, t=>[
  foreignKey({columns:[t.liveTestId],foreignColumns:[liveTests.id],name:"fk_live_questions_test"}).onDelete("cascade"),
  foreignKey({columns:[t.sourceQuestionId],foreignColumns:[mockQuestions.id],name:"fk_live_questions_source"}).onDelete("set null"),
  unique("live_questions_id_test_unique").on(t.id,t.liveTestId),
  unique("live_questions_position_unique").on(t.liveTestId,t.position),
  unique("live_questions_source_unique").on(t.liveTestId,t.sourceQuestionId),
  index("idx_live_questions_source").on(t.sourceQuestionId),
  index("idx_live_questions_object").on(t.storageProvider,t.storageBucket,t.objectKey).where(sql`object_key IS NOT NULL`),
  check("live_questions_values_check",sql`position BETWEEN 1 AND 100 AND difficulty IN ('easy','medium','hard')`),
  check("live_questions_options_check",sql`CASE WHEN jsonb_typeof(options) = 'array' THEN jsonb_array_length(options) BETWEEN 2 AND 8 AND options @> jsonb_build_array(jsonb_build_object('id', correct_option_id)) ELSE false END`),
  check("live_questions_image_check",sql`(storage_provider IS NULL AND storage_bucket IS NULL AND object_key IS NULL) OR (storage_provider IS NOT NULL AND storage_bucket IS NOT NULL AND object_key IS NOT NULL)`),
]).enableRLS();

// One attempt per student and shared live test, not per assigned course.
// Keep anonymized results after account deletion.
export const liveTestAttempts = pgTable("live_test_attempts", {
  id: uuid().defaultRandom().primaryKey().notNull(),
  liveTestId: uuid("live_test_id").notNull(),
  userId: uuid("user_id"),
  courseId: uuid("course_id").notNull(),
  status: varchar({length:20}).default("in_progress").notNull(),
  totalQuestions: integer("total_questions").notNull(),
  startedAt: timestamp("started_at",{withTimezone:true,mode:"date"}).notNull(),
  deadlineAt: timestamp("deadline_at",{withTimezone:true,mode:"date"}).notNull(),
  completedAt: timestamp("completed_at",{withTimezone:true,mode:"date"}),
  score: integer(),
  correctCount: integer("correct_count"),
  incorrectCount: integer("incorrect_count"),
  unansweredCount: integer("unanswered_count"),
  createdAt: timestamp("created_at",{withTimezone:true,mode:"date"}).defaultNow().notNull(),
  updatedAt: timestamp("updated_at",{withTimezone:true,mode:"date"}).defaultNow().notNull(),
}, t=>[
  foreignKey({columns:[t.liveTestId],foreignColumns:[liveTests.id],name:"fk_live_attempt_test"}).onDelete("restrict"),
  foreignKey({columns:[t.userId],foreignColumns:[users.id],name:"fk_live_attempt_user"}).onDelete("set null"),
  foreignKey({columns:[t.courseId],foreignColumns:[courses.id],name:"fk_live_attempt_course"}).onDelete("restrict"),
  unique("live_attempt_student_test_unique").on(t.userId,t.liveTestId),
  unique("live_attempt_id_test_unique").on(t.id,t.liveTestId),
  index("idx_live_attempt_test").on(t.liveTestId),
  index("idx_live_attempt_course").on(t.courseId),
  index("idx_live_attempt_deadline").on(t.deadlineAt).where(sql`status='in_progress'`),
  check("live_attempt_config_check",sql`total_questions BETWEEN 1 AND 100 AND deadline_at > started_at`),
  check("live_attempt_status_check",sql`
    (status='in_progress' AND completed_at IS NULL AND score IS NULL AND correct_count IS NULL AND incorrect_count IS NULL AND unanswered_count IS NULL)
    OR (status IN ('submitted','expired') AND completed_at IS NOT NULL AND completed_at >= started_at AND completed_at <= deadline_at
      AND (status <> 'expired' OR completed_at = deadline_at)
      AND score IS NOT NULL AND correct_count IS NOT NULL AND incorrect_count IS NOT NULL AND unanswered_count IS NOT NULL
      AND score = correct_count AND correct_count >= 0 AND incorrect_count >= 0 AND unanswered_count >= 0
      AND correct_count + incorrect_count + unanswered_count = total_questions)
  `),
]).enableRLS();

// Store answers separately; every student reads the same immutable paper.
export const liveTestAnswers = pgTable("live_test_answers", {
  id: uuid().defaultRandom().primaryKey().notNull(),
  attemptId: uuid("attempt_id").notNull(),
  liveTestId: uuid("live_test_id").notNull(),
  questionId: uuid("question_id").notNull(),
  selectedOptionId: integer("selected_option_id"),
  markedForReview: boolean("marked_for_review").default(false).notNull(),
  answeredAt: timestamp("answered_at",{withTimezone:true,mode:"date"}),
  updatedAt: timestamp("updated_at",{withTimezone:true,mode:"date"}).defaultNow().notNull(),
}, t=>[
  foreignKey({columns:[t.attemptId,t.liveTestId],foreignColumns:[liveTestAttempts.id,liveTestAttempts.liveTestId],name:"fk_live_answer_attempt_test"}).onDelete("cascade"),
  foreignKey({columns:[t.questionId,t.liveTestId],foreignColumns:[liveTestQuestions.id,liveTestQuestions.liveTestId],name:"fk_live_answer_question_test"}).onDelete("restrict"),
  unique("live_answer_attempt_question_unique").on(t.attemptId,t.questionId),
  index("idx_live_answer_question").on(t.questionId,t.liveTestId),
  check("live_answer_value_check",sql`(selected_option_id IS NULL) = (answered_at IS NULL) AND (selected_option_id IS NULL OR selected_option_id > 0)`),
]).enableRLS();

export const studentAccountActions = pgTable("student_account_actions", {
  id: uuid().defaultRandom().primaryKey().notNull(),
  studentId: uuid("student_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  adminId: uuid("admin_id").references(() => users.id, { onDelete: "set null" }),
  action: varchar({ length: 30 }).notNull(),
  reason: varchar({ length: 500 }).notNull(),
  revokedSessions: integer("revoked_sessions").default(0).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true, mode: "date" }).defaultNow().notNull(),
}, table => [
  index("idx_student_account_actions_student").on(table.studentId, table.createdAt.desc()),
  check("student_account_actions_action_check", sql`action IN ('suspended','reactivated','sessions_revoked')`),
  check("student_account_actions_reason_check", sql`length(btrim(reason)) > 0`),
  check("student_account_actions_count_check", sql`revoked_sessions >= 0`),
]).enableRLS();

// Public editorial content lives separately from enrolled course material.
export const blogCategories = pgTable("blog_categories", {
  id: uuid().defaultRandom().primaryKey().notNull(),
  name: varchar({ length: 100 }).notNull(),
  slug: varchar({ length: 120 }).notNull(),
  description: varchar({ length: 500 }),
  createdAt: timestamp("created_at", { withTimezone: true, mode: "date" }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true, mode: "date" }).defaultNow().notNull(),
}, t => [
  unique("blog_categories_slug_unique").on(t.slug),
  check("blog_categories_slug_check", sql`slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'`),
  check("blog_categories_name_check", sql`length(btrim(name)) > 0`),
]).enableRLS();

export const blogs = pgTable("blogs", {
  id: uuid().defaultRandom().primaryKey().notNull(),
  categoryId: uuid("category_id").notNull().references(() => blogCategories.id, { onDelete: "restrict" }),
  title: varchar({ length: 180 }).notNull(),
  slug: varchar({ length: 200 }).notNull(),
  excerpt: varchar({ length: 500 }).default("").notNull(),
  contentMarkdown: text("content_markdown").default("").notNull(),
  authorName: varchar("author_name", { length: 100 }).default("AV Art Academy").notNull(),
  coverUrl: text("cover_url"),
  coverFileId: text("cover_file_id"),
  coverPath: text("cover_path"),
  coverAlt: varchar("cover_alt", { length: 180 }).default("").notNull(),
  seoTitle: varchar("seo_title", { length: 70 }),
  seoDescription: varchar("seo_description", { length: 160 }),
  status: varchar({ length: 20 }).default("draft").notNull(),
  createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
  publishedAt: timestamp("published_at", { withTimezone: true, mode: "date" }),
  createdAt: timestamp("created_at", { withTimezone: true, mode: "date" }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true, mode: "date" }).defaultNow().notNull(),
}, t => [
  unique("blogs_slug_unique").on(t.slug),
  index("idx_blogs_category").on(t.categoryId),
  index("idx_blogs_created_by").on(t.createdBy),
  index("idx_blogs_public").on(t.publishedAt.desc(), t.id).where(sql`status = 'published'`),
  index("idx_blogs_status_created").on(t.status, t.createdAt.desc()),
  check("blogs_slug_check", sql`slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'`),
  check("blogs_status_check", sql`status IN ('draft','published','archived')`),
  check("blogs_content_check", sql`length(content_markdown) <= 30000 AND length(btrim(title)) > 0 AND length(btrim(author_name)) > 0`),
  check("blogs_cover_check", sql`num_nonnulls(cover_url,cover_file_id,cover_path) IN (0,3)`),
  check("blogs_publish_check", sql`status <> 'published' OR (published_at IS NOT NULL AND cover_url IS NOT NULL AND length(btrim(cover_alt)) > 0 AND length(btrim(excerpt)) > 0 AND length(btrim(content_markdown)) > 0)`),
]).enableRLS();

export const blogCourseAssignments = pgTable("blog_course_assignments", {
  id: uuid().defaultRandom().primaryKey().notNull(),
  blogId: uuid("blog_id").notNull().references(() => blogs.id, { onDelete: "cascade" }),
  courseId: uuid("course_id").notNull().references(() => courses.id, { onDelete: "cascade" }),
  displayOrder: integer("display_order").notNull(),
}, t => [
  unique("blog_course_assignments_pair_unique").on(t.blogId, t.courseId),
  unique("blog_course_assignments_order_unique").on(t.blogId, t.displayOrder),
  index("idx_blog_course_assignments_course").on(t.courseId),
  check("blog_course_assignments_order_check", sql`display_order > 0`),
]).enableRLS();

export const assessments=pgTable("assessments",{
  id:uuid().primaryKey().defaultRandom(),
  title:text().notNull(),
  category:text().notNull(),
  instructions:text().notNull(),
  marks:integer().notNull(),
  minutes:integer(),
  attempts:integer(),
  status:text().notNull(),
  created_at:timestamp({withTimezone:true}).notNull(),
},t=>[check("assessments_valid",sql`marks>0 AND minutes>0 AND attempts>0 AND status in ('draft','published','archived')`),]).enableRLS();

export const assessment_criteria=pgTable("assessment_criteria",{
  id:uuid().primaryKey().defaultRandom(),
  assessment_id:uuid().references(()=>assessments.id).notNull(),
  label:text().notNull(),
  marks:integer().notNull(),
  position:integer().notNull(),
},t=>[check("assessment_criteria_valid",sql`marks>0`),]).enableRLS();

export const course_assessments=pgTable("course_assessments",{
  id:uuid().primaryKey().defaultRandom(),
  course_id:uuid().references(()=>courses.id).notNull(),
  assessment_id:uuid().references(()=>assessments.id).notNull(),
  position:integer().notNull(),
  due_at:timestamp({withTimezone:true}),
  enabled:boolean().notNull(),
},t=>[check("course_assessments_valid",sql`position>0`),unique().on(t.course_id,t.assessment_id),]).enableRLS();

export const assessment_files=pgTable("assessment_files",{
  id:uuid().primaryKey().defaultRandom(),
  assessment_id:uuid().references(()=>assessments.id).notNull(),
  name:text().notNull(),
  mime:text().notNull(),
  location:jsonb().notNull(),
},t=>[]).enableRLS();

export const assessment_submissions=pgTable("assessment_submissions",{
  id:uuid().primaryKey().defaultRandom(),
  assignment_id:uuid().references(()=>course_assessments.id).notNull(),
  user_id:uuid().references(()=>users.id,{onDelete:"set null"}),
  attempt:integer().notNull(),
  status:text().notNull(),
  note:text(),
  started_at:timestamp({withTimezone:true}).notNull(),
  deadline:timestamp({withTimezone:true}),
  submitted_at:timestamp({withTimezone:true}),
},t=>[check("assessment_submissions_valid",sql`attempt>0 AND status in ('draft','submitted','reviewing','revision','evaluated')`),unique().on(t.assignment_id,t.user_id,t.attempt),]).enableRLS();

export const assessment_submission_files=pgTable("assessment_submission_files",{
  id:uuid().primaryKey().defaultRandom(),
  submission_id:uuid().references(()=>assessment_submissions.id).notNull(),
  name:text().notNull(),
  mime:text().notNull(),
  location:jsonb().notNull(),
},t=>[]).enableRLS();

export const assessment_evaluations=pgTable("assessment_evaluations",{
  id:uuid().primaryKey().defaultRandom(),
  submission_id:uuid().references(()=>assessment_submissions.id).notNull(),
  reviewer:uuid().references(()=>users.id,{onDelete:"set null"}),
  feedback:text().notNull(),
  score:integer().notNull(),
  correction:jsonb(),
  created_at:timestamp({withTimezone:true}).notNull(),
  notified_at:timestamp({withTimezone:true}),
},t=>[check("assessment_evaluations_valid",sql`score>=0`),unique().on(t.submission_id),]).enableRLS();

export const assessment_evaluation_scores=pgTable("assessment_evaluation_scores",{
  id:uuid().primaryKey().defaultRandom(),
  evaluation_id:uuid().references(()=>assessment_evaluations.id).notNull(),
  criterion_id:uuid().references(()=>assessment_criteria.id).notNull(),
  score:integer().notNull(),
},t=>[check("assessment_evaluation_scores_valid",sql`score>=0`),unique().on(t.evaluation_id,t.criterion_id),]).enableRLS();

// Public affiliate catalogue; no inventory, checkout or student enrollment.
export const affiliateProductCategories = pgTable("affiliate_product_categories", {
  id: uuid().defaultRandom().primaryKey().notNull(),
  name: varchar({ length: 100 }).notNull(),
  slug: varchar({ length: 100 }).notNull(),
  isActive: boolean("is_active").default(true).notNull(),
  sortOrder: integer("sort_order").default(0).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true, mode: "date" }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true, mode: "date" }).defaultNow().notNull(),
}, t => [
  unique("affiliate_categories_slug_unique").on(t.slug),
  index("affiliate_categories_catalog_idx").on(t.isActive, t.sortOrder, t.name),
  check("affiliate_categories_valid", sql`length(btrim(name)) > 0 AND slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' AND sort_order >= 0`),
]).enableRLS();

export const affiliateProducts = pgTable("affiliate_products", {
  id: uuid().defaultRandom().primaryKey().notNull(),
  categoryId: uuid("category_id").notNull().references(() => affiliateProductCategories.id, { onDelete: "restrict" }),
  name: varchar({ length: 150 }).notNull(),
  description: varchar({ length: 2000 }).default("").notNull(),
  affiliateUrl: varchar("affiliate_url", { length: 2048 }).notNull(),
  platform: varchar({ length: 80 }).notNull(),
  imageUrl: text("image_url"),
  imagekitFileId: text("imagekit_file_id"),
  isActive: boolean("is_active").default(false).notNull(),
  isFeatured: boolean("is_featured").default(false).notNull(),
  sortOrder: integer("sort_order").default(0).notNull(),
  clickCount: bigint("click_count", { mode: "bigint" }).default(sql`0`).notNull(),
  createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
  createdAt: timestamp("created_at", { withTimezone: true, mode: "date" }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true, mode: "date" }).defaultNow().notNull(),
}, t => [
  index("affiliate_products_category_idx").on(t.categoryId),
  index("affiliate_products_catalog_idx").on(t.isActive, t.isFeatured.desc(), t.sortOrder, t.createdAt.desc(), t.id),
  check("affiliate_products_valid", sql`length(btrim(name)) > 0 AND length(btrim(platform)) > 0 AND affiliate_url ~* '^https://' AND sort_order >= 0 AND click_count >= 0`),
  check("affiliate_products_image_check", sql`(image_url IS NULL) = (imagekit_file_id IS NULL) AND (NOT is_active OR image_url IS NOT NULL)`),
]).enableRLS();

// One moderated review per student and course. Ratings are derived from approved rows.
export const courseReviews = pgTable("course_reviews", {
  id: uuid().defaultRandom().primaryKey().notNull(),
  courseId: uuid("course_id").notNull().references(() => courses.id, { onDelete: "restrict" }),
  userId: uuid("user_id").references(() => users.id, { onDelete: "set null" }),
  rating: integer().notNull(),
  reviewText: varchar("review_text", { length: 2000 }).notNull(),
  status: varchar({ length: 20 }).default("pending").notNull(),
  showOnHome: boolean("show_on_home").default(false).notNull(),
  moderatedBy: uuid("moderated_by").references(() => users.id, { onDelete: "set null" }),
  moderatedAt: timestamp("moderated_at", { withTimezone: true, mode: "date" }),
  rejectionReason: varchar("rejection_reason", { length: 1000 }),
  legacyId: varchar("legacy_id", { length: 80 }),
  // Preserve imported legacy identity even if an account is subsequently deleted.
  createdAt: timestamp("created_at", { withTimezone: true, mode: "date" }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true, mode: "date" }).defaultNow().notNull(),
}, t => [
  unique("course_reviews_course_user_unique").on(t.courseId, t.userId),
  unique("course_reviews_legacy_id_unique").on(t.legacyId),
  check("course_reviews_rating_check", sql`rating BETWEEN 1 AND 5`),
  check("course_reviews_text_check", sql`length(btrim(review_text)) BETWEEN 1 AND 2000`),
  check("course_reviews_status_check", sql`status IN ('pending','approved','rejected')`),
  check("course_reviews_home_check", sql`NOT show_on_home OR status = 'approved'`),
  check("course_reviews_reason_check", sql`rejection_reason IS NULL OR status = 'rejected'`),
  index("course_reviews_public_idx").on(t.courseId, t.createdAt.desc(), t.id).where(sql`status = 'approved'`),
  index("course_reviews_home_idx").on(t.createdAt.desc(), t.id).where(sql`status = 'approved' AND show_on_home`),
  index("course_reviews_status_idx").on(t.status, t.createdAt.desc()),
  index("course_reviews_user_idx").on(t.userId),
]).enableRLS();
