CREATE TABLE `abuse_events` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`rule` text NOT NULL,
	`detail` text,
	`created_at` integer DEFAULT (cast(unixepoch('subsec') * 1000 as integer)) NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `abuse_events_user_idx` ON `abuse_events` (`user_id`,`id`);--> statement-breakpoint
CREATE TABLE `accounts` (
	`id` text PRIMARY KEY NOT NULL,
	`account_id` text NOT NULL,
	`provider_id` text NOT NULL,
	`user_id` text NOT NULL,
	`access_token` text,
	`refresh_token` text,
	`id_token` text,
	`access_token_expires_at` integer,
	`refresh_token_expires_at` integer,
	`scope` text,
	`password` text,
	`created_at` integer DEFAULT (cast(unixepoch('subsec') * 1000 as integer)) NOT NULL,
	`updated_at` integer DEFAULT (cast(unixepoch('subsec') * 1000 as integer)) NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `accounts_user_idx` ON `accounts` (`user_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `accounts_provider_uq` ON `accounts` (`provider_id`,`account_id`);--> statement-breakpoint
CREATE TABLE `admin_alerts` (
	`id` text PRIMARY KEY NOT NULL,
	`type` text NOT NULL,
	`wedding_id` text,
	`ref_id` text,
	`detail` text,
	`status` text DEFAULT 'open' NOT NULL,
	`done_at` integer,
	`done_by` text,
	`created_at` integer DEFAULT (cast(unixepoch('subsec') * 1000 as integer)) NOT NULL,
	FOREIGN KEY (`wedding_id`) REFERENCES `weddings`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "admin_alerts_type_ck" CHECK(type IN ('new_lead', 'meeting_request', 'spam_pause', 'wrong_fact_flag', 'ai_failure', 'extract_failure', 'job_failure', 'backup_failure')),
	CONSTRAINT "admin_alerts_status_ck" CHECK(status IN ('open', 'done'))
);
--> statement-breakpoint
CREATE INDEX `admin_alerts_status_idx` ON `admin_alerts` (`status`,`id`);--> statement-breakpoint
CREATE TABLE `admin_notes` (
	`id` text PRIMARY KEY NOT NULL,
	`wedding_id` text NOT NULL,
	`text` text NOT NULL,
	`author_id` text NOT NULL,
	`created_at` integer DEFAULT (cast(unixepoch('subsec') * 1000 as integer)) NOT NULL,
	FOREIGN KEY (`wedding_id`) REFERENCES `weddings`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `admin_notes_wedding_idx` ON `admin_notes` (`wedding_id`,`id`);--> statement-breakpoint
CREATE TABLE `ai_notes` (
	`id` text PRIMARY KEY NOT NULL,
	`wedding_id` text,
	`vendor_id` text,
	`text` text NOT NULL,
	`active` integer DEFAULT true NOT NULL,
	`author_id` text NOT NULL,
	`created_at` integer DEFAULT (cast(unixepoch('subsec') * 1000 as integer)) NOT NULL,
	`updated_at` integer DEFAULT (cast(unixepoch('subsec') * 1000 as integer)) NOT NULL,
	FOREIGN KEY (`wedding_id`) REFERENCES `weddings`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`vendor_id`) REFERENCES `vendors`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "ai_notes_target_ck" CHECK((wedding_id IS NOT NULL AND vendor_id IS NULL) OR (wedding_id IS NULL AND vendor_id IS NOT NULL)),
	CONSTRAINT "ai_notes_len_ck" CHECK(length(text) BETWEEN 1 AND 1000)
);
--> statement-breakpoint
CREATE INDEX `ai_notes_wedding_idx` ON `ai_notes` (`wedding_id`);--> statement-breakpoint
CREATE INDEX `ai_notes_vendor_idx` ON `ai_notes` (`vendor_id`);--> statement-breakpoint
CREATE TABLE `audit_log` (
	`id` text PRIMARY KEY NOT NULL,
	`actor_id` text NOT NULL,
	`action` text NOT NULL,
	`entity` text NOT NULL,
	`entity_id` text NOT NULL,
	`before_json` text,
	`after_json` text,
	`created_at` integer DEFAULT (cast(unixepoch('subsec') * 1000 as integer)) NOT NULL
);
--> statement-breakpoint
CREATE INDEX `audit_log_entity_idx` ON `audit_log` (`entity`,`entity_id`);--> statement-breakpoint
CREATE INDEX `audit_log_actor_idx` ON `audit_log` (`actor_id`,`id`);--> statement-breakpoint
CREATE TABLE `chats` (
	`id` text PRIMARY KEY NOT NULL,
	`wedding_id` text NOT NULL,
	`kind` text NOT NULL,
	`service_id` text,
	`chat_key` text NOT NULL,
	`last_message_at` integer,
	`summary_text` text,
	`summary_upto_msg_id` text,
	`created_at` integer DEFAULT (cast(unixepoch('subsec') * 1000 as integer)) NOT NULL,
	`updated_at` integer DEFAULT (cast(unixepoch('subsec') * 1000 as integer)) NOT NULL,
	FOREIGN KEY (`wedding_id`) REFERENCES `weddings`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`service_id`) REFERENCES `services`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "chats_kind_ck" CHECK(kind IN ('assistant', 'service')),
	CONSTRAINT "chats_service_ck" CHECK((kind = 'assistant' AND service_id IS NULL) OR (kind = 'service' AND service_id IS NOT NULL))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `chats_wedding_key_uq` ON `chats` (`wedding_id`,`chat_key`);--> statement-breakpoint
CREATE TABLE `emergency_contacts` (
	`id` text PRIMARY KEY NOT NULL,
	`wedding_id` text NOT NULL,
	`name` text NOT NULL,
	`relation` text NOT NULL,
	`phone` text NOT NULL,
	`sort` integer DEFAULT 0 NOT NULL,
	`created_at` integer DEFAULT (cast(unixepoch('subsec') * 1000 as integer)) NOT NULL,
	`updated_at` integer DEFAULT (cast(unixepoch('subsec') * 1000 as integer)) NOT NULL,
	FOREIGN KEY (`wedding_id`) REFERENCES `weddings`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `emergency_contacts_wedding_idx` ON `emergency_contacts` (`wedding_id`);--> statement-breakpoint
CREATE TABLE `images` (
	`id` text PRIMARY KEY NOT NULL,
	`r2_key` text NOT NULL,
	`service_id` text,
	`vendor_id` text,
	`caption` text,
	`tags` text,
	`is_demo` integer DEFAULT false NOT NULL,
	`license` text,
	`width` integer,
	`height` integer,
	`created_at` integer DEFAULT (cast(unixepoch('subsec') * 1000 as integer)) NOT NULL,
	FOREIGN KEY (`service_id`) REFERENCES `services`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`vendor_id`) REFERENCES `vendors`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE UNIQUE INDEX `images_r2_key_unique` ON `images` (`r2_key`);--> statement-breakpoint
CREATE INDEX `images_service_idx` ON `images` (`service_id`);--> statement-breakpoint
CREATE INDEX `images_vendor_idx` ON `images` (`vendor_id`);--> statement-breakpoint
CREATE TABLE `job_runs` (
	`id` text PRIMARY KEY NOT NULL,
	`job` text NOT NULL,
	`started_at` integer NOT NULL,
	`finished_at` integer,
	`status` text DEFAULT 'running' NOT NULL,
	`detail` text,
	CONSTRAINT "job_runs_status_ck" CHECK(status IN ('running', 'ok', 'failed'))
);
--> statement-breakpoint
CREATE INDEX `job_runs_job_idx` ON `job_runs` (`job`,`id`);--> statement-breakpoint
CREATE TABLE `leads` (
	`id` text PRIMARY KEY NOT NULL,
	`wedding_id` text NOT NULL,
	`service_id` text NOT NULL,
	`vendor_id` text NOT NULL,
	`consent_at` integer NOT NULL,
	`consent_msg_id` text,
	`status` text DEFAULT 'new' NOT NULL,
	`quote_due_at` integer,
	`next_call_at` integer,
	`quality_score` integer,
	`created_at` integer DEFAULT (cast(unixepoch('subsec') * 1000 as integer)) NOT NULL,
	`updated_at` integer DEFAULT (cast(unixepoch('subsec') * 1000 as integer)) NOT NULL,
	FOREIGN KEY (`wedding_id`) REFERENCES `weddings`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`service_id`) REFERENCES `services`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`vendor_id`) REFERENCES `vendors`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "leads_status_ck" CHECK(status IN ('new', 'contacted', 'quote_requested', 'quote_received', 'shared_with_user', 'meeting', 'booked', 'lost'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `leads_wedding_vendor_uq` ON `leads` (`wedding_id`,`vendor_id`);--> statement-breakpoint
CREATE INDEX `leads_status_idx` ON `leads` (`status`,`quote_due_at`);--> statement-breakpoint
CREATE TABLE `learn_articles` (
	`id` text PRIMARY KEY NOT NULL,
	`service_id` text NOT NULL,
	`title` text NOT NULL,
	`intro` text NOT NULL,
	`price_range` text,
	`steps_json` text DEFAULT '[]' NOT NULL,
	`faq_json` text DEFAULT '[]' NOT NULL,
	`image_ids_json` text DEFAULT '[]' NOT NULL,
	`published` integer DEFAULT false NOT NULL,
	`created_at` integer DEFAULT (cast(unixepoch('subsec') * 1000 as integer)) NOT NULL,
	`updated_at` integer DEFAULT (cast(unixepoch('subsec') * 1000 as integer)) NOT NULL,
	FOREIGN KEY (`service_id`) REFERENCES `services`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `learn_articles_service_id_unique` ON `learn_articles` (`service_id`);--> statement-breakpoint
CREATE TABLE `meetings` (
	`id` text PRIMARY KEY NOT NULL,
	`wedding_id` text NOT NULL,
	`lead_id` text,
	`preferred_date` text NOT NULL,
	`slot` text NOT NULL,
	`status` text DEFAULT 'requested' NOT NULL,
	`confirmed_at` integer,
	`confirmed_by` text,
	`staff_note` text,
	`created_at` integer DEFAULT (cast(unixepoch('subsec') * 1000 as integer)) NOT NULL,
	`updated_at` integer DEFAULT (cast(unixepoch('subsec') * 1000 as integer)) NOT NULL,
	FOREIGN KEY (`wedding_id`) REFERENCES `weddings`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`lead_id`) REFERENCES `leads`(`id`) ON UPDATE no action ON DELETE set null,
	CONSTRAINT "meetings_slot_ck" CHECK(slot IN ('morning', 'evening')),
	CONSTRAINT "meetings_status_ck" CHECK(status IN ('requested', 'confirmed', 'done', 'cancelled')),
	CONSTRAINT "meetings_date_ck" CHECK(preferred_date GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]')
);
--> statement-breakpoint
CREATE INDEX `meetings_status_idx` ON `meetings` (`status`,`preferred_date`);--> statement-breakpoint
CREATE INDEX `meetings_wedding_idx` ON `meetings` (`wedding_id`);--> statement-breakpoint
CREATE TABLE `memory_fact_changes` (
	`id` text PRIMARY KEY NOT NULL,
	`fact_id` text NOT NULL,
	`wedding_id` text NOT NULL,
	`old_value_json` text,
	`new_value_json` text,
	`old_status` text,
	`new_status` text,
	`actor_type` text NOT NULL,
	`actor_id` text,
	`source_msg_id` text,
	`reason` text,
	`created_at` integer DEFAULT (cast(unixepoch('subsec') * 1000 as integer)) NOT NULL,
	FOREIGN KEY (`fact_id`) REFERENCES `memory_facts`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`wedding_id`) REFERENCES `weddings`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `memory_fact_changes_fact_idx` ON `memory_fact_changes` (`fact_id`,`id`);--> statement-breakpoint
CREATE TABLE `memory_facts` (
	`id` text PRIMARY KEY NOT NULL,
	`wedding_id` text NOT NULL,
	`scope` text NOT NULL,
	`key` text NOT NULL,
	`value_json` text NOT NULL,
	`source_msg_id` text,
	`set_by` text NOT NULL,
	`status` text DEFAULT 'active' NOT NULL,
	`version` integer DEFAULT 1 NOT NULL,
	`created_at` integer DEFAULT (cast(unixepoch('subsec') * 1000 as integer)) NOT NULL,
	`updated_at` integer DEFAULT (cast(unixepoch('subsec') * 1000 as integer)) NOT NULL,
	FOREIGN KEY (`wedding_id`) REFERENCES `weddings`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "memory_facts_set_by_ck" CHECK(set_by IN ('ai', 'admin', 'user')),
	CONSTRAINT "memory_facts_status_ck" CHECK(status IN ('active', 'blocked', 'flagged')),
	CONSTRAINT "memory_facts_json_ck" CHECK(json_valid(value_json) AND length(value_json) <= 8000)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `memory_facts_uq` ON `memory_facts` (`wedding_id`,`scope`,`key`);--> statement-breakpoint
CREATE TABLE `messages` (
	`id` text PRIMARY KEY NOT NULL,
	`chat_id` text NOT NULL,
	`wedding_id` text NOT NULL,
	`role` text NOT NULL,
	`text` text NOT NULL,
	`client_msg_id` text,
	`reply_to_id` text,
	`ai_status` text DEFAULT 'pending' NOT NULL,
	`extract_status` text DEFAULT 'pending' NOT NULL,
	`extract_attempts` integer DEFAULT 0 NOT NULL,
	`tokens_in` integer,
	`tokens_out` integer,
	`created_at` integer DEFAULT (cast(unixepoch('subsec') * 1000 as integer)) NOT NULL,
	FOREIGN KEY (`chat_id`) REFERENCES `chats`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`wedding_id`) REFERENCES `weddings`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "messages_role_ck" CHECK(role IN ('user', 'assistant')),
	CONSTRAINT "messages_ai_ck" CHECK(ai_status IN ('pending', 'ok', 'busy', 'failed', 'refused')),
	CONSTRAINT "messages_extract_ck" CHECK(extract_status IN ('pending', 'done', 'failed', 'skipped')),
	CONSTRAINT "messages_len_ck" CHECK(length(text) BETWEEN 1 AND 4000)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `messages_client_uq` ON `messages` (`chat_id`,`client_msg_id`);--> statement-breakpoint
CREATE INDEX `messages_chat_idx` ON `messages` (`chat_id`,`id`);--> statement-breakpoint
CREATE INDEX `messages_extract_idx` ON `messages` (`extract_status`,`id`);--> statement-breakpoint
CREATE TABLE `muhurtham_days` (
	`date` text PRIMARY KEY NOT NULL,
	`kind` text NOT NULL,
	`note` text,
	CONSTRAINT "muhurtham_kind_ck" CHECK(kind IN ('good', 'avoid'))
);
--> statement-breakpoint
CREATE TABLE `notifications` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`type` text NOT NULL,
	`title` text NOT NULL,
	`body` text,
	`link` text,
	`read_at` integer,
	`created_at` integer DEFAULT (cast(unixepoch('subsec') * 1000 as integer)) NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `notifications_user_idx` ON `notifications` (`user_id`,`id`);--> statement-breakpoint
CREATE TABLE `plan_tasks` (
	`id` text PRIMARY KEY NOT NULL,
	`wedding_id` text NOT NULL,
	`title` text NOT NULL,
	`due_date` text,
	`done_at` integer,
	`source` text NOT NULL,
	`template_key` text,
	`sort` integer DEFAULT 0 NOT NULL,
	`created_at` integer DEFAULT (cast(unixepoch('subsec') * 1000 as integer)) NOT NULL,
	`updated_at` integer DEFAULT (cast(unixepoch('subsec') * 1000 as integer)) NOT NULL,
	FOREIGN KEY (`wedding_id`) REFERENCES `weddings`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "plan_tasks_source_ck" CHECK(source IN ('auto', 'user', 'ritual'))
);
--> statement-breakpoint
CREATE INDEX `plan_tasks_wedding_idx` ON `plan_tasks` (`wedding_id`,`due_date`);--> statement-breakpoint
CREATE UNIQUE INDEX `plan_tasks_template_uq` ON `plan_tasks` (`wedding_id`,`template_key`);--> statement-breakpoint
CREATE TABLE `push_subscriptions` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`endpoint` text NOT NULL,
	`p256dh` text NOT NULL,
	`auth` text NOT NULL,
	`created_at` integer DEFAULT (cast(unixepoch('subsec') * 1000 as integer)) NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `push_subscriptions_endpoint_unique` ON `push_subscriptions` (`endpoint`);--> statement-breakpoint
CREATE INDEX `push_subscriptions_user_idx` ON `push_subscriptions` (`user_id`);--> statement-breakpoint
CREATE TABLE `quotes` (
	`id` text PRIMARY KEY NOT NULL,
	`lead_id` text NOT NULL,
	`summary` text NOT NULL,
	`amount_note` text,
	`shared_on_whatsapp_at` integer,
	`created_by` text NOT NULL,
	`created_at` integer DEFAULT (cast(unixepoch('subsec') * 1000 as integer)) NOT NULL,
	`updated_at` integer DEFAULT (cast(unixepoch('subsec') * 1000 as integer)) NOT NULL,
	FOREIGN KEY (`lead_id`) REFERENCES `leads`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `quotes_lead_idx` ON `quotes` (`lead_id`);--> statement-breakpoint
CREATE TABLE `rate_counters` (
	`key` text NOT NULL,
	`window_start` integer NOT NULL,
	`count` integer DEFAULT 0 NOT NULL,
	PRIMARY KEY(`key`, `window_start`)
);
--> statement-breakpoint
CREATE TABLE `services` (
	`id` text PRIMARY KEY NOT NULL,
	`slug` text NOT NULL,
	`name` text NOT NULL,
	`sort` integer DEFAULT 100 NOT NULL,
	`active` integer DEFAULT true NOT NULL,
	`created_at` integer DEFAULT (cast(unixepoch('subsec') * 1000 as integer)) NOT NULL,
	`updated_at` integer DEFAULT (cast(unixepoch('subsec') * 1000 as integer)) NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `services_slug_unique` ON `services` (`slug`);--> statement-breakpoint
CREATE TABLE `sessions` (
	`id` text PRIMARY KEY NOT NULL,
	`expires_at` integer NOT NULL,
	`token` text NOT NULL,
	`ip_address` text,
	`user_agent` text,
	`user_id` text NOT NULL,
	`created_at` integer DEFAULT (cast(unixepoch('subsec') * 1000 as integer)) NOT NULL,
	`updated_at` integer DEFAULT (cast(unixepoch('subsec') * 1000 as integer)) NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `sessions_token_unique` ON `sessions` (`token`);--> statement-breakpoint
CREATE INDEX `sessions_user_idx` ON `sessions` (`user_id`);--> statement-breakpoint
CREATE TABLE `users` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`email` text NOT NULL,
	`email_verified` integer DEFAULT false NOT NULL,
	`image` text,
	`role` text DEFAULT 'user' NOT NULL,
	`status` text DEFAULT 'active' NOT NULL,
	`blocked_reason` text,
	`phone` text,
	`chat_paused_until` integer,
	`consent_at` integer,
	`lead_quality_score` integer,
	`last_active_at` integer,
	`created_at` integer DEFAULT (cast(unixepoch('subsec') * 1000 as integer)) NOT NULL,
	`updated_at` integer DEFAULT (cast(unixepoch('subsec') * 1000 as integer)) NOT NULL,
	CONSTRAINT "users_role_ck" CHECK(role IN ('user', 'admin')),
	CONSTRAINT "users_status_ck" CHECK(status IN ('active', 'blocked'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `users_email_unique` ON `users` (`email`);--> statement-breakpoint
CREATE TABLE `vendor_ratings` (
	`id` text PRIMARY KEY NOT NULL,
	`wedding_id` text NOT NULL,
	`vendor_id` text NOT NULL,
	`stars` integer NOT NULL,
	`comment` text,
	`created_at` integer DEFAULT (cast(unixepoch('subsec') * 1000 as integer)) NOT NULL,
	FOREIGN KEY (`wedding_id`) REFERENCES `weddings`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`vendor_id`) REFERENCES `vendors`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "vendor_ratings_stars_ck" CHECK(stars BETWEEN 1 AND 5)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `vendor_ratings_uq` ON `vendor_ratings` (`wedding_id`,`vendor_id`);--> statement-breakpoint
CREATE TABLE `vendors` (
	`id` text PRIMARY KEY NOT NULL,
	`service_id` text NOT NULL,
	`name` text NOT NULL,
	`area` text,
	`about` text,
	`phone` text,
	`price_notes` text,
	`is_demo` integer DEFAULT false NOT NULL,
	`active` integer DEFAULT true NOT NULL,
	`rating_avg` real,
	`rating_count` integer DEFAULT 0 NOT NULL,
	`created_at` integer DEFAULT (cast(unixepoch('subsec') * 1000 as integer)) NOT NULL,
	`updated_at` integer DEFAULT (cast(unixepoch('subsec') * 1000 as integer)) NOT NULL,
	FOREIGN KEY (`service_id`) REFERENCES `services`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `vendors_service_idx` ON `vendors` (`service_id`,`active`);--> statement-breakpoint
CREATE TABLE `verifications` (
	`id` text PRIMARY KEY NOT NULL,
	`identifier` text NOT NULL,
	`value` text NOT NULL,
	`expires_at` integer NOT NULL,
	`created_at` integer DEFAULT (cast(unixepoch('subsec') * 1000 as integer)) NOT NULL,
	`updated_at` integer DEFAULT (cast(unixepoch('subsec') * 1000 as integer)) NOT NULL
);
--> statement-breakpoint
CREATE TABLE `wedding_services` (
	`id` text PRIMARY KEY NOT NULL,
	`wedding_id` text NOT NULL,
	`service_id` text NOT NULL,
	`status` text DEFAULT 'not_started' NOT NULL,
	`status_changed_by` text,
	`created_at` integer DEFAULT (cast(unixepoch('subsec') * 1000 as integer)) NOT NULL,
	`updated_at` integer DEFAULT (cast(unixepoch('subsec') * 1000 as integer)) NOT NULL,
	FOREIGN KEY (`wedding_id`) REFERENCES `weddings`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`service_id`) REFERENCES `services`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "wedding_services_status_ck" CHECK(status IN ('not_started', 'discussing', 'confirmed', 'advance_paid', 'completed'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `wedding_services_uq` ON `wedding_services` (`wedding_id`,`service_id`);--> statement-breakpoint
CREATE TABLE `weddings` (
	`id` text PRIMARY KEY NOT NULL,
	`owner_user_id` text NOT NULL,
	`bride_name` text,
	`groom_name` text,
	`wedding_date` text,
	`venue_text` text,
	`guest_count` integer,
	`budget_band` text,
	`city` text DEFAULT 'Thanjavur' NOT NULL,
	`share_token` text,
	`archived_at` integer,
	`version` integer DEFAULT 1 NOT NULL,
	`created_at` integer DEFAULT (cast(unixepoch('subsec') * 1000 as integer)) NOT NULL,
	`updated_at` integer DEFAULT (cast(unixepoch('subsec') * 1000 as integer)) NOT NULL,
	FOREIGN KEY (`owner_user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "weddings_budget_ck" CHECK(budget_band IS NULL OR budget_band IN ('under_3l', '3l_to_5l', '5l_to_10l', '10l_to_20l', 'above_20l')),
	CONSTRAINT "weddings_city_ck" CHECK(city = 'Thanjavur'),
	CONSTRAINT "weddings_guests_ck" CHECK(guest_count IS NULL OR guest_count BETWEEN 1 AND 20000)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `weddings_owner_user_id_unique` ON `weddings` (`owner_user_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `weddings_share_token_unique` ON `weddings` (`share_token`);