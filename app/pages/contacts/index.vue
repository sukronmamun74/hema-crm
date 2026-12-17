<script setup lang="ts">
import type { TableColumn } from '@nuxt/ui'

const { can } = usePermissions()

definePageMeta({ permission: 'leads:view' })
useSeoMeta({ title: 'Kontak — HEMA CRM' })

const UBadge = resolveComponent('UBadge')
const search = ref('')
const debounced = refDebounced(search, 300)
const page = ref(1)
watch(debounced, () => (page.value = 1))
const { data, status } = await useFetch('/api/contacts', { query: computed(() => ({ q: debounced.value || undefined, page: page.value })), key: 'contacts' })
type Row = NonNullable<typeof data.value>['items'][number]

const columns: TableColumn<Row>[] = [
  {
    id: 'name',
    header: 'Nama',
    cell: ({ row }) => h('div', { class: 'flex items-center gap-2 min-w-0' }, [
      h('span', { class: 'font-medium text-highlighted truncate' }, row.original.anonymizedAt ? '[dihapus]' : contactLabel({ name: row.original.name, phone: row.original.phoneE164 })),
      row.original.optOutAt ? h(UBadge, { label: 'Opt-out', color: 'error', variant: 'outline', size: 'sm' }) : null
    ])
  },
  { id: 'phone', header: 'WhatsApp', cell: ({ row }) => h('span', { class: 'tabular-nums' }, fmtPhone(row.original.phoneE164)) },
  { id: 'email', header: 'Email', cell: ({ row }) => row.original.email ?? h('span', { class: 'text-muted' }, '—') },
  {
    id: 'stage',
    header: 'Lead aktif',
    cell: ({ row }) => row.original.openLeadStage
      ? h(UBadge, { label: row.original.openLeadStage, color: 'info', variant: 'subtle' })
      : h('span', { class: 'text-muted' }, row.original.leadCount ? `${row.original.leadCount} lead lama` : '—')
  },
  {
    id: 'tags',
    header: 'Tag',
    cell: ({ row }) => h('div', { class: 'flex gap-1' }, row.original.tags.slice(0, 3).map(t => h(UBadge, { label: t, color: 'neutral', variant: 'soft', size: 'sm' })))
  },
  { id: 'last', header: 'Chat terakhir', cell: ({ row }) => fmtListTime(row.original.lastMessageAt) || '—' },
  { id: 'created', header: 'Ditambahkan', cell: ({ row }) => fmtListTime(row.original.createdAt) }
]
</script>

<template>
  <UDashboardPanel id="contacts">
    <template #header>
      <UDashboardNavbar title="Kontak">
        <template #leading>
          <UDashboardSidebarCollapse />
        </template>
        <template #trailing>
          <UBadge
            v-if="data"
            :label="String(data.total)"
            variant="subtle"
          />
        </template>
        <template #right>
          <UButton
            v-if="can('contacts:import')"
            to="/contacts/import"
            label="Import CSV"
            icon="i-lucide-upload"
            color="neutral"
            variant="outline"
          />
        </template>
      </UDashboardNavbar>
      <UDashboardToolbar>
        <template #left>
          <UInput
            v-model="search"
            icon="i-lucide-search"
            placeholder="Cari nama, nomor, email…"
            class="w-64 lg:w-80"
            aria-label="Cari kontak"
          />
        </template>
      </UDashboardToolbar>
    </template>
    <template #body>
      <UTable
        :data="data?.items ?? []"
        :columns="columns"
        :loading="status === 'pending'"
        class="rounded-md border border-default"
        :ui="{ tr: 'cursor-pointer', td: 'whitespace-nowrap' }"
        @select="(_e: Event, row: { original: Row }) => navigateTo(`/contacts/${row.original.id}`)"
      >
        <template #empty>
          <p class="text-muted py-6">
            {{ debounced ? 'Tidak ada kontak yang cocok.' : 'Kontak muncul otomatis saat pelanggan mengirim chat atau mengisi form.' }}
          </p>
        </template>
      </UTable>
      <div
        v-if="data && data.total > data.pageSize"
        class="flex justify-end"
      >
        <UPagination
          v-model:page="page"
          :total="data.total"
          :items-per-page="data.pageSize"
        />
      </div>
    </template>
  </UDashboardPanel>
</template>
