<script setup lang="ts">
import type { NavigationMenuItem } from '@nuxt/ui'

const { can } = usePermissions()
const links = computed<NavigationMenuItem[]>(() => [
  { label: 'Keamanan akun', icon: 'i-lucide-shield-check', to: '/settings/security' },
  ...(can('settings:manage') ? [{ label: 'Bisnis', icon: 'i-lucide-store', to: '/settings/business' }] : []),
  ...(can('team:view') ? [{ label: 'Tim', icon: 'i-lucide-users', to: '/settings/team' }] : []),
  ...(can('channels:manage') ? [{ label: 'Kanal', icon: 'i-lucide-plug', to: '/settings/channels' }] : []),
  ...(can('followup_rules:manage') ? [{ label: 'Follow-up', icon: 'i-lucide-workflow', to: '/settings/followup' }] : []),
  ...(can('inbox:reply') ? [{ label: 'Balasan & template', icon: 'i-lucide-message-square-quote', to: '/settings/replies' }] : []),
  ...(can('webhooks:manage') ? [{ label: 'Integrasi', icon: 'i-lucide-webhook', to: '/settings/integrations' }] : []),
  ...(can('audit:view') ? [{ label: 'Log audit', icon: 'i-lucide-scroll-text', to: '/settings/audit' }] : [])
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
