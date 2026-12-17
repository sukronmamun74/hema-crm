<script setup lang="ts">
// Horizontal single-hue bars: label left, value right in text ink, bar beneath. Used for funnel & sources.
const props = defineProps<{ items: { key: string, label: string, n: number, sub?: string }[], label: string, empty?: string, percentBase?: number }>()
const max = computed(() => Math.max(1, ...props.items.map(i => i.n)))
const total = computed(() => props.items.reduce((a, i) => a + i.n, 0))
// Funnels show each stage against the entry count; breakdowns against their sum.
const base = computed(() => props.percentBase || total.value)
</script>

<template>
  <div>
    <ul
      v-if="total"
      class="space-y-3"
      :aria-label="label"
    >
      <li
        v-for="it in items"
        :key="it.key"
        class="space-y-1"
        :title="`${it.label}: ${it.n}${it.sub ? ` · ${it.sub}` : ''}`"
      >
        <div class="flex items-baseline justify-between gap-2 text-sm">
          <span class="text-default truncate">{{ it.label }}</span>
          <span class="text-highlighted font-medium tabular-nums shrink-0">
            {{ it.n }}
            <span class="text-xs text-muted font-normal">· {{ Math.round((it.n / base) * 100) }}%</span>
          </span>
        </div>
        <div class="h-2 rounded-full bg-elevated overflow-hidden">
          <div
            class="h-full rounded-full bg-primary"
            :style="{ width: `${(it.n / max) * 100}%` }"
          />
        </div>
        <p
          v-if="it.sub"
          class="text-xs text-muted"
        >
          {{ it.sub }}
        </p>
      </li>
    </ul>
    <p
      v-else
      class="text-sm text-muted py-6 text-center"
    >
      {{ empty ?? 'Belum ada data pada periode ini.' }}
    </p>
  </div>
</template>
