import { describe, expect, it } from "vitest";
import {
  getAdapter,
  getPublishablePlatforms,
  isPublishablePlatform,
  listUnavailablePlatforms
} from "./registry.js";

describe("adapter registry", () => {
  it("marks threads, linkedin_personal, and instagram as publishable", () => {
    expect(isPublishablePlatform("threads")).toBe(true);
    expect(isPublishablePlatform("linkedin_personal")).toBe(true);
    expect(isPublishablePlatform("instagram")).toBe(true);
    expect(getPublishablePlatforms()).toEqual(
      expect.arrayContaining(["threads", "linkedin_personal", "instagram"])
    );
  });

  it("marks other planned platforms as unavailable", () => {
    expect(isPublishablePlatform("tiktok")).toBe(false);
    expect(listUnavailablePlatforms(["threads", "tiktok"])).toEqual(["tiktok"]);
  });

  it("returns adapters for implemented platforms", () => {
    expect(getAdapter("threads")?.platform).toBe("threads");
    expect(getAdapter("linkedin_personal")?.platform).toBe("linkedin_personal");
    expect(getAdapter("instagram")?.platform).toBe("instagram");
  });
});
