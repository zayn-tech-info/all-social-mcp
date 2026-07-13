ALTER TABLE `scheduled_posts` ADD `original_publish_at` text;
--> statement-breakpoint
UPDATE `scheduled_posts` SET `original_publish_at` = `publish_at` WHERE `original_publish_at` IS NULL;
