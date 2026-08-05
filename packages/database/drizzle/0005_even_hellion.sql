ALTER TABLE `publish_logs` ADD `idempotency_key` text;--> statement-breakpoint
ALTER TABLE `publish_logs` ADD `execution_state` text;--> statement-breakpoint
ALTER TABLE `publish_logs` ADD `safe_result_json` text;--> statement-breakpoint
ALTER TABLE `publish_logs` ADD `completed_at` text;--> statement-breakpoint
ALTER TABLE `publish_logs` ADD `updated_at` text;--> statement-breakpoint
CREATE UNIQUE INDEX `publish_logs_user_idempotency_unique` ON `publish_logs` (`user_id`,`idempotency_key`) WHERE "publish_logs"."idempotency_key" is not null;
