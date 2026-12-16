<script setup lang="ts">
import type { NavigationMenuItem } from '@nuxt/ui'

const { can } = usePermissions()
const links = computed<NavigationMenuItem[]>(() => [
  { label: 'Keamanan akun', icon: 'i-lucide-shield-check', to: '/settings/security' },
  ...(can('team:view') ? [{ label: 'Tim', icon: 'i-lucide-users', to: '/settings/team' }] : [])
])
</script>

<template>
  <UDashboardPanel id="settings">
    <template #header>
      <UDashboardNavbar title="Pengaturan">
        <template #leading>
          <UDashboardSidebarCollapse />
        </template>
      </UDashboardNavbar>
      <UDashboardToolbar>
        <UNavigationMenu
          :items="links"
          highlight
          class="-mx-1 flex-1"
        />
      </UDashboardToolbar>
    </template>
    <template #body>
      <div class="w-full max-w-4xl mx-auto">
        <NuxtPage />
      </div>
    </template>
  </UDashboardPanel>
</template>
