/** Shared media URL resolution (public HTTPS only; required by Threads and LinkedIn). */
export function assertHttpsMediaUrls(urls: string[]): string[] {
  const resolved: string[] = [];
  for (const url of urls) {
    let parsed: URL;
    try {
      parsed = new URL(url);
    } catch {
      throw new Error(`Invalid media URL: ${url}`);
    }
    if (parsed.protocol !== "https:") {
      throw new Error(`Media URLs must use HTTPS (rejected: ${url})`);
    }
    resolved.push(url);
  }
  return resolved;
}

export function collectOptionMediaUrls(options?: Record<string, unknown>): string[] {
  const raw = options?.mediaUrls;
  if (!Array.isArray(raw)) {
    return [];
  }
  return raw.filter((item): item is string => typeof item === "string" && item.trim().length > 0);
}
