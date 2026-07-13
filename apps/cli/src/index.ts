#!/usr/bin/env node
import { spawn } from "node:child_process";
import { Command } from "commander";
import { platforms, type Platform } from "@socialmcp/shared";
import { createToolContext } from "@socialmcp/mcp-server/context";
import { connectAccountTool, listConnectedAccountsTool } from "@socialmcp/mcp-server/tools";

const CONNECTABLE_PLATFORMS = new Set<Platform>(["threads", "linkedin_personal", "instagram"]);

const program = new Command();

program
  .name("socialmcp")
  .description("Developer-first BYOA Social MCP CLI")
  .version("0.0.0");

program.command("doctor").description("Check local SocialMCP scaffold readiness").action(() => {
  const requiredEnv = [
    "SOCIALMCP_MODE",
    "SOCIALMCP_BASE_URL",
    "SOCIALMCP_CALLBACK_BASE_URL",
    "DATABASE_URL",
    "TOKEN_ENCRYPTION_KEY",
    "JWT_SECRET"
  ];

  const warnings = requiredEnv.filter((key) => !process.env[key]);

  console.log("SocialMCP doctor");
  console.log(`Node: ${process.version}`);
  console.log(`Mode: ${process.env.SOCIALMCP_MODE ?? "local (default)"}`);
  console.log(`Platforms planned: ${platforms.join(", ")}`);
  console.log(`Scaffold: ok`);

  if (warnings.length > 0) {
    console.log("");
    console.log("Warnings:");
    for (const key of warnings) {
      console.log(`- ${key} is not set`);
    }
  }
});

program
  .command("connect")
  .description("Connect a social platform account via OAuth")
  .argument("<platform>", `Platform to connect (${platforms.join(", ")})`)
  .option("--timeout-ms <ms>", "How long to wait for the OAuth callback", "180000")
  .action(async (platformArg: string, options: { timeoutMs: string }) => {
    const platform = platformArg as Platform;
    if (!platforms.includes(platform)) {
      console.error(`Unknown platform: ${platformArg}`);
      process.exitCode = 1;
      return;
    }

    if (!CONNECTABLE_PLATFORMS.has(platform)) {
      console.error(
        `CLI connect is only implemented for threads, linkedin_personal, and instagram right now (got: ${platform}).`
      );
      process.exitCode = 1;
      return;
    }

    const startedAt = Date.now();
    const context = createToolContext();
    try {
      const before = await listConnectedAccountsTool(context, { platform });
      const beforeIds = new Set(before.accounts.map((account) => account.id));
      const beforeUpdated = new Map(before.accounts.map((account) => [account.id, account.updatedAt]));

      const connect = await connectAccountTool(context, { platform });
      if (!("authorizeUrl" in connect) || typeof connect.authorizeUrl !== "string") {
        console.error(`Failed to create ${platform} authorize URL.`);
        process.exitCode = 1;
        return;
      }

      console.log("Open this URL if the browser does not launch:");
      console.log(connect.authorizeUrl);
      openBrowser(connect.authorizeUrl);
      console.log("Waiting for OAuth callback on the local API...");
      console.log("Ensure `pnpm dev:api` is running over HTTPS.");

      const timeoutMs = Number.parseInt(options.timeoutMs, 10);
      const deadline = Date.now() + (Number.isFinite(timeoutMs) ? timeoutMs : 180000);

      while (Date.now() < deadline) {
        await sleep(2000);
        const listed = await listConnectedAccountsTool(context, { platform });
        const newlyConnected = listed.accounts.find(
          (account) => !beforeIds.has(account.id) && account.status === "active"
        );
        const reconnected = listed.accounts.find((account) => {
          if (!beforeIds.has(account.id) || account.status !== "active") {
            return false;
          }
          return account.updatedAt !== beforeUpdated.get(account.id);
        });

        const account = newlyConnected ?? reconnected;
        if (account) {
          console.log("Connected.");
          console.log(`Account: @${account.platformUsername ?? account.platformAccountId}`);
          console.log(`Id: ${account.id}`);
          console.log(`Elapsed: ${Math.round((Date.now() - startedAt) / 1000)}s`);
          return;
        }
      }

      console.error(`Timed out waiting for ${platform} OAuth callback.`);
      process.exitCode = 1;
    } catch (error) {
      console.error("[socialmcp:cli] connect failed", error);
      process.exitCode = 1;
    } finally {
      context.close();
    }
  });

function openBrowser(url: string) {
  const platformName = process.platform;
  if (platformName === "darwin") {
    spawn("open", [url], { stdio: "ignore", detached: true }).unref();
  } else if (platformName === "win32") {
    spawn("cmd", ["/c", "start", "", url], { stdio: "ignore", detached: true }).unref();
  } else {
    spawn("xdg-open", [url], { stdio: "ignore", detached: true }).unref();
  }
}

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

program.parseAsync(process.argv).catch((error: unknown) => {
  console.error("[socialmcp:cli] command failed", error);
  process.exitCode = 1;
});
