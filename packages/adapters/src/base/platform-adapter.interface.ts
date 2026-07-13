import type { Platform, PlatformCapability, SocialPostInput } from "@socialmcp/shared";

export interface ValidationResult {
  valid: boolean;
  errors: string[];
  warnings: string[];
}

export interface PublishResult {
  ok: boolean;
  platformPostId?: string;
  errorCode?: string;
  errorMessage?: string;
  requestPayloadRedacted?: string;
  responsePayloadRedacted?: string;
}

export interface PostStatusResult {
  status: "publishing" | "published" | "failed" | "reconnect_required" | "rate_limited";
  platformPostId?: string;
  lastError?: string;
}

export interface TokenRefreshResult {
  accessToken: string;
  refreshToken?: string;
  expiresAt?: string;
}

export interface PlatformAdapter {
  platform: Platform;
  getCapabilities(): PlatformCapability;
  validatePost(input: SocialPostInput): Promise<ValidationResult>;
  publishPost(input: SocialPostInput, token: string, platformAccountId: string): Promise<PublishResult>;
  getPostStatus?(platformPostId: string, token: string): Promise<PostStatusResult>;
  refreshToken?(refreshToken: string): Promise<TokenRefreshResult>;
}
