import { serve } from "@hono/node-server";
import { app } from "./app.js";

const port = Number.parseInt(process.env.PORT ?? "3333", 10);

serve(
  {
    fetch: app.fetch,
    port
  },
  (info) => {
    console.error(`[socialmcp:api] listening on http://localhost:${info.port}`);
  }
);
