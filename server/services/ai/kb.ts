import { and, desc, eq, sql } from 'drizzle-orm'
import * as schema from '../../db/schema'
import type { AppTx } from '../context'

const STOPWORDS = new Set(['yang', 'dan', 'atau', 'untuk', 'dengan', 'saya', 'kak', 'mau', 'apa', 'ada', 'ini', 'itu', 'dong', 'nya', 'bisa', 'tidak', 'gak', 'kah', 'aja', 'juga', 'halo', 'hai', 'min', 'kalau', 'kalo', 'berapa', 'gimana', 'bagaimana'])

/** Words → OR tsquery string. Only letters/digits survive, so it can't inject tsquery syntax. */
export function toOrQuery(text: string, max = 12) {
  const words = [...new Set((text.toLowerCase().match(/[\p{L}\p{N}]{3,}/gu) ?? []).filter(w => !STOPWORDS.has(w)))].slice(0, max)
  return words.join(' | ')
}

export interface KbHit { id: string, title: string, body: string, category: string | null }

/** Top-N active articles for free text (FR-AI-03: top-5). */
export async function searchKb(tx: AppTx, text: string, limit = 5): Promise<KbHit[]> {
  const q = toOrQuery(text)
  if (!q) return []
  const query = sql`to_tsquery('simple', ${q})`
  return tx.select({ id: schema.kbArticles.id, title: schema.kbArticles.title, body: schema.kbArticles.body, category: schema.kbArticles.category })
    .from(schema.kbArticles)
    .where(and(eq(schema.kbArticles.active, true), sql`search @@ ${query}`))
    .orderBy(desc(sql`ts_rank(search, ${query})`))
    .limit(limit)
}
