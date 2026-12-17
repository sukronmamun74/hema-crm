<script setup lang="ts">
definePageMeta({ permission: 'audit:view' })
useSeoMeta({ title: 'Log audit — HEMA CRM' })

const { data: members } = await useFetch('/api/members', { key: 'members', default: () => [] })
const GROUPS = [
  // Reka UI selects reject an empty-string value, so "all" uses a sentinel.
  { label: 'Semua aksi', value: '__all' },
  { label: 'Login & akun', value: 'user.' },
  { label: 'Tim', value: 'team.' },
  { label: 'Kanal', value: 'channel.' },
  { label: 'Lead', value: 'lead.' },
  { label: 'Kontak', value: 'contact.' },
  { label: 'Percakapan', value: 'conversation.' },
  { label: 'Ekspor data', value: 'export.' },
  { label: 'Pengaturan', value: 'settings.' },
  { label: 'Aturan follow-up', value: 'followup_rule.' },
  { label: 'Knowledge base', value: 'kb.' },
  { label: 'Template', value: 'template.' }
]
const filter = reactive({ userId: '__all', action: '__all', from: '', to: '' })
const userItems = computed(() => [{ label: 'Semua pengguna', value: '__all' }, ...(members.value ?? []).map(m => ({ label: m.name, value: m.id }))])
// Dates are picked in WIB and sent as UTC instants.
const wibStart = (d: string) => new Date(`${d}T00:00:00+07:00`).toISOString()
const wibEnd = (d: string) => new Date(`${d}T23:59:59.999+07:00`).toISOString()
const query = computed(() => ({
  userId: filter.userId === '__all' ? undefined : filter.userId,
  action: filter.action === '__all' ? undefined : filter.action,
  from: filter.from ? wibStart(filter.from) : undefined,
  to: filter.to ? wibEnd(filter.to) : undefined
}))

type Row = { id: string, action: string, targetType: string | null, targetId: string | null, ip: string | null, userAgent: string | null, meta: unknown, createdAt: string, userName: string | null, userEmail: string | null }
const rows = ref<Row[]>([])
const nextBefore = ref<string | null>(null)
const loading = ref(false)
async function load(more = false) {
  loading.value = true
  try {
    const r = await $fetch<{ items: Row[], nextBefore: string | null }>('/api/audit', { query: { ...query.value, before: more ? nextBefore.value ?? undefined : undefined } })
    rows.value = more ? [...rows.value, ...r.items] : r.items
    nextBefore.value = r.nextBefore
  } finally {
    loading.value = false
  }
}
watch(query, () => load(), { immediate: true })
const metaText = (m: unknown) => {
  const s = JSON.stringify(m ?? {})
  return s === '{}' ? '' : s.length > 160 ? `${s.slice(0, 160)}…` : s
}
</script>

<template>
  <div class="space-y-4">
    <div>
      <h2 class="text-lg font-semibold text-highlighted">
        Log audit
      </h2>
      <p class="text-sm text-muted">
        Catatan aksi penting di workspace ini. Tidak bisa diubah atau dihapus dari aplikasi.
      </p>
    </div>
    <div class="flex flex-wrap gap-2">
      <USelect
        v-model="filter.userId"
        :items="userItems"
        class="w-48"
        aria-label="Pengguna"
      />
      <USelect
        v-model="filter.action"
        :items="GROUPS"
        class="w-48"
        aria-label="Jenis aksi"
      />
      <UInput
        v-model="filter.from"
        type="date"
        class="w-40"
        aria-label="Dari tanggal"
      />
      <UInput
        v-model="filter.to"
        type="date"
        class="w-40"
        aria-label="Sampai tanggal"
      />
    </div>
    <div class="rounded-md border border-default divide-y divide-default">
      <div
        v-for="r in rows"
        :key="r.id"
        class="p-3 grid gap-1 sm:grid-cols-[11rem_1fr] text-sm"
      >
        <span class="text-muted tabular-nums">{{ fmtDateTime(r.createdAt) }}</span>
        <div class="min-w-0">
          <p>
            <UBadge
              color="neutral"
              variant="subtle"
              size="sm"
              class="font-mono"
            >
              {{ r.action }}
            </UBadge>
            <span class="ms-2 text-highlighted">{{ r.userName ?? 'Sistem / tamu' }}</span>
            <span
              v-if="r.userEmail"
              class="text-muted"
            > · {{ r.userEmail }}</span>
          </p>
          <p class="text-xs text-muted truncate mt-0.5">
            <template v-if="r.targetType">
              {{ r.targetType }} {{ r.targetId?.slice(0, 8) }}
            </template>
            <template v-if="r.ip">
              · IP {{ r.ip }}
            </template>
            <template v-if="metaText(r.meta)">
              · <span class="font-mono">{{ metaText(r.meta) }}</span>
            </template>
          </p>
        </div>
      </div>
      <p
        v-if="!rows.length && !loading"
        class="p-8 text-center text-sm text-muted"
      >
        Tidak ada catatan untuk filter ini.
      </p>
    </div>
    <div
      v-if="nextBefore"
      class="flex justify-center"
    >
      <UButton
        color="neutral"
        variant="outline"
        :loading="loading"
        @click="load(true)"
      >
        Muat lebih banyak
      </UButton>
    </div>
  </div>
</template>
