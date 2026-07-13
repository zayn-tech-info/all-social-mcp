/**
 * Instagram Step 1 — Graph API smoke test (plan: instagram_step_1_smoke_test)
 *
 * Part A (manual): generate a User access token in Graph API Explorer with scopes:
 *   instagram_basic, instagram_content_publish, pages_show_list, pages_read_engagement,
 *   business_management
 * Then set INSTAGRAM_SMOKE_TEST_TOKEN in .env or pass --token.
 *
 * You do NOT need Explorer's "Page Token" dropdown (it often fails to stick).
 * This script extracts a Page access token from /me/accounts when available.
 *
 * Parts B–D: automated by this script.
 */

import { writeFileSync } from "node:fs";
import { resolve } from "node:path";

const GRAPH_API_VERSION = process.env.INSTAGRAM_GRAPH_API_VERSION?.trim() || "v21.0";
const GRAPH_HOST = `https://graph.facebook.com/${GRAPH_API_VERSION}`;
// IG requires a fetchable public JPEG (min ~320px wide; no tiny thumbnails).
const SMOKE_IMAGE_CANDIDATES = [
  process.env.INSTAGRAM_SMOKE_IMAGE_URL?.trim(),
  "https://upload.wikimedia.org/wikipedia/commons/9/9a/Gull_portrait_ca_usa.jpg",
  "https://upload.wikimedia.org/wikipedia/commons/3/3f/JPEG_example_flower.jpg"
].filter(Boolean);
const CAPTION = process.env.INSTAGRAM_SMOKE_CAPTION?.trim() || "SocialMCP Step 1 smoke test";
const POLL_INTERVAL_MS = Number.parseInt(process.env.INSTAGRAM_SMOKE_POLL_MS ?? "5000", 10);
const POLL_MAX = Number.parseInt(process.env.INSTAGRAM_SMOKE_POLL_MAX ?? "24", 10);
const SKIP_PUBLISH = process.env.INSTAGRAM_SMOKE_SKIP_PUBLISH === "1";
const PAGE_ID_OVERRIDE = process.env.INSTAGRAM_PAGE_ID?.trim() ?? "";
const PAGE_TOKEN_OVERRIDE = process.env.INSTAGRAM_PAGE_ACCESS_TOKEN?.trim() ?? "";
const RESULTS_PATH = resolve("docs/plans/instagram_step1_results.md");

const ACCOUNT_FIELDS =
  "id,name,access_token,instagram_business_account{id,username,name}";

function parseArgs(argv) {
  let token = process.env.INSTAGRAM_SMOKE_TEST_TOKEN?.trim() ?? "";
  let lookupOnly = false;
  for (let i = 2; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--lookup-only") {
      lookupOnly = true;
    } else if (arg === "--skip-publish") {
      lookupOnly = true;
    } else if (arg === "--token" && argv[i + 1]) {
      token = argv[++i];
    }
  }
  if (SKIP_PUBLISH) {
    lookupOnly = true;
  }
  return { token, lookupOnly };
}

function printPartAInstructions() {
  console.error(`
Instagram Step 1 — Part A (manual, one time per token)

1. Open https://developers.facebook.com/tools/explorer/
2. Meta App: select the same app as META_CLIENT_ID in .env
3. User or Page: User Token
4. Generate Access Token with permissions:
   instagram_basic, instagram_content_publish, pages_show_list, pages_read_engagement,
   business_management
5. Keep "User Token" selected (ignore the broken Page Token dropdown).
6. Copy the token and either:
   - add INSTAGRAM_SMOKE_TEST_TOKEN=<token> to .env
   - or run: pnpm smoke:instagram-step1 --token <token>

Then re-run: pnpm smoke:instagram-step1
`);
}

async function graphRequest(path, { method = "GET", token, searchParams = {} } = {}) {
  const url = new URL(`${GRAPH_HOST}${path.startsWith("/") ? path : `/${path}`}`);
  url.searchParams.set("access_token", token);
  for (const [key, value] of Object.entries(searchParams)) {
    if (value != null && value !== "") {
      url.searchParams.set(key, String(value));
    }
  }

  const response = await fetch(url.toString(), { method });
  const text = await response.text();
  let body;
  try {
    body = text ? JSON.parse(text) : {};
  } catch {
    body = { raw: text };
  }

  if (!response.ok) {
    const message = body?.error?.message ?? text ?? response.statusText;
    const err = new Error(`Graph API ${method} ${path} failed (${response.status}): ${message}`);
    err.status = response.status;
    err.body = body;
    throw err;
  }

  return body;
}

function sleep(ms) {
  return new Promise((resolveSleep) => setTimeout(resolveSleep, ms));
}

function pickInstagramAccount(pagesPayload) {
  const pages = pagesPayload?.data ?? [];
  const withIg = pages.filter((page) => page.instagram_business_account?.id);
  if (withIg.length === 0) {
    return null;
  }
  if (PAGE_ID_OVERRIDE) {
    const match = withIg.find((page) => page.id === PAGE_ID_OVERRIDE);
    if (match) {
      return match;
    }
    console.warn(
      `INSTAGRAM_PAGE_ID=${PAGE_ID_OVERRIDE} not found in lookup results; using first match.`
    );
  }
  return withIg[0];
}

async function resolveInstagramAccount(userToken) {
  const attempts = [];

  console.log("  try GET /me/accounts …");
  try {
    const pagesPayload = await graphRequest("/me/accounts", {
      token: userToken,
      searchParams: { fields: ACCOUNT_FIELDS }
    });
    attempts.push({ endpoint: "/me/accounts", count: pagesPayload?.data?.length ?? 0 });
    const page = pickInstagramAccount(pagesPayload);
    if (page) {
      return { page, lookupMethod: "/me/accounts", attempts };
    }
    console.log(`  /me/accounts returned ${pagesPayload?.data?.length ?? 0} page(s), none with IG.`);
  } catch (error) {
    attempts.push({
      endpoint: "/me/accounts",
      error: error instanceof Error ? error.message : String(error)
    });
    console.warn("  /me/accounts failed:", error instanceof Error ? error.message : error);
  }

  console.log("  try GET /me/assigned_pages …");
  try {
    const assignedPayload = await graphRequest("/me/assigned_pages", {
      token: userToken,
      searchParams: { fields: ACCOUNT_FIELDS }
    });
    attempts.push({
      endpoint: "/me/assigned_pages",
      count: assignedPayload?.data?.length ?? 0
    });
    const page = pickInstagramAccount(assignedPayload);
    if (page) {
      return { page, lookupMethod: "/me/assigned_pages", attempts };
    }
    console.log(
      `  /me/assigned_pages returned ${assignedPayload?.data?.length ?? 0} page(s), none with IG.`
    );
  } catch (error) {
    attempts.push({
      endpoint: "/me/assigned_pages",
      error: error instanceof Error ? error.message : String(error)
    });
    console.warn("  /me/assigned_pages failed:", error instanceof Error ? error.message : error);
  }

  if (PAGE_ID_OVERRIDE) {
    console.log(`  try GET /${PAGE_ID_OVERRIDE} (direct Page lookup) …`);
    try {
      const pagePayload = await graphRequest(`/${PAGE_ID_OVERRIDE}`, {
        token: userToken,
        searchParams: { fields: ACCOUNT_FIELDS }
      });
      attempts.push({ endpoint: `/${PAGE_ID_OVERRIDE}`, found: Boolean(pagePayload?.id) });
      if (pagePayload?.instagram_business_account?.id) {
        return {
          page: pagePayload,
          lookupMethod: `/${PAGE_ID_OVERRIDE}`,
          attempts
        };
      }
      console.log("  Direct Page lookup found Page but no instagram_business_account.");
    } catch (error) {
      attempts.push({
        endpoint: `/${PAGE_ID_OVERRIDE}`,
        error: error instanceof Error ? error.message : String(error)
      });
      console.warn("  Direct Page lookup failed:", error instanceof Error ? error.message : error);
    }
  }

  return { page: null, lookupMethod: null, attempts };
}

function writeResults(markdown) {
  writeFileSync(RESULTS_PATH, markdown, "utf8");
  console.log(`\nWrote results to ${RESULTS_PATH}`);
}

async function main() {
  const { token, lookupOnly } = parseArgs(process.argv);

  if (!token) {
    printPartAInstructions();
    process.exitCode = 1;
    return;
  }

  const report = {
    graphApiVersion: GRAPH_API_VERSION,
    completedAt: new Date().toISOString(),
    lookup: null,
    publish: null,
    publishingLimit: null,
    success: false
  };

  console.log(`Using Graph API ${GRAPH_API_VERSION}`);

  // Part B — resolve IG business account (no Explorer Page Token UI required)
  console.log("\nPart B: resolve Page + instagram_business_account …");
  const { page, lookupMethod, attempts } = await resolveInstagramAccount(token);

  if (!page) {
    console.error("\nLookup attempts:", JSON.stringify(attempts, null, 2));
    throw new Error(
      [
        "No Page with instagram_business_account found.",
        "Fix checklist:",
        "1) Add business_management to your User token and regenerate.",
        "2) Confirm @zayntechinfo is linked to Zayn Tech Page (Facebook Settings → Linked accounts).",
        "3) Find Zayn Tech Page ID (Page → About → Page transparency) and retry with:",
        "   INSTAGRAM_PAGE_ID=<page-id> pnpm smoke:instagram-step1:lookup --token <token>",
        "4) You do NOT need Explorer's Page Token dropdown — keep User Token."
      ].join("\n")
    );
  }

  const ig = page.instagram_business_account;
  const publishToken = PAGE_TOKEN_OVERRIDE || page.access_token || token;
  const tokenSource = PAGE_TOKEN_OVERRIDE
    ? "INSTAGRAM_PAGE_ACCESS_TOKEN"
    : page.access_token
      ? `${lookupMethod} access_token field`
      : "user token (fallback)";

  report.lookup = {
    facebookPageId: page.id,
    facebookPageName: page.name,
    igUserId: ig.id,
    igUsername: ig.username ?? null,
    igDisplayName: ig.name ?? null,
    lookupMethod,
    publishTokenSource: tokenSource,
    hasPageAccessToken: Boolean(page.access_token || PAGE_TOKEN_OVERRIDE)
  };

  console.log("Lookup OK:");
  console.log(JSON.stringify(report.lookup, null, 2));

  if (lookupOnly) {
    report.success = true;
    const md = formatResultsMarkdown(report);
    writeResults(md);
    console.log("\nStep 1 lookup complete (publish skipped).");
    return;
  }

  // Part C — test publish
  console.log("\nPart C1: POST media container …");
  console.log(`Using publish token from: ${tokenSource}`);
  const { container, imageUrl } = await createMediaContainer({
    igUserId: ig.id,
    token: publishToken,
    caption: CAPTION
  });

  const containerId = container.id;
  if (!containerId) {
    throw new Error(`Container creation missing id: ${JSON.stringify(container)}`);
  }
  console.log(`Container id: ${containerId}`);

  console.log("\nPart C2: Poll container status …");
  let statusCode = "IN_PROGRESS";
  for (let attempt = 1; attempt <= POLL_MAX; attempt++) {
    const status = await graphRequest(`/${containerId}`, {
      token: publishToken,
      searchParams: { fields: "status_code,status" }
    });
    statusCode = status.status_code ?? status.status ?? "UNKNOWN";
    console.log(`  poll ${attempt}/${POLL_MAX}: ${statusCode}`);
    if (statusCode === "FINISHED") {
      break;
    }
    if (statusCode === "ERROR" || statusCode === "EXPIRED") {
      throw new Error(`Container failed with status ${statusCode}: ${JSON.stringify(status)}`);
    }
    if (attempt < POLL_MAX) {
      await sleep(POLL_INTERVAL_MS);
    }
  }

  if (statusCode !== "FINISHED") {
    throw new Error(`Container did not reach FINISHED (last: ${statusCode})`);
  }

  console.log("\nPart C3: POST media_publish …");
  const published = await graphRequest(`/${ig.id}/media_publish`, {
    method: "POST",
    token: publishToken,
    searchParams: { creation_id: containerId }
  });

  report.publish = {
    containerId,
    publishedMediaId: published.id ?? null,
    imageUrl,
    caption: CAPTION,
    success: Boolean(published.id)
  };
  console.log("Publish OK:", JSON.stringify(report.publish, null, 2));

  console.log("\nPart C4: GET content_publishing_limit …");
  try {
    report.publishingLimit = await graphRequest(`/${ig.id}/content_publishing_limit`, {
      token: publishToken
    });
    console.log(JSON.stringify(report.publishingLimit, null, 2));
  } catch (error) {
    report.publishingLimit = { error: error instanceof Error ? error.message : String(error) };
    console.warn("Publishing limit check failed (non-fatal):", report.publishingLimit.error);
  }

  report.success = true;
  writeResults(formatResultsMarkdown(report));
  console.log("\nStep 1 smoke test PASSED. Ready for Step 2 (platform setup doc).");
}

function isMediaFetchError(error) {
  const message = error instanceof Error ? error.message : String(error);
  const code = error?.body?.error?.code;
  const subcode = error?.body?.error?.error_subcode;
  return (
    message.includes("media URI") ||
    message.includes("media type") ||
    code === 9004 ||
    subcode === 2207052
  );
}

async function createMediaContainer({ igUserId, token, caption }) {
  let lastError = null;

  for (const imageUrl of SMOKE_IMAGE_CANDIDATES) {
    console.log(`  image_url: ${imageUrl}`);
    try {
      const container = await graphRequest(`/${igUserId}/media`, {
        method: "POST",
        token,
        searchParams: {
          image_url: imageUrl,
          caption
        }
      });
      return { container, imageUrl };
    } catch (error) {
      lastError = error;
      if (!isMediaFetchError(error)) {
        throw error;
      }
      console.warn(
        `  media fetch failed for this URL; trying next candidate …`
      );
    }
  }

  throw lastError ?? new Error("No smoke-test image URLs configured.");
}

function formatResultsMarkdown(report) {
  const lookup = report.lookup ?? {};
  const publish = report.publish ?? {};
  const limit = report.publishingLimit ?? {};

  return `# Instagram Step 1 — Smoke Test Results

**Status:** ${report.success ? "PASSED" : "FAILED"}  
**Completed at:** ${report.completedAt}  
**Graph API version:** ${report.graphApiVersion}

## Part B — Account lookup

| Field | Value |
|-------|-------|
| Facebook Page ID | ${lookup.facebookPageId ?? "—"} |
| Facebook Page name | ${lookup.facebookPageName ?? "—"} |
| IG User ID (\`platformAccountId\`) | ${lookup.igUserId ?? "—"} |
| IG username | @${lookup.igUsername ?? "—"} |
| IG display name | ${lookup.igDisplayName ?? "—"} |
| Lookup method | ${lookup.lookupMethod ?? "—"} |
| Publish token source | ${lookup.publishTokenSource ?? "—"} |
| Page access token available | ${lookup.hasPageAccessToken ? "yes" : "no"} |

## Part C — Test publish

| Field | Value |
|-------|-------|
| Publish attempted | ${publish.success === true ? "yes" : publish.success === false ? "no" : "skipped"} |
| Container ID | ${publish.containerId ?? "—"} |
| Published media ID | ${publish.publishedMediaId ?? "—"} |
| Test image URL | ${publish.imageUrl ?? "—"} |
| Caption | ${publish.caption ?? "—"} |

## Part C4 — Publishing limit (optional)

\`\`\`json
${JSON.stringify(limit, null, 2)}
\`\`\`

## Next steps

- Step 2: create \`docs/platform-setup/instagram.md\`
- Step 3: \`/architect Instagram publish adapter\`
`;
}

main().catch((error) => {
  console.error("\nStep 1 smoke test FAILED:");
  console.error(error instanceof Error ? error.message : error);
  if (error.body) {
    console.error(JSON.stringify(error.body, null, 2));
  }
  process.exitCode = 1;
});
