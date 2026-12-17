import { sql } from 'drizzle-orm'
import { z } from 'zod'
import { DEFAULT_SLA_MINUTES, SLA_CHANNELS } from '#shared/schemas/settings'
import { monthStartWib } from '../../services/ai/core'

const RANGE_DAYS = { '7d': 7, '30d': 30, '90d': 90 } as const
const querySchema = z.object({ range: z.enum(['7d', '30d', '90d']).default('7d') })

type Row = Record<string, unknown>
const num = (v: unknown) => (v == null ? null : Number(v))

// Dashboard KPIs (FR-RPT-01 new leads, FR-RPT-02 first response time, FR-RPT-06 funnel & sources).
// Agents see their own numbers (leads they own, conversations assigned to them).
export default defineEventHandler(async (event) => {
  const { user } = requirePermission(event, 'reports:view')
  const { range } = await getValidatedQuery(event, querySchema.parse)
  const days = RANGE_DAYS[range]
  const now = new Date()
  const from = new Date(now.getTime() - days * 86_400_000)
  const prevFrom = new Date(from.getTime() - days * 86_400_000)
  // postgres-js can't bind JS Dates in raw SQL; send ISO strings cast to timestamptz.
  const ts = (d: Date) => sql`${d.toISOString()}::timestamptz`
  const own = !can(user.role, 'reports:view_all')
  const leadOwn = own ? sql`and l.owner_id = ${user.id}` : sql``
  const convOwn = own ? sql`and c.assignee_id = ${user.id}` : sql``

  return withWorkspace(user.workspaceId, async (tx) => {
    const rows = async (q: ReturnType<typeof sql>) => (await tx.execute(q)) as unknown as Row[]
    const [ws] = await rows(sql`select settings from workspaces where id = ${user.workspaceId}`)
    const slaMap = ((ws?.settings as { slaMinutes?: Record<string, number> } | null)?.slaMinutes) ?? {}
    // Per-channel SLA (FR-SET-03) as a CASE over the conversation channel; values are bound parameters.
    const slaCase = sql`(case channel ${sql.join(SLA_CHANNELS.map(ch => sql`when ${ch}::channel_type then ${slaMap[ch] ?? DEFAULT_SLA_MINUTES}::int`), sql` `)} else ${DEFAULT_SLA_MINUTES}::int end)`
    const slaMinutes = slaMap.whatsapp ?? DEFAULT_SLA_MINUTES

    const [leadTotals] = await rows(sql`
      select count(*) filter (where l.created_at >= ${ts(from)}) as cur,
             count(*) filter (where l.created_at >= ${ts(prevFrom)} and l.created_at < ${ts(from)}) as previous,
             count(*) filter (where l.status = 'won' and l.closed_at >= ${ts(from)}) as won,
             coalesce(sum(l.value_idr) filter (where l.status = 'won' and l.closed_at >= ${ts(from)}), 0) as won_value
      from leads l where l.deleted_at is null and l.created_at >= ${ts(prevFrom)} ${leadOwn}`)

    const daily = await rows(sql`
      select to_char(l.created_at at time zone 'Asia/Jakarta', 'YYYY-MM-DD') as day, count(*) as n
      from leads l where l.deleted_at is null and l.created_at >= ${ts(from)} ${leadOwn}
      group by 1 order by 1`)

    // First response: first non-note reply by a person or AI after the conversation's first inbound message.
    const [frt] = await rows(sql`
      with firsts as (
        select c.id, c.channel, min(m.created_at) as first_in
        from conversations c join messages m on m.conversation_id = c.id and m.direction = 'in'
        where true ${convOwn}
        group by c.id
      ), resp as (
        select f.first_in, f.channel,
          (select min(o.created_at) from messages o where o.conversation_id = f.id and o.direction = 'out'
             and o.is_internal_note = false and o.sender_type in ('user', 'ai') and o.created_at >= f.first_in) as first_out
        from firsts f where f.first_in >= ${ts(from)}
      )
      select count(*) as total, count(first_out) as responded,
        percentile_cont(0.5) within group (order by extract(epoch from first_out - first_in)) filter (where first_out is not null) as median_s,
        avg(extract(epoch from first_out - first_in)) filter (where first_out is not null) as avg_s,
        count(*) filter (where first_out is not null and first_out - first_in <= make_interval(mins => ${slaCase})) as within_sla
      from resp`)

    const funnel = await rows(sql`
      select s.id, s.name, s.kind, s.color, s.position, count(l.id) as n, coalesce(sum(l.value_idr), 0) as value
      from stages s join pipelines p on p.id = s.pipeline_id and p.is_default
      left join leads l on l.stage_id = s.id and l.deleted_at is null and l.created_at >= ${ts(from)} ${leadOwn}
      group by s.id order by s.position`)

    const sources = await rows(sql`
      select coalesce(l.source->>'channel', 'lainnya') as source, count(*) as n,
             count(*) filter (where l.status = 'won') as won
      from leads l where l.deleted_at is null and l.created_at >= ${ts(from)} ${leadOwn}
      group by 1 order by 2 desc`)

    const [now_] = await rows(sql`
      select
        (select count(*) from conversations c where c.status = 'open' and c.last_inbound_at is not null
           and c.last_inbound_at >= coalesce(c.last_message_at, c.last_inbound_at) ${convOwn}) as waiting,
        (select count(*) from conversations c where c.status = 'open' and c.assignee_id is null) as unassigned,
        (select count(*) from followup_tasks f where f.status = 'scheduled' and f.due_at < now()
           ${own ? sql`and f.assignee_id = ${user.id}` : sql``}) as overdue_followups`)

    let ai = null
    if (can(user.role, 'ai:manage')) {
      const [a] = await rows(sql`
        select count(*) filter (where r.agent = 'responder' and r.status in ('ok', 'handoff')) as drafts,
               count(*) filter (where r.agent = 'responder' and r.used_at is not null) as used,
               count(*) filter (where r.agent = 'responder' and r.used_at is not null and r.edited = false) as used_unedited,
               count(*) filter (where r.handoff) as handoffs,
               count(*) filter (where r.agent = 'intake' and r.status = 'ok') as scored,
               coalesce(sum(r.cost_usd), 0) as cost
        from ai_runs r where r.created_at >= ${ts(monthStartWib(now))}`)
      ai = {
        drafts: num(a?.drafts) ?? 0, used: num(a?.used) ?? 0, usedUnedited: num(a?.used_unedited) ?? 0,
        handoffs: num(a?.handoffs) ?? 0, scored: num(a?.scored) ?? 0, costUsd: num(a?.cost) ?? 0,
        budgetUsd: useServices().config.ai.monthlyBudgetUsd, configured: !!useServices().config.ai.apiKey
      }
    }

    // Fill missing days so the chart has one bar per day.
    const byDay = new Map(daily.map(d => [String(d.day), Number(d.n)]))
    const series: { day: string, n: number }[] = []
    for (let i = days - 1; i >= 0; i--) {
      const d = new Date(now.getTime() - i * 86_400_000 + 7 * 3_600_000).toISOString().slice(0, 10)
      series.push({ day: d, n: byDay.get(d) ?? 0 })
    }

    return {
      range,
      scope: own ? 'own' : 'all',
      leads: { current: num(leadTotals?.cur) ?? 0, previous: num(leadTotals?.previous) ?? 0, won: num(leadTotals?.won) ?? 0, wonValue: num(leadTotals?.won_value) ?? 0, series },
      frt: {
        conversations: num(frt?.total) ?? 0,
        responded: num(frt?.responded) ?? 0,
        medianSeconds: num(frt?.median_s),
        avgSeconds: num(frt?.avg_s),
        withinSla: num(frt?.within_sla) ?? 0,
        slaSeconds: slaMinutes * 60
      },
      funnel: funnel.map(f => ({ id: String(f.id), name: String(f.name), kind: String(f.kind), color: String(f.color), n: Number(f.n), value: Number(f.value) })),
      sources: sources.map(s => ({ source: String(s.source), n: Number(s.n), won: Number(s.won) })),
      now: { waiting: num(now_?.waiting) ?? 0, unassigned: num(now_?.unassigned) ?? 0, overdueFollowups: num(now_?.overdue_followups) ?? 0 },
      ai
    }
  })
})
