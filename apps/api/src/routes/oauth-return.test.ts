import { afterEach, describe, expect, it, vi } from "vitest";
import { productOAuthReturnUrl } from "./oauth.js";

const originalReturnUrl = process.env.PRODUCT_OAUTH_RETURN_URL;

afterEach(() => {
  if (originalReturnUrl === undefined) {
    delete process.env.PRODUCT_OAUTH_RETURN_URL;
  } else {
    process.env.PRODUCT_OAUTH_RETURN_URL = originalReturnUrl;
  }
  vi.restoreAllMocks();
});

describe("product OAuth return URL", () => {
  it("adds only safe product result fields", () => {
    process.env.PRODUCT_OAUTH_RETURN_URL =
      "https://app.sochestral.example/app/settings/connectors";

    const result = productOAuthReturnUrl({
      platform: "instagram",
      result: "error",
      code: "OAUTH_PROVIDER_ERROR",
    });

    expect(result).toBe(
      "https://app.sochestral.example/app/settings/connectors?platform=instagram&result=error&code=OAUTH_PROVIDER_ERROR",
    );
    expect(result).not.toMatch(/message|token|description|state/);
  });

  it("keeps the existing JSON callback when no return is configured", () => {
    delete process.env.PRODUCT_OAUTH_RETURN_URL;

    expect(
      productOAuthReturnUrl({
        platform: "threads",
        result: "connected",
      }),
    ).toBeNull();
  });

  it("falls back to JSON when the configured return URL is invalid", () => {
    process.env.PRODUCT_OAUTH_RETURN_URL = "not a URL";
    vi.spyOn(console, "error").mockImplementation(() => undefined);

    expect(
      productOAuthReturnUrl({
        platform: "linkedin_personal",
        result: "connected",
      }),
    ).toBeNull();
  });

  it("allows local HTTP but rejects a non local HTTP return", () => {
    process.env.PRODUCT_OAUTH_RETURN_URL =
      "http://localhost:3000/app/settings/connectors";
    expect(
      productOAuthReturnUrl({
        platform: "threads",
        result: "connected",
      }),
    ).toBe(
      "http://localhost:3000/app/settings/connectors?platform=threads&result=connected",
    );

    process.env.PRODUCT_OAUTH_RETURN_URL =
      "http://public.example/app/settings/connectors";
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    expect(
      productOAuthReturnUrl({
        platform: "threads",
        result: "connected",
      }),
    ).toBeNull();
  });
});
