<script setup lang="ts">
import type { DropdownMenuItem, NavigationMenuItem } from '@nuxt/ui'
import { ROLE_LABEL } from '#shared/utils/permissions'

const { user, clear } = useUserSession()
const colorMode = useColorMode()

// Navigation skeleton from wireframe.md §0. Disabled items are built in later phases.
const { can } = usePermissions()
const items = computed<NavigationMenuItem[][]>(() => [[
  { label: 'Dashboard', icon: 'i-lucide-house', to: '/' },
  { label: 'Inbox', icon: 'i-lucide-message-circle', to: '/inbox' },
  { label: 'Lead', icon: 'i-lucide-target', to: '/leads' },
  { label: 'Kontak', icon: 'i-lucide-users', to: '/contacts' },
  { label: 'Follow-up', icon: 'i-lucide-alarm-clock', to: '/followups' },
  ...(can('bookings:view') ? [{ label: 'Booking', icon: 'i-lucide-calendar-days', to: '/bookings' }] : []),
  { label: 'Laporan', icon: 'i-lucide-chart-column', to: '/reports' },
  ...(can('ai:manage') ? [{ label: 'AI', icon: 'i-lucide-sparkles', to: '/ai' }] : [])
], [
  { label: 'Pengaturan', icon: 'i-lucide-settings', to: '/settings' }
]])

// FR-AI-10: managers get a toast when AI spend passes 80% of the monthly budget.
const toast = useToast()
useRealtime((e) => {
  if (e.type === 'ai.budget' && can('ai:manage')) {
    toast.add({ title: 'Pemakaian AI sudah 80% dari anggaran bulan ini', description: 'Cek halaman AI untuk menaikkan anggaran atau mengurangi mode otomatis.', color: 'warning', icon: 'i-lucide-gauge', duration: 0 })
  }
})

async function logout() {
  await unsubscribeThisBrowser()
  await $fetch('/api/auth/logout', { method: 'POST' }).catch(() => {})
  await clear()
  await navigateTo('/login')
}

const userMenu = computed<DropdownMenuItem[][]>(() => [
  [{ type: 'label', label: user.value?.name ?? '', description: user.value ? `${ROLE_LABEL[user.value.role]} · ${user.value.email}` : '' }],
  [
    { label: 'Keamanan akun', icon: 'i-lucide-shield-check', to: '/settings/security' },
    {
      label: colorMode.value === 'dark' ? 'Mode terang' : 'Mode gelap',
      icon: colorMode.value === 'dark' ? 'i-lucide-sun' : 'i-lucide-moon',
      onSelect: (e: Event) => {
        e.preventDefault()
        colorMode.preference = colorMode.value === 'dark' ? 'light' : 'dark'
      }
    }
  ],
  [{ label: 'Keluar', icon: 'i-lucide-log-out', color: 'error', onSelect: logout }]
])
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

      <template #footer="{ collapsed }">
        <UDropdownMenu
          v-if="user"
          :items="userMenu"
          :content="{ align: 'center', collisionPadding: 12 }"
          :ui="{ content: collapsed ? 'w-56' : 'w-(--reka-dropdown-menu-trigger-width)' }"
        >
          <UButton
            :avatar="{ alt: user.name }"
            :label="collapsed ? undefined : user.name"
            :trailing-icon="collapsed ? undefined : 'i-lucide-chevrons-up-down'"
            color="neutral"
            variant="ghost"
            block
            :square="collapsed"
            class="data-[state=open]:bg-elevated"
            aria-label="Menu akun"
          />
        </UDropdownMenu>
      </template>
    </UDashboardSidebar>

    <slot />
  </UDashboardGroup>
</template>
