-- Admin-only vendor fields. ADD COLUMN, not a table rebuild: dropping `vendors` would fire
-- ON DELETE actions on ai_notes, images and ratings that point at vendors.
ALTER TABLE `vendors` ADD `partner_status` text DEFAULT 'partner' NOT NULL CONSTRAINT "vendors_partner_status_ck" CHECK(partner_status IN ('not_contacted', 'contacted', 'partner'));--> statement-breakpoint
ALTER TABLE `vendors` ADD `admin_notes` text;
