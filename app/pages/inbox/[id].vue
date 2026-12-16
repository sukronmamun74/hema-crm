<script setup lang="ts">
const route = useRoute()
const toast = useToast()
const { user } = useUserSession()
const { can } = usePermissions()
const id = computed(() => route.params.id as string)

const { data: detail, refresh: refreshDetail, error } = await useFetch(() => `/api/conversations/${id.value}`, { key: `conv-${id.value}` })
const { data: page, refresh: refreshMessages } = await useFetch(() => `/api/conversations/${id.value}/messages`, { key: `msgs-${id.value}` })
const { data: members } = await useFetch('/api/members', { key: 'members', default: () => [] })

const older = ref<NonNullable<typeof page.value>['items']>([])
const hasMore = ref(false)
watch(page, (p) => {
  hasMore.value = p?.hasMore ?? false
}, { immediate: true })
watch(id, () => (older.value = []))
const messages = computed(() => [...older.value, ...(page.value?.items ?? [])])

const scroller = useTemplateRef<HTMLElement>('scroller')
function scrollToBottom() {
  nextTick(() => scroller.value?.scrollTo({ top: scroller.value.scrollHeight }))
}
watch(() => page.value?.items.at(-1)?.id, scrollToBottom, { immediate: true })

async function loadOlder() {
  const first = messages.value[0]
  if (!first) return
  const prevHeight = scroller.value?.scrollHeight ?? 0
  const res = await $fetch(`/api/conversations/${id.value}/messages`, { query: { before: first.createdAt } })
  older.value = [...res.items, ...older.value]
  hasMore.value = res.hasMore
  nextTick(() => scroller.value && (scroller.value.scrollTop = scroller.value.scrollHeight - prevHeight))
}

async function markRead() {
  if (!detail.value?.conversation.unreadCount) return
  await $fetch(`/api/conversations/${id.value}/read`, { method: 'POST' }).catch(() => {})
  await refreshNuxtData('inbox-list')
}
onMounted(markRead)
watch(id, markRead)

useRealtime((e) => {
  if (e.type === 'poll' || e.conversationId === id.value) {
    void refreshMessages()
    void refreshDetail()
  }
})

const conv = computed(() => detail.value?.conversation)
const contact = computed(() => detail.value?.contact)
const now = ref(Date.now())
useIntervalFn(() => (now.value = Date.now()), 30_000)
const windowOpen = computed(() => conv.value?.channel === 'webchat' || (!!conv.value?.lastInboundAt && now.value - new Date(conv.value.lastInboundAt).getTime() < 24 * 3600_000))

async function update(body: Record<string, unknown>, okMsg: string) {
  try {
    await $fetch(`/api/conversations/${id.value}`, { method: 'PATCH', body })
    toast.add({ title: okMsg, color: 'success' })
    await refreshDetail()
  } catch (err) {
    toast.add({ title: errorMessage(err), color: 'error' })
  }
}

const assigneeItems = computed(() => [
  { label: 'Belum di-assign', value: '__none' },
  ...(members.value ?? []).map(m => ({ label: m.id === user.value?.id ? `${m.name} (saya)` : m.name, value: m.id }))
])
const assignee = computed({
  get: () => conv.value?.assigneeId ?? '__none',
  set: v => update({ assigneeId: v === '__none' ? null : v }, 'Percakapan dipindahkan')
})
const MODES = [
  { label: 'Manusia', value: 'human', icon: 'i-lucide-user' },
  { label: 'AI bantu (draf)', value: 'assist', icon: 'i-lucide-sparkles' },
  { label: 'AI otomatis', value: 'ai', icon: 'i-lucide-bot' }
]
const mode = computed({
  get: () => conv.value?.mode ?? 'assist',
  set: v => update({ mode: v }, 'Mode diubah')
})
const showPanel = ref(true)

// Group messages by day for separators.
const groups = computed(() => {
  const out: { key: string, label: string, items: typeof messages.value }[] = []
  for (const m of messages.value) {
    const k = dayKey(m.createdAt)
    let g = out.at(-1)
    if (!g || g.key !== k) out.push(g = { key: k, label: fmtDay(m.createdAt), items: [] })
    g.items.push(m)
  }
  return out
})
</script>

<template>
  <UDashboardPanel
    id="inbox-thread"
    :ui="{ body: 'p-0 sm:p-0' }"
  >
    <template #header>
      <UDashboardNavbar :toggle="false">
        <template #leading>
          <UButton
            to="/inbox"
            icon="i-lucide-arrow-left"
            color="neutral"
            variant="ghost"
            class="lg:hidden"
            aria-label="Kembali ke daftar"
          />
          <div
            v-if="contact"
            class="min-w-0"
          >
            <p class="font-semibold text-highlighted truncate">
              {{ contactLabel(contact) }}
            </p>
            <p class="text-xs text-muted truncate">
              {{ fmtPhone(contact.phone) }}
            </p>
          </div>
        </template>
        <template #right>
          <template v-if="conv">
            <USelect
              v-model="assignee"
              :items="assigneeItems"
              :disabled="!can('inbox:assign') && !!conv.assigneeId && conv.assigneeId !== user?.id"
              size="sm"
              icon="i-lucide-user-round"
              class="w-44 hidden md:flex"
              aria-label="Ditangani oleh"
            />
            <USelect
              v-model="mode"
              :items="MODES"
              size="sm"
              class="w-40 hidden xl:flex"
              aria-label="Mode percakapan"
            />
            <UButton
              v-if="conv.status === 'open'"
              icon="i-lucide-circle-check"
              color="neutral"
              variant="outline"
              size="sm"
              @click="update({ status: 'closed' }, 'Ditandai selesai')"
            >
              <span class="hidden sm:inline">Selesai</span>
            </UButton>
            <UButton
              v-else
              icon="i-lucide-rotate-ccw"
              color="neutral"
              variant="outline"
              size="sm"
              @click="update({ status: 'open' }, 'Dibuka lagi')"
            >
              <span class="hidden sm:inline">Buka lagi</span>
            </UButton>
            <UButton
              icon="i-lucide-panel-right"
              color="neutral"
              variant="ghost"
              class="hidden 2xl:inline-flex"
              :aria-pressed="showPanel"
              aria-label="Tampilkan profil"
              @click="showPanel = !showPanel"
            />
          </template>
        </template>
      </UDashboardNavbar>
    </template>

    <template #body>
      <div
        v-if="error"
        class="flex flex-1 items-center justify-center"
      >
        <UEmpty
          icon="i-lucide-message-square-off"
          title="Percakapan tidak ditemukan"
          description="Mungkin sudah dipindahkan ke anggota lain."
        />
      </div>
      <div
        v-else
        class="flex flex-1 min-h-0"
      >
        <div class="flex flex-col flex-1 min-w-0">
          <div
            ref="scroller"
            class="flex-1 overflow-y-auto px-3 sm:px-6 py-4 space-y-2"
          >
            <div
              v-if="hasMore"
              class="text-center"
            >
              <UButton
                size="xs"
                variant="ghost"
                color="neutral"
                @click="loadOlder"
              >
                Muat pesan sebelumnya
              </UButton>
            </div>
            <template
              v-for="g in groups"
              :key="g.key"
            >
              <div class="flex justify-center py-2">
                <span class="text-xs text-muted bg-elevated rounded-full px-3 py-0.5">{{ g.label }}</span>
              </div>
              <InboxMessageBubble
                v-for="m in g.items"
                :key="m.id"
                :message="m"
              />
            </template>
          </div>
          <InboxComposer
            v-if="conv && contact"
            :conversation-id="conv.id"
            :window-open="windowOpen"
            :opted-out="!!contact.optOutAt"
            :contact-name="contact.name"
            :channel="conv.channel"
            @sent="refreshMessages().then(scrollToBottom)"
          />
        </div>
        <InboxContactPanel
          v-if="detail && showPanel"
          :detail="detail"
          class="hidden 2xl:flex"
          @changed="refreshDetail"
        />
      </div>
    </template>
  </UDashboardPanel>
</template>
