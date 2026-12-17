<script setup lang="ts">
import type { InternalApi } from 'nitropack/types'
import type { StageItem } from './types'

type LeadDetail = InternalApi['/api/leads/:id']['get']

const props = defineProps<{ leadId: string | null, stages: StageItem[] }>()
const emit = defineEmits<{ close: [], changed: [] }>()

const open = computed({
  get: () => !!props.leadId,
  set: v => !v && emit('close')
})
const toast = useToast()
const { can } = usePermissions()
const { user } = useUserSession()
const editable = computed(() => can('leads:edit'))

const { data, refresh, status } = await useFetch<LeadDetail>(() => `/api/leads/${props.leadId}`, { immediate: !!props.leadId, watch: false, key: 'lead-detail' })
watch(() => props.leadId, id => id && refresh())
const { data: members } = await useFetch('/api/members', { key: 'members', default: () => [] })

const form = reactive({ title: '', product: '', valueIdr: null as number | null, score: null as number | null, tags: [] as string[], expectedCloseAt: '' })
watch(data, (d) => {
  if (!d) return
  form.title = d.lead.title ?? ''
  form.product = d.lead.product ?? ''
  form.valueIdr = d.lead.valueIdr
  form.score = d.lead.score
  form.tags = [...d.lead.tags]
  form.expectedCloseAt = d.lead.expectedCloseAt ? toWibInput(d.lead.expectedCloseAt).slice(0, 10) : ''
}, { immediate: true })

const stageName = (id: unknown) => props.stages.find(s => s.id === id)?.name ?? '—'
const stageItems = computed(() => props.stages.map(s => ({ label: s.name, value: s.id })))
const ownerItems = computed(() => [
  { label: 'Belum ada', value: '__none' },
  ...(members.value ?? []).map(m => ({ label: m.id === user.value?.id ? `${m.name} (saya)` : m.name, value: m.id }))
])
const canReassign = computed(() => can('leads:bulk') || (!data.value?.lead.ownerId && editable.value))

async function patch(body: Record<string, unknown>, success = 'Disimpan') {
  if (!props.leadId) return false
  try {
    await $fetch(`/api/leads/${props.leadId}`, { method: 'PATCH', body })
    toast.add({ title: success, color: 'success' })
    await refresh()
    emit('changed')
    return true
  } catch (err) {
    toast.add({ title: errorMessage(err), color: 'error' })
    return false
  }
}

const saving = ref(false)
async function save() {
  saving.value = true
  await patch({
    title: form.title.trim() || null,
    product: form.product.trim() || null,
    valueIdr: form.valueIdr ?? null,
    score: form.score ?? null,
    tags: form.tags,
    expectedCloseAt: form.expectedCloseAt ? fromWibInput(`${form.expectedCloseAt}T12:00`) : null
  })
  saving.value = false
}

// Moving to a lost stage asks for a reason first (FR-LEAD-04).
const lostFor = ref<string>()
const lostReason = ref('')
// Master lists from Settings → Bisnis (FR-SET-06): picked as chips, free text still allowed.
const { data: wsSettings } = useFetch('/api/settings/workspace', { key: 'workspace-settings', lazy: true })
const lostReasonOptions = computed(() => wsSettings.value?.lostReasons ?? [])
const tagSuggestions = computed(() => (wsSettings.value?.tags ?? []).filter(t => !form.tags.includes(t)))
function changeStage(stageId: string) {
  if (stageId === data.value?.lead.stageId) return
  const stage = props.stages.find(s => s.id === stageId)
  if (stage?.kind === 'lost') {
    lostFor.value = stageId
    return
  }
  void patch({ stageId }, `Dipindah ke ${stage?.name}`)
}
async function confirmLost() {
  if (!lostFor.value) return
  if (await patch({ stageId: lostFor.value, lostReason: lostReason.value }, 'Lead ditandai gagal')) {
    lostFor.value = undefined
    lostReason.value = ''
  }
}
function changeOwner(v: string) {
  void patch({ ownerId: v === '__none' ? null : v }, 'Penanggung jawab diganti')
}

// Manual follow-up (FR-FUP-05).
const fu = reactive({ open: false, kind: 'reminder' as 'reminder' | 'auto', dueAt: '', message: '', note: '' })
function openFollowup() {
  fu.open = true
  fu.dueAt = toWibInput(new Date(Date.now() + 24 * 3_600_000)).slice(0, 11) + '10:00'
  fu.message = ''
  fu.note = ''
}
async function createFollowup() {
  try {
    await $fetch('/api/followups', {
      method: 'POST',
      body: { leadId: props.leadId, kind: fu.kind, dueAt: fromWibInput(fu.dueAt), message: fu.kind === 'auto' ? fu.message : undefined, note: fu.note || undefined }
    })
    fu.open = false
    toast.add({ title: 'Follow-up dijadwalkan', color: 'success' })
    await refresh()
    emit('changed')
  } catch (err) {
    toast.add({ title: errorMessage(err), color: 'error' })
  }
}

// AI lead score (FR-AI-02). Only AI-sourced reasons are shown; a manual score just shows who set it.
type ScoreReasons = { source?: 'ai' | 'manual', reasons?: string[], urgency?: string, need?: string, budgetIdr?: number | null }
const scoreInfo = computed(() => (data.value?.lead.scoreReasons ?? null) as ScoreReasons | null)
const URGENCY: Record<string, string> = { low: 'Santai', medium: 'Sedang', high: 'Mendesak' }
const scoring = ref(false)
async function scoreWithAi() {
  scoring.value = true
  try {
    await $fetch(`/api/leads/${props.leadId}/score`, { method: 'POST' })
    toast.add({ title: 'Lead sudah dinilai AI', color: 'success' })
    await refresh()
    emit('changed')
  } catch (err) {
    toast.add({ title: errorMessage(err), color: 'warning' })
  } finally {
    scoring.value = false
  }
}

function activityText(a: { verb: string, meta: unknown }) {
  const m = (a.meta ?? {}) as Record<string, unknown>
  if (a.verb === 'lead.stage_changed') {
    return `${stageName(m.from)} → ${stageName(m.to)}${typeof m.durationMs === 'number' ? ` · ${durationLabel(m.durationMs)} di tahap sebelumnya` : ''}${m.lostReason ? ` · alasan: ${m.lostReason}` : ''}`
  }
  if (a.verb === 'lead.updated' && Array.isArray(m.fields)) return `Mengubah ${m.fields.length} kolom`
  return ''
}
</script>

<template>
  <USlideover
    v-model:open="open"
    :title="data?.contact?.name || fmtPhone(data?.contact?.phoneE164) || 'Lead'"
    :description="data ? `Dibuat ${fmtDateTime(data.lead.createdAt)} · ${sourceLabel((data.lead.source as { channel?: string })?.channel)}` : ' '"
    :ui="{ content: 'max-w-lg', body: 'space-y-6' }"
  >
    <template #body>
      <div
        v-if="!data && status === 'pending'"
        class="space-y-3"
      >
        <USkeleton class="h-8 w-1/2" />
        <USkeleton class="h-32 w-full" />
      </div>
      <template v-else-if="data">
        <div class="flex flex-wrap items-center gap-2">
          <UBadge
            :label="data.lead.status === 'open' ? 'Terbuka' : data.lead.status === 'won' ? 'Closing' : 'Gagal'"
            :color="data.lead.status === 'won' ? 'success' : data.lead.status === 'lost' ? 'error' : 'info'"
            variant="subtle"
          />
          <UBadge
            v-if="data.contact?.optOutAt"
            label="Opt-out"
            color="error"
            variant="outline"
          />
          <UButton
            v-if="data.conversationId"
            :to="`/inbox/${data.conversationId}`"
            label="Buka chat"
            icon="i-lucide-message-circle"
            size="xs"
            color="neutral"
            variant="outline"
          />
          <UButton
            v-if="data.contact"
            :to="`/contacts/${data.contact.id}`"
            label="Profil kontak"
            icon="i-lucide-contact"
            size="xs"
            color="neutral"
            variant="outline"
          />
        </div>
        <p
          v-if="data.lead.lostReason"
          class="text-sm text-error"
        >
          Alasan gagal: {{ data.lead.lostReason }}
        </p>

        <div class="rounded-lg border border-default p-3 space-y-2">
          <div class="flex items-center gap-2">
            <UIcon
              name="i-lucide-gauge"
              class="size-4 text-primary"
            />
            <span class="text-sm font-medium text-highlighted">Skor lead</span>
            <span class="text-lg font-semibold text-highlighted tabular-nums">{{ data.lead.score ?? '—' }}</span>
            <UBadge
              v-if="scoreInfo?.source"
              :label="scoreInfo.source === 'ai' ? 'dari AI' : 'manual'"
              color="neutral"
              variant="subtle"
              size="sm"
            />
            <UButton
              v-if="editable"
              class="ms-auto"
              icon="i-lucide-sparkles"
              size="xs"
              color="neutral"
              variant="outline"
              :loading="scoring"
              @click="scoreWithAi"
            >
              Nilai dengan AI
            </UButton>
          </div>
          <template v-if="scoreInfo?.source === 'ai'">
            <dl class="grid grid-cols-2 gap-x-3 gap-y-1 text-xs">
              <template v-if="scoreInfo.need">
                <dt class="text-muted">
                  Kebutuhan
                </dt>
                <dd class="text-default">
                  {{ scoreInfo.need }}
                </dd>
              </template>
              <template v-if="scoreInfo.urgency">
                <dt class="text-muted">
                  Urgensi
                </dt>
                <dd class="text-default">
                  {{ URGENCY[scoreInfo.urgency] ?? scoreInfo.urgency }}
                </dd>
              </template>
              <template v-if="scoreInfo.budgetIdr">
                <dt class="text-muted">
                  Perkiraan budget
                </dt>
                <dd class="text-default">
                  {{ fmtIdr(scoreInfo.budgetIdr) }}
                </dd>
              </template>
            </dl>
            <ul
              v-if="scoreInfo.reasons?.length"
              class="text-xs text-muted list-disc ps-4 space-y-0.5"
            >
              <li
                v-for="r in scoreInfo.reasons"
                :key="r"
              >
                {{ r }}
              </li>
            </ul>
          </template>
        </div>

        <div class="grid grid-cols-2 gap-3">
          <UFormField label="Tahap">
            <USelect
              :model-value="data.lead.stageId"
              :items="stageItems"
              :disabled="!editable"
              class="w-full"
              @update:model-value="v => changeStage(v as string)"
            />
          </UFormField>
          <UFormField label="Penanggung jawab">
            <USelect
              :model-value="data.lead.ownerId ?? '__none'"
              :items="ownerItems"
              :disabled="!canReassign"
              class="w-full"
              @update:model-value="v => changeOwner(v as string)"
            />
          </UFormField>
        </div>

        <UForm
          :state="form"
          class="space-y-3"
          :disabled="!editable"
          @submit="save"
        >
          <UFormField label="Judul">
            <UInput
              v-model="form.title"
              placeholder="mis. Bekam 2 orang, Sabtu pagi"
              class="w-full"
            />
          </UFormField>
          <div class="grid grid-cols-2 gap-3">
            <UFormField label="Produk / layanan">
              <UInput
                v-model="form.product"
                class="w-full"
              />
            </UFormField>
            <UFormField label="Nilai (Rp)">
              <UInputNumber
                v-model="form.valueIdr"
                :min="0"
                :step="50000"
                :format-options="{ style: 'currency', currency: 'IDR', maximumFractionDigits: 0 }"
                locale="id-ID"
                class="w-full"
              />
            </UFormField>
            <UFormField
              label="Skor"
              hint="0–100"
            >
              <UInputNumber
                v-model="form.score"
                :min="0"
                :max="100"
                class="w-full"
              />
            </UFormField>
            <UFormField label="Perkiraan closing">
              <UInput
                v-model="form.expectedCloseAt"
                type="date"
                class="w-full"
              />
            </UFormField>
          </div>
          <UFormField
            label="Tag"
            hint="Enter untuk menambah"
          >
            <UInputTags
              v-model="form.tags"
              :max="20"
              class="w-full"
            />
            <div
              v-if="editable && tagSuggestions.length"
              class="flex flex-wrap gap-1 mt-1.5"
            >
              <UButton
                v-for="t in tagSuggestions"
                :key="t"
                size="xs"
                color="neutral"
                variant="soft"
                icon="i-lucide-plus"
                :label="t"
                @click="form.tags = [...form.tags, t]"
              />
            </div>
          </UFormField>
          <UButton
            v-if="editable"
            type="submit"
            label="Simpan perubahan"
            :loading="saving"
          />
        </UForm>

        <USeparator />

        <section class="space-y-3">
          <div class="flex items-center justify-between">
            <h3 class="text-sm font-semibold text-highlighted">
              Follow-up
            </h3>
            <UButton
              v-if="editable && data.lead.status === 'open'"
              label="Jadwalkan"
              icon="i-lucide-plus"
              size="xs"
              variant="soft"
              @click="openFollowup"
            />
          </div>
          <div
            v-if="fu.open"
            class="rounded-md border border-default p-3 space-y-3"
          >
            <URadioGroup
              v-model="fu.kind"
              orientation="horizontal"
              :items="[{ label: 'Pengingat untuk saya', value: 'reminder' }, { label: 'Kirim pesan otomatis', value: 'auto' }]"
            />
            <UFormField
              label="Waktu (WIB)"
              :hint="fu.kind === 'auto' ? 'Pesan hanya dikirim 08.00–20.00' : undefined"
            >
              <UInput
                v-model="fu.dueAt"
                type="datetime-local"
                class="w-full"
              />
            </UFormField>
            <UFormField
              v-if="fu.kind === 'auto'"
              label="Pesan"
              hint="{{nama}} diganti nama pelanggan"
            >
              <UTextarea
                v-model="fu.message"
                :rows="3"
                class="w-full"
              />
            </UFormField>
            <UFormField label="Catatan (opsional)">
              <UInput
                v-model="fu.note"
                class="w-full"
              />
            </UFormField>
            <div class="flex justify-end gap-2">
              <UButton
                label="Batal"
                color="neutral"
                variant="ghost"
                @click="fu.open = false"
              />
              <UButton
                label="Simpan"
                :disabled="!fu.dueAt || (fu.kind === 'auto' && !fu.message.trim())"
                @click="createFollowup"
              />
            </div>
          </div>
          <p
            v-if="!data.followups.length && !fu.open"
            class="text-sm text-muted"
          >
            Belum ada follow-up.
          </p>
          <ul class="space-y-2">
            <li
              v-for="f in data.followups"
              :key="f.id"
              class="flex items-start justify-between gap-3 text-sm"
            >
              <div class="min-w-0">
                <p class="text-default">
                  <UIcon
                    :name="f.kind === 'auto' ? 'i-lucide-send' : 'i-lucide-bell'"
                    class="size-3.5 text-muted align-[-2px]"
                  />
                  {{ fmtDateTime(f.dueAt) }}
                </p>
                <p class="text-xs text-muted truncate">
                  {{ f.message || f.note || '—' }}<template v-if="f.cancelReason">
                    · {{ cancelReasonLabel(f.cancelReason) }}
                  </template>
                </p>
              </div>
              <UBadge
                :label="FOLLOWUP_STATUS[f.status]?.label ?? f.status"
                :color="FOLLOWUP_STATUS[f.status]?.color ?? 'neutral'"
                variant="subtle"
                size="sm"
              />
            </li>
          </ul>
        </section>

        <USeparator />

        <section class="space-y-3">
          <h3 class="text-sm font-semibold text-highlighted">
            Riwayat
          </h3>
          <ol class="relative border-s border-default ms-1.5 space-y-4">
            <li
              v-for="a in data.activities"
              :key="a.id"
              class="ps-4"
            >
              <span class="absolute -start-1.5 mt-1.5 size-3 rounded-full bg-elevated ring-2 ring-default" />
              <p class="text-sm text-default">
                {{ activityLabel(a.verb) }}
                <span
                  v-if="a.verb === 'lead.stage_changed'"
                  class="text-muted"
                >· {{ activityText(a) }}</span>
                <span
                  v-else-if="activityText(a)"
                  class="text-muted"
                >· {{ activityText(a) }}</span>
              </p>
              <p class="text-xs text-muted">
                {{ fmtDateTime(a.at) }} · {{ a.actorName ?? (a.actorType === 'system' ? 'Sistem' : a.actorType === 'contact' ? 'Pelanggan' : '—') }}
              </p>
            </li>
          </ol>
        </section>
      </template>
    </template>
  </USlideover>

  <UModal
    :open="!!lostFor"
    title="Tandai lead gagal"
    description="Alasan membantu tim memperbaiki penjualan berikutnya."
    @update:open="v => !v && (lostFor = undefined)"
  >
    <template #body>
      <div
        v-if="lostReasonOptions.length"
        class="flex flex-wrap gap-1.5 mb-3"
      >
        <UButton
          v-for="r in lostReasonOptions"
          :key="r"
          size="sm"
          :color="lostReason === r ? 'primary' : 'neutral'"
          :variant="lostReason === r ? 'solid' : 'outline'"
          :label="r"
          @click="lostReason = r"
        />
      </div>
      <UFormField
        label="Alasan"
        required
      >
        <UTextarea
          v-model="lostReason"
          :rows="3"
          placeholder="mis. Harga tidak cocok, pilih kompetitor"
          autofocus
          class="w-full"
        />
      </UFormField>
    </template>
    <template #footer>
      <div class="flex justify-end gap-2 w-full">
        <UButton
          label="Batal"
          color="neutral"
          variant="ghost"
          @click="lostFor = undefined"
        />
        <UButton
          label="Tandai gagal"
          color="error"
          :disabled="lostReason.trim().length < 3"
          @click="confirmLost"
        />
      </div>
    </template>
  </UModal>
</template>
