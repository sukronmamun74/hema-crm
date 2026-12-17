<script setup lang="ts">
// FR-RPT-14: Analyst Agent summary of yesterday (written at 07:00 WIB from aggregate numbers only).
const props = defineProps<{ canRegenerate: boolean }>()
const toast = useToast()

const { data, refresh, status } = await useFetch('/api/reports/daily-summary', { key: 'daily-summary' })
const summary = computed(() => data.value?.summary ?? null)
const dayLabel = computed(() => summary.value
  ? new Intl.DateTimeFormat('id-ID', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'Asia/Jakarta' }).format(new Date(`${summary.value.day}T12:00:00+07:00`))
  : '')
const showMetrics = ref(false)

const busy = ref(false)
async function regenerate() {
  busy.value = true
  try {
    await $fetch('/api/reports/daily-summary', { method: 'POST' })
    await refresh()
    toast.add({ title: 'Ringkasan diperbarui', color: 'success', icon: 'i-lucide-check' })
  } catch (err) {
    toast.add({ title: 'Ringkasan belum bisa dibuat', description: errorMessage(err), color: 'error', icon: 'i-lucide-circle-alert' })
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <UCard>
    <template #header>
      <div class="flex items-start justify-between gap-2">
        <div>
          <p class="font-semibold text-highlighted flex items-center gap-2">
            <UIcon
              name="i-lucide-sparkles"
              class="text-primary"
            />
            Ringkasan harian AI
          </p>
          <p class="text-xs text-muted">
            {{ summary ? `Kondisi ${dayLabel} · dibuat dari angka agregat, tanpa data pelanggan` : 'Dibuat otomatis setiap pukul 07.00 WIB' }}
          </p>
        </div>
        <UButton
          v-if="props.canRegenerate"
          icon="i-lucide-refresh-cw"
          color="neutral"
          variant="ghost"
          size="sm"
          :loading="busy"
          :disabled="status === 'pending'"
          @click="regenerate"
        >
          Buat ulang
        </UButton>
      </div>
    </template>

    <div
      v-if="summary"
      class="space-y-4"
    >
      <p class="text-sm leading-relaxed text-default whitespace-pre-line">
        {{ summary.summary }}
      </p>
      <div>
        <p class="text-xs font-medium text-muted uppercase tracking-wide mb-2">
          Saran untuk hari ini
        </p>
        <ol class="space-y-2">
          <li
            v-for="(r, i) in summary.recommendations"
            :key="i"
            class="flex gap-3 text-sm"
          >
            <span class="flex size-6 shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary text-xs font-semibold">{{ i + 1 }}</span>
            <span class="text-default">{{ r }}</span>
          </li>
        </ol>
      </div>
      <div>
        <UButton
          :icon="showMetrics ? 'i-lucide-chevron-up' : 'i-lucide-chevron-down'"
          color="neutral"
          variant="link"
          size="xs"
          class="px-0"
          @click="showMetrics = !showMetrics"
        >
          {{ showMetrics ? 'Sembunyikan' : 'Lihat' }} angka yang dipakai AI
        </UButton>
        <pre
          v-if="showMetrics"
          class="mt-2 max-h-64 overflow-auto rounded-md bg-elevated p-3 text-xs text-muted"
        >{{ JSON.stringify(summary.metrics, null, 2) }}</pre>
      </div>
      <p class="text-xs text-dimmed">
        AI bisa keliru: cek angka di atas sebelum mengambil keputusan besar.
      </p>
    </div>
    <UEmpty
      v-else
      icon="i-lucide-sparkles"
      title="Belum ada ringkasan"
      description="Ringkasan pertama muncul besok pukul 07.00 WIB, setelah ada aktivitas lead atau chat dan AI sudah dikonfigurasi."
      size="sm"
    />
  </UCard>
</template>
