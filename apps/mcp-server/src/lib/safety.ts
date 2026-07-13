export class ToolSafetyError extends Error {
  readonly code: string;
  readonly status: "blocked" | "error";
  readonly details?: Record<string, unknown>;

  constructor(code: string, message: string, details?: Record<string, unknown>, status: "blocked" | "error" = "error") {
    super(message);
    this.name = "ToolSafetyError";
    this.code = code;
    this.status = status;
    this.details = details;
  }
}

export function requireDryRunOrConfirmation(input: { dryRun?: boolean; confirm?: boolean }, action: string): void {
  if (input.dryRun || input.confirm) {
    return;
  }

  throw new ToolSafetyError(
    "CONFIRMATION_REQUIRED",
    `${action} requires dryRun: true or confirm: true.`,
    { action },
    "blocked"
  );
}

export function toSafeToolError(error: unknown): Record<string, unknown> {
  if (error instanceof ToolSafetyError) {
    return {
      ok: false,
      status: error.status,
      code: error.code,
      message: error.message,
      details: error.details
    };
  }

  return {
    ok: false,
    status: "error",
    code: "MCP_TOOL_ERROR",
    message: error instanceof Error ? error.message : "The MCP tool failed."
  };
}
