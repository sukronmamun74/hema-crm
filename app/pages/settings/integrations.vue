<script setup lang="ts">
import { WEBHOOK_EVENT_OPTIONS } from '#shared/schemas/webhooks'

definePageMeta({ permission: 'webhooks:manage' })
useSeoMeta({ title: 'Integrasi — HEMA CRM' })

const toast = useToast()
const { data: endpoints, refresh } = await useFetch('/api/integrations/webhooks', { key: 'webhooks' })
type Endpoint = NonNullable<typeof endpoints.value>[number]
const EVENT_LABEL = Object.fromEntries(WEBHOOK_EVENT_OPTIONS.map(o => [o.value, o.label])) as Record<string, string>
const STATUS_LABEL: Record<string, string> = {
  ok: 'Terkirim', blocked_url: 'URL ditolak', dns: 'Domain tidak ditemukan', blocked_address: 'Alamat internal', redirect: 'Redirect',
  http_status: 'Error dari server', timeout: 'Waktu habis', connect_timeout: 'Tidak tersambung', tls: 'Sertifikat bermasalah', network: 'Gangguan jaringan'
}

// --- Create / step-up ---
type EventValue = typeof WEBHOOK_EVENT_OPTIONS[number]['value']
const form = reactive({ url: '', events: ['lead.created', 'lead.stage_changed'] as EventValue[] })
const pin = ref<number[]>([])
const code = computed(() => pin.value.join(''))
type Pending = { kind: 'create' } | { kind: 'rotate', id: string }
const pending = ref<Pending | null>(null)
const stepOpen = computed({
  get: () => !!pending.value,
  set: (v) => {
    if (!v) pending.value = null
  }
})
const secret = ref('')
const busy = ref(false)

function ask(p: Pending) {
  pin.value = []
  pending.value = p
}
async function confirm() {
  if (code.value.length !== 6 || !pending.value) return
  busy.value = true
  const p = pending.value
  try {
    if (p.kind === 'create') {
      const res = await $fetch('/api/integrations/webhooks', { method: 'POST', body: { url: form.url, events: form.events, code: code.value } })
      secret.value = res.secret
      form.url = ''
    } else {
      const res = await $fetch(`/api/integrations/webhooks/${p.id}/rotate`, { method: 'POST', body: { code: code.value } })
      secret.value = res.secret
    }
    pending.value = null
    await refresh()
  } catch (err) {
    pin.value = []
    toast.add({ title: errorMessage(err), color: 'error' })
  } finally {
    busy.value = false
  }
}

async function patch(e: Endpoint, body: Record<string, unknown>, msg: string) {
  try {
    await $fetch(`/api/integrations/webhooks/${e.id}`, { method: 'PATCH', body })
    toast.add({ title: msg, color: 'success' })
    await refresh()
  } catch (err) {
    toast.add({ title: errorMessage(err), color: 'error' })
  }
}
async function remove(e: Endpoint) {
  try {
    await $fetch(`/api/integrations/webhooks/${e.id}`, { method: 'DELETE' })
    toast.add({ title: 'Webhook dihapus', color: 'success' })
    await refresh()
  } catch (err) {
    toast.add({ title: errorMessage(err), color: 'error' })
  }
}
async function test(e: Endpoint) {
  try {
    await $fetch(`/api/integrations/webhooks/${e.id}/test`, { method: 'POST' })
    toast.add({ title: 'Tes dikirim', description: 'Hasilnya muncul di riwayat dalam beberapa detik.', color: 'success' })
  } catch (err) {
    toast.add({ title: errorMessage(err), color: 'error' })
  }
}

// --- Delivery history ---
const historyFor = ref<Endpoint | null>(null)
const historyOpen = computed({
  get: () => !!historyFor.value,
  set: (v) => {
    if (!v) historyFor.value = null
  }
})
const { data: history, refresh: refreshHistory, status: historyStatus } = await useFetch(() => `/api/integrations/webhooks/${historyFor.value?.id}/deliveries`, {
  key: 'webhook-history', immediate: false, watch: false
})
async function openHistory(e: Endpoint) {
  historyFor.value = e
  await refreshHistory()
}
const DELIVERY_COLOR = { sent: 'success', pending: 'neutral', failed: 'warning', dead: 'error' } as const
const DELIVERY_LABEL = { sent: 'Terkirim', pending: 'Menunggu', failed: 'Akan dicoba ulang', dead: 'Gagal permanen' } as const

const menu = (e: Endpoint) => [[
  { label: 'Kirim tes', icon: 'i-lucide-send', onSelect: () => void test(e) },
  { label: 'Riwayat pengiriman', icon: 'i-lucide-history', onSelect: () => void openHistory(e) },
  { label: e.active ? 'Jeda' : 'Aktifkan lagi', icon: e.active ? 'i-lucide-pause' : 'i-lucide-play', onSelect: () => void patch(e, { active: !e.active }, e.active ? 'Webhook dijeda' : 'Webhook aktif lagi') },
  { label: 'Ganti secret', icon: 'i-lucide-key-round', onSelect: () => ask({ kind: 'rotate', id: e.id }) }
], [
  { label: 'Hapus', icon: 'i-lucide-trash-2', color: 'error' as const, onSelect: () => void remove(e) }
]]
</script>

<template>
  <div class="space-y-6">
    <UPageCard
      title="Webhook keluar"
      description="Kirim pemberitahuan ke sistem lain (mis. spreadsheet, aplikasi akuntansi) saat ada lead atau booking. Isi pesan hanya ID dan status, tanpa nama atau nomor pelanggan."
      variant="outline"
    >
      <UAlert
        v-if="secret"
        color="warning"
        variant="subtle"
        icon="i-lucide-key-round"
        title="Simpan secret ini sekarang"
        description="Secret hanya ditampilkan sekali. Pakai untuk memeriksa header X-Hema-Signature (HMAC-SHA256 dari &quot;timestamp.body&quot;). Tolak timestamp lebih dari 5 menit dan abaikan X-Hema-Event-Id yang sudah pernah diterima."
        :close="{ onClick: () => (secret = '') }"
      >
        <template #actions>
          <UInput
            :model-value="secret"
            readonly
            class="font-mono w-full"
            aria-label="Secret webhook"
          />
        </template>
      </UAlert>

      <ul
        v-if="endpoints?.length"
        class="divide-y divide-default rounded-md border border-default"
      >
        <li
          v-for="e in endpoints"
          :key="e.id"
          class="flex items-start gap-3 p-3"
        >
          <UIcon
            :name="e.active ? 'i-lucide-webhook' : 'i-lucide-circle-pause'"
            class="size-5 mt-0.5 shrink-0"
            :class="e.active ? 'text-primary' : 'text-muted'"
          />
          <div class="min-w-0 flex-1">
            <p class="text-sm font-mono text-highlighted truncate">
              {{ e.url }}
            </p>
            <div class="flex flex-wrap gap-1 mt-1">
              <UBadge
                v-for="ev in e.events"
                :key="ev"
                :label="EVENT_LABEL[ev] ?? ev"
                color="neutral"
                variant="subtle"
                size="sm"
              />
            </div>
            <p class="text-xs text-muted mt-1">
              <template v-if="!e.active">
                {{ e.disabledReason === 'too_many_failures' ? 'Dinonaktifkan otomatis karena gagal berulang' : 'Dijeda' }} ·
              </template>
              Terakhir: {{ e.lastStatus ? STATUS_LABEL[e.lastStatus] ?? e.lastStatus : 'belum pernah' }}<template v-if="e.lastAttemptAt">
                ({{ fmtDateTime(e.lastAttemptAt) }})
              </template>
              <template v-if="e.consecutiveFailures">
                · gagal beruntun {{ e.consecutiveFailures }}×
              </template>
            </p>
          </div>
          <UDropdownMenu :items="menu(e)">
            <UButton
              icon="i-lucide-ellipsis-vertical"
              color="neutral"
              variant="ghost"
              size="sm"
              aria-label="Aksi webhook"
            />
          </UDropdownMenu>
        </li>
      </ul>
      <p
        v-else
        class="text-sm text-muted"
      >
        Belum ada webhook.
      </p>

      <USeparator />
      <form
        class="space-y-3"
        @submit.prevent="ask({ kind: 'create' })"
      >
        <UFormField
          label="URL penerima"
          hint="https, port 443"
          required
        >
          <UInput
            v-model="form.url"
            type="url"
            placeholder="https://contoh.com/hook/hema"
            class="w-full"
          />
        </UFormField>
        <UFormField label="Kirim saat">
          <UCheckboxGroup
            v-model="form.events"
            :items="WEBHOOK_EVENT_OPTIONS.map(o => ({ label: o.label, value: o.value }))"
          />
        </UFormField>
        <div class="flex justify-end">
          <UButton
            type="submit"
            icon="i-lucide-plus"
            :disabled="!form.url || !form.events.length || (endpoints?.length ?? 0) >= 5"
          >
            Tambah webhook
          </UButton>
        </div>
      </form>
    </UPageCard>

    <UModal
      v-model:open="stepOpen"
      title="Konfirmasi dengan 2FA"
      description="Masukkan kode 6 digit dari aplikasi authenticator untuk mengubah tujuan atau secret webhook."
    >
      <template #body>
        <div class="flex justify-center">
          <UPinInput
            v-model="pin"
            :length="6"
            type="number"
            otp
            size="lg"
            autofocus
            aria-label="Kode 2FA 6 digit"
            @complete="confirm"
          />
        </div>
      </template>
      <template #footer>
        <div class="flex justify-end gap-2 w-full">
          <UButton
            label="Batal"
            color="neutral"
            variant="ghost"
            @click="pending = null"
          />
          <UButton
            label="Konfirmasi"
            :loading="busy"
            :disabled="code.length !== 6"
            @click="confirm"
          />
        </div>
      </template>
    </UModal>

    <USlideover
      v-model:open="historyOpen"
      title="Riwayat pengiriman"
      :description="historyFor?.url"
    >
      <template #body>
        <USkeleton
          v-if="historyStatus === 'pending'"
          class="h-24 w-full"
        />
        <p
          v-else-if="!history?.length"
          class="text-sm text-muted"
        >
          Belum ada pengiriman.
        </p>
        <ul
          v-else
          class="divide-y divide-default"
        >
          <li
            v-for="d in history"
            :key="d.id"
            class="py-2 flex items-center gap-2 text-sm"
          >
            <UBadge
              :label="DELIVERY_LABEL[d.status]"
              :color="DELIVERY_COLOR[d.status]"
              variant="subtle"
              size="sm"
            />
            <span class="font-mono text-xs">{{ d.event }}</span>
            <span class="text-muted text-xs ml-auto">
              {{ fmtDateTime(d.createdAt) }} · {{ d.attempts }}×<template v-if="d.errorLabel"> · {{ d.errorLabel }}</template><template v-if="d.responseStatus"> · HTTP {{ d.responseStatus }}</template>
            </span>
          </li>
        </ul>
      </template>
    </USlideover>
  </div>
</template>
