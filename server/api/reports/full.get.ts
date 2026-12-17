import { sql, type SQL } from 'drizzle-orm'
import { reportQuerySchema } from '#shared/schemas/reports'
import { DEFAULT_SLA_MINUTES, SLA_CHANNELS } from '#shared/schemas/settings'

type Row = Record<string, unknown>
const num = (v: unknown) => (v == null ? null : Number(v))
const n0 = (v: unknown) => num(v) ?? 0

/** WIB calendar day → UTC instant at its midnight. */
const wibStart = (d: string) => new Date(`${d}T00:00:00+07:00`)

// Full reports (FR-RPT-03..12, 15). Agents without reports:view_all only see their own data and
// cannot filter by another assignee. Every query runs inside withWorkspace (RLS); the
// materialized view has no RLS, so it is filtered on workspace_id explicitly.
export default defineEventHandler(async (event) => {
  const { user } = requirePermission(event, 'reports:view')
  const q = await getValidatedQuery(event, reportQuerySchema.parse)
  const all = can(user.role, 'reports:view_all')
  if (!all && q.assigneeId && q.assigneeId !== user.id) {
    throw createError({ statusCode: 403, statusMessage: 'Forbidden' })
  }
  const assignee = all ? q.assigneeId : user.id

  const from = wibStart(q.from)
  const to = new Date(wibStart(q.to).getTime() + 86_400_000) // exclusive
  const ts = (d: Date) => sql`${d.toISOString()}::timestamptz`
  const inRange = (col: SQL) => sql`${col} >= ${ts(from)} and ${col} < ${ts(to)}`

  const leadF = sql.join([
    sql`l.deleted_at is null`,
    q.channel ? sql`coalesce(l.source->>'channel', 'lainnya') = ${q.channel}` : sql`true`,
    assignee ? sql`l.owner_id = ${assignee}` : sql`true`
  ], sql` and `)
  const convF = sql.join([
    q.channel ? sql`c.channel = ${q.channel}` : sql`true`,
    assignee ? sql`c.assignee_id = ${assignee}` : sql`true`
  ], sql` and `)

  return withWorkspace(user.workspaceId, async (tx) => {
    const rows = async (s: SQL) => (await tx.execute(s)) as unknown as Row[]

    const [ws] = await rows(sql`select settings from workspaces where id = ${user.workspaceId}`)
    const slaMap = ((ws?.settings as { slaMinutes?: Record<string, number> } | null)?.slaMinutes) ?? {}
    // Per-channel SLA in minutes as a CASE expression over c.channel (values are bound parameters).
    const slaFor = (col: SQL) => sql`(case ${col} ${sql.join(SLA_CHANNELS.map(ch => sql`when ${ch}::channel_type then ${slaMap[ch] ?? DEFAULT_SLA_MINUTES}::int`), sql` `)} else ${DEFAULT_SLA_MINUTES}::int end)`

    // Overview (FR-RPT-03). Conversion = won / (won + lost + open leads older than 30 days).
    const [ov] = await rows(sql`
      select count(*) filter (where ${inRange(sql`l.created_at`)}) as leads_new,
             count(*) filter (where l.status = 'won' and ${inRange(sql`l.closed_at`)}) as won,
             count(*) filter (where l.status = 'lost' and ${inRange(sql`l.closed_at`)}) as lost,
             coalesce(sum(l.value_idr) filter (where l.status = 'won' and ${inRange(sql`l.closed_at`)}), 0) as revenue,
             count(*) filter (where l.status = 'open' and ${inRange(sql`l.created_at`)} and l.created_at < now() - interval '30 days') as stale
      from leads l where ${leadF}`)

    // First response time (FR-RPT-04): first inbound in range → first human/AI reply; split by who answered.
    const [frt] = await rows(sql`
      with firsts as (
        select c.id, c.channel, min(m.created_at) as first_in
        from conversations c join messages m on m.conversation_id = c.id and m.direction = 'in'
        where ${convF}
        group by c.id
      ), resp as (
        select f.id, f.channel, f.first_in, o.created_at as first_out, o.sender_type
        from firsts f
        left join lateral (
          select o.created_at, o.sender_type from messages o
          where o.conversation_id = f.id and o.direction = 'out' and o.is_internal_note = false
            and o.sender_type in ('user', 'ai') and o.created_at >= f.first_in
          order by o.created_at limit 1
        ) o on true
        where f.first_in >= ${ts(from)} and f.first_in < ${ts(to)}
      )
      select count(*) as total, count(first_out) as responded,
        percentile_cont(0.5) within group (order by extract(epoch from first_out - first_in)) filter (where first_out is not null) as median_s,
        percentile_cont(0.9) within group (order by extract(epoch from first_out - first_in)) filter (where first_out is not null) as p90_s,
        percentile_cont(0.5) within group (order by extract(epoch from first_out - first_in)) filter (where sender_type = 'ai') as ai_median_s,
        percentile_cont(0.5) within group (order by extract(epoch from first_out - first_in)) filter (where sender_type = 'user') as human_median_s,
        count(*) filter (where sender_type = 'ai') as by_ai,
        count(*) filter (where sender_type = 'user') as by_human,
        count(*) filter (where first_out is not null and first_out - first_in <= make_interval(mins => ${slaFor(sql`r.channel`)})) as within_sla
      from resp r`)

    // Funnel (FR-RPT-05): leads created in range that reached each stage (current or passed through),
    // with the average time spent in the stage from lead.stage_changed durations.
    const funnel = await rows(sql`
      with lr as (select l.id, l.stage_id from leads l where ${leadF} and ${inRange(sql`l.created_at`)}),
      passed as (
        select (a.meta->>'from')::uuid as stage_id, a.object_id as lead_id, (a.meta->>'durationMs')::bigint as dur
        from activities a join lr on lr.id = a.object_id
        where a.verb = 'lead.stage_changed' and a.object_type = 'lead'
      )
      select s.id, s.name, s.kind, s.position,
        (select count(distinct x.lead_id) from (
           select lr.id as lead_id from lr where lr.stage_id = s.id
           union select p.lead_id from passed p where p.stage_id = s.id) x) as reached,
        (select count(*) from lr where lr.stage_id = s.id) as current,
        (select avg(p.dur) from passed p where p.stage_id = s.id) as avg_ms
      from stages s join pipelines p on p.id = s.pipeline_id and p.is_default
      order by s.position`)

    // Sources and ad attribution (FR-RPT-06, FR-RPT-07).
    const sources = await rows(sql`
      select coalesce(l.source->>'channel', 'lainnya') as source, count(*) as n,
             count(*) filter (where l.status = 'won') as won,
             coalesce(sum(l.value_idr) filter (where l.status = 'won'), 0) as revenue
      from leads l where ${leadF} and ${inRange(sql`l.created_at`)}
      group by 1 order by 2 desc`)

    const campaigns = await rows(sql`
      select coalesce(nullif(l.source->'ads'->>'campaignName', ''), l.source->'ads'->>'campaignId', 'Tanpa kampanye') as campaign,
             coalesce(nullif(l.source->'ads'->>'adName', ''), l.source->'ads'->>'adId') as ad,
             count(*) as n, count(*) filter (where l.status = 'won') as won,
             coalesce(sum(l.value_idr) filter (where l.status = 'won'), 0) as revenue
      from leads l where ${leadF} and ${inRange(sql`l.created_at`)}
        and l.source ? 'ads' and jsonb_typeof(l.source->'ads') = 'object'
        and (l.source->'ads'->>'adId' is not null or l.source->'ads'->>'campaignId' is not null)
      group by 1, 2 order by 3 desc limit 20`)

    // CS performance (FR-RPT-08): only for supervisors and up.
    let agents: Row[] = []
    let members: Row[] = []
    if (all) {
      // users has no RLS: filter the workspace explicitly (same scope as /api/members).
      const memberF = sql`u.workspace_id = ${user.workspaceId} and u.active = true and u.deleted_at is null and u.role in ('owner', 'admin', 'supervisor', 'agent')`
      members = await rows(sql`select u.id, u.name from users u where ${memberF} order by u.name`)
      agents = await rows(sql`
        select u.id, u.name,
          (select count(*) from conversations c where c.assignee_id = u.id and ${inRange(sql`c.created_at`)} and ${q.channel ? sql`c.channel = ${q.channel}` : sql`true`}) as conversations,
          (select count(*) from messages m join conversations c on c.id = m.conversation_id
             where m.sender_user_id = u.id and m.direction = 'out' and m.is_internal_note = false
               and ${inRange(sql`m.created_at`)} and ${q.channel ? sql`c.channel = ${q.channel}` : sql`true`}) as replies,
          (select count(*) from leads l where l.owner_id = u.id and l.deleted_at is null and l.status = 'won'
             and ${inRange(sql`l.closed_at`)} and ${q.channel ? sql`coalesce(l.source->>'channel', 'lainnya') = ${q.channel}` : sql`true`}) as won,
          (select coalesce(sum(l.value_idr), 0) from leads l where l.owner_id = u.id and l.deleted_at is null and l.status = 'won'
             and ${inRange(sql`l.closed_at`)} and ${q.channel ? sql`coalesce(l.source->>'channel', 'lainnya') = ${q.channel}` : sql`true`}) as revenue
        from users u where ${memberF} ${q.assigneeId ? sql`and u.id = ${q.assigneeId}` : sql``}
        order by u.name`)
    }

    // AI performance (FR-RPT-09).
    type QualityRow = { version: string, total: number, unedited: number, edited: number, dismissed: number, ignored: number, blocked: number, handoff: number }
    let ai: { autoReplied: number, autoTotal: number, drafts: number, draftsUsed: number, draftsUnedited: number, handoffs: number, conversations: number, costUsd: number, quality: QualityRow[], findings: { finding: string, n: number }[] } | null = null
    if (can(user.role, 'ai:manage')) {
      const [a] = await rows(sql`
        select count(*) filter (where r.agent = 'responder' and r.prompt_version like 'responder-auto%' and r.status = 'ok' and not r.handoff) as auto_replied,
               count(*) filter (where r.agent = 'responder' and r.prompt_version like 'responder-auto%') as auto_total,
               count(*) filter (where r.agent = 'responder' and r.prompt_version not like 'responder-auto%' and r.status in ('ok', 'handoff')) as drafts,
               count(*) filter (where r.agent = 'responder' and r.used_at is not null and r.edited = false and r.prompt_version not like 'responder-auto%') as drafts_unedited,
               count(*) filter (where r.agent = 'responder' and r.used_at is not null and r.prompt_version not like 'responder-auto%') as drafts_used,
               count(*) filter (where r.handoff) as handoffs,
               count(distinct r.conversation_id) as conversations,
               coalesce(sum(r.cost_usd), 0) as cost
        from ai_runs r where ${inRange(sql`r.created_at`)}`)
      // AI quality per prompt version (Fase 5): what the CS did with each draft, so a prompt change
      // can be compared with the one before it. Aggregates only, never draft text (SEC-AIQ-2).
      const quality = await rows(sql`
        select r.prompt_version as version,
               count(*) as total,
               count(*) filter (where r.used_at is not null and r.edited = false) as unedited,
               count(*) filter (where r.used_at is not null and r.edited = true) as edited,
               count(*) filter (where r.dismissed_at is not null) as dismissed,
               count(*) filter (where r.status = 'ok' and r.used_at is null and r.dismissed_at is null and r.prompt_version not like 'responder-auto%') as ignored,
               count(*) filter (where r.status = 'blocked') as blocked,
               count(*) filter (where r.status = 'handoff' or r.handoff) as handoff
        from ai_runs r where r.workspace_id = ${user.workspaceId} and r.agent = 'responder' and ${inRange(sql`r.created_at`)}
        group by 1 order by 1`)
      const findings = await rows(sql`
        select f as finding, count(*) as n
        from ai_runs r, jsonb_array_elements_text(coalesce(r.output->'findings', '[]'::jsonb)) as f
        where r.workspace_id = ${user.workspaceId} and r.agent = 'responder' and r.status = 'blocked' and ${inRange(sql`r.created_at`)}
        group by 1 order by 2 desc limit 8`)
      ai = {
        autoReplied: n0(a?.auto_replied), autoTotal: n0(a?.auto_total), drafts: n0(a?.drafts),
        draftsUsed: n0(a?.drafts_used), draftsUnedited: n0(a?.drafts_unedited), handoffs: n0(a?.handoffs),
        conversations: n0(a?.conversations), costUsd: n0(a?.cost),
        quality: quality.map(q => ({ version: String(q.version), total: n0(q.total), unedited: n0(q.unedited), edited: n0(q.edited), dismissed: n0(q.dismissed), ignored: n0(q.ignored), blocked: n0(q.blocked), handoff: n0(q.handoff) })),
        findings: findings.map(f => ({ finding: String(f.finding), n: n0(f.n) }))
      }
    }

    // Follow-up (FR-RPT-10): tasks due in range.
    const [fu] = await rows(sql`
      select count(*) as total,
             count(*) filter (where f.status in ('sent', 'replied', 'done')) as sent,
             count(*) filter (where f.status = 'replied' or f.replied_at is not null) as replied,
             count(*) filter (where f.status = 'cancelled') as cancelled,
             count(*) filter (where f.status = 'failed') as failed,
             count(*) filter (where f.status = 'scheduled') as scheduled
      from followup_tasks f where ${inRange(sql`f.due_at`)} ${assignee ? sql`and f.assignee_id = ${assignee}` : sql``}`)

    // Daily series (FR-RPT-15): from the materialized view for the whole workspace; computed live
    // when scoped to one person (the view has no owner dimension).
    let daily: Row[]
    if (!assignee) {
      daily = await rows(sql`
        select to_char(day, 'YYYY-MM-DD') as day, sum(leads_new) as leads, sum(leads_won) as won,
               sum(revenue_won) as revenue, sum(conversations_new) as conversations
        from mv_daily_metrics
        where workspace_id = ${user.workspaceId} and day >= ${q.from}::date and day <= ${q.to}::date
          ${q.channel ? sql`and channel = ${q.channel}` : sql``}
        group by day order by day`)
    } else {
      daily = await rows(sql`
        select to_char(d.day, 'YYYY-MM-DD') as day,
          (select count(*) from leads l where ${leadF} and (l.created_at at time zone 'Asia/Jakarta')::date = d.day) as leads,
          (select count(*) from leads l where ${leadF} and l.status = 'won' and (l.closed_at at time zone 'Asia/Jakarta')::date = d.day) as won,
          (select coalesce(sum(l.value_idr), 0) from leads l where ${leadF} and l.status = 'won' and (l.closed_at at time zone 'Asia/Jakarta')::date = d.day) as revenue,
          (select count(*) from conversations c where ${convF} and (c.created_at at time zone 'Asia/Jakarta')::date = d.day) as conversations
        from generate_series(${q.from}::date, ${q.to}::date, interval '1 day') as d(day)`)
    }
    const byDay = new Map(daily.map(d => [String(d.day), d]))
    const series: { day: string, leads: number, won: number, revenue: number, conversations: number }[] = []
    for (let t = Date.parse(`${q.from}T00:00:00Z`); t <= Date.parse(`${q.to}T00:00:00Z`); t += 86_400_000) {
      const day = new Date(t).toISOString().slice(0, 10)
      const r = byDay.get(day)
      series.push({ day, leads: n0(r?.leads), won: n0(r?.won), revenue: n0(r?.revenue), conversations: n0(r?.conversations) })
    }

    const won = n0(ov?.won)
    const lost = n0(ov?.lost)
    const denom = won + lost + n0(ov?.stale)
    return {
      filters: { ...q, assigneeId: assignee ?? null },
      scope: all ? 'all' : 'own',
      overview: { leadsNew: n0(ov?.leads_new), won, lost, revenue: n0(ov?.revenue), conversion: denom ? won / denom : null },
      frt: {
        conversations: n0(frt?.total), responded: n0(frt?.responded),
        medianSeconds: num(frt?.median_s), p90Seconds: num(frt?.p90_s),
        aiMedianSeconds: num(frt?.ai_median_s), humanMedianSeconds: num(frt?.human_median_s),
        byAi: n0(frt?.by_ai), byHuman: n0(frt?.by_human), withinSla: n0(frt?.within_sla)
      },
      funnel: funnel.map(f => ({ id: String(f.id), name: String(f.name), kind: String(f.kind), reached: n0(f.reached), current: n0(f.current), avgMs: num(f.avg_ms) })),
      sources: sources.map(s => ({ source: String(s.source), n: n0(s.n), won: n0(s.won), revenue: n0(s.revenue) })),
      campaigns: campaigns.map(c => ({ campaign: String(c.campaign), ad: c.ad == null ? null : String(c.ad), n: n0(c.n), won: n0(c.won), revenue: n0(c.revenue) })),
      agents: agents.map(a => ({ id: String(a.id), name: String(a.name), conversations: n0(a.conversations), replies: n0(a.replies), won: n0(a.won), revenue: n0(a.revenue) })),
      members: members.map(m => ({ id: String(m.id), name: String(m.name) })),
      ai,
      followups: { total: n0(fu?.total), sent: n0(fu?.sent), replied: n0(fu?.replied), cancelled: n0(fu?.cancelled), failed: n0(fu?.failed), scheduled: n0(fu?.scheduled) },
      series
    }
  })
})
