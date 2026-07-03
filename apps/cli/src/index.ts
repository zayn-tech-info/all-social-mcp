#!/usr/bin/env node
import { Command } from "commander";
import { platforms } from "@socialmcp/shared";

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

program.parseAsync(process.argv).catch((error: unknown) => {
  console.error("[socialmcp:cli] command failed", error);
  process.exitCode = 1;
});

