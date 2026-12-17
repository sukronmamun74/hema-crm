<script setup lang="ts">
import { GUARD_LABEL } from '#shared/utils/guard-labels'
import { CHANNEL_LABEL, REPORT_CHANNELS } from '#shared/schemas/reports'

definePageMeta({ permission: 'reports:view' })
useSeoMeta({ title: 'Laporan — HEMA CRM' })
const { can } = usePermissions()

// Presets are WIB calendar days; `to` is inclusive.
const today = dayKey(new Date())
const shift = (d: string, days: number) => new Date(Date.parse(`${d}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10)
const presets = [
  { label: 'Hari ini', value: 'today' },
  { label: '7 hari', value: '7d' },
  { label: '30 hari', value: '30d' },
  { label: 'Bulan ini', value: 'month' },
  { label: 'Kustom', value: 'custom' }
]
const preset = ref('30d')
const from = ref(shift(today, -29))
const to = ref(today)
const PRESET_RANGE: Record<string, () => [string, string]> = {
  'today': () => [today, today],
  '7d': () => [shift(today, -6), today],
  '30d': () => [shift(today, -29), today],
  'month': () => [`${today.slice(0, 8)}01`, today]
}
watch(preset, (p) => {
  const r = PRESET_RANGE[p]?.()
  if (r) [from.value, to.value] = r
})

const ALL = '__all'
const channel = ref<string>(ALL)
const assignee = ref<string>(ALL)
const channelItems = [{ label: 'Semua kanal', value: ALL }, ...REPORT_CHANNELS.map(c => ({ label: CHANNEL_LABEL[c] ?? c, value: c }))]

const query = computed(() => ({
  from: from.value,
  to: to.value,
  ...(channel.value !== ALL ? { channel: channel.value } : {}),
  ...(assignee.value !== ALL ? { assigneeId: assignee.value } : {})
}))
const valid = computed(() => !!from.value && !!to.value && from.value <= to.value)
const { data, status, error, refresh } = await useFetch('/api/reports/full', { query, key: 'report-full', immediate: valid.value, watch: false })
watch(query, () => {
  if (valid.value) refresh()
}, { deep: true })

const memberItems = computed(() => [{ label: 'Semua CS', value: ALL }, ...(data.value?.members ?? []).map(m => ({ label: m.name, value: m.id }))])

function secondsLabel(s: number | null | undefined) {
  if (s == null) return '—'
  if (s < 60) return `${Math.round(s)} dtk`
  return durationLabel(s * 1000)
}
const pct = (a: number, b: number) => (b ? `${Math.round((a / b) * 100)}%` : '—')
const fmtUsd = (v: number) => new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 2 }).format(v)

const leadSeries = computed(() => (data.value?.series ?? []).map(s => ({ day: s.day, n: s.leads })))
const convSeries = computed(() => (data.value?.series ?? []).map(s => ({ day: s.day, n: s.conversations })))
const funnelItems = computed(() => (data.value?.funnel ?? []).map(s => ({
  key: s.id, label: s.name, n: s.reached,
  sub: [`${s.current} masih di tahap ini`, s.avgMs != null ? `rata-rata ${durationLabel(s.avgMs)} di tahap ini` : null].filter(Boolean).join(' · ')
})))
const sourceItems = computed(() => (data.value?.sources ?? []).map(s => ({
  key: s.source, label: sourceLabel(s.source), n: s.n,
  sub: s.won ? `${s.won} closing · ${fmtIdr(s.revenue)}` : undefined
})))
const slaPct = computed(() => {
  const f = data.value?.frt
  return f?.responded ? Math.round((f.withinSla / f.responded) * 100) : null
})
const agentColumns = [
  { accessorKey: 'name', header: 'CS' },
  { accessorKey: 'conversations', header: 'Percakapan' },
  { accessorKey: 'replies', header: 'Balasan' },
  { accessorKey: 'won', header: 'Closing' },
  { id: 'revenue', header: 'Nilai closing', cell: ({ row }: { row: { original: { revenue: number } } }) => fmtIdr(row.original.revenue) }
]
type Q = { version: string, total: number, unedited: number, edited: number, dismissed: number, ignored: number, blocked: number, handoff: number }
// Percentages need a denominator worth reading: below 10 drafts only counts are shown (SEC-AIQ-3).
const qPct = (a: number, q: Q) => (q.total >= 10 ? `${a} · ${Math.round((a / q.total) * 100)}%` : String(a))
const versionLabel = (v: string) => v.startsWith('responder-auto') ? `Otomatis (${v.replace('responder-auto-', '')})` : `Draf (${v.replace('responder-', '')})`
const qualityColumns = [
  { id: 'version', header: 'Versi prompt', cell: ({ row }: { row: { original: Q } }) => versionLabel(row.original.version) },
  { accessorKey: 'total', header: 'Jumlah' },
  { id: 'unedited', header: 'Dipakai apa adanya', cell: ({ row }: { row: { original: Q } }) => qPct(row.original.unedited, row.original) },
  { id: 'edited', header: 'Diedit dulu', cell: ({ row }: { row: { original: Q } }) => qPct(row.original.edited, row.original) },
  { id: 'dismissed', header: 'Dibuang', cell: ({ row }: { row: { original: Q } }) => qPct(row.original.dismissed, row.original) },
  { id: 'ignored', header: 'Diabaikan', cell: ({ row }: { row: { original: Q } }) => qPct(row.original.ignored, row.original) },
  { id: 'blocked', header: 'Ditahan pengaman', cell: ({ row }: { row: { original: Q } }) => qPct(row.original.blocked, row.original) },
  { id: 'handoff', header: 'Diserahkan ke CS', cell: ({ row }: { row: { original: Q } }) => qPct(row.original.handoff, row.original) }
]
const findingItems = computed(() => (data.value?.ai?.findings ?? []).map(f => ({ key: f.finding, label: GUARD_LABEL[f.finding] ?? f.finding, n: f.n })))
const campaignColumns = [
  { accessorKey: 'campaign', header: 'Kampanye' },
  { id: 'ad', header: 'Iklan', cell: ({ row }: { row: { original: { ad: string | null } } }) => row.original.ad ?? '—' },
  { accessorKey: 'n', header: 'Lead' },
  { accessorKey: 'won', header: 'Closing' },
  { id: 'revenue', header: 'Nilai', cell: ({ row }: { row: { original: { revenue: number } } }) => fmtIdr(row.original.revenue) }
]
</script>

<template>
  <UDashboardPanel id="reports">
    <template #header>
      <UDashboardNavbar title="Laporan">
        <template #leading>
          <UDashboardSidebarCollapse />
        </template>
        <template #right>
          <UBadge
            v-if="data?.scope === 'own'"
            color="neutral"
            variant="subtle"
            icon="i-lucide-user"
          >
            Data saya
          </UBadge>
          <UButton
            icon="i-lucide-refresh-cw"
            color="neutral"
            variant="ghost"
            size="sm"
            aria-label="Muat ulang"
            :loading="status === 'pending'"
            @click="refresh()"
          />
        </template>
      </UDashboardNavbar>
      <UDashboardToolbar>
        <template #left>
          <div class="flex flex-wrap items-center gap-2 py-1">
            <UTabs
              v-model="preset"
              :items="presets"
              :content="false"
              size="xs"
              aria-label="Rentang waktu"
            />
            <template v-if="preset === 'custom'">
              <UInput
                v-model="from"
                type="date"
                size="sm"
                aria-label="Dari tanggal"
                :max="to"
              />
              <span class="text-muted text-sm">s/d</span>
              <UInput
                v-model="to"
                type="date"
                size="sm"
                aria-label="Sampai tanggal"
                :min="from"
                :max="today"
              />
            </template>
            <USelect
              v-model="channel"
              :items="channelItems"
              size="sm"
              class="w-40"
              aria-label="Kanal"
            />
            <USelect
              v-if="can('reports:view_all')"
              v-model="assignee"
              :items="memberItems"
              size="sm"
              class="w-44"
              aria-label="CS"
            />
          </div>
        </template>
      </UDashboardToolbar>
    </template>

    <template #body>
      <UAlert
        v-if="!valid"
        color="warning"
        variant="subtle"
        title="Rentang tanggal tidak valid"
      />
      <UAlert
        v-else-if="error"
        color="error"
        variant="subtle"
        :title="errorMessage(error)"
      />

      <div
        v-if="data"
        class="space-y-4"
      >
        <div class="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <DashboardKpiTile
            label="Lead baru"
            icon="i-lucide-user-plus"
            :value="String(data.overview.leadsNew)"
          />
          <DashboardKpiTile
            label="Closing / gagal"
            icon="i-lucide-trophy"
            :value="`${data.overview.won} / ${data.overview.lost}`"
            :hint="data.overview.conversion == null ? 'Konversi —' : `Konversi ${Math.round(data.overview.conversion * 100)}%`"
          />
          <DashboardKpiTile
            label="Nilai closing"
            icon="i-lucide-wallet"
            :value="fmtIdr(data.overview.revenue)"
          />
          <DashboardKpiTile
            label="Respons pertama (median)"
            icon="i-lucide-timer"
            :value="secondsLabel(data.frt.medianSeconds)"
            :hint="slaPct == null ? 'Belum ada percakapan dibalas' : `P90 ${secondsLabel(data.frt.p90Seconds)} · ${slaPct}% sesuai SLA`"
          />
        </div>

        <div class="grid gap-4 lg:grid-cols-2">
          <UPageCard
            title="Lead baru per hari"
            variant="subtle"
          >
            <DashboardDailyBars
              :series="leadSeries"
              label="Lead baru per hari"
            />
          </UPageCard>
          <UPageCard
            title="Percakapan baru per hari"
            variant="subtle"
          >
            <DashboardDailyBars
              :series="convSeries"
              label="Percakapan baru per hari"
              unit="percakapan"
            />
          </UPageCard>
        </div>

        <div class="grid gap-4 lg:grid-cols-2">
          <UPageCard
            title="Funnel"
            description="Lead pada periode ini yang pernah mencapai tiap tahap."
            variant="subtle"
          >
            <DashboardHBarList
              :items="funnelItems"
              :percent-base="data.overview.leadsNew"
              label="Funnel per tahap"
            />
          </UPageCard>
          <UPageCard
            title="Sumber lead"
            variant="subtle"
          >
            <DashboardHBarList
              :items="sourceItems"
              label="Sumber lead"
            />
          </UPageCard>
        </div>

        <div class="grid gap-4 lg:grid-cols-3">
          <UPageCard
            title="Waktu respons"
            variant="subtle"
          >
            <dl class="grid grid-cols-2 gap-3 text-sm">
              <div>
                <dt class="text-muted">
                  Dibalas CS
                </dt>
                <dd class="text-highlighted font-medium tabular-nums">
                  {{ data.frt.byHuman }} · median {{ secondsLabel(data.frt.humanMedianSeconds) }}
                </dd>
              </div>
              <div>
                <dt class="text-muted">
                  Dibalas AI
                </dt>
                <dd class="text-highlighted font-medium tabular-nums">
                  {{ data.frt.byAi }} · median {{ secondsLabel(data.frt.aiMedianSeconds) }}
                </dd>
              </div>
              <div>
                <dt class="text-muted">
                  Belum dibalas
                </dt>
                <dd class="text-highlighted font-medium tabular-nums">
                  {{ data.frt.conversations - data.frt.responded }}
                </dd>
              </div>
              <div>
                <dt class="text-muted">
                  Sesuai SLA
                </dt>
                <dd class="text-highlighted font-medium tabular-nums">
                  {{ data.frt.withinSla }} dari {{ data.frt.responded }}
                </dd>
              </div>
            </dl>
          </UPageCard>
          <UPageCard
            title="Follow-up"
            description="Jadwal yang jatuh tempo pada periode ini."
            variant="subtle"
          >
            <dl class="grid grid-cols-2 gap-3 text-sm">
              <div>
                <dt class="text-muted">
                  Terkirim
                </dt>
                <dd class="text-highlighted font-medium tabular-nums">
                  {{ data.followups.sent }} dari {{ data.followups.total }}
                </dd>
              </div>
              <div>
                <dt class="text-muted">
                  Dibalas
                </dt>
                <dd class="text-highlighted font-medium tabular-nums">
                  {{ data.followups.replied }} · {{ pct(data.followups.replied, data.followups.sent) }}
                </dd>
              </div>
              <div>
                <dt class="text-muted">
                  Dibatalkan
                </dt>
                <dd class="text-highlighted font-medium tabular-nums">
                  {{ data.followups.cancelled }}
                </dd>
              </div>
              <div>
                <dt class="text-muted">
                  Gagal / terjadwal
                </dt>
                <dd class="text-highlighted font-medium tabular-nums">
                  {{ data.followups.failed }} / {{ data.followups.scheduled }}
                </dd>
              </div>
            </dl>
          </UPageCard>
          <UPageCard
            v-if="data.ai"
            title="Kinerja AI"
            variant="subtle"
          >
            <dl class="grid grid-cols-2 gap-3 text-sm">
              <div>
                <dt class="text-muted">
                  Dijawab otomatis
                </dt>
                <dd class="text-highlighted font-medium tabular-nums">
                  {{ data.ai.autoReplied }} · {{ pct(data.ai.autoReplied, data.ai.autoTotal) }}
                </dd>
              </div>
              <div>
                <dt class="text-muted">
                  Draf dipakai tanpa edit
                </dt>
                <dd class="text-highlighted font-medium tabular-nums">
                  {{ data.ai.draftsUnedited }} · {{ pct(data.ai.draftsUnedited, data.ai.draftsUsed) }}
                </dd>
              </div>
              <div>
                <dt class="text-muted">
                  Dialihkan ke CS
                </dt>
                <dd class="text-highlighted font-medium tabular-nums">
                  {{ data.ai.handoffs }}
                </dd>
              </div>
              <div>
                <dt class="text-muted">
                  Biaya / percakapan
                </dt>
                <dd class="text-highlighted font-medium tabular-nums">
                  {{ data.ai.conversations ? fmtUsd(data.ai.costUsd / data.ai.conversations) : '—' }}
                </dd>
              </div>
            </dl>
          </UPageCard>
        </div>

        <UPageCard
          v-if="data.ai"
          title="Kualitas draf AI"
          description="Apa yang dilakukan CS dengan jawaban AI, per versi prompt. Bandingkan versi baru dengan versi sebelumnya sebelum memutuskan prompt mana yang dipakai."
          variant="subtle"
        >
          <UTable
            v-if="data.ai.quality.length"
            :data="data.ai.quality"
            :columns="qualityColumns"
          />
          <p
            v-else
            class="text-sm text-muted py-4 text-center"
          >
            Belum ada jawaban AI pada periode ini.
          </p>
          <div
            v-if="findingItems.length"
            class="mt-4"
          >
            <p class="text-sm font-medium text-highlighted mb-2">
              Alasan draf ditahan pengaman
            </p>
            <DashboardHBarList
              :items="findingItems"
              label="Alasan draf ditahan"
            />
          </div>
        </UPageCard>

        <UPageCard
          v-if="data.agents.length"
          title="Kinerja CS"
          variant="subtle"
        >
          <UTable
            :data="data.agents"
            :columns="agentColumns"
          />
        </UPageCard>

        <UPageCard
          title="Atribusi iklan"
          description="Lead dari iklan Meta (Click-to-WhatsApp, Lead Ads, Messenger/IG)."
          variant="subtle"
        >
          <UTable
            v-if="data.campaigns.length"
            :data="data.campaigns"
            :columns="campaignColumns"
          />
          <p
            v-else
            class="text-sm text-muted py-4 text-center"
          >
            Belum ada lead dari iklan pada periode ini.
          </p>
        </UPageCard>

        <ReportsExportPanel
          v-if="can('data:export')"
          :from="from"
          :to="to"
        />
      </div>
    </template>
  </UDashboardPanel>
</template>
