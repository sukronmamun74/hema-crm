<script setup lang="ts">
import { BOOKING_STATUS_LABEL, BOOKING_TRANSITIONS } from '#shared/schemas/booking'
import type { BookingStatus } from '#shared/schemas/booking'

definePageMeta({ permission: 'bookings:view' })
useSeoMeta({ title: 'Booking — HEMA CRM' })

const toast = useToast()
const { can } = usePermissions()
const DAYS = 7
const addDays = (d: string, n: number) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10)
const start = ref(dayKey(new Date()))
const end = computed(() => addDays(start.value, DAYS - 1))
const showClosed = ref(false)

const { data, refresh, status } = await useFetch('/api/bookings', { query: computed(() => ({ from: start.value, to: end.value })), key: 'bookings' })
const refreshThrottled = useThrottleFn(() => refresh(), 1500, true)
useRealtime(e => (e.type === 'booking.updated' || e.type === 'poll') && void refreshThrottled())

type Row = NonNullable<typeof data.value>['bookings'][number]
const STATUS_COLOR: Record<BookingStatus, 'warning' | 'success' | 'neutral' | 'info' | 'error'> = {
  pending: 'warning', confirmed: 'success', cancelled: 'neutral', done: 'info', no_show: 'error'
}
const ACTION_LABEL: Record<BookingStatus, string> = {
  pending: 'Menunggu', confirmed: 'Konfirmasi', cancelled: 'Batalkan', done: 'Tandai selesai', no_show: 'Tidak datang'
}

const days = computed(() => {
  const groups = new Map<string, Row[]>()
  for (let i = 0; i < DAYS; i++) groups.set(addDays(start.value, i), [])
  for (const b of data.value?.bookings ?? []) {
    if (!showClosed.value && (b.status === 'cancelled' || b.status === 'no_show')) continue
    groups.get(dayKey(b.slotStart))?.push(b)
  }
  return [...groups.entries()].map(([day, items]) => ({ day, items }))
})
const counts = computed(() => {
  const all = data.value?.bookings ?? []
  return { pending: all.filter(b => b.status === 'pending').length, confirmed: all.filter(b => b.status === 'confirmed').length }
})

const busy = ref('')
async function setStatus(b: Row, to: BookingStatus) {
  busy.value = b.id
  try {
    await $fetch(`/api/bookings/${b.id}`, { method: 'PATCH', body: { status: to } })
    toast.add({ title: `Booking: ${BOOKING_STATUS_LABEL[to]}`, color: 'success' })
    await refresh()
  } catch (err) {
    toast.add({ title: errorMessage(err), color: 'error' })
  } finally {
    busy.value = ''
  }
}
const actionsFor = (b: Row) => BOOKING_TRANSITIONS[b.status].map(to => ({
  label: ACTION_LABEL[to],
  onSelect: () => void setStatus(b, to)
}))

// --- New booking ---
const open = ref(false)
const form = reactive({ contactId: undefined as string | undefined, date: dayKey(new Date()), time: undefined as string | undefined, note: '' })
const contactQuery = ref('')
const { data: contacts, status: contactStatus } = await useFetch('/api/contacts', {
  query: computed(() => ({ q: contactQuery.value || undefined })), key: 'booking-contacts', lazy: true, immediate: false, watch: [contactQuery]
})
const contactItems = computed(() => (contacts.value?.items ?? []).map(c => ({ label: contactLabel({ name: c.name, phone: c.phoneE164 }), value: c.id })))
const { data: slots, status: slotStatus, execute: loadSlots } = await useFetch('/api/bookings/slots', {
  query: computed(() => ({ date: form.date })), key: 'booking-slots', lazy: true, immediate: false
})
watch(() => form.date, () => {
  form.time = undefined
  if (open.value && /^\d{4}-\d{2}-\d{2}$/.test(form.date)) void loadSlots()
})
let idemKey = ''
function openNew() {
  Object.assign(form, { contactId: undefined, date: dayKey(new Date()), time: undefined, note: '' })
  idemKey = crypto.randomUUID()
  open.value = true
  void loadSlots()
  contactQuery.value = ''
}
const saving = ref(false)
async function save() {
  if (!form.contactId || !form.time) return
  saving.value = true
  try {
    await $fetch('/api/bookings', {
      method: 'POST',
      headers: { 'Idempotency-Key': idemKey },
      body: { contactId: form.contactId, date: form.date, time: form.time, note: form.note || undefined }
    })
    toast.add({ title: 'Booking dibuat', color: 'success' })
    open.value = false
    if (form.date < start.value || form.date > end.value) start.value = form.date
    await refresh()
  } catch (err) {
    toast.add({ title: errorMessage(err), color: 'error' })
    // A different attempt after an error must not replay the failed key.
    idemKey = crypto.randomUUID()
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <div class="flex flex-1 min-w-0">
    <UDashboardPanel id="bookings">
      <template #header>
        <UDashboardNavbar title="Booking">
          <template #leading>
            <UDashboardSidebarCollapse />
          </template>
          <template #right>
            <UButton
              v-if="can('bookings:settings')"
              to="/settings/business#booking"
              label="Pengaturan"
              icon="i-lucide-settings-2"
              color="neutral"
              variant="outline"
            />
            <UButton
              v-if="can('bookings:manage')"
              label="Booking baru"
              icon="i-lucide-plus"
              @click="openNew"
            />
          </template>
        </UDashboardNavbar>
        <UDashboardToolbar>
          <template #left>
            <div class="flex items-center gap-1">
              <UButton
                icon="i-lucide-chevron-left"
                color="neutral"
                variant="ghost"
                aria-label="Minggu sebelumnya"
                @click="start = addDays(start, -DAYS)"
              />
              <UInput
                v-model="start"
                type="date"
                size="sm"
                aria-label="Mulai tanggal"
              />
              <UButton
                icon="i-lucide-chevron-right"
                color="neutral"
                variant="ghost"
                aria-label="Minggu berikutnya"
                @click="start = addDays(start, DAYS)"
              />
              <UButton
                label="Hari ini"
                color="neutral"
                variant="link"
                size="sm"
                @click="start = dayKey(new Date())"
              />
            </div>
          </template>
          <template #right>
            <div class="flex items-center gap-3 text-sm text-muted">
              <span>{{ counts.pending }} menunggu · {{ counts.confirmed }} terkonfirmasi</span>
              <USwitch
                v-model="showClosed"
                label="Tampilkan batal/tidak datang"
              />
            </div>
          </template>
        </UDashboardToolbar>
      </template>
      <template #body>
        <div class="w-full max-w-4xl mx-auto space-y-5">
          <div
            v-if="status === 'pending' && !data"
            class="space-y-2"
          >
            <USkeleton
              v-for="i in 4"
              :key="i"
              class="h-14 w-full"
            />
          </div>
          <section
            v-for="g in days"
            v-else
            :key="g.day"
          >
            <h2 class="text-sm font-semibold text-highlighted mb-2">
              {{ fmtDay(`${g.day}T05:00:00Z`) }}
            </h2>
            <p
              v-if="!g.items.length"
              class="text-sm text-dimmed"
            >
              Tidak ada booking.
            </p>
            <ul
              v-else
              class="divide-y divide-default rounded-md border border-default"
            >
              <li
                v-for="b in g.items"
                :key="b.id"
                class="flex flex-col sm:flex-row sm:items-center gap-3 p-3"
              >
                <div class="w-28 shrink-0 font-mono text-sm text-highlighted">
                  {{ fmtTime(b.slotStart) }}–{{ fmtTime(b.slotEnd) }}
                </div>
                <div class="min-w-0 flex-1">
                  <div class="flex flex-wrap items-center gap-2">
                    <NuxtLink
                      :to="`/contacts/${b.contactId}`"
                      class="text-sm font-medium text-highlighted hover:underline"
                    >
                      {{ contactLabel({ name: b.contactName, phone: b.contactPhone }) }}
                    </NuxtLink>
                    <UBadge
                      :label="BOOKING_STATUS_LABEL[b.status]"
                      :color="STATUS_COLOR[b.status]"
                      variant="subtle"
                      size="sm"
                    />
                    <UBadge
                      v-if="b.source === 'ai'"
                      label="Dibuat AI"
                      icon="i-lucide-sparkles"
                      color="primary"
                      variant="outline"
                      size="sm"
                    />
                  </div>
                  <p
                    v-if="b.note"
                    class="text-sm text-muted line-clamp-2"
                  >
                    {{ b.note }}
                  </p>
                </div>
                <div class="flex items-center gap-1 shrink-0">
                  <UButton
                    v-if="b.conversationId"
                    :to="`/inbox/${b.conversationId}`"
                    icon="i-lucide-message-circle"
                    color="neutral"
                    variant="ghost"
                    size="sm"
                    aria-label="Buka percakapan"
                  />
                  <UButton
                    v-if="b.status === 'pending' && can('bookings:manage')"
                    label="Konfirmasi"
                    size="sm"
                    :loading="busy === b.id"
                    @click="setStatus(b, 'confirmed')"
                  />
                  <UDropdownMenu
                    v-if="can('bookings:manage') && actionsFor(b).length"
                    :items="actionsFor(b)"
                  >
                    <UButton
                      icon="i-lucide-ellipsis-vertical"
                      color="neutral"
                      variant="ghost"
                      size="sm"
                      aria-label="Ubah status"
                    />
                  </UDropdownMenu>
                </div>
              </li>
            </ul>
          </section>
        </div>
      </template>
    </UDashboardPanel>

    <UModal
      v-model:open="open"
      title="Booking baru"
      description="Pilih kontak, tanggal, lalu jam yang masih tersedia."
    >
      <template #body>
        <div class="space-y-4">
          <UFormField
            label="Kontak"
            required
          >
            <UInputMenu
              v-model="form.contactId"
              v-model:search-term="contactQuery"
              :items="contactItems"
              value-key="value"
              :loading="contactStatus === 'pending'"
              ignore-filter
              placeholder="Cari nama, nomor, atau email"
              class="w-full"
            />
          </UFormField>
          <UFormField
            label="Tanggal"
            required
          >
            <UInput
              v-model="form.date"
              type="date"
              class="w-full"
            />
          </UFormField>
          <UFormField
            label="Jam"
            required
          >
            <USkeleton
              v-if="slotStatus === 'pending'"
              class="h-8 w-full"
            />
            <p
              v-else-if="slots && !slots.enabled"
              class="text-sm text-muted"
            >
              Booking belum diaktifkan di pengaturan.
            </p>
            <p
              v-else-if="!slots?.slots.length"
              class="text-sm text-muted"
            >
              Tidak ada jam tersedia pada tanggal ini.
            </p>
            <div
              v-else
              class="flex flex-wrap gap-2"
            >
              <UButton
                v-for="t in slots.slots"
                :key="t"
                :label="t"
                size="sm"
                :color="form.time === t ? 'primary' : 'neutral'"
                :variant="form.time === t ? 'solid' : 'outline'"
                @click="form.time = t"
              />
            </div>
          </UFormField>
          <UFormField
            label="Catatan"
            hint="Opsional, maks. 200 karakter"
          >
            <UTextarea
              v-model="form.note"
              :maxlength="200"
              :rows="2"
              class="w-full"
            />
          </UFormField>
        </div>
      </template>
      <template #footer>
        <div class="flex justify-end gap-2 w-full">
          <UButton
            label="Batal"
            color="neutral"
            variant="ghost"
            @click="open = false"
          />
          <UButton
            label="Simpan booking"
            :disabled="!form.contactId || !form.time"
            :loading="saving"
            @click="save"
          />
        </div>
      </template>
    </UModal>
  </div>
</template>
