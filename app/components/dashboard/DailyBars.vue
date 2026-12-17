<script setup lang="ts">
// Single-series column chart: one hue, no legend, per-bar hover tooltip, sr-only table view.
const props = withDefaults(defineProps<{ series: { day: string, n: number }[], label: string, unit?: string }>(), { unit: 'lead' })
const max = computed(() => Math.max(1, ...props.series.map(s => s.n)))
// A "nice" top tick so the gridline lands on a round number.
const top = computed(() => {
  const m = max.value
  const step = m <= 5 ? 1 : m <= 10 ? 2 : m <= 25 ? 5 : m <= 50 ? 10 : 10 ** Math.floor(Math.log10(m))
  return Math.ceil(m / step) * step
})
const hover = ref<number | null>(null)
const fmtDay = (d: string) => new Intl.DateTimeFormat('id-ID', { day: 'numeric', month: 'short', timeZone: 'UTC' }).format(new Date(`${d}T00:00:00Z`))
const fmtWeekday = (d: string) => new Intl.DateTimeFormat('id-ID', { weekday: 'short', timeZone: 'UTC' }).format(new Date(`${d}T00:00:00Z`))
const labelEvery = computed(() => (props.series.length <= 7 ? 1 : props.series.length <= 31 ? 5 : 15))
</script>

<template>
  <figure class="space-y-2">
    <div class="relative h-44 flex gap-2">
      <!-- y axis: 0 and top only, recessive -->
      <div class="flex flex-col justify-between text-xs text-dimmed tabular-nums w-6 text-end pb-5">
        <span>{{ top }}</span><span>0</span>
      </div>
      <div class="relative flex-1">
        <div class="absolute inset-x-0 top-0 border-t border-dashed border-default" />
        <div class="absolute inset-x-0 bottom-5 border-t border-default" />
        <div
          class="absolute inset-x-0 top-0 bottom-5 flex items-end gap-0.5"
          @mouseleave="hover = null"
        >
          <div
            v-for="(s, i) in series"
            :key="s.day"
            class="relative flex-1 h-full flex items-end cursor-default"
            @mouseenter="hover = i"
          >
            <div
              class="w-full max-w-10 mx-auto rounded-t bg-primary transition-opacity"
              :class="hover !== null && hover !== i ? 'opacity-50' : ''"
              :style="{ height: s.n ? `${(s.n / top) * 100}%` : '0', minHeight: s.n ? '3px' : '0' }"
            />
            <div
              v-if="hover === i"
              class="absolute bottom-full mb-1 left-1/2 -translate-x-1/2 z-10 whitespace-nowrap rounded-md bg-inverted text-inverted text-xs px-2 py-1 shadow pointer-events-none"
              role="tooltip"
            >
              {{ fmtWeekday(s.day) }}, {{ fmtDay(s.day) }} · <strong>{{ s.n }}</strong> {{ unit }}
            </div>
          </div>
        </div>
        <div class="absolute inset-x-0 bottom-0 h-4 flex gap-0.5 text-[11px] text-dimmed">
          <span
            v-for="(s, i) in series"
            :key="s.day"
            class="flex-1 text-center overflow-visible whitespace-nowrap"
          >{{ i % labelEvery === 0 || i === series.length - 1 ? (series.length <= 7 ? fmtWeekday(s.day) : fmtDay(s.day)) : '' }}</span>
        </div>
      </div>
    </div>
    <table class="sr-only">
      <caption>{{ label }}</caption>
      <thead><tr><th>Tanggal</th><th>{{ unit }}</th></tr></thead>
      <tbody>
        <tr
          v-for="s in series"
          :key="s.day"
        >
          <td>{{ s.day }}</td><td>{{ s.n }}</td>
        </tr>
      </tbody>
    </table>
  </figure>
</template>
