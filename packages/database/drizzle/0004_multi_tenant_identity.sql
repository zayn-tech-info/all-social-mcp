INSERT INTO `users` (`id`, `display_name`, `created_at`, `updated_at`)
SELECT 'user_local_default', 'Local SocialMCP Developer', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
WHERE NOT EXISTS (SELECT 1 FROM `users` WHERE `id` = 'user_local_default');--> statement-breakpoint
ALTER TABLE `users` ADD `status` text DEFAULT 'active' NOT NULL;--> statement-breakpoint
PRAGMA foreign_keys=OFF;--> statement-breakpoint
CREATE TABLE `__new_oauth_sessions` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text DEFAULT 'user_local_default' NOT NULL,
	`provider` text NOT NULL,
	`platform` text NOT NULL,
	`state_hash` text NOT NULL,
	`pkce_verifier` text,
	`redirect_uri` text NOT NULL,
	`status` text DEFAULT 'pending' NOT NULL,
	`expires_at` text NOT NULL,
	`metadata_json` text,
	`created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
	`updated_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
INSERT INTO `__new_oauth_sessions` (
	`id`,
	`user_id`,
	`provider`,
	`platform`,
	`state_hash`,
	`pkce_verifier`,
	`redirect_uri`,
	`status`,
	`expires_at`,
	`metadata_json`,
	`created_at`,
	`updated_at`
)
SELECT
	`id`,
	'user_local_default',
	`provider`,
	`platform`,
	`state_hash`,
	`pkce_verifier`,
	`redirect_uri`,
	`status`,
	`expires_at`,
	`metadata_json`,
	`created_at`,
	`updated_at`
FROM `oauth_sessions`;--> statement-breakpoint
DROP TABLE `oauth_sessions`;--> statement-breakpoint
ALTER TABLE `__new_oauth_sessions` RENAME TO `oauth_sessions`;--> statement-breakpoint
CREATE UNIQUE INDEX `oauth_sessions_state_hash_unique` ON `oauth_sessions` (`state_hash`);--> statement-breakpoint
CREATE INDEX `oauth_sessions_provider_status_idx` ON `oauth_sessions` (`provider`,`status`);--> statement-breakpoint
CREATE INDEX `oauth_sessions_expires_at_idx` ON `oauth_sessions` (`expires_at`);--> statement-breakpoint
CREATE INDEX `oauth_sessions_user_idx` ON `oauth_sessions` (`user_id`);--> statement-breakpoint
PRAGMA foreign_keys=ON;
