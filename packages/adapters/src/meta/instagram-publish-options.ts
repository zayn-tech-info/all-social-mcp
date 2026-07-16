export const INSTAGRAM_MAX_CAPTION_LENGTH = 2200;
export const INSTAGRAM_MAX_CAROUSEL_ITEMS = 10;

export const INSTAGRAM_MEDIA_TYPES = ["IMAGE", "VIDEO", "REELS"] as const;
export type InstagramMediaType = (typeof INSTAGRAM_MEDIA_TYPES)[number];

export const INSTAGRAM_PRODUCTS = ["FEED", "STORIES"] as const;
export type InstagramProduct = (typeof INSTAGRAM_PRODUCTS)[number];

export function collectInstagramMediaUrls(options?: Record<string, unknown>): string[] {
  return (options?.mediaUrls as string[] | undefined) ?? [];
}

export function resolveInstagramProduct(options?: Record<string, unknown>): InstagramProduct {
  const raw = typeof options?.instagramProduct === "string" ? options.instagramProduct.trim().toUpperCase() : "FEED";
  return raw === "STORIES" ? "STORIES" : "FEED";
}

export function looksLikeVideoUrl(url: string): boolean {
  return Boolean(url.toLowerCase().match(/\.(mp4|mov|m4v)(\?|$)/));
}

export function resolveInstagramMediaType(
  input: {
    contentType?: string;
    options?: Record<string, unknown>;
    mediaUrl?: string;
  }
): InstagramMediaType {
  const explicit =
    typeof input.options?.mediaType === "string" ? input.options.mediaType.trim().toUpperCase() : undefined;
  if (explicit === "IMAGE" || explicit === "VIDEO" || explicit === "REELS") {
    return explicit;
  }

  if (input.contentType === "short_video") {
    return "REELS";
  }
  if (input.contentType === "long_video") {
    return "VIDEO";
  }
  if (input.contentType === "image" || input.contentType === "carousel") {
    return "IMAGE";
  }

  if (input.mediaUrl && looksLikeVideoUrl(input.mediaUrl)) {
    return "REELS";
  }
  return "IMAGE";
}

export function validateInstagramHttpsUrls(urls: string[]): string[] {
  const errors: string[] = [];
  for (const url of urls) {
    try {
      const parsed = new URL(url);
      if (parsed.protocol !== "https:") {
        errors.push(`Instagram media URLs must use secure HTTPS: "${url}"`);
      }
    } catch {
      errors.push(`Invalid Instagram media URL format: "${url}"`);
    }
  }
  return errors;
}
