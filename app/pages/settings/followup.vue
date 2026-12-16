<script setup lang="ts">
definePageMeta({ permission: 'followup_rules:manage' })
useSeoMeta({ title: 'Aturan follow-up — HEMA CRM' })

const toast = useToast()
const { data: rules, refresh } = await useFetch('/api/followup-rules', { key: 'followup-rules', default: () => [] })
const { data: pipelines } = await useFetch('/api/pipelines', { key: 'pipelines', default: () => [] })
const { data: templates } = await useFetch('/api/templates', { key: 'templates', default: () => [] })
const stageItems = computed(() => (pipelines.value ?? []).flatMap(p => p.stages.filter(s => s.kind === 'open').map(s => ({ label: pipelines.value!.length > 1 ? `${p.name} · ${s.name}` : s.name, value: s.id }))))
const templateItems = computed(() => [{ label: 'Tanpa template', value: '__none' }, ...(templates.value ?? []).filter(t => t.approved).map(t => ({ label: `${t.name} (${t.language})`, value: t.id }))])

const UNITS = [{ label: 'menit', value: 1 }, { label: 'jam', value: 60 }, { label: 'hari', value: 1440 }]
const MAX_STEPS = 5
interface StepForm { amount: number, unit: number, message: string, templateId: string, aiPersonal: boolean }
const { data: aiStatus } = await useFetch('/api/ai/status', { key: 'ai-status' })
const aiOn = computed(() => aiStatus.value?.state === 'ok')

const toStep = (m: { delayMinutes: number, message: string, templateId?: string | null, aiPersonal?: boolean }): StepForm => {
  const unit = m.delayMinutes % 1440 === 0 ? 1440 : m.delayMinutes % 60 === 0 ? 60 : 1
  return { amount: m.delayMinutes / unit, unit, message: m.message, templateId: m.templateId ?? '__none', aiPersonal: !!m.aiPersonal }
}
const fromStep = (s: StepForm) => ({
  delayMinutes: Math.round(s.amount * s.unit),
  message: s.message.trim(),
  templateId: s.templateId === '__none' ? null : s.templateId,
  aiPersonal: s.aiPersonal
})
const modal = reactive({ open: false, id: '', name: '', stageId: '', active: true, steps: [] as StepForm[] })
function openNew() {
  Object.assign(modal, {
    open: true, id: '', name: '', stageId: stageItems.value[0]?.value ?? '', active: true,
    steps: [toStep({ delayMinutes: 1440, message: 'Halo {{nama}}, apakah masih tertarik? Kami siap bantu jadwalkan 🙏' })]
  })
}
function openEdit(r: NonNullable<typeof rules.value>[number]) {
  Object.assign(modal, { open: true, id: r.id, name: r.name, stageId: r.triggerStageId, active: r.active, steps: [toStep(r), ...(r.extraSteps ?? []).map(toStep)] })
}
function addStep() {
  if (modal.steps.length < MAX_STEPS) modal.steps.push(toStep({ delayMinutes: 2 * 1440, message: 'Halo {{nama}}, kami masih menyimpan slot untuk Kakak minggu ini. Mau dijadwalkan?' }))
}
const stepMin = (i: number) => (i === 0 ? 5 : 60)
const valid = computed(() => modal.name.trim().length >= 2 && !!modal.stageId
  && modal.steps.every((s, i) => s.message.trim() && s.amount * s.unit >= stepMin(i)))
async function save() {
  const [first, ...rest] = modal.steps.map(fromStep)
  const body = { name: modal.name.trim(), triggerStageId: modal.stageId, ...first!, extraSteps: rest, active: modal.active }
  try {
    await $fetch(modal.id ? `/api/followup-rules/${modal.id}` : '/api/followup-rules', { method: modal.id ? 'PATCH' : 'POST', body })
    modal.open = false
    toast.add({ title: 'Aturan disimpan', color: 'success' })
    await refresh()
  } catch (err) {
    toast.add({ title: errorMessage(err), color: 'error' })
  }
}
async function toggle(id: string, active: boolean) {
  try {
    await $fetch(`/api/followup-rules/${id}`, { method: 'PATCH', body: { active } })
    await refresh()
  } catch (err) {
    toast.add({ title: errorMessage(err), color: 'error' })
  }
}
async function remove(id: string) {
  if (!window.confirm('Hapus aturan ini? Follow-up yang sudah terjadwal tetap berjalan.')) return
  try {
    await $fetch(`/api/followup-rules/${id}`, { method: 'DELETE' })
    await refresh()
  } catch (err) {
    toast.add({ title: errorMessage(err), color: 'error' })
  }
}
const delayText = (m: number) => (m % 1440 === 0 ? `${m / 1440} hari` : m % 60 === 0 ? `${m / 60} jam` : `${m} menit`)
</script>

<template>
  <div class="space-y-4">
    <div class="flex items-start justify-between gap-4">
      <div>
        <h2 class="text-lg font-semibold text-highlighted">
          Aturan follow-up otomatis
        </h2>
        <p class="text-sm text-muted">
          Saat lead masuk tahap pemicu, rangkaian pesan (maks. 5 langkah) dijadwalkan. Berhenti otomatis bila pelanggan membalas, lead ditutup, atau opt-out. Hanya dikirim 08.00–20.00 WIB.
        </p>
      </div>
      <UButton
        label="Aturan baru"
        icon="i-lucide-plus"
        @click="openNew"
      />
    </div>
    <UAlert
      color="info"
      variant="subtle"
      icon="i-lucide-info"
      description="Di luar jendela 24 jam WhatsApp, pesan bebas tidak bisa dikirim. Pilih template yang sudah disetujui agar follow-up tetap terkirim; tanpa template, tugas berubah jadi pengingat untuk CS."
    />
    <ul class="divide-y divide-default rounded-md border border-default">
      <li
        v-for="r in rules"
        :key="r.id"
        class="flex items-center gap-4 p-4"
      >
        <USwitch
          :model-value="r.active"
          :aria-label="`Aktifkan ${r.name}`"
          @update:model-value="v => toggle(r.id, v)"
        />
        <div class="min-w-0 flex-1">
          <p class="text-sm font-medium text-highlighted">
            {{ r.name }}
          </p>
          <p class="text-xs text-muted">
            Masuk <strong class="text-default">{{ r.stageName }}</strong> → tunggu {{ delayText(r.delayMinutes) }}
            <template
              v-for="(st, i) in r.extraSteps"
              :key="i"
            >
              → {{ delayText(st.delayMinutes) }}
            </template>
            · {{ 1 + (r.extraSteps?.length ?? 0) }} langkah<template v-if="r.aiPersonal || r.extraSteps?.some(x => x.aiPersonal)">
              · dipersonalisasi AI
            </template>
          </p>
          <p class="text-sm text-toned truncate mt-1">
            {{ r.message }}
          </p>
        </div>
        <UButton
          icon="i-lucide-pencil"
          color="neutral"
          variant="ghost"
          size="sm"
          aria-label="Ubah"
          @click="openEdit(r)"
        />
        <UButton
          icon="i-lucide-trash-2"
          color="error"
          variant="ghost"
          size="sm"
          aria-label="Hapus"
          @click="remove(r.id)"
        />
      </li>
      <li
        v-if="!rules?.length"
        class="p-8 text-center text-sm text-muted"
      >
        Belum ada aturan. Contoh: lead di tahap "Dihubungi" tanpa balasan 1 hari → kirim sapaan ulang.
      </li>
    </ul>

    <UModal
      v-model:open="modal.open"
      :title="modal.id ? 'Ubah aturan' : 'Aturan baru'"
    >
      <template #body>
        <form
          id="rule-form"
          class="space-y-3"
          @submit.prevent="save"
        >
          <UFormField
            label="Nama"
            required
          >
            <UInput
              v-model="modal.name"
              placeholder="mis. Sapa ulang setelah dihubungi"
              class="w-full"
            />
          </UFormField>
          <UFormField
            label="Tahap pemicu"
            required
          >
            <USelect
              v-model="modal.stageId"
              :items="stageItems"
              class="w-full"
            />
          </UFormField>
          <div
            v-for="(st, i) in modal.steps"
            :key="i"
            class="rounded-md border border-default p-3 space-y-3"
          >
            <div class="flex items-center justify-between">
              <p class="text-sm font-medium text-highlighted">
                Langkah {{ i + 1 }}
              </p>
              <UButton
                v-if="i > 0"
                icon="i-lucide-x"
                color="neutral"
                variant="ghost"
                size="xs"
                :aria-label="`Hapus langkah ${i + 1}`"
                @click="modal.steps.splice(i, 1)"
              />
            </div>
            <UFormField :label="i === 0 ? 'Tunggu setelah masuk tahap' : 'Tunggu setelah langkah sebelumnya'">
              <div class="flex gap-2">
                <UInputNumber
                  v-model="st.amount"
                  :min="1"
                  class="w-32"
                />
                <USelect
                  v-model="st.unit"
                  :items="i === 0 ? UNITS : UNITS.slice(1)"
                  class="w-28"
                />
              </div>
            </UFormField>
            <UFormField
              label="Pesan"
              hint="{{nama}} = nama pelanggan"
            >
              <UTextarea
                v-model="st.message"
                :rows="2"
                class="w-full"
              />
            </UFormField>
            <UFormField label="Template WhatsApp (cadangan di luar 24 jam)">
              <USelect
                v-model="st.templateId"
                :items="templateItems"
                class="w-full"
              />
            </UFormField>
            <USwitch
              v-model="st.aiPersonal"
              :disabled="!aiOn && !st.aiPersonal"
              label="Personalisasi dengan AI"
              :description="aiOn ? 'AI menulis ulang pesan sesuai percakapan (maks. 300 karakter). Pesan di atas dipakai bila AI gagal.' : 'AI belum aktif.'"
            />
          </div>
          <UButton
            v-if="modal.steps.length < MAX_STEPS"
            icon="i-lucide-plus"
            color="neutral"
            variant="outline"
            size="sm"
            label="Tambah langkah"
            @click="addStep"
          />
          <USwitch
            v-model="modal.active"
            label="Aktif"
          />
        </form>
      </template>
      <template #footer>
        <div class="flex justify-end gap-2 w-full">
          <UButton
            label="Batal"
            color="neutral"
            variant="ghost"
            @click="modal.open = false"
          />
          <UButton
            type="submit"
            form="rule-form"
            label="Simpan"
            :disabled="!valid"
          />
        </div>
      </template>
    </UModal>
  </div>
</template>
