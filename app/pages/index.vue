<script setup lang="ts">
import { ROLE_LABEL } from '#shared/utils/permissions'

useSeoMeta({ title: 'Dashboard — HEMA CRM' })
const { user } = useUserSession()
const perms = usePermissions()

const range = ref<'7d' | '30d' | '90d'>('7d')
const ranges = [
  { label: '7 hari', value: '7d' },
  { label: '30 hari', value: '30d' },
  { label: '90 hari', value: '90d' }
]
const { data, status, refresh } = await useFetch('/api/reports/summary', { query: { range }, key: 'dashboard-summary' })

let timer: ReturnType<typeof setTimeout> | undefined
useRealtime((e) => {
  if (e.type === 'lead.updated' || e.type === 'conversation.updated' || e.type === 'followup.updated') {
    clearTimeout(timer)
    timer = setTimeout(() => refresh(), 1500)
  }
})
onBeforeUnmount(() => clearTimeout(timer))

const greeting = computed(() => {
  const h = Number(new Intl.DateTimeFormat('id-ID', { hour: 'numeric', hourCycle: 'h23', timeZone: 'Asia/Jakarta' }).format(new Date()))
  return h < 11 ? 'Selamat pagi' : h < 15 ? 'Selamat siang' : h < 18 ? 'Selamat sore' : 'Selamat malam'
})
const rangeLabel = computed(() => ranges.find(r => r.value === range.value)?.label ?? '')

function secondsLabel(s: number | null | undefined) {
  if (s == null) return '—'
  if (s < 60) return `${Math.round(s)} dtk`
  return durationLabel(s * 1000)
}

const leadDelta = computed(() => {
  const l = data.value?.leads
  if (!l) return null
  if (!l.previous) return l.current ? { text: 'baru', tone: 'up' as const } : null
  const pct = Math.round(((l.current - l.previous) / l.previous) * 100)
  return { text: `${pct > 0 ? '+' : ''}${pct}%`, tone: pct > 0 ? 'up' as const : pct < 0 ? 'down' as const : 'flat' as const }
})

const slaPct = computed(() => {
  const f = data.value?.frt
  return f?.responded ? Math.round((f.withinSla / f.responded) * 100) : null
})

const funnelItems = computed(() => (data.value?.funnel ?? []).map(s => ({
  key: s.id, label: s.name, n: s.n, sub: s.value ? fmtIdr(s.value) : undefined
})))
const sourceItems = computed(() => (data.value?.sources ?? []).map(s => ({
  key: s.source, label: sourceLabel(s.source), n: s.n, sub: s.won ? `${s.won} closing` : undefined
})))

const aiUsePct = computed(() => {
  const a = data.value?.ai
  return a?.drafts ? Math.round((a.used / a.drafts) * 100) : null
})
const fmtUsd = (v: number) => new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 2 }).format(v)
</script>

<template>
  <UDashboardPanel id="dashboard">
    <template #header>
      <UDashboardNavbar title="Dashboard">
        <template #leading>
          <UDashboardSidebarCollapse />
        </template>
        <template #right>
          <UColorModeButton />
        </template>
      </UDashboardNavbar>
      <UDashboardToolbar>
        <template #left>
          <UTabs
            v-model="range"
            :items="ranges"
            :content="false"
            size="xs"
            aria-label="Rentang waktu"
          />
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
      </UDashboardToolbar>
    </template>

    <template #body>
      <div class="space-y-1">
        <h2 class="text-xl font-semibold text-highlighted">
          {{ greeting }}, {{ user?.name }}
        </h2>
        <p class="text-muted text-sm">
          {{ user ? ROLE_LABEL[user.role] : '' }} · ringkasan {{ rangeLabel }} terakhir
        </p>
      </div>

      <div
        v-if="data"
        class="space-y-4"
      >
        <DashboardDailySummaryCard
          v-if="perms.can('reports:view_all')"
          :can-regenerate="perms.can('ai:manage')"
        />
        <div class="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <DashboardKpiTile
            label="Lead baru"
            icon="i-lucide-user-plus"
            :value="String(data.leads.current)"
            :delta="leadDelta"
            hint="vs periode sebelumnya"
            to="/leads"
          />
          <DashboardKpiTile
            label="Respons pertama (median)"
            icon="i-lucide-timer"
            :value="secondsLabel(data.frt.medianSeconds)"
            :hint="slaPct == null ? 'Belum ada percakapan dibalas' : `${slaPct}% dibalas ≤ ${data.frt.slaSeconds / 60} menit`"
          />
          <DashboardKpiTile
            label="Closing"
            icon="i-lucide-trophy"
            :value="String(data.leads.won)"
            :hint="fmtIdr(data.leads.wonValue)"
          />
          <DashboardKpiTile
            label="Perlu dibalas sekarang"
            icon="i-lucide-message-circle-warning"
            :value="String(data.now.waiting)"
            :hint="`${data.now.unassigned} belum diambil · ${data.now.overdueFollowups} follow-up terlambat`"
            to="/inbox"
          />
        </div>

        <div class="grid gap-4 lg:grid-cols-3 items-start">
          <UCard class="lg:col-span-2">
            <template #header>
              <p class="font-semibold text-highlighted">
                Lead baru per hari
              </p>
              <p class="text-xs text-muted">
                {{ rangeLabel }} terakhir · WIB
              </p>
            </template>
            <DashboardDailyBars
              :series="data.leads.series"
              :label="`Lead baru per hari, ${rangeLabel} terakhir`"
            />
          </UCard>

          <UCard>
            <template #header>
              <p class="font-semibold text-highlighted">
                Sumber lead
              </p>
            </template>
            <DashboardHBarList
              :items="sourceItems"
              label="Sumber lead"
            />
          </UCard>

          <UCard class="lg:col-span-2">
            <template #header>
              <p class="font-semibold text-highlighted">
                Posisi lead per tahap
              </p>
              <p class="text-xs text-muted">
                Lead yang masuk {{ rangeLabel }} terakhir, di pipeline utama
              </p>
            </template>
            <DashboardHBarList
              :items="funnelItems"
              label="Lead per tahap pipeline"
            />
          </UCard>

          <UCard v-if="data.ai">
            <template #header>
              <div class="flex items-center justify-between gap-2">
                <p class="font-semibold text-highlighted">
                  Asisten AI bulan ini
                </p>
                <UBadge
                  :color="data.ai.configured ? 'success' : 'neutral'"
                  variant="subtle"
                >
                  {{ data.ai.configured ? 'Aktif' : 'Belum dikonfigurasi' }}
                </UBadge>
              </div>
            </template>
            <dl class="grid grid-cols-2 gap-3 text-sm">
              <div>
                <dt class="text-muted">
                  Draf dibuat
                </dt>
                <dd class="text-lg font-semibold text-highlighted tabular-nums">
                  {{ data.ai.drafts }}
                </dd>
              </div>
              <div>
                <dt class="text-muted">
                  Dipakai CS
                </dt>
                <dd class="text-lg font-semibold text-highlighted tabular-nums">
                  {{ data.ai.used }}<span
                    v-if="aiUsePct != null"
                    class="text-xs text-muted font-normal"
                  > · {{ aiUsePct }}%</span>
                </dd>
              </div>
              <div>
                <dt class="text-muted">
                  Dialihkan ke CS
                </dt>
                <dd class="text-lg font-semibold text-highlighted tabular-nums">
                  {{ data.ai.handoffs }}
                </dd>
              </div>
              <div>
                <dt class="text-muted">
                  Lead dinilai
                </dt>
                <dd class="text-lg font-semibold text-highlighted tabular-nums">
                  {{ data.ai.scored }}
                </dd>
              </div>
            </dl>
            <div class="mt-4 space-y-1">
              <div class="flex justify-between text-xs">
                <span class="text-muted">Biaya</span>
                <span class="text-highlighted tabular-nums">{{ fmtUsd(data.ai.costUsd) }} / {{ fmtUsd(data.ai.budgetUsd) }}</span>
              </div>
              <UProgress
                :model-value="Math.min(100, data.ai.budgetUsd ? (data.ai.costUsd / data.ai.budgetUsd) * 100 : 0)"
                size="sm"
              />
            </div>
          </UCard>
        </div>
      </div>
      <div
        v-else
        class="grid gap-4 sm:grid-cols-2 xl:grid-cols-4"
      >
        <USkeleton
          v-for="i in 4"
          :key="i"
          class="h-24"
        />
      </div>
    </template>
  </UDashboardPanel>
</template>
