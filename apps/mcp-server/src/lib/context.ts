import { createDb, type SocialMcpDatabase, users } from "@socialmcp/database";
import { eq } from "drizzle-orm";

export const localDefaultUserId = "user_local_default";

export interface ToolContext {
  database: SocialMcpDatabase;
  callbackBaseUrl: string;
  close: () => void;
}

export function createToolContext(input?: { database?: SocialMcpDatabase; callbackBaseUrl?: string }): ToolContext {
  const database = input?.database ?? createDb();
  const callbackBaseUrl =
    input?.callbackBaseUrl ?? process.env.SOCIALMCP_CALLBACK_BASE_URL ?? "http://localhost:3333";

  return {
    database,
    callbackBaseUrl: callbackBaseUrl.replace(/\/+$/, ""),
    close: () => {
      if (!input?.database) {
        database.close();
      }
    }
  };
}

export async function ensureLocalDefaultUser(context: ToolContext): Promise<string> {
  const [existing] = await context.database.db.select().from(users).where(eq(users.id, localDefaultUserId)).limit(1);

  if (existing) {
    return existing.id;
  }

  await context.database.db.insert(users).values({
    id: localDefaultUserId,
    displayName: "Local SocialMCP Developer"
  });

  return localDefaultUserId;
}
