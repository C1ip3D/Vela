import { Hono } from "hono";
import { ic } from "./routes/ic";
import { schedule } from "./routes/schedule";
import { privacy } from "./routes/privacy";
import { support } from "./routes/support";
import { account } from "./routes/account";
import { bodyLimit } from "hono/body-limit";
import { rateLimit } from "./lib/rateLimit";

export const app = new Hono();

app.get("/health", (c) => c.json({ ok: true }));
app.route("/privacy", privacy);
app.route("/support", support);
// Many students share one school IP, so the per-IP caps are high; IC-proxying routes also have per-uid caps.
app.use("/api/*", bodyLimit({ maxSize: 64 * 1024, onError: (c) => c.json({ error: "Payload too large" }, 413) }));
app.use("/api/*", rateLimit(600, 60_000));
app.use("/api/ic/mint-token", rateLimit(120, 60_000)); // unauthenticated, so tighter
app.route("/api/ic", ic);
app.route("/api/schedule", schedule);
app.route("/api/account", account);

app.notFound((c) => c.json({ error: "Not found" }, 404));
app.onError((err, c) => {
  console.error("[api] Unhandled error:", err);
  return c.json({ error: "Internal server error" }, 500);
});
