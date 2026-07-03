console.error("[socialmcp:worker] no-op worker started");
console.error("[socialmcp:worker] scheduling, token refresh, and publishing are not implemented in MVP 0");

process.on("SIGINT", () => {
  console.error("[socialmcp:worker] received SIGINT, shutting down");
  process.exit(0);
});

process.on("SIGTERM", () => {
  console.error("[socialmcp:worker] received SIGTERM, shutting down");
  process.exit(0);
});

