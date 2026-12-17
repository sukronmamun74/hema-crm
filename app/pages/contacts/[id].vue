<script setup lang="ts">
definePageMeta({ permission: 'leads:view' })

const route = useRoute()
const toast = useToast()
const { can } = usePermissions()
const id = computed(() => route.params.id as string)
const { data, error, refresh } = await useFetch(() => `/api/contacts/${id.value}`, { key: `contact-${id.value}` })
if (error.value?.statusCode === 404) throw createError({ statusCode: 404, statusMessage: 'Kontak tidak ditemukan', fatal: true })
useSeoMeta({ title: () => `${data.value ? contactLabel({ name: data.value.contact.name, phone: data.value.contact.phoneE164 }) : 'Kontak'} — HEMA CRM` })

const tab = ref('summary')
const tabs = computed(() => [
  { label: 'Ringkasan', value: 'summary', icon: 'i-lucide-user' },
  { label: `Percakapan (${data.value?.conversations.length ?? 0})`, value: 'conversations', icon: 'i-lucide-message-circle' },
  { label: `Lead (${data.value?.leads.length ?? 0})`, value: 'leads', icon: 'i-lucide-target' },
  { label: `Follow-up (${data.value?.followups.length ?? 0})`, value: 'followups', icon: 'i-lucide-alarm-clock' },
  { label: 'Aktivitas', value: 'activity', icon: 'i-lucide-history' }
])

const editing = ref(false)
const form = reactive({ name: '', email: '', tags: [] as string[], notes: '' })
function startEdit() {
  if (!data.value) return
  const c = data.value.contact
  Object.assign(form, { name: c.name ?? '', email: c.email ?? '', tags: [...c.tags], notes: c.notes ?? '' })
  editing.value = true
}
async function save() {
  try {
    await $fetch(`/api/contacts/${id.value}`, {
      method: 'PATCH',
      body: { name: form.name.trim() || null, email: form.email.trim() || null, tags: form.tags, notes: form.notes.trim() || null }
    })
    editing.value = false
    toast.add({ title: 'Kontak disimpan', color: 'success' })
    await refresh()
  } catch (err) {
    toast.add({ title: errorMessage(err), color: 'error' })
  }
}
const openLead = computed(() => data.value?.leads.find(l => l.status === 'open'))
const latestConv = computed(() => data.value?.conversations[0])
// FR-CONT-03: duplicate suggestions and merge (supervisor and above).
const { data: dupes, refresh: refreshDupes } = useFetch(() => `/api/contacts/${id.value}/duplicates`, {
  key: `contact-dupes-${id.value}`, lazy: true, default: () => [], immediate: can('contacts:merge')
})
const mergeFrom = ref<{ id: string, name: string | null, phoneE164: string | null }>()
const merging = ref(false)
async function confirmMerge() {
  if (!mergeFrom.value) return
  merging.value = true
  try {
    await $fetch(`/api/contacts/${id.value}/merge`, { method: 'POST', body: { sourceId: mergeFrom.value.id } })
    toast.add({ title: 'Kontak digabung', color: 'success' })
    mergeFrom.value = undefined
    await Promise.all([refresh(), refreshDupes()])
  } catch (err) {
    toast.add({ title: errorMessage(err), color: 'error' })
  } finally {
    merging.value = false
  }
}

// FR-CONT-06: owner-only anonymization (UU PDP), confirmed by typing HAPUS.
const anonOpen = ref(false)
const anonConfirm = ref('')
const anonPin = ref<number[]>([])
async function anonymize() {
  try {
    await $fetch(`/api/contacts/${id.value}/anonymize`, { method: 'POST', body: { confirm: anonConfirm.value, totpCode: anonPin.value.join('') } })
    anonOpen.value = false
    anonConfirm.value = ''
    anonPin.value = []
    toast.add({ title: 'Data pribadi kontak sudah dihapus', color: 'success' })
    await refresh()
  } catch (err) {
    anonPin.value = []
    toast.add({ title: errorMessage(err), color: 'error' })
  }
}
const leadStatus = (s: string) => (s === 'won' ? { label: 'Closing', color: 'success' as const } : s === 'lost' ? { label: 'Gagal', color: 'error' as const } : { label: 'Terbuka', color: 'info' as const })
</script>

<template>
  <UDashboardPanel id="contact">
    <template #header>
      <UDashboardNavbar :title="data ? contactLabel({ name: data.contact.name, phone: data.contact.phoneE164 }) : 'Kontak'">
        <template #leading>
          <UButton
            icon="i-lucide-arrow-left"
            color="neutral"
            variant="ghost"
            to="/contacts"
            aria-label="Kembali ke daftar kontak"
          />
        </template>
        <template #right>
          <UButton
            v-if="latestConv"
            :to="`/inbox/${latestConv.id}`"
            label="Buka chat"
            icon="i-lucide-message-circle"
            color="neutral"
            variant="outline"
          />
          <UButton
            v-if="openLead"
            :to="`/leads?lead=${openLead.id}`"
            label="Lead aktif"
            icon="i-lucide-target"
            color="neutral"
            variant="outline"
          />
        </template>
      </UDashboardNavbar>
      <UDashboardToolbar>
        <UTabs
          v-model="tab"
          :items="tabs"
          :content="false"
          variant="link"
          class="-mx-1"
          :ui="{ list: 'w-max' }"
        />
      </UDashboardToolbar>
    </template>

    <template #body>
      <div
        v-if="data"
        class="w-full max-w-4xl mx-auto"
      >
        <!-- Ringkasan -->
        <div
          v-if="tab === 'summary'"
          class="grid gap-4 md:grid-cols-3"
        >
          <UCard class="md:col-span-2">
            <template #header>
              <div class="flex items-center justify-between">
                <h2 class="font-semibold text-highlighted">
                  Profil
                </h2>
                <UButton
                  v-if="can('leads:edit') && !editing && !data.contact.anonymizedAt"
                  label="Ubah"
                  icon="i-lucide-pencil"
                  size="xs"
                  color="neutral"
                  variant="outline"
                  @click="startEdit"
                />
              </div>
            </template>
            <form
              v-if="editing"
              class="space-y-3"
              @submit.prevent="save"
            >
              <div class="grid grid-cols-2 gap-3">
                <UFormField label="Nama">
                  <UInput
                    v-model="form.name"
                    class="w-full"
                  />
                </UFormField>
                <UFormField label="Email">
                  <UInput
                    v-model="form.email"
                    type="email"
                    class="w-full"
                  />
                </UFormField>
              </div>
              <UFormField label="Tag">
                <UInputTags
                  v-model="form.tags"
                  class="w-full"
                />
              </UFormField>
              <UFormField label="Catatan">
                <UTextarea
                  v-model="form.notes"
                  :rows="3"
                  class="w-full"
                />
              </UFormField>
              <div class="flex justify-end gap-2">
                <UButton
                  label="Batal"
                  color="neutral"
                  variant="ghost"
                  @click="editing = false"
                />
                <UButton
                  type="submit"
                  label="Simpan"
                />
              </div>
            </form>
            <dl
              v-else
              class="grid grid-cols-[8rem_1fr] gap-y-2 text-sm"
            >
              <dt class="text-muted">
                WhatsApp
              </dt>
              <dd class="text-default tabular-nums">
                {{ fmtPhone(data.contact.phoneE164) || '—' }}
              </dd>
              <dt class="text-muted">
                Email
              </dt>
              <dd class="text-default">
                {{ data.contact.email || '—' }}
              </dd>
              <dt class="text-muted">
                Tag
              </dt>
              <dd class="flex flex-wrap gap-1">
                <UBadge
                  v-for="t in data.contact.tags"
                  :key="t"
                  :label="t"
                  color="neutral"
                  variant="soft"
                  size="sm"
                />
                <span
                  v-if="!data.contact.tags.length"
                  class="text-muted"
                >—</span>
              </dd>
              <dt class="text-muted">
                Catatan
              </dt>
              <dd class="text-default whitespace-pre-line">
                {{ data.contact.notes || '—' }}
              </dd>
              <dt class="text-muted">
                Ditambahkan
              </dt>
              <dd class="text-default">
                {{ fmtDateTime(data.contact.createdAt) }}
              </dd>
            </dl>
          </UCard>
          <UCard>
            <template #header>
              <h2 class="font-semibold text-highlighted">
                Persetujuan
              </h2>
            </template>
            <div class="space-y-3 text-sm">
              <div class="flex items-center justify-between">
                <span class="text-muted">Opt-in</span>
                <span>{{ data.contact.optInAt ? fmtDateTime(data.contact.optInAt) : '—' }}</span>
              </div>
              <div class="flex items-center justify-between">
                <span class="text-muted">Opt-out</span>
                <UBadge
                  v-if="data.contact.optOutAt"
                  :label="fmtDateTime(data.contact.optOutAt)"
                  color="error"
                  variant="subtle"
                />
                <span v-else>—</span>
              </div>
              <UAlert
                v-if="data.contact.optOutAt"
                color="error"
                variant="subtle"
                icon="i-lucide-ban"
                description="Pelanggan meminta berhenti. Pesan otomatis dan follow-up tidak akan dikirim."
              />
            </div>
          </UCard>
          <UCard
            v-if="can('contacts:merge') && dupes?.length && !data.contact.anonymizedAt"
            class="md:col-span-3"
          >
            <template #header>
              <h2 class="font-semibold text-highlighted">
                Kemungkinan duplikat
              </h2>
              <p class="text-sm text-muted">
                Gabungkan agar riwayat chat, lead, dan follow-up ada di satu kontak.
              </p>
            </template>
            <ul class="divide-y divide-default">
              <li
                v-for="d in dupes"
                :key="d.id"
                class="flex items-center gap-3 py-2"
              >
                <div class="flex-1 min-w-0 text-sm">
                  <NuxtLink
                    :to="`/contacts/${d.id}`"
                    class="font-medium text-highlighted hover:underline"
                  >{{ contactLabel({ name: d.name, phone: d.phoneE164 }) }}</NuxtLink>
                  <p class="text-muted truncate">
                    {{ [d.phoneE164 && fmtPhone(d.phoneE164), d.email, d.igId && 'Instagram', d.psid && 'Messenger', d.visitorId && 'Chat website'].filter(Boolean).join(' · ') }}
                  </p>
                </div>
                <UButton
                  size="sm"
                  color="neutral"
                  variant="outline"
                  icon="i-lucide-merge"
                  @click="mergeFrom = d"
                >
                  Gabungkan ke sini
                </UButton>
              </li>
            </ul>
          </UCard>
          <UCard
            v-if="can('contacts:anonymize')"
            class="md:col-span-3"
          >
            <div class="flex flex-wrap items-center gap-3">
              <div class="flex-1 min-w-60">
                <p class="font-semibold text-highlighted">
                  Hapus data pribadi (UU PDP)
                </p>
                <p class="text-sm text-muted">
                  <template v-if="data.contact.anonymizedAt">
                    Sudah dianonimkan pada {{ fmtDateTime(data.contact.anonymizedAt) }}.
                  </template>
                  <template v-else>
                    Nama, nomor, email, dan isi pesan diganti "[dihapus]". Angka statistik tetap. Tidak bisa dibatalkan.
                  </template>
                </p>
              </div>
              <UButton
                v-if="!data.contact.anonymizedAt"
                color="error"
                variant="outline"
                icon="i-lucide-user-x"
                @click="anonOpen = true"
              >
                Anonimkan kontak
              </UButton>
            </div>
          </UCard>
        </div>

        <!-- Percakapan -->
        <ul
          v-else-if="tab === 'conversations'"
          class="divide-y divide-default rounded-md border border-default"
        >
          <li
            v-for="c in data.conversations"
            :key="c.id"
          >
            <NuxtLink
              :to="`/inbox/${c.id}`"
              class="flex items-center justify-between gap-3 p-3 hover:bg-elevated/50"
            >
              <div class="flex items-center gap-2">
                <UIcon
                  :name="channelIcon(c.channel)"
                  class="size-4 text-muted"
                />
                <span class="text-sm text-default">{{ sourceLabel(c.channel) }}</span>
                <UBadge
                  :label="c.status === 'open' ? 'Terbuka' : 'Selesai'"
                  :color="c.status === 'open' ? 'info' : 'neutral'"
                  variant="subtle"
                  size="sm"
                />
              </div>
              <span class="text-xs text-muted">{{ c.assigneeName ?? 'Belum diambil' }} · {{ fmtDateTime(c.lastMessageAt ?? c.createdAt) }}</span>
            </NuxtLink>
          </li>
          <li
            v-if="!data.conversations.length"
            class="p-6 text-center text-sm text-muted"
          >
            Belum ada percakapan.
          </li>
        </ul>

        <!-- Lead -->
        <ul
          v-else-if="tab === 'leads'"
          class="divide-y divide-default rounded-md border border-default"
        >
          <li
            v-for="l in data.leads"
            :key="l.id"
          >
            <NuxtLink
              :to="`/leads?lead=${l.id}`"
              class="flex items-center justify-between gap-3 p-3 hover:bg-elevated/50"
            >
              <div class="min-w-0">
                <p class="text-sm font-medium text-highlighted truncate">
                  {{ l.title || l.product || 'Lead' }}
                </p>
                <p class="text-xs text-muted">
                  {{ sourceLabel((l.source as { channel?: string })?.channel) }} · {{ fmtDateTime(l.createdAt) }} · {{ l.ownerName ?? 'Belum ada penanggung jawab' }}
                  <template v-if="l.lostReason">
                    · {{ l.lostReason }}
                  </template>
                </p>
              </div>
              <div class="flex items-center gap-2 shrink-0">
                <span class="text-sm tabular-nums">{{ fmtIdr(l.valueIdr) }}</span>
                <UBadge
                  :label="l.status === 'open' ? l.stageName : leadStatus(l.status).label"
                  :color="leadStatus(l.status).color"
                  variant="subtle"
                />
              </div>
            </NuxtLink>
          </li>
          <li
            v-if="!data.leads.length"
            class="p-6 text-center text-sm text-muted"
          >
            Belum ada lead.
          </li>
        </ul>

        <!-- Follow-up -->
        <ul
          v-else-if="tab === 'followups'"
          class="divide-y divide-default rounded-md border border-default"
        >
          <li
            v-for="f in data.followups"
            :key="f.id"
            class="flex items-start justify-between gap-3 p-3"
          >
            <div class="min-w-0">
              <p class="text-sm text-default">
                <UIcon
                  :name="f.kind === 'auto' ? 'i-lucide-send' : 'i-lucide-bell'"
                  class="size-3.5 text-muted align-[-2px]"
                />
                {{ fmtDateTime(f.dueAt) }}
              </p>
              <p class="text-xs text-muted">
                {{ f.message || f.note || '—' }}<template v-if="f.cancelReason">
                  · {{ cancelReasonLabel(f.cancelReason) }}
                </template>
              </p>
            </div>
            <UBadge
              :label="FOLLOWUP_STATUS[f.status]?.label ?? f.status"
              :color="FOLLOWUP_STATUS[f.status]?.color ?? 'neutral'"
              variant="subtle"
              size="sm"
            />
          </li>
          <li
            v-if="!data.followups.length"
            class="p-6 text-center text-sm text-muted"
          >
            Belum ada follow-up.
          </li>
        </ul>

        <!-- Aktivitas -->
        <ol
          v-else
          class="relative border-s border-default ms-1.5 space-y-4"
        >
          <li
            v-for="a in data.activities"
            :key="a.id"
            class="ps-4"
          >
            <span class="absolute -start-1.5 mt-1.5 size-3 rounded-full bg-elevated ring-2 ring-default" />
            <p class="text-sm text-default">
              {{ activityLabel(a.verb) }}
            </p>
            <p
              v-if="a.verb === 'webchat.started' && (a.meta as { claimedPhone?: string } | null)?.claimedPhone"
              class="text-xs text-warning"
            >
              Mengaku nomor {{ fmtPhone((a.meta as { claimedPhone: string }).claimedPhone) }} (belum terverifikasi)
            </p>
            <p class="text-xs text-muted">
              {{ fmtDateTime(a.at) }} · {{ a.actorName ?? (a.actorType === 'system' ? 'Sistem' : a.actorType === 'contact' ? 'Pelanggan' : '—') }}
            </p>
          </li>
          <li
            v-if="!data.activities.length"
            class="ps-4 text-sm text-muted"
          >
            Belum ada aktivitas.
          </li>
        </ol>
      </div>
      <UModal
        :open="!!mergeFrom"
        title="Gabungkan kontak"
        @update:open="v => !v && (mergeFrom = undefined)"
      >
        <template #body>
          <p class="text-sm">
            Semua percakapan, lead, dan follow-up milik <strong>{{ mergeFrom && contactLabel({ name: mergeFrom.name, phone: mergeFrom.phoneE164 }) }}</strong>
            dipindah ke kontak ini, lalu kontak tersebut dihapus. Data kosong di sini diisi dari kontak itu.
          </p>
        </template>
        <template #footer>
          <div class="flex justify-end gap-2 w-full">
            <UButton
              label="Batal"
              color="neutral"
              variant="ghost"
              @click="mergeFrom = undefined"
            />
            <UButton
              label="Gabungkan"
              icon="i-lucide-merge"
              :loading="merging"
              @click="confirmMerge"
            />
          </div>
        </template>
      </UModal>

      <UModal
        v-model:open="anonOpen"
        title="Anonimkan kontak?"
        description="Tindakan ini permanen. Ketik HAPUS lalu masukkan kode 2FA untuk melanjutkan."
      >
        <template #body>
          <div class="space-y-4">
            <UFormField label="Ketik HAPUS">
              <UInput
                v-model="anonConfirm"
                placeholder="HAPUS"
                class="w-full font-mono"
              />
            </UFormField>
            <UFormField label="Kode 2FA">
              <UPinInput
                v-model="anonPin"
                :length="6"
                type="number"
                otp
                aria-label="Kode 2FA 6 digit"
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
              @click="anonOpen = false"
            />
            <UButton
              label="Anonimkan"
              color="error"
              :disabled="anonConfirm !== 'HAPUS' || anonPin.join('').length !== 6"
              @click="anonymize"
            />
          </div>
        </template>
      </UModal>
    </template>
  </UDashboardPanel>
</template>
