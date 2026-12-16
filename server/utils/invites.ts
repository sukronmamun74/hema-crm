import { and, eq, gt, isNull } from 'drizzle-orm'

/** Find a usable invite by its plain token (only the SHA-256 is stored). */
export async function findValidInvite(token: string) {
  const [row] = await useDb().select({ i: schema.invites, w: schema.workspaces })
    .from(schema.invites)
    .innerJoin(schema.workspaces, eq(schema.workspaces.id, schema.invites.workspaceId))
    .where(and(
      eq(schema.invites.tokenHash, sha256(token)),
      isNull(schema.invites.acceptedAt),
      isNull(schema.invites.revokedAt),
      gt(schema.invites.expiresAt, new Date())
    )).limit(1)
  return row ?? null
}
