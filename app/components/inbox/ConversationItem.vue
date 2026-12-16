<script setup lang="ts">
const props = defineProps<{
  item: {
    id: string
    channel: string
    status: string
    mode: string
    assigneeId: string | null
    unreadCount: number
    lastMessageAt: string | null
    lastInboundAt: string | null
    contact: { name: string | null, phone: string | null, optOutAt: string | null }
    preview: string | null
    previewDirection: 'in' | 'out' | null
  }
  now: number
  active?: boolean
}>()

const sla = computed(() => props.item.status === 'open' ? slaState(props.item.lastInboundAt, props.item.lastMessageAt, props.now) : null)
</script>

<template>
  <NuxtLink
    :to="`/inbox/${item.id}`"
    class="flex gap-3 px-4 sm:px-6 py-3 transition-colors border-s-2"
    :class="active ? 'bg-elevated border-primary' : 'border-transparent hover:bg-elevated/50'"
  >
    <UAvatar
      :alt="contactLabel(item.contact)"
      size="md"
    />
    <div class="min-w-0 flex-1">
      <div class="flex items-center gap-2">
        <span
          class="truncate text-sm"
          :class="item.unreadCount ? 'font-semibold text-highlighted' : 'font-medium text-toned'"
        >{{ contactLabel(item.contact) }}</span>
        <UIcon
          :name="channelIcon(item.channel)"
          class="size-3.5 shrink-0"
          :class="item.channel === 'whatsapp' ? 'text-success' : 'text-muted'"
          :aria-label="sourceLabel(item.channel)"
        />
        <span class="ms-auto text-xs text-muted shrink-0">{{ fmtListTime(item.lastMessageAt) }}</span>
      </div>
      <div class="flex items-center gap-2 mt-0.5">
        <p
          class="truncate text-sm flex-1"
          :class="item.unreadCount ? 'text-default' : 'text-muted'"
        >
          <span v-if="item.previewDirection === 'out'">Anda: </span>{{ item.preview ?? '—' }}
        </p>
        <UBadge
          v-if="sla === 'late' || sla === 'warn'"
          :color="sla === 'late' ? 'error' : 'warning'"
          variant="subtle"
          size="sm"
          icon="i-lucide-timer"
        >
          {{ waitedLabel(item.lastInboundAt!, now) }}
        </UBadge>
        <UBadge
          v-if="item.unreadCount"
          :label="String(item.unreadCount)"
          size="sm"
          class="rounded-full"
        />
      </div>
      <div
        v-if="!item.assigneeId || item.contact.optOutAt"
        class="flex gap-1 mt-1"
      >
        <UBadge
          v-if="!item.assigneeId && item.status === 'open'"
          color="neutral"
          variant="outline"
          size="sm"
        >
          Belum di-assign
        </UBadge>
        <UBadge
          v-if="item.contact.optOutAt"
          color="error"
          variant="outline"
          size="sm"
        >
          Opt-out
        </UBadge>
      </div>
    </div>
  </NuxtLink>
</template>
