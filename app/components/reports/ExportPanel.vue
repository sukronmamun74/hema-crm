<script setup lang="ts">
import { EXPORT_KIND_LABEL } from '#shared/schemas/export'

// Export via the queue (FR-RPT-13): request → worker builds the file → one-time download, expires in 1 hour.
const props = defineProps<{ from: string, to: string }>()
const toast = useToast()

type ExportRow = { id: string, kind: string, format: string, status: string, rowCount: number | null, createdAt: string, expiresAt: string | null, downloadedAt: string | null }
const { data, refresh } = await useFetch<ExportRow[]>('/api/exports', { key: 'my-exports' })

const kind = ref<keyof typeof EXPORT_KIND_LABEL>('leads')
const format = ref<'xlsx' | 'csv'>('xlsx')
const kinds = Object.entries(EXPORT_KIND_LABEL).map(([value, label]) => ({ value, label }))
const formats = [{ value: 'xlsx', label: 'Excel (.xlsx)' }, { value: 'csv', label: 'CSV' }]
const busy = ref(false)
// Step-up: every export asks for a fresh 2FA code (customer data leaves the system).
const stepOpen = ref(false)
const pin = ref<number[]>([])
const code = computed(() => pin.value.join(''))
function openStepUp() {
  pin.value = []
  stepOpen.value = true
}

async function request() {
  if (code.value.length !== 6) return
  busy.value = true
  try {
    await $fetch('/api/exports', { method: 'POST', body: {
      kind: kind.value, format: format.value, totpCode: code.value,
      // WIB calendar days → UTC instants; `to` covers the whole last day.
      from: new Date(`${props.from}T00:00:00+07:00`).toISOString(),
      to: new Date(new Date(`${props.to}T00:00:00+07:00`).getTime() + 86_400_000 - 1).toISOString()
    } })
    stepOpen.value = false
    toast.add({ title: 'Ekspor diproses', description: 'File siap dalam beberapa detik.', color: 'success', icon: 'i-lucide-check' })
    await refresh()
  } catch (e) {
    pin.value = []
    toast.add({ title: 'Gagal meminta ekspor', description: errorMessage(e), color: 'error' })
  } finally {
    busy.value = false
  }
}

// Poll while something is still being built.
const pending = computed(() => (data.value ?? []).some(e => e.status === 'queued' || e.status === 'running'))
let timer: ReturnType<typeof setInterval> | undefined
watch(pending, (p) => {
  clearInterval(timer)
  if (p) timer = setInterval(() => refresh(), 2000)
}, { immediate: true })
onBeforeUnmount(() => clearInterval(timer))

const STATUS: Record<string, { label: string, color: 'neutral' | 'info' | 'success' | 'error' | 'warning' }> = {
  queued: { label: 'Antre', color: 'neutral' },
  running: { label: 'Diproses', color: 'info' },
  ready: { label: 'Siap', color: 'success' },
  failed: { label: 'Gagal', color: 'error' },
  expired: { label: 'Kedaluwarsa', color: 'warning' }
}
const canDownload = (e: ExportRow) => e.status === 'ready' && !e.downloadedAt
function download(e: ExportRow) {
  // A plain navigation lets the browser save the attachment; the link works once.
  window.location.href = `/api/exports/${e.id}/download`
  setTimeout(() => refresh(), 1500)
}
</script>

<template>
  <UPageCard
    title="Ekspor data"
    description="File hanya bisa diunduh sekali dan kedaluwarsa dalam 1 jam."
    variant="subtle"
  >
    <div class="flex flex-wrap items-end gap-3">
      <UFormField label="Data">
        <USelect
          v-model="kind"
          :items="kinds"
          class="w-48"
        />
      </UFormField>
      <UFormField label="Format">
        <USelect
          v-model="format"
          :items="formats"
          class="w-40"
        />
      </UFormField>
      <p class="text-xs text-muted pb-2">
        Periode: {{ from }} s/d {{ to }}
      </p>
      <UButton
        icon="i-lucide-download"
        :loading="busy"
        @click="openStepUp"
      >
        Buat file
      </UButton>
    </div>

    <UModal
      v-model:open="stepOpen"
      title="Konfirmasi dengan 2FA"
      description="Masukkan kode 6 digit dari aplikasi authenticator untuk membuat file ekspor."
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
            @complete="request"
          />
        </div>
      </template>
      <template #footer>
        <div class="flex justify-end gap-2 w-full">
          <UButton
            label="Batal"
            color="neutral"
            variant="ghost"
            @click="stepOpen = false"
          />
          <UButton
            label="Buat file"
            icon="i-lucide-download"
            :loading="busy"
            :disabled="code.length !== 6"
            @click="request"
          />
        </div>
      </template>
    </UModal>

    <ul
      v-if="data?.length"
      class="divide-y divide-default mt-2"
    >
      <li
        v-for="e in data"
        :key="e.id"
        class="py-2 flex items-center gap-3 text-sm"
      >
        <UIcon
          :name="e.format === 'csv' ? 'i-lucide-file-text' : 'i-lucide-file-spreadsheet'"
          class="size-5 text-muted shrink-0"
        />
        <div class="min-w-0 flex-1">
          <p class="text-default truncate">
            {{ EXPORT_KIND_LABEL[e.kind as keyof typeof EXPORT_KIND_LABEL] ?? e.kind }} · {{ e.format.toUpperCase() }}
            <span
              v-if="e.rowCount != null"
              class="text-muted"
            >· {{ e.rowCount }} baris</span>
          </p>
          <p class="text-xs text-muted">
            {{ fmtDateTime(e.createdAt) }}
            <template v-if="e.downloadedAt">
              · sudah diunduh
            </template>
          </p>
        </div>
        <UBadge
          :color="STATUS[e.status]?.color ?? 'neutral'"
          variant="subtle"
        >
          {{ STATUS[e.status]?.label ?? e.status }}
        </UBadge>
        <UButton
          v-if="canDownload(e)"
          size="xs"
          icon="i-lucide-download"
          @click="download(e)"
        >
          Unduh
        </UButton>
      </li>
    </ul>
  </UPageCard>
</template>
