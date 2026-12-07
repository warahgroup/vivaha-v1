-- D1 runs migrations in a transaction; defer_foreign_keys is the supported way to rebuild a table.
PRAGMA defer_foreign_keys = on;--> statement-breakpoint
CREATE TABLE `__new_admin_alerts` (
	`id` text PRIMARY KEY NOT NULL,
	`type` text NOT NULL,
	`wedding_id` text,
	`ref_id` text,
	`detail` text,
	`status` text DEFAULT 'open' NOT NULL,
	`done_at` integer,
	`done_by` text,
	`pushed_at` integer,
	`created_at` integer DEFAULT (cast(unixepoch('subsec') * 1000 as integer)) NOT NULL,
	FOREIGN KEY (`wedding_id`) REFERENCES `weddings`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "admin_alerts_type_ck" CHECK(type IN ('new_lead', 'meeting_request', 'spam_pause', 'wrong_fact_flag', 'ai_failure', 'extract_failure', 'job_failure', 'backup_failure', 'delete_request')),
	CONSTRAINT "admin_alerts_status_ck" CHECK(status IN ('open', 'done'))
);
--> statement-breakpoint
INSERT INTO `__new_admin_alerts`("id", "type", "wedding_id", "ref_id", "detail", "status", "done_at", "done_by", "pushed_at", "created_at") SELECT "id", "type", "wedding_id", "ref_id", "detail", "status", "done_at", "done_by", NULL, "created_at" FROM `admin_alerts`;--> statement-breakpoint
DROP TABLE `admin_alerts`;--> statement-breakpoint
ALTER TABLE `__new_admin_alerts` RENAME TO `admin_alerts`;--> statement-breakpoint
PRAGMA defer_foreign_keys = off;--> statement-breakpoint
CREATE INDEX `admin_alerts_status_idx` ON `admin_alerts` (`status`,`id`);--> statement-breakpoint
CREATE INDEX `admin_alerts_push_idx` ON `admin_alerts` (`pushed_at`);--> statement-breakpoint
ALTER TABLE `notifications` ADD `pushed_at` integer;--> statement-breakpoint
CREATE INDEX `notifications_push_idx` ON `notifications` (`pushed_at`);--> statement-breakpoint
ALTER TABLE `users` ADD `delete_requested_at` integer;