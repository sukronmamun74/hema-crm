<script setup lang="ts">
const { data: health, refresh, status } = await useFetch('/api/health')
</script>

<template>
  <UDashboardPanel id="dashboard">
    <template #header>
      <UDashboardNavbar title="Dashboard">
        <template #right>
          <UColorModeButton />
        </template>
      </UDashboardNavbar>
    </template>

    <template #body>
      <UEmpty
        icon="i-lucide-construction"
        title="HEMA CRM — Fase 0"
        description="Fondasi aplikasi sudah berjalan. Inbox, lead, dan follow-up dibangun di fase berikutnya."
      />

      <UCard class="max-w-md mx-auto w-full">
        <template #header>
          <div class="flex items-center justify-between">
            <span class="font-semibold text-highlighted">Status sistem</span>
            <UButton
              icon="i-lucide-refresh-cw"
              color="neutral"
              variant="ghost"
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
    </template>
  </UDashboardPanel>
</template>
