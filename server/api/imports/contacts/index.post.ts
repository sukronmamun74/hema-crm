import { randomUUID } from 'node:crypto'
import { IMPORT_LIMITS, IMPORT_TTL_MS, ImportFileError, guessMapping, parseImportCsv } from '../../../services/import'
import { putObject } from '../../../services/storage'

// Step 1: upload a CSV (raw body, text/csv). Checks limits, keeps the file, returns headers + a
// 5-row preview for mapping. Nothing is written to contacts yet (SEC-IMP-1/2).
export default defineEventHandler(async (event) => {
  const { user } = requirePermission(event, 'contacts:import')
  const len = Number(getHeader(event, 'content-length'))
  if (!len) throw createError({ statusCode: 411, statusMessage: 'Ukuran file tidak diketahui' })
  if (len > IMPORT_LIMITS.bytes) throw createError({ statusCode: 413, statusMessage: 'File lebih dari 5 MB' })
  const type = getHeader(event, 'content-type') ?? ''
  if (!/^text\/(csv|plain)\b|^application\/(vnd\.ms-excel|octet-stream)\b/.test(type)) throw createError({ statusCode: 415, statusMessage: 'Kirim file CSV' })
  await enforceRateLimit(event, `import:upload:${user.workspaceId}`, 20, 86_400)
  const buf = await readRawBody(event, false)
  if (!buf?.length) throw createError({ statusCode: 422, statusMessage: 'File kosong' })
  let parsed: ReturnType<typeof parseImportCsv>
  try {
    parsed = parseImportCsv(Buffer.from(buf))
  } catch (err) {
    throw createError({ statusCode: 422, statusMessage: err instanceof ImportFileError ? err.message : 'File tidak bisa dibaca' })
  }
  const key = randomUUID()
  await putObject(useServices().config.storage, key, Buffer.from(buf), 'text/csv')
  const row = await withWorkspace(user.workspaceId, async (tx) => {
    const [r] = await tx.insert(schema.contactImports).values({
      workspaceId: user.workspaceId, createdBy: user.id, fileKey: key, headers: parsed.headers, rowCount: parsed.rows.length,
      // An upload that is never committed is cleaned up within a day.
      expiresAt: new Date(Date.now() + Math.min(IMPORT_TTL_MS, 86_400_000))
    }).returning({ id: schema.contactImports.id })
    return r!
  })
  await audit(event, { action: 'contacts.import_uploaded', targetType: 'contact_import', targetId: row.id, meta: { rows: parsed.rows.length, columns: parsed.headers.length } })
  setResponseStatus(event, 201)
  return { id: row.id, headers: parsed.headers, rowCount: parsed.rows.length, preview: parsed.rows.slice(0, 5), mapping: guessMapping(parsed.headers) }
})
