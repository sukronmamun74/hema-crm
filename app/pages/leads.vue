<script setup lang="ts">
import type { TableColumn } from '@nuxt/ui'
import type { LeadItem, StageItem } from '~/components/leads/types'
import { stageColor } from '~/components/leads/types'

definePageMeta({ permission: 'leads:view' })
useSeoMeta({ title: 'Lead — HEMA CRM' })

const UBadge = resolveComponent('UBadge')
const UCheckbox = resolveComponent('UCheckbox')
const UButton = resolveComponent('UButton')

const route = useRoute()
const router = useRouter()
const toast = useToast()
const { can } = usePermissions()
const { user } = useUserSession()

const view = ref<'board' | 'table'>(route.query.view === 'table' ? 'table' : 'board')
const search = ref('')
const debounced = refDebounced(search, 300)
const owner = ref<string>('all')
const status = ref<'open' | 'won' | 'lost' | 'all'>('open')
const sort = ref<'created' | 'value' | 'score' | 'stage_age'>('created')
const dir = ref<'asc' | 'desc'>('desc')
const page = ref(1)
watch([debounced, owner, status, sort, dir, view], () => (page.value = 1))
watch(view, v => router.replace({ query: { ...route.query, view: v === 'table' ? 'table' : undefined } }))

const { data: pipelines } = await useFetch('/api/pipelines', { key: 'pipelines', default: () => [] })
const pipeline = computed(() => pipelines.value?.find(p => p.isDefault) ?? pipelines.value?.[0])
const stages = computed<StageItem[]>(() => (pipeline.value?.stages ?? []) as StageItem[])
const { data: members } = await useFetch('/api/members', { key: 'members', default: () => [] })

const query = computed(() => ({
  view: view.value,
  pipelineId: pipeline.value?.id,
  q: debounced.value || undefined,
  owner: owner.value === 'all' ? undefined : owner.value,
  status: view.value === 'table' ? status.value : undefined,
  sort: view.value === 'table' ? sort.value : undefined,
  dir: view.value === 'table' ? dir.value : undefined,
  page: view.value === 'table' ? page.value : undefined
}))
const { data, refresh, status: loadStatus } = await useFetch('/api/leads', { query, key: 'leads' })
const items = ref<LeadItem[]>([])
watch(data, d => (items.value = (d?.items ?? []) as LeadItem[]), { immediate: true })

const refreshThrottled = useThrottleFn(() => refresh(), 1500, true)
useRealtime((e) => {
  if (e.type === 'lead.updated' || e.type === 'followup.updated' || e.type === 'poll') void refreshThrottled()
})
const now = ref(Date.now())
useIntervalFn(() => (now.value = Date.now()), 60_000)

const ownerItems = computed(() => [
  { label: 'Semua penanggung jawab', value: 'all' },
  { label: 'Milik saya', value: 'me' },
  { label: 'Belum ada', value: 'none' },
  ...(members.value ?? []).filter(m => m.id !== user.value?.id).map(m => ({ label: m.name, value: m.id }))
])

// ---- Detail slideover (?lead=<id>) ----
const openLeadId = computed(() => (typeof route.query.lead === 'string' ? route.query.lead : null))
function openLead(id: string) {
  void router.push({ query: { ...route.query, lead: id } })
}
function closeLead() {
  const { lead: _lead, ...rest } = route.query
  void router.push({ query: rest })
}

// ---- Board: native drag & drop with optimistic update (FR-LEAD-03) ----
const editable = computed(() => can('leads:edit'))
const dragging = ref<string>()
const overStage = ref<string>()
const columns = computed(() => stages.value.map((s) => {
  const list = items.value.filter(l => l.stageId === s.id)
  return { stage: s, leads: list, total: list.reduce((a, l) => a + (l.valueIdr ?? 0), 0) }
}))

function onDragStart(e: DragEvent, id: string) {
  dragging.value = id
  e.dataTransfer?.setData('text/plain', id)
  if (e.dataTransfer) e.dataTransfer.effectAllowed = 'move'
}
function onDrop(stage: StageItem) {
  const id = dragging.value
  dragging.value = undefined
  overStage.value = undefined
  if (!id) return
  const lead = items.value.find(l => l.id === id)
  if (!lead || lead.stageId === stage.id) return
  if (stage.kind === 'lost') {
    lost.leadId = id
    lost.stageId = stage.id
    lost.reason = ''
    return
  }
  void move(lead, stage)
}
async function move(lead: LeadItem, stage: StageItem, lostReason?: string) {
  const prev = { stageId: lead.stageId, stageEnteredAt: lead.stageEnteredAt, status: lead.status }
  Object.assign(lead, { stageId: stage.id, stageEnteredAt: new Date().toISOString(), status: stage.kind })
  try {
    await $fetch(`/api/leads/${lead.id}`, { method: 'PATCH', body: { stageId: stage.id, lostReason } })
    toast.add({ title: `${lead.contactName || 'Lead'} → ${stage.name}`, color: 'success', duration: 2000 })
    void refreshThrottled()
    return true
  } catch (err) {
    Object.assign(lead, prev) // rollback
    toast.add({ title: errorMessage(err), color: 'error' })
    return false
  }
}
const BULK = '__bulk'
const lost = reactive({ leadId: '', stageId: '', reason: '' })
async function confirmLost() {
  if (lost.leadId === BULK) {
    await bulk({ action: 'move', stageId: lost.stageId, lostReason: lost.reason.trim() })
    lost.leadId = ''
    return
  }
  const lead = items.value.find(l => l.id === lost.leadId)
  const stage = stages.value.find(s => s.id === lost.stageId)
  if (lead && stage && await move(lead, stage, lost.reason.trim())) lost.leadId = ''
}

// ---- Table (FR-LEAD-06) ----
const selected = ref<string[]>([])
watch(data, () => (selected.value = selected.value.filter(id => items.value.some(l => l.id === id))))
const allSelected = computed(() => items.value.length > 0 && items.value.every(l => selected.value.includes(l.id)))
function toggleAll(v: boolean | 'indeterminate') {
  selected.value = v === true ? items.value.map(l => l.id) : []
}
function toggle(id: string, v: boolean | 'indeterminate') {
  selected.value = v === true ? [...selected.value, id] : selected.value.filter(x => x !== id)
}
function sortBy(key: typeof sort.value) {
  if (sort.value === key) dir.value = dir.value === 'desc' ? 'asc' : 'desc'
  else {
    sort.value = key
    dir.value = 'desc'
  }
}
const sortHeader = (label: string, key: typeof sort.value) => () => h(UButton, {
  label,
  color: 'neutral',
  variant: 'ghost',
  size: 'xs',
  class: '-mx-2',
  trailingIcon: sort.value === key ? (dir.value === 'desc' ? 'i-lucide-arrow-down' : 'i-lucide-arrow-up') : 'i-lucide-arrow-up-down',
  onClick: () => sortBy(key)
})
const stageById = computed(() => new Map(stages.value.map(s => [s.id, s])))
const tableColumns = computed<TableColumn<LeadItem>[]>(() => [
  ...(can('leads:bulk')
    ? [{
        id: 'select',
        header: () => h(UCheckbox, { 'modelValue': allSelected.value, 'onUpdate:modelValue': toggleAll, 'aria-label': 'Pilih semua' }),
        cell: ({ row }: { row: { original: LeadItem } }) => h(UCheckbox, {
          'modelValue': selected.value.includes(row.original.id),
          'onUpdate:modelValue': (v: boolean | 'indeterminate') => toggle(row.original.id, v),
          'aria-label': 'Pilih baris',
          'onClick': (e: Event) => e.stopPropagation()
        })
      }]
    : []),
  {
    id: 'contact',
    header: 'Pelanggan',
    cell: ({ row }) => h('div', { class: 'min-w-0' }, [
      h('p', { class: 'font-medium text-highlighted truncate' }, row.original.contactName || fmtPhone(row.original.phone)),
      h('p', { class: 'text-xs text-muted truncate' }, row.original.title || row.original.product || fmtPhone(row.original.phone))
    ])
  },
  {
    id: 'stage',
    header: 'Tahap',
    cell: ({ row }) => {
      const s = stageById.value.get(row.original.stageId)
      return h(UBadge, { label: s?.name ?? '—', color: stageColor(s?.color ?? 'neutral'), variant: 'subtle' })
    }
  },
  { id: 'value', header: sortHeader('Nilai', 'value'), cell: ({ row }) => h('span', { class: 'tabular-nums' }, fmtIdr(row.original.valueIdr)) },
  { id: 'score', header: sortHeader('Skor', 'score'), cell: ({ row }) => h('span', { class: 'tabular-nums' }, row.original.score ?? '—') },
  { id: 'owner', header: 'Penanggung jawab', cell: ({ row }) => row.original.ownerName ?? h('span', { class: 'text-muted' }, 'Belum ada') },
  { id: 'source', header: 'Sumber', cell: ({ row }) => sourceLabel(row.original.source) },
  { id: 'stage_age', header: sortHeader('Lama di tahap', 'stage_age'), cell: ({ row }) => durationLabel(now.value - new Date(row.original.stageEnteredAt).getTime()) },
  {
    id: 'followup',
    header: 'Follow-up',
    cell: ({ row }) => row.original.nextFollowupAt
      ? h('span', { class: new Date(row.original.nextFollowupAt).getTime() < now.value ? 'text-error' : 'text-info' }, dueLabel(row.original.nextFollowupAt, now.value))
      : h('span', { class: 'text-muted' }, '—')
  },
  { id: 'created', header: sortHeader('Masuk', 'created'), cell: ({ row }) => fmtListTime(row.original.createdAt) }
])

// ---- Bulk actions (SEC-LEAD-1 enforced on the server) ----
const bulkOwner = ref<string>()
const bulkStage = ref<string>()
const bulkTag = ref('')
const bulkOwnerItems = computed(() => [{ label: 'Kosongkan', value: '__none' }, ...(members.value ?? []).map(m => ({ label: m.name, value: m.id }))])
async function bulk(body: Record<string, unknown>) {
  try {
    const r = await $fetch('/api/leads/bulk', { method: 'POST', body: { ids: selected.value, ...body } })
    toast.add({ title: `${r.updated} lead diperbarui`, color: 'success' })
    selected.value = []
    bulkOwner.value = bulkStage.value = undefined
    bulkTag.value = ''
    await refresh()
  } catch (err) {
    toast.add({ title: errorMessage(err), color: 'error' })
  }
}
function bulkMove(stageId: string) {
  const s = stageById.value.get(stageId)
  if (s?.kind === 'lost') {
    Object.assign(lost, { leadId: BULK, stageId, reason: '' })
    return
  }
  return bulk({ action: 'move', stageId })
}

const newOpen = ref(false)
function onCreated(id: string) {
  void refresh()
  openLead(id)
}
const openTotal = computed(() => items.value.filter(l => l.status === 'open').reduce((a, l) => a + (l.valueIdr ?? 0), 0))
</script>

<template>
  <div class="flex flex-1 min-w-0">
    <UDashboardPanel id="leads">
      <template #header>
        <UDashboardNavbar :title="pipeline?.name ? `Lead · ${pipeline.name}` : 'Lead'">
          <template #leading>
            <UDashboardSidebarCollapse />
          </template>
          <template #trailing>
            <UBadge
              v-if="data"
              :label="String(data.total)"
              variant="subtle"
            />
          </template>
          <template #right>
            <UButton
              v-if="editable"
              label="Lead baru"
              icon="i-lucide-plus"
              @click="newOpen = true"
            />
          </template>
        </UDashboardNavbar>
        <UDashboardToolbar>
          <template #left>
            <UInput
              v-model="search"
              icon="i-lucide-search"
              placeholder="Cari nama, nomor, judul…"
              class="w-56 lg:w-72"
              aria-label="Cari lead"
            />
            <USelect
              v-model="owner"
              :items="ownerItems"
              class="w-48"
              aria-label="Filter penanggung jawab"
            />
            <USelect
              v-if="view === 'table'"
              v-model="status"
              :items="[{ label: 'Terbuka', value: 'open' }, { label: 'Closing', value: 'won' }, { label: 'Gagal', value: 'lost' }, { label: 'Semua status', value: 'all' }]"
              class="w-36"
              aria-label="Filter status"
            />
          </template>
          <template #right>
            <span
              v-if="view === 'board' && openTotal"
              class="hidden md:inline text-sm text-muted tabular-nums"
            >Potensi {{ fmtIdr(openTotal) }}</span>
            <UTabs
              v-model="view"
              :items="[{ label: 'Papan', value: 'board', icon: 'i-lucide-kanban' }, { label: 'Tabel', value: 'table', icon: 'i-lucide-table' }]"
              :content="false"
              size="xs"
            />
          </template>
        </UDashboardToolbar>
      </template>

      <template #body>
        <!-- Board -->
        <div
          v-if="view === 'board'"
          class="flex gap-3 h-full overflow-x-auto pb-2 -mx-2 px-2"
        >
          <section
            v-for="col in columns"
            :key="col.stage.id"
            class="w-72 shrink-0 flex flex-col rounded-lg bg-elevated/50 border transition-colors"
            :class="overStage === col.stage.id ? 'border-primary bg-primary/5' : 'border-transparent'"
            :aria-label="`Tahap ${col.stage.name}`"
            @dragover.prevent="overStage = col.stage.id"
            @dragleave="overStage === col.stage.id && (overStage = undefined)"
            @drop.prevent="onDrop(col.stage)"
          >
            <header class="flex items-center justify-between gap-2 px-3 pt-3 pb-2">
              <div class="flex items-center gap-2 min-w-0">
                <UBadge
                  :label="col.stage.name"
                  :color="stageColor(col.stage.color)"
                  variant="subtle"
                />
                <span class="text-xs text-muted tabular-nums">{{ col.leads.length }}</span>
              </div>
              <span
                v-if="col.total"
                class="text-xs text-muted tabular-nums truncate"
              >{{ fmtIdr(col.total) }}</span>
            </header>
            <div class="flex-1 overflow-y-auto px-2 pb-2 space-y-2 min-h-24">
              <LeadsLeadCard
                v-for="l in col.leads"
                :key="l.id"
                :lead="l"
                :now="now"
                :draggable="editable"
                :class="dragging === l.id ? 'opacity-50' : ''"
                @open="openLead"
                @dragstart="onDragStart($event, l.id)"
                @dragend="dragging = undefined; overStage = undefined"
              />
              <p
                v-if="!col.leads.length"
                class="text-xs text-dimmed text-center py-6"
              >
                {{ col.stage.kind === 'open' ? 'Kosong' : 'Belum ada (30 hari)' }}
              </p>
            </div>
          </section>
          <div
            v-if="!columns.length && loadStatus !== 'pending'"
            class="m-auto text-center text-muted"
          >
            Belum ada pipeline.
          </div>
        </div>

        <!-- Table -->
        <div
          v-else
          class="space-y-3"
        >
          <div
            v-if="selected.length"
            class="flex flex-wrap items-center gap-2 rounded-md border border-default bg-elevated/50 p-2"
          >
            <span class="text-sm font-medium px-1">{{ selected.length }} dipilih</span>
            <USelect
              v-model="bulkOwner"
              :items="bulkOwnerItems"
              placeholder="Ganti penanggung jawab"
              size="sm"
              class="w-52"
              @update:model-value="v => v && bulk({ action: 'assign', ownerId: v === '__none' ? null : v })"
            />
            <USelect
              v-model="bulkStage"
              :items="stages.map(s => ({ label: s.name, value: s.id }))"
              placeholder="Pindah tahap"
              size="sm"
              class="w-40"
              @update:model-value="v => v && bulkMove(v as string)"
            />
            <UInput
              v-model="bulkTag"
              placeholder="Tambah tag"
              size="sm"
              class="w-36"
              @keydown.enter="bulkTag.trim() && bulk({ action: 'tag', tag: bulkTag.trim() })"
            />
            <UButton
              label="Batal pilih"
              color="neutral"
              variant="ghost"
              size="sm"
              @click="selected = []"
            />
          </div>
          <UTable
            :data="items"
            :columns="tableColumns"
            :loading="loadStatus === 'pending'"
            class="rounded-md border border-default"
            :ui="{ tr: 'cursor-pointer', td: 'whitespace-nowrap' }"
            @select="(_e: Event, row: { original: LeadItem }) => openLead(row.original.id)"
          >
            <template #empty>
              <p class="text-muted py-6">
                Tidak ada lead yang cocok.
              </p>
            </template>
          </UTable>
          <div
            v-if="data && data.total > data.pageSize"
            class="flex justify-end"
          >
            <UPagination
              v-model:page="page"
              :total="data.total"
              :items-per-page="data.pageSize"
            />
          </div>
        </div>
      </template>
    </UDashboardPanel>

    <LeadsLeadSlideover
      :lead-id="openLeadId"
      :stages="stages"
      @close="closeLead"
      @changed="refreshThrottled"
    />
    <LeadsNewLeadModal
      v-model:open="newOpen"
      :stages="stages"
      @created="onCreated"
    />
    <UModal
      :open="!!lost.leadId"
      title="Tandai lead gagal"
      description="Alasan membantu tim memperbaiki penjualan berikutnya."
      @update:open="v => !v && (lost.leadId = '', bulkStage = undefined)"
    >
      <template #body>
        <UFormField
          label="Alasan"
          required
        >
          <UTextarea
            v-model="lost.reason"
            :rows="3"
            placeholder="mis. Harga tidak cocok, pilih kompetitor"
            autofocus
            class="w-full"
          />
        </UFormField>
      </template>
      <template #footer>
        <div class="flex justify-end gap-2 w-full">
          <UButton
            label="Batal"
            color="neutral"
            variant="ghost"
            @click="lost.leadId = ''"
          />
          <UButton
            label="Tandai gagal"
            color="error"
            :disabled="lost.reason.trim().length < 3"
            @click="confirmLost"
          />
        </div>
      </template>
    </UModal>
  </div>
</template>
