<script setup lang="ts">
import type { LeadItem } from './types'

const props = defineProps<{ lead: LeadItem, now: number, draggable: boolean }>()
defineEmits<{ open: [id: string] }>()

const name = computed(() => props.lead.contactName || fmtPhone(props.lead.phone))
const overdue = computed(() => !!props.lead.nextFollowupAt && new Date(props.lead.nextFollowupAt).getTime() < props.now)
</script>

<template>
  <button
    type="button"
    :draggable="draggable"
    class="w-full text-start rounded-md border border-default bg-default p-3 space-y-2 hover:border-accented focus-visible:outline-2 focus-visible:outline-primary transition-colors"
    :class="draggable ? 'cursor-grab active:cursor-grabbing' : ''"
    :aria-label="`Buka lead ${name}`"
    @click="$emit('open', lead.id)"
  >
    <div class="flex items-start justify-between gap-2">
      <div class="min-w-0">
        <p class="text-sm font-medium text-highlighted truncate">
          {{ name }}
        </p>
        <p
          v-if="lead.title || lead.product"
          class="text-xs text-muted truncate"
        >
          {{ lead.title || lead.product }}
        </p>
      </div>
      <UBadge
        v-if="lead.score != null"
        :label="String(lead.score)"
        :color="lead.score >= 70 ? 'success' : lead.score >= 40 ? 'warning' : 'neutral'"
        variant="subtle"
        size="sm"
        class="tabular-nums"
      />
    </div>
    <p
      v-if="lead.valueIdr"
      class="text-sm font-semibold text-default tabular-nums"
    >
      {{ fmtIdr(lead.valueIdr) }}
    </p>
    <div class="flex flex-wrap items-center gap-1">
      <UBadge
        v-if="lead.source"
        :label="sourceLabel(lead.source)"
        :icon="lead.source === 'whatsapp' ? 'i-simple-icons-whatsapp' : lead.source === 'webform' ? 'i-lucide-globe' : 'i-lucide-pencil'"
        color="neutral"
        variant="outline"
        size="sm"
      />
      <UBadge
        v-for="t in lead.tags.slice(0, 2)"
        :key="t"
        :label="t"
        color="neutral"
        variant="soft"
        size="sm"
      />
      <UBadge
        v-if="lead.optedOut"
        label="Opt-out"
        color="error"
        variant="outline"
        size="sm"
      />
    </div>
    <div class="flex items-center justify-between gap-2 text-xs text-muted">
      <span class="flex items-center gap-1 truncate">
        <UIcon
          name="i-lucide-user"
          class="size-3.5 shrink-0"
        />
        <span class="truncate">{{ lead.ownerName ?? 'Belum ada' }}</span>
      </span>
      <span
        class="flex items-center gap-1 shrink-0"
        :title="`Di tahap ini sejak ${fmtDateTime(lead.stageEnteredAt)}`"
      >
        <UIcon
          name="i-lucide-hourglass"
          class="size-3.5"
        />
        {{ durationLabel(now - new Date(lead.stageEnteredAt).getTime()) }}
      </span>
    </div>
    <p
      v-if="lead.nextFollowupAt"
      class="flex items-center gap-1 text-xs"
      :class="overdue ? 'text-error' : 'text-info'"
    >
      <UIcon
        name="i-lucide-alarm-clock"
        class="size-3.5"
      />
      Follow-up {{ dueLabel(lead.nextFollowupAt, now) }}
    </p>
  </button>
</template>
