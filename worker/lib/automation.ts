import type { PostRow } from "./autopilot";
import { publishDraft } from "./agent";
import { now } from "./util";

/**
 * Automatic mode (automation_settings.mode = 'automatic', auto_publish = 1): submits approved, due drafts to Buffer.
 * Approval mode is untouched. Runs on the existing frequent cron tick with a small budget: at most 3 posts per
 * workspace per run, and only posts already approved by the user.
 */
export async function runAutopilotAutomation(env: Env): Promise<{ published: number }> {
  const { results: workspaces } = await env.DB.prepare(
    "SELECT workspace_id, max_per_day FROM automation_settings WHERE mode = 'automatic' AND auto_publish = 1 LIMIT 20",
  ).all<{ workspace_id: string; max_per_day: number }>();
  let published = 0;
  for (const ws of workspaces) {
    try {
      const dayStart = new Date();
      dayStart.setUTCHours(0, 0, 0, 0);
      const sentToday = await env.DB.prepare(
        "SELECT COUNT(*) AS n FROM autopilot_posts WHERE workspace_id = ? AND status IN ('submitted','scheduled','publishing','published') AND updated_at >= ?",
      )
        .bind(ws.workspace_id, dayStart.getTime())
        .first<{ n: number }>();
      const room = Math.max(0, ws.max_per_day - Number(sentToday?.n ?? 0));
      if (!room) continue;
      const { results: due } = await env.DB.prepare(
        `SELECT * FROM autopilot_posts WHERE workspace_id = ? AND status = 'approved'
           AND (scheduled_at IS NULL OR scheduled_at <= ?) ORDER BY scheduled_at ASC LIMIT ?`,
      )
        .bind(ws.workspace_id, now(), Math.min(room, 3))
        .all<PostRow>();
      for (const row of due) {
        const result = await publishDraft(env, ws.workspace_id, row);
        if (result.ok) published++;
      }
    } catch (err) {
      console.error("autopilot automation failed", ws.workspace_id, err instanceof Error ? err.message : err);
    }
  }
  return { published };
}
