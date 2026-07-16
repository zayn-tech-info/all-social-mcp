import { describe, expect, it } from "vitest";
import {
  appendThreadsPublishExtras,
  parseThreadsPublishExtras,
  validateThreadsPublishExtras
} from "./threads-publish-options.js";

describe("threads-publish-options", () => {
  it("parses supplemental text and publish extras", () => {
    const extras = parseThreadsPublishExtras({
      topicTag: "ai",
      replyControl: "everyone",
      enableReplyApprovals: true,
      supplementalText: "Long form"
    });

    expect(extras.topicTag).toBe("ai");
    expect(extras.replyControl).toBe("everyone");
    expect(extras.enableReplyApprovals).toBe(true);
    expect(extras.textAttachment?.plaintext).toBe("Long form");
  });

  it("appends mapped container params", () => {
    const params: Record<string, unknown> = { media_type: "TEXT" };
    appendThreadsPublishExtras(params, {
      topicTag: "news",
      replyControl: "mentioned_only",
      enableReplyApprovals: true,
      textAttachment: { plaintext: "Details" }
    });

    expect(params.topic_tag).toBe("news");
    expect(params.reply_control).toBe("mentioned_only");
    expect(params.enable_reply_approvals).toBe("true");
    expect(String(params.text_attachment)).toContain("Details");
  });

  it("validates supplemental length", () => {
    const errors = validateThreadsPublishExtras({
      textAttachment: { plaintext: "a".repeat(10_001) }
    });
    expect(errors.length).toBeGreaterThan(0);
  });
});
