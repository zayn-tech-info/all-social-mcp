import { describe, expect, it } from "vitest";
import {
  normalizeLinkedInShareUrn,
  parseLinkedInPublishExtras,
  validateLinkedInPublishExtras
} from "./linkedin-publish-options.js";

describe("linkedin-publish-options", () => {
  it("defaults visibility to PUBLIC", () => {
    expect(parseLinkedInPublishExtras().visibility).toBe("PUBLIC");
  });

  it("parses visibility and metadata", () => {
    const extras = parseLinkedInPublishExtras({
      visibility: "connections",
      articleTitle: "Title",
      articleDescription: "Desc",
      mediaTitle: "Media",
      mediaDescription: "Media desc"
    });
    expect(extras.visibility).toBe("CONNECTIONS");
    expect(extras.articleTitle).toBe("Title");
    expect(extras.mediaTitle).toBe("Media");
  });

  it("validates visibility", () => {
    expect(validateLinkedInPublishExtras({ visibility: "NOPE" }).length).toBeGreaterThan(0);
  });

  it("normalizes share urns", () => {
    expect(normalizeLinkedInShareUrn("abc")).toBe("urn:li:ugcPost:abc");
    expect(normalizeLinkedInShareUrn("urn:li:share:1")).toBe("urn:li:share:1");
  });
});
