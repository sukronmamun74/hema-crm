import { and, eq } from 'drizzle-orm'
import { z } from 'zod'
import { IMPORT_FIELDS } from '../../../../db/schema'
import { IMPORT_PROCESSING_MS } from '../../../../services/import'
import { QUEUE, getQueue } from '../../../../services/queues'

const col = z.number().int().min(0).max(49)
const body = z.object({
  // Only allowlisted fields can be mapped (SEC-IMP-3).
  mapping: z.object(Object.fromEntries(IMPORT_FIELDS.map(f => [f, col.optional()])) as Record<typeof IMPORT_FIELDS[number], z.ZodOptional<typeof col>>).strict(),
  defaultTag: z.string().trim().regex(/^[\p{L}\p{N} _-]{1,40}$/u, 'Tag 1–40 huruf/angka').optional(),
  consent: z.literal(true, 'Konfirmasi izin kontak wajib dicentang')
}).strict()

// Step 2: confirm mapping + consent → the worker creates the contacts (SEC-IMP-5/6/9).
export default defineEventHandler(async (event) => {
  const { user } = requirePermission(event, 'contacts:import')
  const { id } = await getValidatedRouterParams(event, uuidParam.parse)
  const b = await readValidatedBody(event, body.parse)
  if (b.mapping.phone === undefined && b.mapping.email === undefined) throw createError({ statusCode: 422, statusMessage: 'Pilih kolom nomor HP atau email' })
  await enforceRateLimit(event, `import:commit:${user.workspaceId}`, 10, 86_400)
  const imp = await withWorkspace(user.workspaceId, async (tx) => {
    const [row] = await tx.select().from(schema.contactImports)
      .where(and(eq(schema.contactImports.id, id), eq(schema.contactImports.workspaceId, user.workspaceId))).for('update').limit(1)
    if (!row) throw createError({ statusCode: 404, statusMessage: 'Import tidak ditemukan' })
    if (row.status !== 'uploaded') throw createError({ statusCode: 409, statusMessage: 'Import ini sudah diproses' })
    if (Object.values(b.mapping).some(i => i !== undefined && i >= row.headers.length)) throw createError({ statusCode: 422, statusMessage: 'Kolom tidak ada di file' })
    try {
      await tx.update(schema.contactImports).set({ status: 'processing', mapping: b.mapping, defaultTag: b.defaultTag ?? null, consentConfirmed: true, expiresAt: new Date(Date.now() + IMPORT_PROCESSING_MS) })
        .where(eq(schema.contactImports.id, row.id))
    } catch (err) {
      // Unique index: one running import per workspace.
      if ((err as { code?: string }).code === '23505' || (err as { cause?: { code?: string } }).cause?.code === '23505') {
        throw createError({ statusCode: 409, statusMessage: 'Masih ada import lain yang berjalan' })
      }
      throw err
    }
    return row
  })
  await getQueue(useServices().redis, QUEUE.import).add('import', { importId: imp.id, workspaceId: user.workspaceId }, { jobId: `import-${imp.id}`, attempts: 2 })
  await audit(event, { action: 'contacts.import_started', targetType: 'contact_import', targetId: imp.id, meta: { rows: imp.rowCount, fields: Object.keys(b.mapping) } })
  return { ok: true }
})
