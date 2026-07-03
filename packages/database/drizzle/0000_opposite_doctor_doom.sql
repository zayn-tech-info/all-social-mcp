CREATE TABLE `analytics_snapshots` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`platform` text NOT NULL,
	`platform_post_id` text NOT NULL,
	`metrics_json` text NOT NULL,
	`collected_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `analytics_snapshots_user_idx` ON `analytics_snapshots` (`user_id`);--> statement-breakpoint
CREATE INDEX `analytics_snapshots_platform_post_idx` ON `analytics_snapshots` (`platform`,`platform_post_id`);--> statement-breakpoint
CREATE TABLE `connected_accounts` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`platform` text NOT NULL,
	`platform_account_id` text NOT NULL,
	`platform_username` text,
	`display_name` text,
	`scopes` text,
	`access_token_encrypted` text,
	`refresh_token_encrypted` text,
	`token_type` text,
	`expires_at` text,
	`status` text DEFAULT 'active' NOT NULL,
	`metadata_json` text,
	`created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
	`updated_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `connected_accounts_platform_account_unique` ON `connected_accounts` (`platform`,`platform_account_id`);--> statement-breakpoint
CREATE INDEX `connected_accounts_user_idx` ON `connected_accounts` (`user_id`);--> statement-breakpoint
CREATE INDEX `connected_accounts_status_idx` ON `connected_accounts` (`status`);--> statement-breakpoint
CREATE TABLE `media_assets` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`storage_provider` text NOT NULL,
	`local_path` text,
	`public_url` text,
	`mime_type` text,
	`size_bytes` integer,
	`width` integer,
	`height` integer,
	`duration_seconds` integer,
	`checksum` text,
	`metadata_json` text,
	`created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `media_assets_user_idx` ON `media_assets` (`user_id`);--> statement-breakpoint
CREATE INDEX `media_assets_checksum_idx` ON `media_assets` (`checksum`);--> statement-breakpoint
CREATE TABLE `post_variants` (
	`id` text PRIMARY KEY NOT NULL,
	`post_id` text NOT NULL,
	`platform` text NOT NULL,
	`connected_account_id` text,
	`content_text` text,
	`content_json` text,
	`media_asset_ids_json` text,
	`validation_status` text,
	`validation_errors_json` text,
	`created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
	`updated_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
	FOREIGN KEY (`post_id`) REFERENCES `posts`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`connected_account_id`) REFERENCES `connected_accounts`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `post_variants_post_idx` ON `post_variants` (`post_id`);--> statement-breakpoint
CREATE INDEX `post_variants_platform_idx` ON `post_variants` (`platform`);--> statement-breakpoint
CREATE INDEX `post_variants_account_idx` ON `post_variants` (`connected_account_id`);--> statement-breakpoint
CREATE TABLE `posts` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`title` text,
	`base_content` text NOT NULL,
	`status` text DEFAULT 'draft' NOT NULL,
	`metadata_json` text,
	`created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
	`updated_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `posts_user_idx` ON `posts` (`user_id`);--> statement-breakpoint
CREATE INDEX `posts_status_idx` ON `posts` (`status`);--> statement-breakpoint
CREATE TABLE `publish_logs` (
	`id` text PRIMARY KEY NOT NULL,
	`scheduled_post_id` text,
	`post_variant_id` text,
	`user_id` text NOT NULL,
	`platform` text NOT NULL,
	`connected_account_id` text,
	`request_payload_redacted` text,
	`response_payload_redacted` text,
	`status` text NOT NULL,
	`platform_post_id` text,
	`error_code` text,
	`error_message` text,
	`cost_estimate_json` text,
	`created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
	FOREIGN KEY (`scheduled_post_id`) REFERENCES `scheduled_posts`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`post_variant_id`) REFERENCES `post_variants`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`connected_account_id`) REFERENCES `connected_accounts`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `publish_logs_user_idx` ON `publish_logs` (`user_id`);--> statement-breakpoint
CREATE INDEX `publish_logs_platform_post_idx` ON `publish_logs` (`platform`,`platform_post_id`);--> statement-breakpoint
CREATE INDEX `publish_logs_status_idx` ON `publish_logs` (`status`);--> statement-breakpoint
CREATE TABLE `scheduled_posts` (
	`id` text PRIMARY KEY NOT NULL,
	`post_variant_id` text NOT NULL,
	`user_id` text NOT NULL,
	`platform` text NOT NULL,
	`connected_account_id` text NOT NULL,
	`publish_at` text NOT NULL,
	`timezone` text,
	`status` text DEFAULT 'scheduled' NOT NULL,
	`attempt_count` integer DEFAULT 0 NOT NULL,
	`last_error` text,
	`idempotency_key` text NOT NULL,
	`created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
	`updated_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
	FOREIGN KEY (`post_variant_id`) REFERENCES `post_variants`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`connected_account_id`) REFERENCES `connected_accounts`(`id`) ON UPDATE no action ON DELETE restrict
);
--> statement-breakpoint
CREATE UNIQUE INDEX `scheduled_posts_idempotency_unique` ON `scheduled_posts` (`idempotency_key`);--> statement-breakpoint
CREATE INDEX `scheduled_posts_due_idx` ON `scheduled_posts` (`status`,`publish_at`);--> statement-breakpoint
CREATE INDEX `scheduled_posts_user_idx` ON `scheduled_posts` (`user_id`);--> statement-breakpoint
CREATE INDEX `scheduled_posts_account_idx` ON `scheduled_posts` (`connected_account_id`);--> statement-breakpoint
CREATE TABLE `users` (
	`id` text PRIMARY KEY NOT NULL,
	`email` text,
	`display_name` text,
	`created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
	`updated_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL
);
