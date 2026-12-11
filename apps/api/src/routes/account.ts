import { Hono } from "hono";
import { extractUid, deleteFirebaseUser } from "@vela/auth";

export const account = new Hono();

/** DELETE /api/account — in-app account deletion (App Store guideline 5.1.1(v)). Tassel stores nothing else, so this just removes the Firebase user. */
account.delete("/", async (c) => {
  const uid = await extractUid(c.req.header("authorization") ?? null);
  if (!uid) return c.json({ error: "Unauthorized" }, 401);
  await deleteFirebaseUser(uid);
  return c.json({ ok: true });
});
