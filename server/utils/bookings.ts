import { eq } from 'drizzle-orm'
import type { WorkspaceSettings } from '../db/schema'

/** Workspace booking settings + time zone, read inside the caller's transaction. */
export async function workspaceBookingCtx(tx: Tx, workspaceId: string): Promise<{ settings: WorkspaceSettings, timeZone: string }> {
  const [ws] = await tx.select({ settings: schema.workspaces.settings, timezone: schema.workspaces.timezone }).from(schema.workspaces)
    .where(eq(schema.workspaces.id, workspaceId)).limit(1)
  return { settings: ws?.settings ?? {}, timeZone: ws?.timezone || 'Asia/Jakarta' }
}
