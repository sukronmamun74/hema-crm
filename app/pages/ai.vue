<script setup lang="ts">
definePageMeta({ permission: 'ai:manage' })
useSeoMeta({ title: 'AI & basis pengetahuan — HEMA CRM' })

const toast = useToast()
const { data: status } = await useFetch('/api/ai/status', { key: 'ai-status' })
const { data: kb, refresh } = await useFetch('/api/kb', { key: 'kb-list' })
const articles = computed(() => kb.value?.items ?? [])

const STATE: Record<string, { label: string, color: 'success' | 'warning' | 'neutral', text: string }> = {
  ok: { label: 'Aktif', color: 'success', text: 'AI menyusun draf balasan untuk CS dan menilai lead baru. Semua draf tetap dikirim oleh CS.' },
  budget: { label: 'Anggaran habis', color: 'warning', text: 'Anggaran bulan ini sudah terpakai. AI berhenti sampai bulan depan atau anggaran dinaikkan.' },
  disabled: { label: 'Belum dikonfigurasi', color: 'neutral', text: 'Isi NUXT_AI_API_KEY di server untuk mengaktifkan AI. Sampai saat itu CS bekerja seperti biasa tanpa draf.' }
}
const state = computed(() => STATE[status.value?.state ?? 'disabled']!)
const spent = computed(() => ('spentUsd' in (status.value ?? {}) ? (status.value as { spentUsd: number, budgetUsd: number }) : null))
const fmtUsd = (v: number) => new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 2 }).format(v)

// Test search: shows exactly which articles the Responder would receive.
const testQuery = ref('')
const testResults = ref<{ id: string, title: string }[] | null>(null)
const testing = ref(false)
async function runTest() {
  if (!testQuery.value.trim()) return
  testing.value = true
  try {
    const r = await $fetch('/api/kb', { query: { q: testQuery.value } })
    testResults.value = r.items.map(i => ({ id: i.id, title: i.title }))
  } catch (err) {
    toast.add({ title: errorMessage(err), color: 'error' })
  } finally {
    testing.value = false
  }
}

const modal = reactive({ open: false, id: '', title: '', category: '', body: '', active: true, saving: false })
function openNew() {
  Object.assign(modal, { open: true, id: '', title: '', category: '', body: '', active: true })
}
function openEdit(a: (typeof articles.value)[number]) {
  Object.assign(modal, { open: true, id: a.id, title: a.title, category: a.category ?? '', body: a.body, active: a.active })
}
async function save() {
  modal.saving = true
  const body = { title: modal.title.trim(), category: modal.category.trim() || null, body: modal.body.trim(), active: modal.active }
  try {
    await $fetch(modal.id ? `/api/kb/${modal.id}` : '/api/kb', { method: modal.id ? 'PATCH' : 'POST', body })
    modal.open = false
    toast.add({ title: 'Artikel disimpan', color: 'success' })
    await refresh()
  } catch (err) {
    toast.add({ title: errorMessage(err), color: 'error' })
  } finally {
    modal.saving = false
  }
}
async function toggle(id: string, active: boolean) {
  try {
    await $fetch(`/api/kb/${id}`, { method: 'PATCH', body: { active } })
    await refresh()
  } catch (err) {
    toast.add({ title: errorMessage(err), color: 'error' })
  }
}
async function remove(id: string) {
  if (!window.confirm('Hapus artikel ini? AI tidak akan memakainya lagi.')) return
  try {
    await $fetch(`/api/kb/${id}`, { method: 'DELETE' })
    await refresh()
  } catch (err) {
    toast.add({ title: errorMessage(err), color: 'error' })
  }
}
</script>

<template>
  <UDashboardPanel id="ai">
    <template #header>
      <UDashboardNavbar title="AI & basis pengetahuan">
        <template #leading>
          <UDashboardSidebarCollapse />
        </template>
        <template #right>
          <UButton
            icon="i-lucide-plus"
            @click="openNew"
          >
            Artikel baru
          </UButton>
        </template>
      </UDashboardNavbar>
    </template>

    <template #body>
      <div class="grid gap-4 lg:grid-cols-3 items-start">
        <UCard>
          <template #header>
            <div class="flex items-center justify-between gap-2">
              <span class="font-semibold text-highlighted">Status asisten AI</span>
              <UBadge
                :color="state.color"
                variant="subtle"
              >
                {{ state.label }}
              </UBadge>
            </div>
          </template>
          <p class="text-sm text-muted">
            {{ state.text }}
          </p>
          <div
            v-if="spent"
            class="mt-4 space-y-1"
          >
            <div class="flex justify-between text-xs">
              <span class="text-muted">Pemakaian bulan ini</span>
              <span class="text-highlighted tabular-nums">{{ fmtUsd(spent.spentUsd) }} / {{ fmtUsd(spent.budgetUsd) }}</span>
            </div>
            <UProgress
              :model-value="Math.min(100, spent.budgetUsd ? (spent.spentUsd / spent.budgetUsd) * 100 : 0)"
              :color="spent.budgetUsd && spent.spentUsd >= spent.budgetUsd * 0.8 ? 'warning' : 'primary'"
              size="sm"
            />
            <p
              v-if="state.label !== 'Anggaran habis' && spent.budgetUsd && spent.spentUsd >= spent.budgetUsd * 0.8"
              class="text-xs text-warning"
            >
              Sudah lewat 80% anggaran. AI berhenti otomatis bila anggaran habis; percakapan mode AI dialihkan ke CS.
            </p>
          </div>
          <ul class="mt-4 space-y-1.5 text-xs text-muted">
            <li class="flex gap-1.5">
              <UIcon
                name="i-lucide-shield-check"
                class="size-4 text-primary shrink-0"
              />Harga & link di draf dicek terhadap artikel di bawah.
            </li>
            <li class="flex gap-1.5">
              <UIcon
                name="i-lucide-hand"
                class="size-4 text-primary shrink-0"
              />Komplain & pertanyaan di luar artikel dialihkan ke CS.
            </li>
            <li class="flex gap-1.5">
              <UIcon
                name="i-lucide-user-check"
                class="size-4 text-primary shrink-0"
              />AI tidak pernah mengirim pesan sendiri.
            </li>
          </ul>
        </UCard>

        <UCard class="lg:col-span-2">
          <template #header>
            <p class="font-semibold text-highlighted">
              Coba pencarian
            </p>
            <p class="text-xs text-muted">
              Tulis pertanyaan pelanggan; inilah artikel yang akan dibaca AI.
            </p>
          </template>
          <form
            class="flex gap-2"
            @submit.prevent="runTest"
          >
            <UInput
              v-model="testQuery"
              placeholder="contoh: berapa harga bekam untuk 2 orang?"
              icon="i-lucide-search"
              class="flex-1"
              :maxlength="200"
            />
            <UButton
              type="submit"
              color="neutral"
              variant="outline"
              :loading="testing"
            >
              Cari
            </UButton>
          </form>
          <div
            v-if="testResults"
            class="mt-3"
          >
            <ol
              v-if="testResults.length"
              class="space-y-1 text-sm list-decimal ps-5"
            >
              <li
                v-for="r in testResults"
                :key="r.id"
                class="text-default"
              >
                {{ r.title }}
              </li>
            </ol>
            <p
              v-else
              class="text-sm text-warning"
            >
              Tidak ada artikel yang cocok — AI akan mengalihkan pertanyaan ini ke CS.
            </p>
          </div>
        </UCard>
      </div>

      <UCard :ui="{ body: 'p-0 sm:p-0' }">
        <template #header>
          <p class="font-semibold text-highlighted">
            Basis pengetahuan <span class="text-muted font-normal">({{ articles.length }})</span>
          </p>
        </template>
        <ul
          v-if="articles.length"
          class="divide-y divide-default"
        >
          <li
            v-for="a in articles"
            :key="a.id"
            class="flex items-start gap-3 px-4 py-3"
          >
            <div class="min-w-0 flex-1 space-y-0.5">
              <div class="flex items-center gap-2">
                <span
                  class="font-medium truncate"
                  :class="a.active ? 'text-highlighted' : 'text-muted line-through'"
                >{{ a.title }}</span>
                <UBadge
                  v-if="a.category"
                  color="neutral"
                  variant="subtle"
                  size="sm"
                >
                  {{ a.category }}
                </UBadge>
              </div>
              <p class="text-sm text-muted line-clamp-2">
                {{ a.body }}
              </p>
            </div>
            <USwitch
              :model-value="a.active"
              :aria-label="`Aktifkan ${a.title}`"
              @update:model-value="v => toggle(a.id, v)"
            />
            <UButton
              icon="i-lucide-pencil"
              color="neutral"
              variant="ghost"
              size="sm"
              aria-label="Ubah"
              @click="openEdit(a)"
            />
            <UButton
              icon="i-lucide-trash-2"
              color="error"
              variant="ghost"
              size="sm"
              aria-label="Hapus"
              @click="remove(a.id)"
            />
          </li>
        </ul>
        <div
          v-else
          class="p-8 text-center space-y-2"
        >
          <p class="text-sm text-muted">
            Belum ada artikel. Tambahkan daftar harga, layanan, area, jam buka, dan FAQ agar AI bisa menjawab dengan benar.
          </p>
          <UButton
            icon="i-lucide-plus"
            variant="soft"
            @click="openNew"
          >
            Artikel pertama
          </UButton>
        </div>
      </UCard>

      <UModal
        v-model:open="modal.open"
        :title="modal.id ? 'Ubah artikel' : 'Artikel baru'"
        :ui="{ content: 'sm:max-w-2xl' }"
      >
        <template #body>
          <form
            id="kb-form"
            class="space-y-3"
            @submit.prevent="save"
          >
            <UFormField
              label="Judul"
              required
            >
              <UInput
                v-model="modal.title"
                :maxlength="160"
                class="w-full"
              />
            </UFormField>
            <UFormField
              label="Kategori"
              hint="opsional, mis. Harga, Layanan, FAQ"
            >
              <UInput
                v-model="modal.category"
                :maxlength="60"
                class="w-full"
              />
            </UFormField>
            <UFormField
              label="Isi"
              required
              help="Tulis fakta yang boleh disampaikan ke pelanggan. Harga dan link di draf AI harus ada di sini."
            >
              <UTextarea
                v-model="modal.body"
                :rows="10"
                :maxlength="20000"
                autoresize
                :maxrows="20"
                class="w-full"
              />
            </UFormField>
            <USwitch
              v-model="modal.active"
              label="Aktif (dipakai AI)"
            />
          </form>
        </template>
        <template #footer>
          <div class="flex justify-end gap-2 w-full">
            <UButton
              color="neutral"
              variant="ghost"
              @click="modal.open = false"
            >
              Batal
            </UButton>
            <UButton
              type="submit"
              form="kb-form"
              :loading="modal.saving"
              :disabled="modal.title.trim().length < 3 || modal.body.trim().length < 10"
            >
              Simpan
            </UButton>
          </div>
        </template>
      </UModal>
    </template>
  </UDashboardPanel>
</template>
