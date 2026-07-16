import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { ThreadsAdapter } from "./threads.adapter.js";

describe("ThreadsAdapter", () => {
  let adapter: ThreadsAdapter;
  let fetchMock: any;

  beforeEach(() => {
    adapter = new ThreadsAdapter({ pollingIntervalMs: 1, pollingMaxRetries: 3 });
    fetchMock = vi.spyOn(globalThis, "fetch");
  });

  afterEach(() => {
    fetchMock.mockRestore();
  });

  describe("validatePost", () => {
    it("should accept valid text post within limits", async () => {
      const result = await adapter.validatePost({
        platforms: ["threads"],
        text: "Hello, Threads!"
      });
      expect(result.valid).toBe(true);
      expect(result.errors).toHaveLength(0);
    });

    it("should reject text exceeding 500 characters", async () => {
      const longText = "a".repeat(501);
      const result = await adapter.validatePost({
        platforms: ["threads"],
        text: longText
      });
      expect(result.valid).toBe(false);
      expect(result.errors[0]).toContain("Text exceeds Threads limit of 500 characters");
    });

    it("should reject posts with no content at all", async () => {
      const result = await adapter.validatePost({
        platforms: ["threads"]
      });
      expect(result.valid).toBe(false);
      expect(result.errors[0]).toContain("Threads posts require at least text");
    });

    it("should accept post with valid media HTTPS URLs", async () => {
      const result = await adapter.validatePost({
        platforms: ["threads"],
        text: "Image post",
        mediaAssetIds: ["asset1"],
        options: {
          mediaUrls: ["https://example.com/image.jpg"]
        }
      });
      expect(result.valid).toBe(true);
    });

    it("should reject post with non-HTTPS media URLs", async () => {
      const result = await adapter.validatePost({
        platforms: ["threads"],
        text: "Insecure image",
        mediaAssetIds: ["asset1"],
        options: {
          mediaUrls: ["http://example.com/image.jpg"]
        }
      });
      expect(result.valid).toBe(false);
      expect(result.errors[0]).toContain("secure HTTPS");
    });

    it("should reject carousel with more than 20 items", async () => {
      const result = await adapter.validatePost({
        platforms: ["threads"],
        text: "Too many images",
        options: {
          mediaUrls: Array(21).fill("https://example.com/img.jpg")
        }
      });
      expect(result.valid).toBe(false);
      expect(result.errors[0]).toContain("cannot exceed 20 media items");
    });

    it("should reject invalid replyControl and oversized supplemental text", async () => {
      const result = await adapter.validatePost({
        platforms: ["threads"],
        text: "Hello",
        options: {
          replyControl: "invalid_value",
          supplementalText: "a".repeat(10_001)
        }
      });
      expect(result.valid).toBe(false);
      expect(result.errors.some((e) => e.includes("replyControl"))).toBe(true);
      expect(result.errors.some((e) => e.includes("10000"))).toBe(true);
    });
  });

  describe("publishPost", () => {
    it("should execute full container flow for text post", async () => {
      fetchMock
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({ id: "threads_user_1" })
        })
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({ id: "container_text_123" })
        })
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({ status: "FINISHED" })
        })
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({ id: "post_text_999" })
        });

      const result = await adapter.publishPost(
        {
          platforms: ["threads"],
          text: "Publish me!"
        },
        "mock_token",
        "mock_user_id"
      );

      expect(result.ok).toBe(true);
      expect(result.platformPostId).toBe("post_text_999");
      expect(fetchMock).toHaveBeenCalledTimes(4);
    });

    it("appends link into text container payload", async () => {
      fetchMock
        .mockResolvedValueOnce({ ok: true, json: async () => ({ id: "threads_user_1" }) })
        .mockResolvedValueOnce({ ok: true, json: async () => ({ id: "container_link" }) })
        .mockResolvedValueOnce({ ok: true, json: async () => ({ status: "FINISHED" }) })
        .mockResolvedValueOnce({ ok: true, json: async () => ({ id: "post_link" }) });

      const result = await adapter.publishPost(
        {
          platforms: ["threads"],
          text: "Check this",
          link: "https://example.com/page"
        },
        "mock_token",
        "mock_user_id"
      );

      expect(result.ok).toBe(true);
      const createCall = fetchMock.mock.calls[1]?.[0] as string;
      expect(createCall).toContain("text=Check+this");
      expect(createCall).toContain(encodeURIComponent("https://example.com/page"));
    });

    it("passes topic_tag, reply_control, and text_attachment on publish", async () => {
      fetchMock
        .mockResolvedValueOnce({ ok: true, json: async () => ({ id: "threads_user_1" }) })
        .mockResolvedValueOnce({ ok: true, json: async () => ({ id: "container_text_123" }) })
        .mockResolvedValueOnce({ ok: true, json: async () => ({ status: "FINISHED" }) })
        .mockResolvedValueOnce({ ok: true, json: async () => ({ id: "post_text_999" }) });

      const result = await adapter.publishPost(
        {
          platforms: ["threads"],
          text: "Tagged post",
          options: {
            topicTag: "ai",
            replyControl: "followers_only",
            enableReplyApprovals: true,
            supplementalText: "Long form body"
          }
        },
        "mock_token",
        "user_1"
      );

      expect(result.ok).toBe(true);
      const createCall = String(fetchMock.mock.calls[1]?.[0]);
      expect(createCall).toContain("topic_tag=ai");
      expect(createCall).toContain("reply_control=followers_only");
      expect(createCall).toContain("enable_reply_approvals=true");
      expect(createCall).toContain("text_attachment=");
    });

    it("maps 429 on container creation to RATE_LIMITED", async () => {
      fetchMock
        .mockResolvedValueOnce({ ok: true, json: async () => ({ id: "threads_user_1" }) })
        .mockResolvedValueOnce({
          ok: false,
          status: 429,
          text: async () => "rate limit"
        });

      const result = await adapter.publishPost(
        { platforms: ["threads"], text: "Slow down" },
        "mock_token",
        "mock_user_id"
      );

      expect(result.ok).toBe(false);
      expect(result.errorCode).toBe("RATE_LIMITED");
    });

    it("maps 401 on container creation to AUTH_ERROR", async () => {
      fetchMock
        .mockResolvedValueOnce({ ok: true, json: async () => ({ id: "threads_user_1" }) })
        .mockResolvedValueOnce({
          ok: false,
          status: 401,
          text: async () => "unauthorized"
        });

      const result = await adapter.publishPost(
        { platforms: ["threads"], text: "Auth fail" },
        "mock_token",
        "mock_user_id"
      );

      expect(result.ok).toBe(false);
      expect(result.errorCode).toBe("AUTH_ERROR");
    });

    it("publishes carousel children then parent", async () => {
      fetchMock
        .mockResolvedValueOnce({ ok: true, json: async () => ({ id: "threads_user_1" }) })
        .mockResolvedValueOnce({ ok: true, json: async () => ({ id: "child_1" }) })
        .mockResolvedValueOnce({ ok: true, json: async () => ({ id: "child_2" }) })
        .mockResolvedValueOnce({ ok: true, json: async () => ({ id: "carousel_parent" }) })
        .mockResolvedValueOnce({ ok: true, json: async () => ({ status: "FINISHED" }) })
        .mockResolvedValueOnce({ ok: true, json: async () => ({ id: "post_carousel" }) });

      const result = await adapter.publishPost(
        {
          platforms: ["threads"],
          text: "Carousel",
          options: {
            mediaUrls: ["https://example.com/a.jpg", "https://example.com/b.jpg"]
          }
        },
        "mock_token",
        "mock_user_id"
      );

      expect(result.ok).toBe(true);
      expect(result.platformPostId).toBe("post_carousel");
      expect(fetchMock).toHaveBeenCalledTimes(6);
    });

    it("should handle polling and resolve on IN_PROGRESS before FINISHED", async () => {
      fetchMock
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({ id: "threads_user_1" })
        })
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({ id: "container_media_123" })
        })
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({ status: "IN_PROGRESS" })
        })
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({ status: "FINISHED" })
        })
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({ id: "post_media_999" })
        });

      const result = await adapter.publishPost(
        {
          platforms: ["threads"],
          text: "Publish image!",
          options: {
            mediaUrls: ["https://example.com/image.jpg"]
          }
        },
        "mock_token",
        "mock_user_id"
      );

      expect(result.ok).toBe(true);
      expect(result.platformPostId).toBe("post_media_999");
      expect(fetchMock).toHaveBeenCalledTimes(5);
    });

    it("fails on EXPIRED container status", async () => {
      fetchMock
        .mockResolvedValueOnce({ ok: true, json: async () => ({ id: "threads_user_1" }) })
        .mockResolvedValueOnce({ ok: true, json: async () => ({ id: "container_expired" }) })
        .mockResolvedValueOnce({ ok: true, json: async () => ({ status: "EXPIRED" }) });

      const result = await adapter.publishPost(
        { platforms: ["threads"], text: "Expired" },
        "mock_token",
        "mock_user_id"
      );

      expect(result.ok).toBe(false);
      expect(result.errorCode).toBe("CONTAINER_EXPIRED");
    });

    it("should fail if container status returns ERROR", async () => {
      fetchMock
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({ id: "threads_user_1" })
        })
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({ id: "container_failed" })
        })
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({ status: "ERROR", error_message: "Format not supported" })
        });

      const result = await adapter.publishPost(
        {
          platforms: ["threads"],
          text: "Failed post"
        },
        "mock_token",
        "mock_user_id"
      );

      expect(result.ok).toBe(false);
      expect(result.errorCode).toBe("MEDIA_PROCESSING_FAILED");
      expect(result.errorMessage).toContain("Format not supported");
    });
  });

  describe("getPostStatus", () => {
    it("should map 200 to published", async () => {
      fetchMock.mockResolvedValueOnce({
        ok: true,
        json: async () => ({ id: "post_123" })
      });

      const result = await adapter.getPostStatus("post_123", "mock_token");
      expect(result.status).toBe("published");
      expect(result.platformPostId).toBe("post_123");
    });

    it("should map 401 to reconnect_required", async () => {
      fetchMock.mockResolvedValueOnce({
        ok: false,
        status: 401,
        statusText: "Unauthorized"
      });

      const result = await adapter.getPostStatus("post_123", "mock_token");
      expect(result.status).toBe("reconnect_required");
    });
  });

  describe("getCapabilities", () => {
    it("enables management capability flags", () => {
      const caps = adapter.getCapabilities();
      expect(caps.supportsComments).toBe(true);
      expect(caps.supportsReplies).toBe(true);
      expect(caps.supportsDelete).toBe(true);
      expect(caps.supportsAnalytics).toBe(true);
    });
  });

  describe("management", () => {
    it("listPosts returns data on success", async () => {
      fetchMock.mockResolvedValueOnce({
        ok: true,
        json: async () => ({ data: [{ id: "p1", text: "hi" }] })
      });

      const result = await adapter.listPosts("mock_token", { limit: 5 });
      expect(result.ok).toBe(true);
      expect(result.data?.data).toHaveLength(1);
      expect(String(fetchMock.mock.calls[0]?.[0])).toContain("/me/threads");
    });

    it("listPosts maps 401 to AUTH_ERROR", async () => {
      fetchMock.mockResolvedValueOnce({
        ok: false,
        status: 401,
        text: async () => "unauthorized"
      });

      const result = await adapter.listPosts("mock_token");
      expect(result.ok).toBe(false);
      expect(result.errorCode).toBe("AUTH_ERROR");
    });

    it("getPost returns media fields", async () => {
      fetchMock.mockResolvedValueOnce({
        ok: true,
        json: async () => ({ id: "media_1", text: "hello" })
      });

      const result = await adapter.getPost("media_1", "mock_token");
      expect(result.ok).toBe(true);
      expect(result.data?.id).toBe("media_1");
    });

    it("listReplies returns reply rows", async () => {
      fetchMock.mockResolvedValueOnce({
        ok: true,
        json: async () => ({ data: [{ id: "r1" }] })
      });

      const result = await adapter.listReplies("media_1", "mock_token");
      expect(result.ok).toBe(true);
      expect(result.data?.data).toHaveLength(1);
      expect(String(fetchMock.mock.calls[0]?.[0])).toContain("/replies");
    });

    it("replyToPost creates container with reply_to_id and publishes", async () => {
      fetchMock
        .mockResolvedValueOnce({ ok: true, json: async () => ({ id: "threads_user_1" }) })
        .mockResolvedValueOnce({ ok: true, json: async () => ({ id: "container_reply" }) })
        .mockResolvedValueOnce({ ok: true, json: async () => ({ status: "FINISHED" }) })
        .mockResolvedValueOnce({ ok: true, json: async () => ({ id: "reply_post_1" }) });

      const result = await adapter.replyToPost(
        { replyToId: "parent_1", text: "Nice post" },
        "mock_token",
        "user_1"
      );

      expect(result.ok).toBe(true);
      expect(result.platformPostId).toBe("reply_post_1");
      const createCall = String(fetchMock.mock.calls[1]?.[0]);
      expect(createCall).toContain("reply_to_id=parent_1");
    });

    it("replyToPost maps 429 to RATE_LIMITED", async () => {
      fetchMock
        .mockResolvedValueOnce({ ok: true, json: async () => ({ id: "threads_user_1" }) })
        .mockResolvedValueOnce({
          ok: false,
          status: 429,
          text: async () => "rate limit"
        });

      const result = await adapter.replyToPost(
        { replyToId: "parent_1", text: "Slow" },
        "mock_token",
        "user_1"
      );

      expect(result.ok).toBe(false);
      expect(result.errorCode).toBe("RATE_LIMITED");
    });

    it("hideReply posts manage_reply", async () => {
      fetchMock.mockResolvedValueOnce({
        ok: true,
        json: async () => ({ success: true })
      });

      const result = await adapter.hideReply("reply_1", true, "mock_token");
      expect(result.ok).toBe(true);
      expect(String(fetchMock.mock.calls[0]?.[0])).toContain("/manage_reply");
      expect(String(fetchMock.mock.calls[0]?.[0])).toContain("hide=true");
    });

    it("deletePost sends DELETE", async () => {
      fetchMock.mockResolvedValueOnce({
        ok: true,
        json: async () => ({ success: true, deleted_id: "media_1" })
      });

      const result = await adapter.deletePost("media_1", "mock_token");
      expect(result.ok).toBe(true);
      expect(fetchMock.mock.calls[0]?.[1]).toMatchObject({ method: "DELETE" });
    });

    it("getMediaInsights and getUserInsights return metric data", async () => {
      fetchMock
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({ data: [{ name: "likes", values: [{ value: 3 }] }] })
        })
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({ data: [{ name: "views", values: [{ value: 10 }] }] })
        });

      const media = await adapter.getMediaInsights("media_1", "mock_token");
      const user = await adapter.getUserInsights("mock_token");

      expect(media.ok).toBe(true);
      expect(user.ok).toBe(true);
      expect(String(fetchMock.mock.calls[0]?.[0])).toContain("/insights");
      expect(String(fetchMock.mock.calls[1]?.[0])).toContain("threads_insights");
    });

    it("getPublishingLimit returns quota rows", async () => {
      fetchMock.mockResolvedValueOnce({
        ok: true,
        json: async () => ({ data: [{ quota_usage: 1 }] })
      });

      const result = await adapter.getPublishingLimit("mock_token");
      expect(result.ok).toBe(true);
      expect(String(fetchMock.mock.calls[0]?.[0])).toContain("threads_publishing_limit");
    });

    it("listMentions calls /me/mentions", async () => {
      fetchMock.mockResolvedValueOnce({
        ok: true,
        json: async () => ({ data: [{ id: "m1" }] })
      });

      const result = await adapter.listMentions("mock_token", { limit: 5 });
      expect(result.ok).toBe(true);
      expect(String(fetchMock.mock.calls[0]?.[0])).toContain("/me/mentions");
    });

    it("listPendingReplies and managePendingReply hit moderation endpoints", async () => {
      fetchMock
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({ data: [{ id: "pending_1", reply_approval_status: "pending" }] })
        })
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({ success: true })
        });

      const pending = await adapter.listPendingReplies("media_1", "mock_token", {
        approvalStatus: "pending"
      });
      const moderated = await adapter.managePendingReply("pending_1", true, "mock_token");

      expect(pending.ok).toBe(true);
      expect(moderated.ok).toBe(true);
      expect(String(fetchMock.mock.calls[0]?.[0])).toContain("/pending_replies");
      expect(String(fetchMock.mock.calls[1]?.[0])).toContain("/manage_pending_reply");
    });

    it("lookupProfile and listProfilePosts call discovery endpoints", async () => {
      fetchMock
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({ username: "threads", follower_count: 1000 })
        })
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({ data: [{ id: "p1" }] })
        });

      const profile = await adapter.lookupProfile("threads", "mock_token");
      const posts = await adapter.listProfilePosts("threads", "mock_token", { limit: 3 });

      expect(profile.ok).toBe(true);
      expect(posts.ok).toBe(true);
      expect(String(fetchMock.mock.calls[0]?.[0])).toContain("/profile_lookup");
      expect(String(fetchMock.mock.calls[1]?.[0])).toContain("/profile_posts");
    });

    it("searchThreads calls keyword_search", async () => {
      fetchMock.mockResolvedValueOnce({
        ok: true,
        json: async () => ({ data: [{ id: "s1" }] })
      });

      const result = await adapter.searchThreads("mock_token", {
        q: "meta",
        searchMode: "TAG"
      });
      expect(result.ok).toBe(true);
      expect(String(fetchMock.mock.calls[0]?.[0])).toContain("/keyword_search");
      expect(String(fetchMock.mock.calls[0]?.[0])).toContain("search_mode=TAG");
    });

    it("getOEmbed and buildComposeIntentUrl work without token", async () => {
      fetchMock.mockResolvedValueOnce({
        ok: true,
        json: async () => ({ html: "<blockquote>embed</blockquote>" })
      });

      const embed = await adapter.getOEmbed("https://www.threads.net/@meta/post/abc");
      const intent = adapter.buildComposeIntentUrl({
        text: "Hello",
        topicTag: "ai",
        replyControl: "everyone"
      });

      expect(embed.ok).toBe(true);
      expect(String(fetchMock.mock.calls[0]?.[0])).toContain("/oembed");
      expect(intent.url).toContain("threads.net/intent/post");
      expect(intent.url).toContain("topic_tag=ai");
    });
  });
});
