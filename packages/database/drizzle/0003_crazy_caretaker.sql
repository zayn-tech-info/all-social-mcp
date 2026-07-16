CREATE TABLE `platform_webhook_events` (
	`id` text PRIMARY KEY NOT NULL,
	`platform` text NOT NULL,
	`connected_account_id` text,
	`platform_account_id` text,
	`field` text,
	`payload_redacted` text NOT NULL,
	`received_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
	`processed_at` text,
	FOREIGN KEY (`connected_account_id`) REFERENCES `connected_accounts`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `platform_webhook_events_platform_idx` ON `platform_webhook_events` (`platform`);--> statement-breakpoint
CREATE INDEX `platform_webhook_events_processed_idx` ON `platform_webhook_events` (`processed_at`);--> statement-breakpoint
CREATE INDEX `platform_webhook_events_account_idx` ON `platform_webhook_events` (`connected_account_id`);