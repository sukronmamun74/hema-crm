<script setup lang="ts">
const props = defineProps<{
  detail: {
    contact?: { id: string, name: string | null, phone: string | null, email: string | null, tags: string[], optOutAt: string | null, createdAt: string } | null
    lead: { id: string, title: string | null, status: string, valueIdr: number | null, score: number | null, stageId: string, source: unknown, createdAt: string } | null
    stages: { id: string, name: string, kind: string, color: string }[]
  }
}>()
const emit = defineEmits<{ changed: [] }>()
const toast = useToast()

const source = computed(() => (props.detail.lead?.source ?? {}) as { channel?: string, referral?: { headline?: string, source_id?: string } | null, utm?: Record<string, string> | null })
const stageItems = computed(() => props.detail.stages.filter(s => s.kind !== 'lost').map(s => ({ label: s.name, value: s.id })))

async function moveStage(stageId: string) {
  if (!props.detail.lead) return
  try {
    await $fetch(`/api/leads/${props.detail.lead.id}`, { method: 'PATCH', body: { stageId } })
    toast.add({ title: 'Tahap lead diperbarui', color: 'success' })
    emit('changed')
  } catch (err) {
    toast.add({ title: errorMessage(err), color: 'error' })
  }
}
</script>

<template>
  <aside class="w-80 shrink-0 border-s border-default overflow-y-auto flex-col">
    <div
      v-if="detail.contact"
      class="p-4 space-y-4"
    >
      <div class="flex flex-col items-center text-center gap-2 pt-2">
        <UAvatar
          :alt="contactLabel(detail.contact)"
          size="3xl"
        />
        <div>
          <p class="font-semibold text-highlighted">
            {{ contactLabel(detail.contact) }}
          </p>
          <p class="text-sm text-muted">
            {{ fmtPhone(detail.contact.phone) }}
          </p>
        </div>
        <UBadge
          v-if="detail.contact.optOutAt"
          color="error"
          variant="subtle"
          icon="i-lucide-ban"
        >
          Opt-out sejak {{ fmtDateTime(detail.contact.optOutAt) }}
        </UBadge>
        <UButton
          :to="`/contacts/${detail.contact.id}`"
          size="xs"
          variant="link"
          trailing-icon="i-lucide-arrow-right"
        >
          Profil lengkap
        </UButton>
      </div>

      <USeparator />

      <div
        v-if="detail.lead"
        class="space-y-3"
      >
        <div class="flex items-center justify-between">
          <p class="text-sm font-semibold text-highlighted">
            Lead
          </p>
          <UBadge
            :color="detail.lead.status === 'won' ? 'success' : detail.lead.status === 'lost' ? 'error' : 'primary'"
            variant="subtle"
          >
            {{ detail.lead.status === 'won' ? 'Closing' : detail.lead.status === 'lost' ? 'Gagal' : 'Aktif' }}
          </UBadge>
        </div>
        <UFormField label="Tahap">
          <USelect
            :model-value="detail.lead.stageId"
            :items="stageItems"
            :disabled="detail.lead.status !== 'open'"
            class="w-full"
            @update:model-value="(v) => moveStage(v as string)"
          />
        </UFormField>
        <dl class="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1.5 text-sm">
          <dt class="text-muted">
            Nilai
          </dt>
          <dd class="text-toned text-end">
            {{ fmtIdr(detail.lead.valueIdr) }}
          </dd>
          <dt class="text-muted">
            Skor
          </dt>
          <dd class="text-toned text-end">
            {{ detail.lead.score ?? '—' }}
          </dd>
          <dt class="text-muted">
            Sumber
          </dt>
          <dd class="text-toned text-end">
            {{ sourceLabel(source.channel) }}
          </dd>
          <template v-if="source.referral?.headline">
            <dt class="text-muted">
              Iklan
            </dt>
            <dd class="text-toned text-end truncate">
              {{ source.referral.headline }}
            </dd>
          </template>
          <dt class="text-muted">
            Masuk
          </dt>
          <dd class="text-toned text-end">
            {{ fmtDateTime(detail.lead.createdAt) }}
          </dd>
        </dl>
        <UButton
          :to="`/leads?lead=${detail.lead.id}`"
          size="xs"
          variant="link"
          trailing-icon="i-lucide-arrow-right"
        >
          Buka di pipeline
        </UButton>
      </div>
      <p
        v-else
        class="text-sm text-muted"
      >
        Belum ada lead untuk kontak ini.
      </p>
    </div>
  </aside>
</template>
