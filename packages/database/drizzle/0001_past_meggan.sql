CREATE TABLE `oauth_sessions` (
	`id` text PRIMARY KEY NOT NULL,
	`provider` text NOT NULL,
	`platform` text NOT NULL,
	`state_hash` text NOT NULL,
	`pkce_verifier` text,
	`redirect_uri` text NOT NULL,
	`status` text DEFAULT 'pending' NOT NULL,
	`expires_at` text NOT NULL,
	`metadata_json` text,
	`created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
	`updated_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `oauth_sessions_state_hash_unique` ON `oauth_sessions` (`state_hash`);--> statement-breakpoint
CREATE INDEX `oauth_sessions_provider_status_idx` ON `oauth_sessions` (`provider`,`status`);--> statement-breakpoint
CREATE INDEX `oauth_sessions_expires_at_idx` ON `oauth_sessions` (`expires_at`);
