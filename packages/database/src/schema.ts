import { relations, sql } from "drizzle-orm";
import { index, integer, sqliteTable, text, uniqueIndex } from "drizzle-orm/sqlite-core";

const timestamps = {
  createdAt: text("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
  updatedAt: text("updated_at").notNull().default(sql`CURRENT_TIMESTAMP`)
};

export const users = sqliteTable("users", {
  id: text("id").primaryKey(),
  email: text("email"),
  displayName: text("display_name"),
  status: text("status").notNull().default("active"),
  ...timestamps
});

export const connectedAccounts = sqliteTable(
  "connected_accounts",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    platform: text("platform").notNull(),
    platformAccountId: text("platform_account_id").notNull(),
    platformUsername: text("platform_username"),
    displayName: text("display_name"),
    scopes: text("scopes"),
    accessTokenEncrypted: text("access_token_encrypted"),
    refreshTokenEncrypted: text("refresh_token_encrypted"),
    tokenType: text("token_type"),
    expiresAt: text("expires_at"),
    status: text("status").notNull().default("active"),
    metadataJson: text("metadata_json"),
    ...timestamps
  },
  (table) => [
    uniqueIndex("connected_accounts_platform_account_unique").on(table.platform, table.platformAccountId),
    index("connected_accounts_user_idx").on(table.userId),
    index("connected_accounts_status_idx").on(table.status)
  ]
);

export const oauthSessions = sqliteTable(
  "oauth_sessions",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    provider: text("provider").notNull(),
    platform: text("platform").notNull(),
    stateHash: text("state_hash").notNull(),
    pkceVerifier: text("pkce_verifier"),
    redirectUri: text("redirect_uri").notNull(),
    status: text("status").notNull().default("pending"),
    expiresAt: text("expires_at").notNull(),
    metadataJson: text("metadata_json"),
    ...timestamps
  },
  (table) => [
    uniqueIndex("oauth_sessions_state_hash_unique").on(table.stateHash),
    index("oauth_sessions_provider_status_idx").on(table.provider, table.status),
    index("oauth_sessions_expires_at_idx").on(table.expiresAt),
    index("oauth_sessions_user_idx").on(table.userId)
  ]
);

export const posts = sqliteTable(
  "posts",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    title: text("title"),
    baseContent: text("base_content").notNull(),
    status: text("status").notNull().default("draft"),
    metadataJson: text("metadata_json"),
    ...timestamps
  },
  (table) => [index("posts_user_idx").on(table.userId), index("posts_status_idx").on(table.status)]
);

export const postVariants = sqliteTable(
  "post_variants",
  {
    id: text("id").primaryKey(),
    postId: text("post_id")
      .notNull()
      .references(() => posts.id, { onDelete: "cascade" }),
    platform: text("platform").notNull(),
    connectedAccountId: text("connected_account_id").references(() => connectedAccounts.id, {
      onDelete: "set null"
    }),
    contentText: text("content_text"),
    contentJson: text("content_json"),
    mediaAssetIdsJson: text("media_asset_ids_json"),
    validationStatus: text("validation_status"),
    validationErrorsJson: text("validation_errors_json"),
    ...timestamps
  },
  (table) => [
    index("post_variants_post_idx").on(table.postId),
    index("post_variants_platform_idx").on(table.platform),
    index("post_variants_account_idx").on(table.connectedAccountId)
  ]
);

export const scheduledPosts = sqliteTable(
  "scheduled_posts",
  {
    id: text("id").primaryKey(),
    postVariantId: text("post_variant_id")
      .notNull()
      .references(() => postVariants.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    platform: text("platform").notNull(),
    connectedAccountId: text("connected_account_id")
      .notNull()
      .references(() => connectedAccounts.id, { onDelete: "restrict" }),
    publishAt: text("publish_at").notNull(),
    originalPublishAt: text("original_publish_at"),
    timezone: text("timezone"),
    status: text("status").notNull().default("scheduled"),
    attemptCount: integer("attempt_count").notNull().default(0),
    lastError: text("last_error"),
    idempotencyKey: text("idempotency_key").notNull(),
    ...timestamps
  },
  (table) => [
    uniqueIndex("scheduled_posts_idempotency_unique").on(table.idempotencyKey),
    index("scheduled_posts_due_idx").on(table.status, table.publishAt),
    index("scheduled_posts_user_idx").on(table.userId),
    index("scheduled_posts_account_idx").on(table.connectedAccountId)
  ]
);

export const publishLogs = sqliteTable(
  "publish_logs",
  {
    id: text("id").primaryKey(),
    scheduledPostId: text("scheduled_post_id").references(() => scheduledPosts.id, { onDelete: "set null" }),
    postVariantId: text("post_variant_id").references(() => postVariants.id, { onDelete: "set null" }),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    platform: text("platform").notNull(),
    connectedAccountId: text("connected_account_id").references(() => connectedAccounts.id, {
      onDelete: "set null"
    }),
    requestPayloadRedacted: text("request_payload_redacted"),
    responsePayloadRedacted: text("response_payload_redacted"),
    status: text("status").notNull(),
    platformPostId: text("platform_post_id"),
    errorCode: text("error_code"),
    errorMessage: text("error_message"),
    idempotencyKey: text("idempotency_key"),
    executionState: text("execution_state"),
    safeResultJson: text("safe_result_json"),
    completedAt: text("completed_at"),
    updatedAt: text("updated_at"),
    costEstimateJson: text("cost_estimate_json"),
    createdAt: text("created_at").notNull().default(sql`CURRENT_TIMESTAMP`)
  },
  (table) => [
    index("publish_logs_user_idx").on(table.userId),
    index("publish_logs_platform_post_idx").on(table.platform, table.platformPostId),
    index("publish_logs_status_idx").on(table.status),
    uniqueIndex("publish_logs_user_idempotency_unique")
      .on(table.userId, table.idempotencyKey)
      .where(sql`${table.idempotencyKey} is not null`)
  ]
);

export const mediaAssets = sqliteTable(
  "media_assets",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    storageProvider: text("storage_provider").notNull(),
    localPath: text("local_path"),
    publicUrl: text("public_url"),
    mimeType: text("mime_type"),
    sizeBytes: integer("size_bytes"),
    width: integer("width"),
    height: integer("height"),
    durationSeconds: integer("duration_seconds"),
    checksum: text("checksum"),
    metadataJson: text("metadata_json"),
    createdAt: text("created_at").notNull().default(sql`CURRENT_TIMESTAMP`)
  },
  (table) => [
    index("media_assets_user_idx").on(table.userId),
    index("media_assets_checksum_idx").on(table.checksum)
  ]
);

export const analyticsSnapshots = sqliteTable(
  "analytics_snapshots",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    platform: text("platform").notNull(),
    platformPostId: text("platform_post_id").notNull(),
    metricsJson: text("metrics_json").notNull(),
    collectedAt: text("collected_at").notNull().default(sql`CURRENT_TIMESTAMP`)
  },
  (table) => [
    index("analytics_snapshots_user_idx").on(table.userId),
    index("analytics_snapshots_platform_post_idx").on(table.platform, table.platformPostId)
  ]
);

export const platformWebhookEvents = sqliteTable(
  "platform_webhook_events",
  {
    id: text("id").primaryKey(),
    platform: text("platform").notNull(),
    connectedAccountId: text("connected_account_id").references(() => connectedAccounts.id, {
      onDelete: "set null"
    }),
    platformAccountId: text("platform_account_id"),
    field: text("field"),
    payloadRedacted: text("payload_redacted").notNull(),
    receivedAt: text("received_at").notNull().default(sql`CURRENT_TIMESTAMP`),
    processedAt: text("processed_at")
  },
  (table) => [
    index("platform_webhook_events_platform_idx").on(table.platform),
    index("platform_webhook_events_processed_idx").on(table.processedAt),
    index("platform_webhook_events_account_idx").on(table.connectedAccountId)
  ]
);

export const usersRelations = relations(users, ({ many }) => ({
  connectedAccounts: many(connectedAccounts),
  oauthSessions: many(oauthSessions),
  posts: many(posts),
  scheduledPosts: many(scheduledPosts),
  publishLogs: many(publishLogs),
  mediaAssets: many(mediaAssets),
  analyticsSnapshots: many(analyticsSnapshots)
}));

export const oauthSessionsRelations = relations(oauthSessions, ({ one }) => ({
  user: one(users, {
    fields: [oauthSessions.userId],
    references: [users.id]
  })
}));

export const platformWebhookEventsRelations = relations(platformWebhookEvents, ({ one }) => ({
  connectedAccount: one(connectedAccounts, {
    fields: [platformWebhookEvents.connectedAccountId],
    references: [connectedAccounts.id]
  })
}));

export const connectedAccountsRelations = relations(connectedAccounts, ({ one, many }) => ({
  user: one(users, {
    fields: [connectedAccounts.userId],
    references: [users.id]
  }),
  postVariants: many(postVariants),
  scheduledPosts: many(scheduledPosts),
  publishLogs: many(publishLogs),
  webhookEvents: many(platformWebhookEvents)
}));

export const postsRelations = relations(posts, ({ one, many }) => ({
  user: one(users, {
    fields: [posts.userId],
    references: [users.id]
  }),
  variants: many(postVariants)
}));

export const postVariantsRelations = relations(postVariants, ({ one, many }) => ({
  post: one(posts, {
    fields: [postVariants.postId],
    references: [posts.id]
  }),
  connectedAccount: one(connectedAccounts, {
    fields: [postVariants.connectedAccountId],
    references: [connectedAccounts.id]
  }),
  scheduledPosts: many(scheduledPosts),
  publishLogs: many(publishLogs)
}));

export const scheduledPostsRelations = relations(scheduledPosts, ({ one, many }) => ({
  postVariant: one(postVariants, {
    fields: [scheduledPosts.postVariantId],
    references: [postVariants.id]
  }),
  user: one(users, {
    fields: [scheduledPosts.userId],
    references: [users.id]
  }),
  connectedAccount: one(connectedAccounts, {
    fields: [scheduledPosts.connectedAccountId],
    references: [connectedAccounts.id]
  }),
  publishLogs: many(publishLogs)
}));

export const publishLogsRelations = relations(publishLogs, ({ one }) => ({
  scheduledPost: one(scheduledPosts, {
    fields: [publishLogs.scheduledPostId],
    references: [scheduledPosts.id]
  }),
  postVariant: one(postVariants, {
    fields: [publishLogs.postVariantId],
    references: [postVariants.id]
  }),
  user: one(users, {
    fields: [publishLogs.userId],
    references: [users.id]
  }),
  connectedAccount: one(connectedAccounts, {
    fields: [publishLogs.connectedAccountId],
    references: [connectedAccounts.id]
  })
}));

export const mediaAssetsRelations = relations(mediaAssets, ({ one }) => ({
  user: one(users, {
    fields: [mediaAssets.userId],
    references: [users.id]
  })
}));

export const analyticsSnapshotsRelations = relations(analyticsSnapshots, ({ one }) => ({
  user: one(users, {
    fields: [analyticsSnapshots.userId],
    references: [users.id]
  })
}));

export const schema = {
  users,
  connectedAccounts,
  oauthSessions,
  posts,
  postVariants,
  scheduledPosts,
  publishLogs,
  mediaAssets,
  analyticsSnapshots,
  platformWebhookEvents,
  usersRelations,
  oauthSessionsRelations,
  connectedAccountsRelations,
  postsRelations,
  postVariantsRelations,
  scheduledPostsRelations,
  publishLogsRelations,
  mediaAssetsRelations,
  analyticsSnapshotsRelations,
  platformWebhookEventsRelations
};
