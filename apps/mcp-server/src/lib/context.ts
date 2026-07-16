import { createDb, type SocialMcpDatabase, users } from "@socialmcp/database";
import { eq } from "drizzle-orm";

export const localDefaultUserId = "user_local_default";

export interface ToolContext {
  database: SocialMcpDatabase;
  callbackBaseUrl: string;
  userId: string;
  close: () => void;
}

export class IdentityError extends Error {
  readonly code: string;

  constructor(code: string, message: string) {
    super(message);
    this.name = "IdentityError";
    this.code = code;
  }
}

export function resolveLocalUserId(env: NodeJS.ProcessEnv = process.env): string {
  const fromEnv = env.SOCIALMCP_USER_ID?.trim();
  return fromEnv && fromEnv.length > 0 ? fromEnv : localDefaultUserId;
}

export function createToolContext(input?: {
  database?: SocialMcpDatabase;
  callbackBaseUrl?: string;
  userId?: string;
}): ToolContext {
  const database = input?.database ?? createDb();
  const callbackBaseUrl =
    input?.callbackBaseUrl ?? process.env.SOCIALMCP_CALLBACK_BASE_URL ?? "http://localhost:3333";
  const userId = input?.userId?.trim() || resolveLocalUserId();

  return {
    database,
    callbackBaseUrl: callbackBaseUrl.replace(/\/+$/, ""),
    userId,
    close: () => {
      if (!input?.database) {
        database.close();
      }
    }
  };
}

export async function ensureCurrentUser(context: ToolContext): Promise<string> {
  const userId = context.userId.trim();
  if (!userId) {
    throw new IdentityError("USER_REQUIRED", "A user id is required.");
  }

  const [existing] = await context.database.db.select().from(users).where(eq(users.id, userId)).limit(1);

  if (existing) {
    if (existing.status === "disabled") {
      throw new IdentityError("USER_DISABLED", "This user is disabled.");
    }
    return existing.id;
  }

  await context.database.db.insert(users).values({
    id: userId,
    displayName: userId === localDefaultUserId ? "Local SocialMCP Developer" : null,
    status: "active"
  });

  return userId;
}

/** @deprecated Prefer ensureCurrentUser; kept for existing tests during migration. */
export async function ensureLocalDefaultUser(context: ToolContext): Promise<string> {
  if (!context.userId) {
    (context as ToolContext).userId = localDefaultUserId;
  }
  return ensureCurrentUser(context);
}
