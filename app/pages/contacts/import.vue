<script setup lang="ts">
definePageMeta({ permission: 'contacts:import' })
useSeoMeta({ title: 'Import kontak — HEMA CRM' })

const toast = useToast()
const FIELDS = [
  { key: 'name', label: 'Nama' },
  { key: 'phone', label: 'Nomor HP' },
  { key: 'email', label: 'Email' },
  { key: 'tags', label: 'Tag (pisahkan dengan koma)' },
  { key: 'notes', label: 'Catatan' }
] as const
type FieldKey = typeof FIELDS[number]['key']
const NONE = -1

const { data: history, refresh: refreshHistory } = await useFetch('/api/imports/contacts', { key: 'imports' })
const running = computed(() => history.value?.some(h => h.status === 'processing'))
const { pause, resume } = useIntervalFn(() => void refreshHistory(), 2000, { immediate: false })
watch(running, r => (r ? resume() : pause()), { immediate: true })

type Upload = { id: string, headers: string[], rowCount: number, preview: string[][], mapping: Partial<Record<FieldKey, number>> }
const file = ref<File | null>(null)
const upload = ref<Upload | null>(null)
const mapping = reactive<Record<FieldKey, number>>({ name: NONE, phone: NONE, email: NONE, tags: NONE, notes: NONE })
const defaultTag = ref('import')
const consent = ref(false)
const busy = ref(false)

const columnItems = computed(() => [{ label: '— Tidak dipakai —', value: NONE }, ...(upload.value?.headers ?? []).map((h, i) => ({ label: h, value: i }))])

async function send() {
  if (!file.value) return
  if (file.value.size > 5 * 1024 * 1024) {
    toast.add({ title: 'File lebih dari 5 MB', color: 'error' })
    return
  }
  busy.value = true
  try {
    const res = await $fetch<Upload>('/api/imports/contacts', { method: 'POST', body: file.value, headers: { 'content-type': 'text/csv' } })
    upload.value = res
    for (const f of FIELDS) mapping[f.key] = res.mapping[f.key] ?? NONE
    consent.value = false
  } catch (err) {
    toast.add({ title: errorMessage(err), color: 'error' })
  } finally {
    busy.value = false
  }
}

async function commit() {
  if (!upload.value) return
  busy.value = true
  try {
    const m = Object.fromEntries(Object.entries(mapping).filter(([, v]) => v !== NONE))
    await $fetch(`/api/imports/contacts/${upload.value.id}/commit`, { method: 'POST', body: { mapping: m, defaultTag: defaultTag.value || undefined, consent: consent.value } })
    toast.add({ title: 'Import dimulai', description: 'Kontak baru akan muncul dalam beberapa detik.', color: 'success' })
    upload.value = null
    file.value = null
    await refreshHistory()
  } catch (err) {
    toast.add({ title: errorMessage(err), color: 'error' })
  } finally {
    busy.value = false
  }
}

const STATUS = {
  uploaded: { label: 'Belum dikonfirmasi', color: 'neutral' },
  processing: { label: 'Sedang diproses', color: 'info' },
  done: { label: 'Selesai', color: 'success' },
  failed: { label: 'Gagal', color: 'error' },
  expired: { label: 'Kedaluwarsa', color: 'neutral' }
} as const
</script>

<template>
  <UDashboardPanel id="contact-import">
    <template #header>
      <UDashboardNavbar title="Import kontak">
        <template #leading>
          <UButton
            to="/contacts"
            icon="i-lucide-arrow-left"
            color="neutral"
            variant="ghost"
            aria-label="Kembali ke kontak"
          />
        </template>
      </UDashboardNavbar>
    </template>
    <template #body>
      <div class="w-full max-w-4xl mx-auto space-y-6">
        <UPageCard
          title="1. Pilih file CSV"
          description="Maksimal 5 MB, 10.000 baris, 50 kolom, encoding UTF-8. Dari Excel: Simpan sebagai → CSV UTF-8. Kontak yang sudah ada tidak akan diubah."
          variant="outline"
        >
          <UFileUpload
            v-model="file"
            accept=".csv,text/csv"
            label="Tarik file CSV ke sini"
            description="atau klik untuk memilih"
            icon="i-lucide-file-spreadsheet"
            class="w-full min-h-32"
          />
          <div class="flex justify-end">
            <UButton
              :disabled="!file"
              :loading="busy && !upload"
              icon="i-lucide-upload"
              @click="send"
            >
              Unggah & cek
            </UButton>
          </div>
        </UPageCard>

        <UPageCard
          v-if="upload"
          title="2. Cocokkan kolom"
          :description="`${upload.rowCount.toLocaleString('id-ID')} baris ditemukan. Minimal pilih kolom Nomor HP atau Email.`"
          variant="outline"
        >
          <div class="grid sm:grid-cols-2 gap-4">
            <UFormField
              v-for="f in FIELDS"
              :key="f.key"
              :label="f.label"
            >
              <USelect
                v-model="mapping[f.key]"
                :items="columnItems"
                class="w-full"
              />
            </UFormField>
            <UFormField
              label="Tambahkan tag ke semua kontak"
              hint="opsional"
            >
              <UInput
                v-model="defaultTag"
                maxlength="40"
                class="w-full"
              />
            </UFormField>
          </div>

          <div class="overflow-x-auto rounded-md border border-default">
            <table class="min-w-full text-xs">
              <thead class="bg-elevated">
                <tr>
                  <th
                    v-for="(h, i) in upload.headers"
                    :key="i"
                    class="px-2 py-1.5 text-left font-medium text-highlighted whitespace-nowrap"
                  >
                    {{ h }}
                  </th>
                </tr>
              </thead>
              <tbody class="divide-y divide-default">
                <tr
                  v-for="(r, ri) in upload.preview"
                  :key="ri"
                >
                  <td
                    v-for="(_, ci) in upload.headers"
                    :key="ci"
                    class="px-2 py-1 text-muted whitespace-nowrap max-w-48 truncate"
                  >
                    {{ r[ci] }}
                  </td>
                </tr>
              </tbody>
            </table>
          </div>

          <UCheckbox
            v-model="consent"
            label="Saya menyatakan orang-orang di file ini sudah setuju untuk dihubungi oleh bisnis kami."
            description="Kontak hasil import tidak otomatis menerima follow-up atau balasan AI."
          />
          <div class="flex justify-end gap-2">
            <UButton
              label="Batal"
              color="neutral"
              variant="ghost"
              @click="upload = null"
            />
            <UButton
              :disabled="!consent || (mapping.phone === NONE && mapping.email === NONE)"
              :loading="busy"
              icon="i-lucide-check"
              @click="commit"
            >
              Import kontak
            </UButton>
          </div>
        </UPageCard>

        <UPageCard
          title="Riwayat import"
          variant="outline"
        >
          <p
            v-if="!history?.length"
            class="text-sm text-muted"
          >
            Belum ada import.
          </p>
          <ul
            v-else
            class="divide-y divide-default"
          >
            <li
              v-for="h in history"
              :key="h.id"
              class="py-2 flex flex-wrap items-center gap-2 text-sm"
            >
              <UBadge
                :label="STATUS[h.status].label"
                :color="STATUS[h.status].color"
                variant="subtle"
                size="sm"
              />
              <span class="text-highlighted">{{ h.rowCount.toLocaleString('id-ID') }} baris</span>
              <span
                v-if="h.status === 'done'"
                class="text-muted"
              >
                · {{ h.created }} baru · {{ h.skipped }} sudah ada/duplikat · {{ h.failed }} gagal
              </span>
              <span
                v-if="h.error"
                class="text-error"
              >· {{ h.error }}</span>
              <span class="text-muted text-xs ml-auto">{{ h.by }} · {{ fmtDateTime(h.createdAt) }}</span>
              <UButton
                v-if="h.hasReport && h.status === 'done'"
                :href="`/api/imports/contacts/${h.id}/report`"
                external
                download
                label="Baris gagal (CSV)"
                icon="i-lucide-download"
                size="xs"
                color="neutral"
                variant="outline"
              />
            </li>
          </ul>
        </UPageCard>
      </div>
    </template>
  </UDashboardPanel>
</template>
