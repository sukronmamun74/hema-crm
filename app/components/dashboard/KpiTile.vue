<script setup lang="ts">
defineProps<{ label: string, value: string, hint?: string, icon: string, delta?: { text: string, tone: 'up' | 'down' | 'flat' } | null, to?: string }>()
</script>

<template>
  <UCard
    :ui="{ body: 'p-4 sm:p-4' }"
    class="relative"
  >
    <div class="flex items-start justify-between gap-3">
      <div class="min-w-0 space-y-1">
        <p class="text-sm text-muted">
          {{ label }}
        </p>
        <p class="text-2xl font-semibold text-highlighted tabular-nums">
          {{ value }}
        </p>
        <p
          v-if="delta || hint"
          class="text-xs text-muted flex items-center gap-1"
        >
          <span
            v-if="delta"
            class="inline-flex items-center gap-0.5 font-medium"
            :class="delta.tone === 'up' ? 'text-success' : delta.tone === 'down' ? 'text-error' : 'text-muted'"
          >
            <UIcon
              :name="delta.tone === 'up' ? 'i-lucide-arrow-up-right' : delta.tone === 'down' ? 'i-lucide-arrow-down-right' : 'i-lucide-minus'"
              class="size-3.5"
            />{{ delta.text }}
          </span>
          <span v-if="hint">{{ hint }}</span>
        </p>
      </div>
      <div class="rounded-md bg-primary/10 p-2 shrink-0">
        <UIcon
          :name="icon"
          class="size-5 text-primary"
        />
      </div>
    </div>
    <NuxtLink
      v-if="to"
      :to="to"
      class="absolute inset-0 rounded-lg focus-visible:outline-2 focus-visible:outline-primary"
      :aria-label="label"
    />
  </UCard>
</template>
