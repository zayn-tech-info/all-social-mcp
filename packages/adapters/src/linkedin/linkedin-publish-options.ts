export const LINKEDIN_VISIBILITIES = ["PUBLIC", "CONNECTIONS"] as const;

export type LinkedInVisibility = (typeof LINKEDIN_VISIBILITIES)[number];

export interface LinkedInPublishExtras {
  visibility: LinkedInVisibility;
  articleTitle?: string;
  articleDescription?: string;
  mediaTitle?: string;
  mediaDescription?: string;
}

export function isLinkedInVisibility(value: string): value is LinkedInVisibility {
  return (LINKEDIN_VISIBILITIES as readonly string[]).includes(value);
}

export function parseLinkedInPublishExtras(options?: Record<string, unknown>): LinkedInPublishExtras {
  const visibilityRaw = typeof options?.visibility === "string" ? options.visibility.trim().toUpperCase() : "PUBLIC";
  const visibility: LinkedInVisibility = isLinkedInVisibility(visibilityRaw) ? visibilityRaw : "PUBLIC";

  return {
    visibility,
    articleTitle:
      typeof options?.articleTitle === "string" && options.articleTitle.trim()
        ? options.articleTitle.trim()
        : undefined,
    articleDescription:
      typeof options?.articleDescription === "string" && options.articleDescription.trim()
        ? options.articleDescription.trim()
        : undefined,
    mediaTitle:
      typeof options?.mediaTitle === "string" && options.mediaTitle.trim()
        ? options.mediaTitle.trim()
        : undefined,
    mediaDescription:
      typeof options?.mediaDescription === "string" && options.mediaDescription.trim()
        ? options.mediaDescription.trim()
        : undefined
  };
}

export function validateLinkedInPublishExtras(options?: Record<string, unknown>): string[] {
  const errors: string[] = [];
  if (options?.visibility != null) {
    const raw = String(options.visibility).trim().toUpperCase();
    if (!isLinkedInVisibility(raw)) {
      errors.push(`Invalid LinkedIn visibility. Allowed: ${LINKEDIN_VISIBILITIES.join(", ")}.`);
    }
  }
  return errors;
}

/** Normalize a share/ugcPost id or URN for socialActions paths. */
export function normalizeLinkedInShareUrn(platformPostId: string): string {
  const id = platformPostId.trim();
  if (id.startsWith("urn:li:share:") || id.startsWith("urn:li:ugcPost:")) {
    return id;
  }
  if (id.startsWith("urn:li:activity:")) {
    return id;
  }
  return `urn:li:ugcPost:${id}`;
}
