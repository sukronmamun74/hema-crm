<script setup lang="ts">
definePageMeta({ permission: 'leads:view' })
useSeoMeta({ title: 'Follow-up — HEMA CRM' })

type Bucket = 'today' | 'overdue' | 'upcoming' | 'done'
const toast = useToast()
const { can } = usePermissions()
const bucket = ref<Bucket>('today')
const mine = ref(false)
const tabs = [
  { label: 'Hari ini', value: 'today', icon: 'i-lucide-calendar-check' },
  { label: 'Terlambat', value: 'overdue', icon: 'i-lucide-alarm-clock-off' },
  { label: 'Mendatang', value: 'upcoming', icon: 'i-lucide-calendar-clock' },
  { label: 'Selesai', value: 'done', icon: 'i-lucide-check-check' }
]
const { data, refresh, status } = await useFetch('/api/followups', { query: computed(() => ({ bucket: bucket.value, mine: mine.value || undefined })), key: 'followups' })
const refreshThrottled = useThrottleFn(() => refresh(), 1500, true)
useRealtime(e => (e.type === 'followup.updated' || e.type === 'lead.updated' || e.type === 'poll') && void refreshThrottled())
const now = ref(Date.now())
useIntervalFn(() => (now.value = Date.now()), 60_000)

async function act(id: string, body: Record<string, unknown>, msg: string) {
  try {
    await $fetch(`/api/followups/${id}`, { method: 'PATCH', body })
    toast.add({ title: msg, color: 'success' })
    await refresh()
  } catch (err) {
    toast.add({ title: errorMessage(err), color: 'error' })
  }
}
const resched = reactive({ id: '', dueAt: '' })
function openResched(id: string, dueAt: string) {
  resched.id = id
  resched.dueAt = toWibInput(new Date(Math.max(Date.now() + 3_600_000, new Date(dueAt).getTime())))
}
async function saveResched() {
  await act(resched.id, { action: 'reschedule', dueAt: fromWibInput(resched.dueAt) }, 'Dijadwal ulang')
  resched.id = ''
}
</script>

<template>
  <div class="flex flex-1 min-w-0">
    <UDashboardPanel id="followups">
      <template #header>
        <UDashboardNavbar title="Follow-up">
          <template #leading>
            <UDashboardSidebarCollapse />
          </template>
          <template #right>
            <UButton
              v-if="can('followup_rules:manage')"
              to="/settings/followup"
              label="Aturan otomatis"
              icon="i-lucide-workflow"
              color="neutral"
              variant="outline"
            />
          </template>
        </UDashboardNavbar>
        <UDashboardToolbar>
          <template #left>
            <UTabs
              v-model="bucket"
              :items="tabs"
              :content="false"
              variant="link"
              class="-mx-1"
              :ui="{ list: 'w-max' }"
            />
          </template>
          <template #right>
            <USwitch
              v-model="mine"
              label="Hanya milik saya"
            />
          </template>
        </UDashboardToolbar>
      </template>
      <template #body>
        <div class="w-full max-w-4xl mx-auto">
          <div
            v-if="status === 'pending' && !data"
            class="space-y-2"
          >
            <USkeleton
              v-for="i in 4"
              :key="i"
              class="h-16 w-full"
            />
          </div>
          <ul
            v-else
            class="divide-y divide-default rounded-md border border-default"
          >
            <li
              v-for="f in data?.items ?? []"
              :key="f.id"
              class="flex flex-col sm:flex-row sm:items-center gap-3 p-3"
            >
              <UIcon
                :name="f.kind === 'auto' ? 'i-lucide-send' : 'i-lucide-bell'"
                class="hidden sm:block size-5 shrink-0"
                :class="f.kind === 'auto' ? 'text-primary' : 'text-warning'"
              />
              <div class="min-w-0 flex-1">
                <div class="flex flex-wrap items-center gap-2">
                  <NuxtLink
                    :to="f.leadId ? `/leads?lead=${f.leadId}` : `/contacts/${f.contactId}`"
                    class="text-sm font-medium text-highlighted hover:underline"
                  >
                    {{ contactLabel({ name: f.contactName, phone: f.phone }) }}
                  </NuxtLink>
                  <UBadge
                    v-if="f.stageName"
                    :label="f.stageName"
                    color="neutral"
                    variant="subtle"
                    size="sm"
                  />
                  <UBadge
                    :label="f.kind === 'auto' ? 'Pesan otomatis' : 'Pengingat'"
                    :color="f.kind === 'auto' ? 'primary' : 'warning'"
                    variant="outline"
                    size="sm"
                  />
                  <UBadge
                    v-if="bucket === 'done'"
                    :label="FOLLOWUP_STATUS[f.status]?.label ?? f.status"
                    :color="FOLLOWUP_STATUS[f.status]?.color ?? 'neutral'"
                    variant="subtle"
                    size="sm"
                  />
                </div>
                <p class="text-sm text-muted line-clamp-2">
                  {{ f.message || f.note || f.leadTitle || '—' }}
                </p>
                <p class="text-xs mt-0.5">
                  <span :class="bucket === 'overdue' ? 'text-error' : 'text-muted'">
                    {{ fmtDateTime(f.dueAt) }}<template v-if="bucket !== 'done'"> · {{ dueLabel(f.dueAt, now) }}</template>
                  </span>
                  <span class="text-muted"> · {{ f.assigneeName ?? 'Belum ada penanggung jawab' }}</span>
                  <span
                    v-if="f.cancelReason"
                    class="text-muted"
                  > · {{ cancelReasonLabel(f.cancelReason) }}</span>
                </p>
              </div>
              <div
                v-if="f.status === 'scheduled' && can('leads:edit')"
                class="flex items-center gap-1 shrink-0"
              >
                <UButton
                  v-if="f.kind === 'reminder'"
                  label="Selesai"
                  icon="i-lucide-check"
                  size="xs"
                  @click="act(f.id, { action: 'done' }, 'Ditandai selesai')"
                />
                <UButton
                  label="Jadwal ulang"
                  icon="i-lucide-calendar-clock"
                  size="xs"
                  color="neutral"
                  variant="outline"
                  @click="openResched(f.id, f.dueAt)"
                />
                <UButton
                  icon="i-lucide-x"
                  size="xs"
                  color="neutral"
                  variant="ghost"
                  aria-label="Batalkan"
                  @click="act(f.id, { action: 'cancel' }, 'Dibatalkan')"
                />
              </div>
            </li>
            <li
              v-if="!data?.items.length"
              class="p-10 text-center"
            >
              <UIcon
                name="i-lucide-party-popper"
                class="size-8 text-dimmed"
              />
              <p class="text-sm text-muted mt-2">
                {{ bucket === 'overdue' ? 'Tidak ada yang terlambat. Mantap!' : bucket === 'done' ? 'Belum ada follow-up selesai (14 hari terakhir).' : 'Tidak ada follow-up di sini.' }}
              </p>
            </li>
          </ul>
        </div>
      </template>
    </UDashboardPanel>

    <UModal
      :open="!!resched.id"
      title="Jadwal ulang follow-up"
      @update:open="v => !v && (resched.id = '')"
    >
      <template #body>
        <UFormField
          label="Waktu baru (WIB)"
          hint="Pesan otomatis hanya dikirim 08.00–20.00"
        >
          <UInput
            v-model="resched.dueAt"
            type="datetime-local"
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
            @click="resched.id = ''"
          />
          <UButton
            label="Simpan"
            :disabled="!resched.dueAt"
            @click="saveResched"
          />
        </div>
      </template>
    </UModal>
  </div>
</template>
