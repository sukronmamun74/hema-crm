<script setup lang="ts">
import { ROLE_LABEL } from '#shared/utils/permissions'

useSeoMeta({ title: 'Dashboard — HEMA CRM' })
const { user } = useUserSession()
const { data: health, refresh, status } = await useFetch('/api/health')

const greeting = computed(() => {
  const h = Number(new Intl.DateTimeFormat('id-ID', { hour: 'numeric', hourCycle: 'h23', timeZone: 'Asia/Jakarta' }).format(new Date()))
  return h < 11 ? 'Selamat pagi' : h < 15 ? 'Selamat siang' : h < 18 ? 'Selamat sore' : 'Selamat malam'
})

const nextUp = [
  { icon: 'i-lucide-message-circle', title: 'Inbox WhatsApp & Instagram', phase: 'Fase 2' },
  { icon: 'i-lucide-target', title: 'Pipeline lead & kontak', phase: 'Fase 2' },
  { icon: 'i-lucide-sparkles', title: 'Balasan & follow-up otomatis oleh AI', phase: 'Fase 3' },
  { icon: 'i-lucide-chart-column', title: 'Laporan kinerja CS', phase: 'Fase 4' }
]
</script>

<template>
  <UDashboardPanel id="dashboard">
    <template #header>
      <UDashboardNavbar title="Dashboard">
        <template #leading>
          <UDashboardSidebarCollapse />
        </template>
        <template #right>
          <UColorModeButton />
        </template>
      </UDashboardNavbar>
    </template>

    <template #body>
      <div class="space-y-1">
        <h2 class="text-xl font-semibold text-highlighted">
          {{ greeting }}, {{ user?.name }}
        </h2>
        <p class="text-muted text-sm">
          Kamu masuk sebagai {{ user ? ROLE_LABEL[user.role] : '' }}. Fondasi akun & keamanan sudah siap.
        </p>
      </div>

      <div class="grid gap-4 lg:grid-cols-3 items-start">
        <UPageCard
          title="Segera hadir"
          description="Fitur utama yang dibangun di fase berikutnya."
          variant="outline"
          class="lg:col-span-2"
        >
          <ul class="divide-y divide-default">
            <li
              v-for="item in nextUp"
              :key="item.title"
              class="flex items-center gap-3 py-3"
            >
              <UIcon
                :name="item.icon"
                class="size-5 text-primary shrink-0"
              />
              <span class="flex-1 text-toned">{{ item.title }}</span>
              <UBadge
                color="neutral"
                variant="subtle"
              >
                {{ item.phase }}
              </UBadge>
            </li>
          </ul>
        </UPageCard>

        <UCard variant="outline">
          <template #header>
            <div class="flex items-center justify-between">
              <span class="font-semibold text-highlighted">Status sistem</span>
              <UButton
                icon="i-lucide-refresh-cw"
                color="neutral"
                variant="ghost"
                size="sm"
                aria-label="Muat ulang status"
                :loading="status === 'pending'"
                @click="refresh()"
              />
            </div>
          </template>
          <ul class="space-y-2 text-sm">
            <li
              v-for="(state, name) in health?.checks"
              :key="name"
              class="flex items-center justify-between"
            >
              <span class="text-toned capitalize">{{ name }}</span>
              <UBadge
                :color="state === 'ok' ? 'success' : state === 'skipped' ? 'neutral' : 'error'"
                variant="subtle"
              >
                {{ state }}
              </UBadge>
            </li>
          </ul>
        </UCard>
      </div>
    </template>
  </UDashboardPanel>
</template>
