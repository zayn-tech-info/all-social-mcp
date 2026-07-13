import { existsSync, readFileSync } from "node:fs";
import { isAbsolute, resolve } from "node:path";
import { createServer } from "node:https";
import { serve } from "@hono/node-server";
import { app } from "./app.js";

const port = Number.parseInt(process.env.PORT ?? "3333", 10);
const sslKeyPath = process.env.SSL_KEY_PATH;
const sslCertPath = process.env.SSL_CERT_PATH;

/** Resolve SSL paths from cwd, then monorepo root (pnpm runs apps/api with cwd=apps/api). */
function resolveSslFile(pathValue: string): string {
  if (isAbsolute(pathValue)) {
    return pathValue;
  }

  const fromCwd = resolve(process.cwd(), pathValue);
  if (existsSync(fromCwd)) {
    return fromCwd;
  }

  const fromWorkspaceRoot = resolve(process.cwd(), "../..", pathValue);
  if (existsSync(fromWorkspaceRoot)) {
    return fromWorkspaceRoot;
  }

  return fromCwd;
}

let serverConfig: Parameters<typeof serve>[0];
let usingHttps = false;

if (sslKeyPath && sslCertPath) {
  try {
    const key = readFileSync(resolveSslFile(sslKeyPath));
    const cert = readFileSync(resolveSslFile(sslCertPath));

    serverConfig = {
      fetch: app.fetch,
      port,
      createServer,
      serverOptions: {
        key,
        cert
      }
    };
    usingHttps = true;
    console.error(`[socialmcp:api] starting local server over HTTPS...`);
  } catch (error: any) {
    console.error(`[socialmcp:api] failed to read SSL certificates, falling back to HTTP: ${error.message}`);
    serverConfig = {
      fetch: app.fetch,
      port
    };
  }
} else {
  serverConfig = {
    fetch: app.fetch,
    port
  };
}

serve(serverConfig, (info) => {
  const protocol = usingHttps ? "https" : "http";
  console.error(`[socialmcp:api] listening on ${protocol}://localhost:${info.port}`);
});

