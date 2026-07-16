import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { LinkedInAdapter, LINKEDIN_MAX_TEXT_LENGTH, personUrnFromAccountId } from "./linkedin.adapter.js";
import { inferLinkedInMediaKind } from "./linkedin-media.js";

describe("personUrnFromAccountId", () => {
  it("prefixes bare sub with urn:li:person:", () => {
    expect(personUrnFromAccountId("abc123")).toBe("urn:li:person:abc123");
  });

  it("passes through existing person URN", () => {
    expect(personUrnFromAccountId("urn:li:person:abc123")).toBe("urn:li:person:abc123");
  });
});

describe("inferLinkedInMediaKind", () => {
  it("detects video from extension and content-type", () => {
    expect(inferLinkedInMediaKind("https://cdn.example.com/clip.mp4")).toBe("video");
    expect(inferLinkedInMediaKind("https://cdn.example.com/file.bin", "video/mp4")).toBe("video");
    expect(inferLinkedInMediaKind("https://cdn.example.com/pic.jpg")).toBe("image");
  });
});

describe("LinkedInAdapter", () => {
  let adapter: LinkedInAdapter;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let fetchMock: any;

  beforeEach(() => {
    adapter = new LinkedInAdapter();
    fetchMock = vi.spyOn(globalThis, "fetch");
  });

  afterEach(() => {
    fetchMock.mockRestore();
  });

  describe("validatePost", () => {
    it("accepts valid text post", async () => {
      const result = await adapter.validatePost({
        platforms: ["linkedin_personal"],
        text: "Hello, LinkedIn!"
      });
      expect(result.valid).toBe(true);
      expect(result.errors).toHaveLength(0);
    });

    it("accepts link-only post", async () => {
      const result = await adapter.validatePost({
        platforms: ["linkedin_personal"],
        link: "https://example.com/article"
      });
      expect(result.valid).toBe(true);
      expect(result.warnings.some((w) => w.includes("ARTICLE"))).toBe(true);
    });

    it("accepts image with caption", async () => {
      const result = await adapter.validatePost({
        platforms: ["linkedin_personal"],
        text: "Caption for image",
        options: { mediaUrls: ["https://example.com/image.jpg"] }
      });
      expect(result.valid).toBe(true);
      expect(result.warnings.some((w) => w.includes("registerUpload"))).toBe(true);
    });

    it("accepts video URL with caption", async () => {
      const result = await adapter.validatePost({
        platforms: ["linkedin_personal"],
        text: "Caption for video",
        options: { mediaUrls: ["https://example.com/clip.mp4"] }
      });
      expect(result.valid).toBe(true);
    });

    it("rejects empty post", async () => {
      const result = await adapter.validatePost({
        platforms: ["linkedin_personal"]
      });
      expect(result.valid).toBe(false);
      expect(result.errors[0]).toContain("require at least text, a link, or one media");
    });

    it("rejects media without caption", async () => {
      const result = await adapter.validatePost({
        platforms: ["linkedin_personal"],
        options: { mediaUrls: ["https://example.com/image.jpg"] }
      });
      expect(result.valid).toBe(false);
      expect(result.errors.join(" ")).toContain("require caption text");
    });

    it("rejects link combined with media", async () => {
      const result = await adapter.validatePost({
        platforms: ["linkedin_personal"],
        text: "Both",
        link: "https://example.com/page",
        options: { mediaUrls: ["https://example.com/image.jpg"] }
      });
      expect(result.valid).toBe(false);
      expect(result.errors.join(" ")).toContain("cannot combine a link");
    });

    it("rejects more than one media item", async () => {
      const result = await adapter.validatePost({
        platforms: ["linkedin_personal"],
        text: "Too many",
        options: {
          mediaUrls: ["https://example.com/a.jpg", "https://example.com/b.jpg"]
        }
      });
      expect(result.valid).toBe(false);
      expect(result.errors.join(" ")).toContain("at most 1 media item");
    });

    it("rejects oversize text", async () => {
      const result = await adapter.validatePost({
        platforms: ["linkedin_personal"],
        text: "a".repeat(LINKEDIN_MAX_TEXT_LENGTH + 1)
      });
      expect(result.valid).toBe(false);
      expect(result.errors[0]).toContain(`limit of ${LINKEDIN_MAX_TEXT_LENGTH}`);
    });

    it("rejects invalid visibility", async () => {
      const result = await adapter.validatePost({
        platforms: ["linkedin_personal"],
        text: "Hello",
        options: { visibility: "FRIENDS" }
      });
      expect(result.valid).toBe(false);
      expect(result.errors.some((e) => e.includes("visibility"))).toBe(true);
    });
  });

  describe("publishPost", () => {
    it("publishes text with NONE category and returns X-RestLi-Id", async () => {
      fetchMock.mockResolvedValueOnce({
        ok: true,
        status: 201,
        headers: {
          get: (name: string) =>
            name.toLowerCase() === "x-restli-id" ? "urn:li:share:12345" : null
        },
        text: async () => ""
      });

      const result = await adapter.publishPost(
        {
          platforms: ["linkedin_personal"],
          text: "Publish me!"
        },
        "mock_token",
        "member_sub_1"
      );

      expect(result.ok).toBe(true);
      expect(result.platformPostId).toBe("urn:li:share:12345");
      expect(fetchMock).toHaveBeenCalledTimes(1);

      const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
      expect(url).toBe("https://api.linkedin.com/v2/ugcPosts");
      expect((init.headers as Record<string, string>)["X-Restli-Protocol-Version"]).toBe("2.0.0");
      expect((init.headers as Record<string, string>).Authorization).toBe("Bearer mock_token");

      const body = JSON.parse(init.body as string);
      expect(body.author).toBe("urn:li:person:member_sub_1");
      expect(body.visibility["com.linkedin.ugc.MemberNetworkVisibility"]).toBe("PUBLIC");
      expect(body.specificContent["com.linkedin.ugc.ShareContent"].shareMediaCategory).toBe("NONE");
      expect(body.specificContent["com.linkedin.ugc.ShareContent"].shareCommentary.text).toBe(
        "Publish me!"
      );
    });

    it("applies CONNECTIONS visibility and article metadata", async () => {
      fetchMock.mockResolvedValueOnce({
        ok: true,
        status: 201,
        headers: {
          get: (name: string) =>
            name.toLowerCase() === "x-restli-id" ? "urn:li:share:article2" : null
        },
        text: async () => ""
      });

      const result = await adapter.publishPost(
        {
          platforms: ["linkedin_personal"],
          text: "Caption",
          link: "https://example.com/page",
          options: {
            visibility: "CONNECTIONS",
            articleTitle: "Custom Title",
            articleDescription: "Custom Description"
          }
        },
        "mock_token",
        "member_sub_1"
      );

      expect(result.ok).toBe(true);
      const body = JSON.parse((fetchMock.mock.calls[0] as [string, RequestInit])[1].body as string);
      expect(body.visibility["com.linkedin.ugc.MemberNetworkVisibility"]).toBe("CONNECTIONS");
      const share = body.specificContent["com.linkedin.ugc.ShareContent"];
      expect(share.media[0].title.text).toBe("Custom Title");
      expect(share.media[0].description.text).toBe("Custom Description");
    });

    it("publishes link as ARTICLE with originalUrl", async () => {
      fetchMock.mockResolvedValueOnce({
        ok: true,
        status: 201,
        headers: {
          get: (name: string) =>
            name.toLowerCase() === "x-restli-id" ? "urn:li:share:article1" : null
        },
        text: async () => ""
      });

      const result = await adapter.publishPost(
        {
          platforms: ["linkedin_personal"],
          text: "Check this out",
          link: "https://example.com/page"
        },
        "mock_token",
        "member_sub_1"
      );

      expect(result.ok).toBe(true);
      expect(result.platformPostId).toBe("urn:li:share:article1");

      const body = JSON.parse((fetchMock.mock.calls[0] as [string, RequestInit])[1].body as string);
      const share = body.specificContent["com.linkedin.ugc.ShareContent"];
      expect(share.shareMediaCategory).toBe("ARTICLE");
      expect(share.media[0].originalUrl).toBe("https://example.com/page");
      expect(share.media[0].title.text).toBe("Check this out");
    });

    it("publishes image via registerUpload + PUT + ugcPosts", async () => {
      const imageBytes = new Uint8Array([1, 2, 3]).buffer;

      fetchMock
        .mockResolvedValueOnce({
          ok: true,
          headers: { get: () => "image/jpeg" },
          arrayBuffer: async () => imageBytes
        })
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({
            value: {
              asset: "urn:li:digitalmediaAsset:IMG1",
              uploadMechanism: {
                "com.linkedin.digitalmedia.uploading.MediaUploadHttpRequest": {
                  uploadUrl: "https://api.linkedin.com/mediaUpload/img1"
                }
              }
            }
          })
        })
        .mockResolvedValueOnce({ ok: true, status: 201, text: async () => "" })
        .mockResolvedValueOnce({
          ok: true,
          status: 201,
          headers: {
            get: (name: string) =>
              name.toLowerCase() === "x-restli-id" ? "urn:li:share:img_post" : null
          },
          text: async () => ""
        });

      const result = await adapter.publishPost(
        {
          platforms: ["linkedin_personal"],
          text: "Image caption",
          options: { mediaUrls: ["https://cdn.example.com/photo.jpg"] }
        },
        "mock_token",
        "member_sub_1"
      );

      expect(result.ok).toBe(true);
      expect(result.platformPostId).toBe("urn:li:share:img_post");
      expect(fetchMock).toHaveBeenCalledTimes(4);

      const registerBody = JSON.parse(
        (fetchMock.mock.calls[1] as [string, RequestInit])[1].body as string
      );
      expect(registerBody.registerUploadRequest.recipes[0]).toContain("feedshare-image");

      const putInit = (fetchMock.mock.calls[2] as [string, RequestInit])[1];
      expect(putInit.method).toBe("PUT");

      const ugcBody = JSON.parse(
        (fetchMock.mock.calls[3] as [string, RequestInit])[1].body as string
      );
      const share = ugcBody.specificContent["com.linkedin.ugc.ShareContent"];
      expect(share.shareMediaCategory).toBe("IMAGE");
      expect(share.shareCommentary.text).toBe("Image caption");
      expect(share.media[0].media).toBe("urn:li:digitalmediaAsset:IMG1");
    });

    it("publishes video with feedshare-video recipe", async () => {
      const videoBytes = new Uint8Array([9, 9, 9]).buffer;

      fetchMock
        .mockResolvedValueOnce({
          ok: true,
          headers: { get: () => "video/mp4" },
          arrayBuffer: async () => videoBytes
        })
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({
            value: {
              asset: "urn:li:digitalmediaAsset:VID1",
              uploadMechanism: {
                "com.linkedin.digitalmedia.uploading.MediaUploadHttpRequest": {
                  uploadUrl: "https://api.linkedin.com/mediaUpload/vid1"
                }
              }
            }
          })
        })
        .mockResolvedValueOnce({ ok: true, status: 201, text: async () => "" })
        .mockResolvedValueOnce({
          ok: true,
          status: 201,
          headers: {
            get: (name: string) =>
              name.toLowerCase() === "x-restli-id" ? "urn:li:share:vid_post" : null
          },
          text: async () => ""
        });

      const result = await adapter.publishPost(
        {
          platforms: ["linkedin_personal"],
          text: "Video caption",
          options: { mediaUrls: ["https://cdn.example.com/clip.mp4"] }
        },
        "mock_token",
        "member_sub_1"
      );

      expect(result.ok).toBe(true);
      expect(result.platformPostId).toBe("urn:li:share:vid_post");

      const registerBody = JSON.parse(
        (fetchMock.mock.calls[1] as [string, RequestInit])[1].body as string
      );
      expect(registerBody.registerUploadRequest.recipes[0]).toContain("feedshare-video");

      const ugcBody = JSON.parse(
        (fetchMock.mock.calls[3] as [string, RequestInit])[1].body as string
      );
      expect(ugcBody.specificContent["com.linkedin.ugc.ShareContent"].shareMediaCategory).toBe(
        "VIDEO"
      );
    });

    it("maps 401 to AUTH_ERROR", async () => {
      fetchMock.mockResolvedValueOnce({
        ok: false,
        status: 401,
        text: async () => "unauthorized"
      });

      const result = await adapter.publishPost(
        { platforms: ["linkedin_personal"], text: "Nope" },
        "bad_token",
        "member_sub_1"
      );

      expect(result.ok).toBe(false);
      expect(result.errorCode).toBe("AUTH_ERROR");
    });

    it("maps 429 to RATE_LIMITED", async () => {
      fetchMock.mockResolvedValueOnce({
        ok: false,
        status: 429,
        text: async () => "rate limit"
      });

      const result = await adapter.publishPost(
        { platforms: ["linkedin_personal"], text: "Slow down" },
        "mock_token",
        "member_sub_1"
      );

      expect(result.ok).toBe(false);
      expect(result.errorCode).toBe("RATE_LIMITED");
    });

    it("returns VALIDATION_FAILED without calling fetch", async () => {
      const result = await adapter.publishPost(
        { platforms: ["linkedin_personal"] },
        "mock_token",
        "member_sub_1"
      );

      expect(result.ok).toBe(false);
      expect(result.errorCode).toBe("VALIDATION_FAILED");
      expect(fetchMock).not.toHaveBeenCalled();
    });
  });

  describe("engage", () => {
    it("commentOnShare posts to socialActions comments", async () => {
      fetchMock.mockResolvedValueOnce({
        ok: true,
        status: 201,
        headers: {
          get: (name: string) =>
            name.toLowerCase() === "x-restli-id" ? "urn:li:comment:(ugc,1)" : null
        },
        text: async () => ""
      });

      const result = await adapter.commentOnShare("mock_token", {
        shareUrn: "share123",
        text: "Nice post",
        actorPersonUrn: "member_1"
      });

      expect(result.ok).toBe(true);
      const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
      expect(url).toContain("/socialActions/");
      expect(url).toContain("/comments");
      expect(url).toContain(encodeURIComponent("urn:li:ugcPost:share123"));
      const body = JSON.parse(init.body as string);
      expect(body.actor).toBe("urn:li:person:member_1");
      expect(body.message.text).toBe("Nice post");
    });

    it("likeShare posts to socialActions likes", async () => {
      fetchMock.mockResolvedValueOnce({
        ok: true,
        status: 201,
        headers: { get: () => null },
        text: async () => ""
      });

      const result = await adapter.likeShare("mock_token", {
        shareUrn: "urn:li:share:999",
        actorPersonUrn: "urn:li:person:member_1"
      });

      expect(result.ok).toBe(true);
      const [url] = fetchMock.mock.calls[0] as [string, RequestInit];
      expect(url).toContain("/likes");
      expect(url).toContain(encodeURIComponent("urn:li:share:999"));
    });

    it("maps 403 social action failure to LINKEDIN_PRODUCT_RESTRICTED", async () => {
      fetchMock.mockResolvedValueOnce({
        ok: false,
        status: 403,
        text: async () => "Not enough permissions to access this product"
      });

      const result = await adapter.commentOnShare("mock_token", {
        shareUrn: "urn:li:share:1",
        text: "Hi",
        actorPersonUrn: "member_1"
      });

      expect(result.ok).toBe(false);
      expect(result.errorCode).toBe("LINKEDIN_PRODUCT_RESTRICTED");
    });
  });

  describe("getCapabilities", () => {
    it("reports available media and engage capabilities", () => {
      const caps = adapter.getCapabilities();
      expect(caps.platform).toBe("linkedin_personal");
      expect(caps.status).toBe("available");
      expect(caps.supportsText).toBe(true);
      expect(caps.supportsLinks).toBe(true);
      expect(caps.supportsImages).toBe(true);
      expect(caps.supportsShortVideo).toBe(true);
      expect(caps.supportsComments).toBe(true);
      expect(caps.supportsReplies).toBe(true);
      expect(caps.requiresPublicMediaUrl).toBe(true);
      expect(caps.maxMediaItems).toBe(1);
      expect(caps.maxTextLength).toBe(LINKEDIN_MAX_TEXT_LENGTH);
    });
  });
});
