<script setup lang="ts">
import { fillVariables } from '#shared/utils/variables'

const props = defineProps<{
  conversationId: string
  windowOpen: boolean
  optedOut: boolean
  contactName: string | null
  channel: string
}>()
const emit = defineEmits<{ sent: [] }>()

const { user } = useUserSession()
const toast = useToast()
const mode = ref<'reply' | 'note'>('reply')
const text = ref('')
const sending = ref(false)
const textarea = useTemplateRef<{ textareaRef?: HTMLTextAreaElement }>('textarea')

const { data: quickReplies } = await useFetch('/api/quick-replies', { key: 'quick-replies', default: () => [] })
const { data: templates } = await useFetch('/api/templates', { key: 'templates', default: () => [] })
const approved = computed(() => (templates.value ?? []).filter(t => t.approved))

// AI assist (FR-AI-01..04): latest unused Responder draft for this conversation.
const { data: aiStatus } = useFetch('/api/ai/status', { key: 'ai-status', lazy: true, server: false })
const aiState = computed(() => aiStatus.value?.state ?? 'disabled')
const { data: draftData, refresh: refreshDraft } = useFetch(() => `/api/conversations/${props.conversationId}/draft`, {
  key: computed(() => `draft-${props.conversationId}`),
  lazy: true,
  server: false
})
const draft = computed(() => draftData.value?.draft ?? null)
const usedRunId = ref<string | null>(null)
const drafting = ref(false)
useRealtime((e) => {
  if (e.type === 'ai.draft' && e.conversationId === props.conversationId) void refreshDraft()
})
watch(() => props.conversationId, () => {
  usedRunId.value = null
})

function useDraft() {
  if (!draft.value?.reply) return
  mode.value = 'reply'
  text.value = draft.value.reply
  usedRunId.value = draft.value.runId
  nextTick(() => textarea.value?.textareaRef?.focus())
}

async function generateDraft() {
  drafting.value = true
  try {
    draftData.value = await $fetch(`/api/conversations/${props.conversationId}/draft`, { method: 'POST' })
  } catch (err) {
    toast.add({ title: errorMessage(err), color: 'warning' })
  } finally {
    drafting.value = false
  }
}

async function dismissDraft() {
  if (!draft.value) return
  const runId = draft.value.runId
  draftData.value = { draft: null }
  if (usedRunId.value === runId) usedRunId.value = null
  await $fetch(`/api/conversations/${props.conversationId}/draft/dismiss`, { method: 'POST', body: { runId } }).catch(() => refreshDraft())
}

// "/" opens quick replies (FR-INBOX-06).
const slashQuery = computed(() => (text.value.startsWith('/') && !text.value.includes(' ') ? text.value.slice(1).toLowerCase() : null))
const matches = computed(() => slashQuery.value === null ? [] : (quickReplies.value ?? []).filter(q => q.shortcut.includes(slashQuery.value!)).slice(0, 6))
const highlighted = ref(0)
watch(matches, () => (highlighted.value = 0))

function pickQuickReply(q: { body: string }) {
  text.value = fillVariables(q.body, { nama: props.contactName, cs: user.value?.name })
  nextTick(() => textarea.value?.textareaRef?.focus())
}

function onKeydown(e: KeyboardEvent) {
  if (matches.value.length) {
    const n = matches.value.length
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      highlighted.value = (highlighted.value + (e.key === 'ArrowDown' ? 1 : n - 1)) % n
      return
    }
    if (e.key === 'Enter' || e.key === 'Tab') {
      e.preventDefault()
      pickQuickReply(matches.value[highlighted.value]!)
      return
    }
  }
  if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
    e.preventDefault()
    void send()
  }
}

const canFreeText = computed(() => mode.value === 'note' || (props.windowOpen && !props.optedOut))

async function send() {
  const body = text.value.trim()
  if (!body || sending.value || !canFreeText.value) return
  sending.value = true
  try {
    const isReply = mode.value === 'reply'
    await $fetch(`/api/conversations/${props.conversationId}/messages`, {
      method: 'POST',
      body: isReply ? { kind: 'text', body, ...(usedRunId.value ? { aiRunId: usedRunId.value } : {}) } : { kind: 'note', body }
    })
    text.value = ''
    if (isReply && usedRunId.value) {
      usedRunId.value = null
      draftData.value = { draft: null }
    }
    emit('sent')
  } catch (err) {
    toast.add({ title: errorMessage(err), color: 'error' })
  } finally {
    sending.value = false
  }
}

// Template picker for the closed 24 h window (FR-INBOX-05).
const templateId = ref<string>()
const params = ref<string[]>([])
const selectedTemplate = computed(() => approved.value.find(t => t.id === templateId.value))
watch(selectedTemplate, (t) => {
  params.value = Array.from({ length: t?.variableCount ?? 0 }, (_, i) => (i === 0 ? (props.contactName ?? '') : ''))
})
const preview = computed(() => selectedTemplate.value?.body.replace(/\{\{(\d+)\}\}/g, (_, n: string) => params.value[Number(n) - 1] || `{{${n}}}`) ?? '')

async function sendTemplate() {
  if (!selectedTemplate.value || sending.value) return
  sending.value = true
  try {
    await $fetch(`/api/conversations/${props.conversationId}/messages`, { method: 'POST', body: { kind: 'template', templateId: selectedTemplate.value.id, params: params.value } })
    templateId.value = undefined
    emit('sent')
  } catch (err) {
    toast.add({ title: errorMessage(err), color: 'error' })
  } finally {
    sending.value = false
  }
}
</script>

<template>
  <div class="border-t border-default p-3 sm:p-4 space-y-2 bg-default">
    <UAlert
      v-if="optedOut && mode === 'reply'"
      color="error"
      variant="subtle"
      icon="i-lucide-ban"
      title="Pelanggan sudah berhenti berlangganan (opt-out)."
      description="Pesan tidak bisa dikirim. Kamu masih bisa menulis catatan internal."
    />

    <div
      v-else-if="!windowOpen && mode === 'reply'"
      class="space-y-2"
    >
      <UAlert
        color="warning"
        variant="subtle"
        icon="i-lucide-clock-alert"
        title="Sudah lewat 24 jam sejak pesan terakhir pelanggan"
        :description="channel === 'whatsapp' ? 'Aturan WhatsApp: pesan bebas tidak bisa dikirim. Pakai template yang sudah disetujui.' : `Aturan ${sourceLabel(channel)}: pesan baru bisa dikirim setelah pelanggan membalas lagi. Buat pengingat follow-up untuk menghubungi lewat kanal lain.`"
      />
      <div
        v-if="channel === 'whatsapp' && approved.length"
        class="space-y-2"
      >
        <USelect
          v-model="templateId"
          :items="approved.map(t => ({ label: `${t.name} (${t.language})`, value: t.id }))"
          placeholder="Pilih template"
          class="w-full"
        />
        <div
          v-if="selectedTemplate"
          class="space-y-2"
        >
          <UInput
            v-for="(_, i) in params"
            :key="i"
            v-model="params[i]"
            :placeholder="`Isian {{${i + 1}}}`"
            class="w-full"
          />
          <p class="text-sm text-toned bg-elevated rounded-md p-2 whitespace-pre-wrap">
            {{ preview }}
          </p>
          <UButton
            icon="i-lucide-send"
            :loading="sending"
            :disabled="params.some(p => !p.trim())"
            @click="sendTemplate"
          >
            Kirim template
          </UButton>
        </div>
      </div>
      <p
        v-else-if="channel === 'whatsapp'"
        class="text-sm text-muted"
      >
        Belum ada template yang disetujui. Tambahkan di Pengaturan → Template.
      </p>
    </div>

    <div
      v-if="draft && mode === 'reply' && canFreeText && usedRunId !== draft.runId"
      class="rounded-lg border p-3 space-y-2"
      :class="draft.status === 'ok' ? 'border-primary/30 bg-primary/5' : draft.status === 'handoff' ? 'border-warning/40 bg-warning/5' : 'border-default bg-elevated/50'"
      role="region"
      aria-label="Draf balasan AI"
    >
      <div class="flex items-center gap-2 text-sm">
        <UIcon
          name="i-lucide-sparkles"
          class="size-4 text-primary shrink-0"
        />
        <span class="font-medium text-highlighted">Draf AI</span>
        <UBadge
          v-if="draft.confidence != null && draft.reply"
          color="neutral"
          variant="subtle"
          size="sm"
        >
          yakin {{ Math.round(draft.confidence * 100) }}%
        </UBadge>
        <UButton
          class="ms-auto"
          icon="i-lucide-x"
          color="neutral"
          variant="ghost"
          size="xs"
          aria-label="Buang draf"
          @click="dismissDraft"
        />
      </div>
      <p
        v-if="draft.status === 'handoff'"
        class="text-sm text-warning flex items-start gap-1.5"
      >
        <UIcon
          name="i-lucide-hand"
          class="size-4 mt-0.5 shrink-0"
        />
        <span>AI menyarankan CS yang menangani<span v-if="draft.handoffReason">: {{ draft.handoffReason }}</span></span>
      </p>
      <p
        v-if="draft.status === 'blocked'"
        class="text-sm text-error flex items-start gap-1.5"
      >
        <UIcon
          name="i-lucide-shield-alert"
          class="size-4 mt-0.5 shrink-0"
        />
        <span>Draf ditahan pengaman: {{ draft.findings.join(', ') || 'tidak lolos pemeriksaan' }}. Tulis balasan sendiri.</span>
      </p>
      <p
        v-else-if="draft.status === 'error' || draft.status === 'refused'"
        class="text-sm text-muted"
      >
        AI gagal membuat draf{{ draft.error ? ` (${draft.error})` : '' }}. Silakan balas manual.
      </p>
      <template v-if="draft.reply">
        <p class="text-sm text-default whitespace-pre-wrap">
          {{ draft.reply }}
        </p>
        <p
          v-if="draft.findings.length && draft.status !== 'blocked'"
          class="text-xs text-warning"
        >
          Periksa dulu: {{ draft.findings.join(', ') }}
        </p>
        <div class="flex gap-2">
          <UButton
            size="xs"
            icon="i-lucide-pencil-line"
            @click="useDraft"
          >
            Pakai draf
          </UButton>
          <UButton
            size="xs"
            color="neutral"
            variant="ghost"
            @click="dismissDraft"
          >
            Buang
          </UButton>
        </div>
      </template>
    </div>

    <div
      v-if="canFreeText"
      class="relative"
    >
      <div
        v-if="matches.length"
        class="absolute bottom-full mb-2 inset-x-0 rounded-lg border border-default bg-default shadow-lg overflow-hidden z-10"
        role="listbox"
        aria-label="Balasan cepat"
      >
        <button
          v-for="(q, i) in matches"
          :key="q.id"
          type="button"
          role="option"
          :aria-selected="i === highlighted"
          class="block w-full text-start px-3 py-2 text-sm"
          :class="i === highlighted ? 'bg-elevated' : 'hover:bg-elevated/50'"
          @mousedown.prevent="pickQuickReply(q)"
        >
          <span class="font-mono text-primary">/{{ q.shortcut }}</span>
          <span class="text-muted ms-2 truncate">{{ q.body }}</span>
        </button>
      </div>
      <UTextarea
        ref="textarea"
        v-model="text"
        :rows="2"
        :maxrows="8"
        autoresize
        :placeholder="mode === 'note' ? 'Catatan untuk tim (tidak terkirim ke pelanggan)…' : 'Tulis balasan… (ketik / untuk balasan cepat)'"
        class="w-full"
        :ui="{ base: mode === 'note' ? 'bg-warning/10' : '' }"
        :maxlength="4096"
        aria-label="Tulis pesan"
        @keydown="onKeydown"
      />
    </div>

    <div class="flex items-center gap-2">
      <UFieldGroup size="sm">
        <UButton
          :variant="mode === 'reply' ? 'solid' : 'outline'"
          color="neutral"
          icon="i-lucide-reply"
          @click="mode = 'reply'"
        >
          Balas
        </UButton>
        <UButton
          :variant="mode === 'note' ? 'solid' : 'outline'"
          color="warning"
          icon="i-lucide-lock"
          @click="mode = 'note'"
        >
          Catatan
        </UButton>
      </UFieldGroup>
      <UTooltip
        v-if="mode === 'reply' && canFreeText"
        :text="aiState === 'disabled' ? 'AI belum dikonfigurasi' : aiState === 'budget' ? 'Anggaran AI bulan ini habis' : 'Minta AI menyusun draf balasan'"
      >
        <UButton
          icon="i-lucide-sparkles"
          color="neutral"
          variant="ghost"
          size="sm"
          :loading="drafting"
          :disabled="aiState !== 'ok'"
          aria-label="Buat draf AI"
          @click="generateDraft"
        >
          <span class="hidden md:inline">Draf AI</span>
        </UButton>
      </UTooltip>
      <span class="text-xs text-muted hidden lg:inline">Enter kirim · Shift+Enter baris baru</span>
      <UButton
        v-if="canFreeText"
        class="ms-auto"
        :icon="mode === 'note' ? 'i-lucide-sticky-note' : 'i-lucide-send'"
        :color="mode === 'note' ? 'warning' : 'primary'"
        :loading="sending"
        :disabled="!text.trim()"
        @click="send"
      >
        {{ mode === 'note' ? 'Simpan catatan' : 'Kirim' }}
      </UButton>
    </div>
  </div>
</template>
