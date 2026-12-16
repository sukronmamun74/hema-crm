<script setup lang="ts">
const props = defineProps<{
  message: {
    id: string
    direction: 'in' | 'out'
    senderType: 'contact' | 'user' | 'ai' | 'system'
    isInternalNote: boolean
    body: string | null
    hasMedia: boolean
    mediaMime: string | null
    mediaName: string | null
    templateName: string | null
    status: string
    error: string | null
    createdAt: string
    senderName: string | null
  }
}>()

const m = computed(() => props.message)
const isImage = computed(() => !!m.value.mediaMime?.startsWith('image/'))
const isAudio = computed(() => !!m.value.mediaMime?.startsWith('audio/'))
const STATUS: Record<string, { icon: string, label: string, class?: string }> = {
  queued: { icon: 'i-lucide-clock', label: 'Mengirim…' },
  sent: { icon: 'i-lucide-check', label: 'Terkirim' },
  delivered: { icon: 'i-lucide-check-check', label: 'Diterima' },
  read: { icon: 'i-lucide-check-check', label: 'Dibaca', class: 'text-info' },
  failed: { icon: 'i-lucide-circle-alert', label: 'Gagal', class: 'text-error' }
}
const ERRORS: Record<string, string> = {
  window_closed: 'Lewat 24 jam, perlu template',
  opt_out: 'Pelanggan sudah opt-out',
  channel_inactive: 'Kanal tidak aktif',
  no_token: 'Token kanal belum diisi',
  media_download_failed: 'Lampiran gagal diunduh',
  media_type_not_allowed: 'Jenis lampiran tidak didukung',
  media_not_available: 'Lampiran tidak tersedia'
}
const errorText = computed(() => m.value.error ? (ERRORS[m.value.error] ?? 'Tidak terkirim') : '')
const senderLabel = computed(() => {
  if (m.value.isInternalNote) return `Catatan internal · ${m.value.senderName ?? ''}`
  if (m.value.senderType === 'system') return 'Follow-up otomatis'
  if (m.value.senderType === 'ai') return 'AI'
  return m.value.senderName ?? ''
})
</script>

<template>
  <div
    class="flex"
    :class="m.direction === 'in' ? 'justify-start' : 'justify-end'"
  >
    <div
      class="max-w-[80%] sm:max-w-[70%] rounded-2xl px-3.5 py-2 text-sm shadow-xs"
      :class="[
        m.isInternalNote ? 'bg-warning/10 border border-warning/30 rounded-br-md'
        : m.direction === 'in' ? 'bg-elevated rounded-bl-md' : 'bg-primary/10 rounded-br-md'
      ]"
    >
      <p
        v-if="m.direction === 'out' && senderLabel"
        class="text-xs font-medium mb-0.5"
        :class="m.isInternalNote ? 'text-warning' : 'text-primary'"
      >
        <UIcon
          v-if="m.isInternalNote"
          name="i-lucide-lock"
          class="size-3 align-[-1px]"
        />
        {{ senderLabel }}
      </p>
      <template v-if="m.hasMedia">
        <a
          v-if="isImage"
          :href="`/api/media/${m.id}`"
          target="_blank"
          rel="noopener"
        >
          <img
            :src="`/api/media/${m.id}`"
            :alt="m.mediaName ?? 'Gambar dari pelanggan'"
            class="rounded-lg max-h-64 mb-1"
            loading="lazy"
          >
        </a>
        <audio
          v-else-if="isAudio"
          :src="`/api/media/${m.id}`"
          controls
          class="mb-1 max-w-full"
        />
        <UButton
          v-else
          :to="`/api/media/${m.id}`"
          external
          target="_blank"
          icon="i-lucide-paperclip"
          color="neutral"
          variant="outline"
          size="sm"
          class="mb-1"
        >
          {{ m.mediaName ?? 'Lampiran' }}
        </UButton>
      </template>
      <!-- Plain text interpolation only: customer content is never rendered as HTML. -->
      <p
        v-if="m.body"
        class="whitespace-pre-wrap break-words text-default"
      >
        {{ m.body }}
      </p>
      <p
        v-if="m.templateName"
        class="text-xs text-muted mt-1"
      >
        <UIcon
          name="i-lucide-file-text"
          class="size-3 align-[-1px]"
        /> Template {{ m.templateName.split(':')[0] }}
      </p>
      <div class="flex items-center justify-end gap-1 mt-0.5 text-[11px] text-muted">
        <span
          v-if="errorText"
          class="text-error me-1"
        >{{ errorText }}</span>
        <span>{{ fmtTime(m.createdAt) }}</span>
        <UTooltip
          v-if="m.direction === 'out' && !m.isInternalNote && STATUS[m.status]"
          :text="STATUS[m.status]!.label"
        >
          <UIcon
            :name="STATUS[m.status]!.icon"
            class="size-3.5"
            :class="STATUS[m.status]!.class"
            :aria-label="STATUS[m.status]!.label"
          />
        </UTooltip>
      </div>
    </div>
  </div>
</template>
