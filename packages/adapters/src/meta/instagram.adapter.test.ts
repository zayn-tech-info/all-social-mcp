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
    expect(result.errors.join(" ")).toMatch(/at least one media/i);
  });

  it("accepts carousel up to 10 media URLs", async () => {
    const urls = Array.from({ length: 10 }, (_, i) => `https://example.com/a${i}.jpg`);
    const result = await adapter.validatePost({
      platforms: ["instagram"],
      text: "Carousel",
      options: { mediaUrls: urls }
    });

    expect(result.valid).toBe(true);
  });

  it("rejects carousels over 10 items", async () => {
    const urls = Array.from({ length: 11 }, (_, i) => `https://example.com/a${i}.jpg`);
    const result = await adapter.validatePost({
      platforms: ["instagram"],
      text: "Too many",
      options: { mediaUrls: urls }
    });

    expect(result.valid).toBe(false);
    expect(result.errors.join(" ")).toMatch(/cannot exceed 10/i);
  });

  it("rejects STORIES with multiple media", async () => {
    const result = await adapter.validatePost({
      platforms: ["instagram"],
      text: "Story",
      options: {
        instagramProduct: "STORIES",
        mediaUrls: ["https://example.com/a.jpg", "https://example.com/b.jpg"]
      }
    });

    expect(result.valid).toBe(false);
    expect(result.errors.join(" ")).toMatch(/Stories support only one/i);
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

  it("publishes VIDEO with media_type and video_url", async () => {
    const fetchMock = vi.mocked(fetch);
    fetchMock
      .mockResolvedValueOnce({ ok: true, json: async () => ({ id: "c_video" }) } as Response)
      .mockResolvedValueOnce({ ok: true, json: async () => ({ status_code: "FINISHED" }) } as Response)
      .mockResolvedValueOnce({ ok: true, json: async () => ({ id: "media_video" }) } as Response);

    const result = await adapter.publishPost(
      {
        platforms: ["instagram"],
        text: "Video caption",
        contentType: "long_video",
        options: { mediaUrls: ["https://example.com/clip.mp4"], mediaType: "VIDEO" }
      },
      "page_token",
      "ig_user_1"
    );

    expect(result.ok).toBe(true);
    const firstCall = fetchMock.mock.calls[0];
    const body = String(firstCall?.[1] && typeof firstCall[1] === "object" && "body" in firstCall[1] ? firstCall[1].body : "");
    expect(body).toContain("media_type=VIDEO");
    expect(body).toContain("video_url=");
  });

  it("publishes REELS with media_type REELS", async () => {
    const fetchMock = vi.mocked(fetch);
    fetchMock
      .mockResolvedValueOnce({ ok: true, json: async () => ({ id: "c_reels" }) } as Response)
      .mockResolvedValueOnce({ ok: true, json: async () => ({ status_code: "FINISHED" }) } as Response)
      .mockResolvedValueOnce({ ok: true, json: async () => ({ id: "media_reels" }) } as Response);

    const result = await adapter.publishPost(
      {
        platforms: ["instagram"],
        text: "Reel caption",
        contentType: "short_video",
        options: { mediaUrls: ["https://example.com/reel.mp4"] }
      },
      "page_token",
      "ig_user_1"
    );

    expect(result.ok).toBe(true);
    const body = String(
      fetchMock.mock.calls[0]?.[1] &&
        typeof fetchMock.mock.calls[0][1] === "object" &&
        "body" in fetchMock.mock.calls[0][1]
        ? fetchMock.mock.calls[0][1].body
        : ""
    );
    expect(body).toContain("media_type=REELS");
  });

  it("publishes STORIES with media_type STORIES", async () => {
    const fetchMock = vi.mocked(fetch);
    fetchMock
      .mockResolvedValueOnce({ ok: true, json: async () => ({ id: "c_story" }) } as Response)
      .mockResolvedValueOnce({ ok: true, json: async () => ({ status_code: "FINISHED" }) } as Response)
      .mockResolvedValueOnce({ ok: true, json: async () => ({ id: "media_story" }) } as Response);

    const result = await adapter.publishPost(
      {
        platforms: ["instagram"],
        text: "",
        options: {
          instagramProduct: "STORIES",
          mediaUrls: ["https://example.com/story.jpg"]
        }
      },
      "page_token",
      "ig_user_1"
    );

    expect(result.ok).toBe(true);
    const body = String(
      fetchMock.mock.calls[0]?.[1] &&
        typeof fetchMock.mock.calls[0][1] === "object" &&
        "body" in fetchMock.mock.calls[0][1]
        ? fetchMock.mock.calls[0][1].body
        : ""
    );
    expect(body).toContain("media_type=STORIES");
    expect(body).toContain("image_url=");
  });

  it("publishes carousel with child containers then parent CAROUSEL", async () => {
    const fetchMock = vi.mocked(fetch);
    fetchMock
      .mockResolvedValueOnce({ ok: true, json: async () => ({ id: "child_1" }) } as Response)
      .mockResolvedValueOnce({ ok: true, json: async () => ({ status_code: "FINISHED" }) } as Response)
      .mockResolvedValueOnce({ ok: true, json: async () => ({ id: "child_2" }) } as Response)
      .mockResolvedValueOnce({ ok: true, json: async () => ({ status_code: "FINISHED" }) } as Response)
      .mockResolvedValueOnce({ ok: true, json: async () => ({ id: "parent" }) } as Response)
      .mockResolvedValueOnce({ ok: true, json: async () => ({ status_code: "FINISHED" }) } as Response)
      .mockResolvedValueOnce({ ok: true, json: async () => ({ id: "carousel_media" }) } as Response);

    const result = await adapter.publishPost(
      {
        platforms: ["instagram"],
        text: "Album",
        options: {
          mediaUrls: ["https://example.com/a.jpg", "https://example.com/b.jpg"]
        }
      },
      "page_token",
      "ig_user_1"
    );

    expect(result.ok).toBe(true);
    expect(result.platformPostId).toBe("carousel_media");
    const parentBody = String(
      fetchMock.mock.calls[4]?.[1] &&
        typeof fetchMock.mock.calls[4][1] === "object" &&
        "body" in fetchMock.mock.calls[4][1]
        ? fetchMock.mock.calls[4][1].body
        : ""
    );
    expect(parentBody).toContain("media_type=CAROUSEL");
    expect(parentBody).toContain("children=");
  });

  it("lists media and publishing limit", async () => {
    const fetchMock = vi.mocked(fetch);
    fetchMock
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ data: [{ id: "m1" }] })
      } as Response)
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ data: [{ quota_usage: 1 }] })
      } as Response);

    const list = await adapter.listMedia("ig_user_1", "token", { limit: 5 });
    const limits = await adapter.getPublishingLimit("ig_user_1", "token");

    expect(list.ok).toBe(true);
    expect(list.data?.data).toHaveLength(1);
    expect(limits.ok).toBe(true);
    expect(String(fetchMock.mock.calls[0]?.[0])).toContain("/ig_user_1/media");
    expect(String(fetchMock.mock.calls[1]?.[0])).toContain("content_publishing_limit");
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

  it("reports full Graph capabilities", () => {
    const caps = adapter.getCapabilities();
    expect(caps.supportsShortVideo).toBe(true);
    expect(caps.supportsLongVideo).toBe(true);
    expect(caps.supportsCarousel).toBe(true);
    expect(caps.maxMediaItems).toBe(10);
    expect(caps.supportsAnalytics).toBe(true);
  });
});
