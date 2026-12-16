<script setup lang="ts">
import type { NavigationMenuItem } from '@nuxt/ui'

// Navigation skeleton from wireframe.md §0. Pages are built in later phases.
const items: NavigationMenuItem[][] = [[
  { label: 'Dashboard', icon: 'i-lucide-house', to: '/' },
  { label: 'Inbox', icon: 'i-lucide-message-circle', to: '/inbox', disabled: true },
  { label: 'Lead', icon: 'i-lucide-target', to: '/leads', disabled: true },
  { label: 'Kontak', icon: 'i-lucide-users', to: '/contacts', disabled: true },
  { label: 'Follow-up', icon: 'i-lucide-alarm-clock', to: '/followups', disabled: true },
  { label: 'Laporan', icon: 'i-lucide-chart-column', to: '/reports', disabled: true },
  { label: 'AI', icon: 'i-lucide-sparkles', to: '/ai', disabled: true }
], [
  { label: 'Pengaturan', icon: 'i-lucide-settings', to: '/settings', disabled: true }
]]
</script>

<template>
  <UDashboardGroup>
    <UDashboardSidebar
      collapsible
      resizable
    >
      <template #header="{ collapsed }">
        <span
          v-if="!collapsed"
          class="font-semibold text-highlighted"
        >HEMA CRM</span>
        <UIcon
          v-else
          name="i-lucide-message-square-heart"
          class="size-5 text-primary mx-auto"
        />
      </template>

      <template #default="{ collapsed }">
        <UNavigationMenu
          :collapsed="collapsed"
          :items="items[0]"
          orientation="vertical"
        />
        <UNavigationMenu
          :collapsed="collapsed"
          :items="items[1]"
          orientation="vertical"
          class="mt-auto"
        />
      </template>
    </UDashboardSidebar>

    <slot />
  </UDashboardGroup>
</template>
