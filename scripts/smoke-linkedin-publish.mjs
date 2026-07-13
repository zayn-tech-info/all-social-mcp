import { createToolContext } from "../apps/mcp-server/src/lib/context.ts";
import { publishNowTool } from "../apps/mcp-server/src/tools/service.ts";

const confirm = process.env.SMOKE_CONFIRM === "1";
const text =
  process.env.SMOKE_TEXT?.trim() ||
  `SocialMCP LinkedIn smoke ${new Date().toISOString()}`;
const link = process.env.SMOKE_LINK?.trim();
const mediaUrl = process.env.SMOKE_MEDIA_URL?.trim();

const input = {
  platforms: ["linkedin_personal"],
  text,
  ...(link ? { link } : {}),
  ...(mediaUrl ? { options: { mediaUrls: [mediaUrl] } } : {}),
  dryRun: !confirm,
  confirm
};

const context = createToolContext();
try {
  console.log(JSON.stringify(await publishNowTool(context, input), null, 2));
} finally {
  context.close();
}
