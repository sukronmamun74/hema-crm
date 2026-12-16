<script setup lang="ts">
definePageMeta({ permission: 'inbox:view' })
useSeoMeta({ title: 'Inbox — HEMA CRM' })

type Filter = 'all' | 'mine' | 'unassigned' | 'waiting' | 'closed'
const route = useRoute()
const filter = ref<Filter>('all')
const search = ref('')
const debounced = refDebounced(search, 300)
const tabs = [
  { label: 'Semua', value: 'all' },
  { label: 'Saya', value: 'mine' },
  { label: 'Belum diambil', value: 'unassigned' },
  { label: 'Menunggu', value: 'waiting' },
  { label: 'Selesai', value: 'closed' }
]

const query = computed(() => ({ filter: filter.value, q: debounced.value || undefined }))
const { data, refresh, status } = await useFetch('/api/conversations', { query, key: 'inbox-list' })
const extra = ref<NonNullable<typeof data.value>['items']>([])
const nextCursor = ref<string | null>(null)
watch(data, (d) => {
  extra.value = []
  nextCursor.value = d?.nextCursor ?? null
}, { immediate: true })
const items = computed(() => [...(data.value?.items ?? []), ...extra.value])

async function loadMore() {
  if (!nextCursor.value) return
  const page = await $fetch('/api/conversations', { query: { ...query.value, cursor: nextCursor.value } })
  extra.value.push(...page.items)
  nextCursor.value = page.nextCursor
}

const refreshList = useThrottleFn(() => refresh(), 1000, true)
const { connected } = useRealtime((e) => {
  if (e.type !== 'lead.updated' && e.type !== 'followup.updated' && e.type !== 'ai.draft') void refreshList()
})

// Re-render SLA badges every 30 s.
const now = ref(Date.now())
useIntervalFn(() => (now.value = Date.now()), 30_000)
const selectedId = computed(() => route.params.id as string | undefined)
</script>

<template>
  <div class="flex flex-1 min-w-0">
    <UDashboardPanel
      id="inbox-list"
      :default-size="28"
      :min-size="22"
      :max-size="38"
      resizable
      :class="selectedId ? 'hidden lg:flex' : ''"
    >
      <template #header>
        <UDashboardNavbar title="Inbox">
          <template #leading>
            <UDashboardSidebarCollapse />
          </template>
          <template #trailing>
            <UBadge
              :label="String(items.length)"
              variant="subtle"
            />
          </template>
          <template #right>
            <UTooltip :text="connected ? 'Realtime aktif' : 'Memperbarui tiap 15 detik'">
              <span
                class="size-2 rounded-full"
                :class="connected ? 'bg-success' : 'bg-warning'"
              />
            </UTooltip>
          </template>
        </UDashboardNavbar>
        <div class="px-4 py-2 space-y-2 border-b border-default">
          <UInput
            v-model="search"
            icon="i-lucide-search"
            placeholder="Cari nama atau nomor…"
            class="w-full"
            aria-label="Cari percakapan"
          />
          <UTabs
            v-model="filter"
            :items="tabs"
            :content="false"
            size="xs"
            variant="link"
            :ui="{ list: 'w-max', trigger: 'shrink-0' }"
            class="overflow-x-auto -mx-1"
          />
        </div>
      </template>

      <template #body>
        <div
          v-if="!items.length && status !== 'pending'"
          class="py-12"
        >
          <UEmpty
            icon="i-lucide-inbox"
            title="Belum ada percakapan"
            :description="filter === 'all' ? 'Pesan WhatsApp yang masuk akan muncul di sini.' : 'Tidak ada percakapan untuk filter ini.'"
          />
        </div>
        <div class="-mx-4 sm:-mx-6 -my-4 sm:-my-6 divide-y divide-default">
          <InboxConversationItem
            v-for="c in items"
            :key="c.id"
            :item="c"
            :now="now"
            :active="c.id === selectedId"
          />
          <div
            v-if="nextCursor"
            class="p-3 text-center"
          >
            <UButton
              variant="ghost"
              color="neutral"
              @click="loadMore"
            >
              Muat lebih banyak
            </UButton>
          </div>
        </div>
      </template>
    </UDashboardPanel>

    <NuxtPage />
  </div>
</template>
