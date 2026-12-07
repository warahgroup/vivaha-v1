CREATE INDEX `messages_wedding_time_idx` ON `messages` (`wedding_id`,`created_at`);--> statement-breakpoint
CREATE UNIQUE INDEX `messages_reply_uq` ON `messages` (`reply_to_id`);