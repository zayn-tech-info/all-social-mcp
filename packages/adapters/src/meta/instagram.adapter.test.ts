import { describe, expect, it, vi, beforeEach, afterEach } from "vitest";
import { InstagramAdapter } from "./instagram.adapter.js";

describe("InstagramAdapter", () => {
  const adapter = new InstagramAdapter({ pollingIntervalMs: 1, pollingMaxRetries: 2 });

  beforeEach(() => {
    vi.stubGlobal("fetch", vi.fn());
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("rejects text-only posts", async () => {
    const result = await adapter.validatePost({
      platforms: ["instagram"],
      text: "Caption only"
    });

    expect(result.valid).toBe(false);
    expect(result.errors.join(" ")).toMatch(/require at least one image/i);
  });

  it("rejects multiple media URLs in v1", async () => {
    const result = await adapter.validatePost({
      platforms: ["instagram"],
      text: "Caption",
      options: {
        mediaUrls: ["https://example.com/a.jpg", "https://example.com/b.jpg"]
      }
    });

    expect(result.valid).toBe(false);
    expect(result.errors.join(" ")).toMatch(/only one image/i);
  });

  it("accepts one HTTPS image URL and caption", async () => {
    const result = await adapter.validatePost({
      platforms: ["instagram"],
      text: "Hello Instagram",
      options: {
        mediaUrls: ["https://example.com/photo.jpg"]
      }
    });

    expect(result.valid).toBe(true);
  });

  it("publishes a single image through container flow", async () => {
    const fetchMock = vi.mocked(fetch);
    fetchMock
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ id: "container_1" })
      } as Response)
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ status_code: "FINISHED" })
      } as Response)
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ id: "media_123" })
      } as Response);

    const result = await adapter.publishPost(
      {
        platforms: ["instagram"],
        text: "Smoke caption",
        options: { mediaUrls: ["https://example.com/photo.jpg"] }
      },
      "page_token",
      "ig_user_1"
    );

    expect(result.ok).toBe(true);
    expect(result.platformPostId).toBe("media_123");
    expect(String(fetchMock.mock.calls[0]?.[0])).toContain("/ig_user_1/media");
    expect(String(fetchMock.mock.calls[2]?.[0])).toContain("/media_publish");
  });

  it("maps auth errors from container creation", async () => {
    vi.mocked(fetch).mockResolvedValueOnce({
      ok: false,
      status: 401,
      text: async () => "unauthorized"
    } as Response);

    const result = await adapter.publishPost(
      {
        platforms: ["instagram"],
        text: "Caption",
        options: { mediaUrls: ["https://example.com/photo.jpg"] }
      },
      "bad_token",
      "ig_user_1"
    );

    expect(result.ok).toBe(false);
    expect(result.errorCode).toBe("AUTH_ERROR");
  });
});
