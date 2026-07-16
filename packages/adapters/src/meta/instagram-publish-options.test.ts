import { describe, expect, it } from "vitest";
import {
  resolveInstagramMediaType,
  resolveInstagramProduct,
  validateInstagramHttpsUrls,
  INSTAGRAM_MAX_CAROUSEL_ITEMS
} from "./instagram-publish-options.js";

describe("instagram-publish-options", () => {
  it("resolves media type from options and contentType", () => {
    expect(resolveInstagramMediaType({ options: { mediaType: "VIDEO" } })).toBe("VIDEO");
    expect(resolveInstagramMediaType({ contentType: "short_video" })).toBe("REELS");
    expect(resolveInstagramMediaType({ contentType: "long_video" })).toBe("VIDEO");
    expect(resolveInstagramMediaType({ mediaUrl: "https://cdn.example/x.mp4" })).toBe("REELS");
    expect(resolveInstagramMediaType({ mediaUrl: "https://cdn.example/x.jpg" })).toBe("IMAGE");
  });

  it("resolves product FEED vs STORIES", () => {
    expect(resolveInstagramProduct({})).toBe("FEED");
    expect(resolveInstagramProduct({ instagramProduct: "STORIES" })).toBe("STORIES");
  });

  it("validates HTTPS media URLs", () => {
    expect(validateInstagramHttpsUrls(["https://a.com/x.jpg"])).toEqual([]);
    expect(validateInstagramHttpsUrls(["http://a.com/x.jpg"])[0]).toMatch(/HTTPS/);
  });

  it("exports carousel max of 10", () => {
    expect(INSTAGRAM_MAX_CAROUSEL_ITEMS).toBe(10);
  });
});
