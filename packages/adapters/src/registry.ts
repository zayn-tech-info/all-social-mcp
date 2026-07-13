import { platformCapabilities, type Platform } from "@socialmcp/shared";
import type { PlatformAdapter } from "./base/platform-adapter.interface.js";
import { LinkedInAdapter } from "./linkedin/linkedin.adapter.js";
import { InstagramAdapter } from "./meta/instagram.adapter.js";
import { ThreadsAdapter } from "./meta/threads.adapter.js";

const adapterInstances: Partial<Record<Platform, PlatformAdapter>> = {
  threads: new ThreadsAdapter(),
  linkedin_personal: new LinkedInAdapter(),
  instagram: new InstagramAdapter()
};

export function isPublishablePlatform(platform: Platform): boolean {
  const capability = platformCapabilities.find((entry) => entry.platform === platform);
  return capability?.status === "available";
}

export function getPublishablePlatforms(): Platform[] {
  return platformCapabilities.filter((entry) => entry.status === "available").map((entry) => entry.platform);
}

export function listUnavailablePlatforms(targetPlatforms: Platform[]): Platform[] {
  return targetPlatforms.filter((platform) => !isPublishablePlatform(platform));
}

export function getAdapter(platform: Platform): PlatformAdapter | undefined {
  return adapterInstances[platform];
}

export function requireAdapter(platform: Platform): PlatformAdapter {
  const adapter = getAdapter(platform);
  if (!adapter) {
    throw new Error(`No adapter registered for platform: ${platform}`);
  }
  return adapter;
}
