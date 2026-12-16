<script setup lang="ts">
import type { StageItem } from './types'

const props = defineProps<{ stages: StageItem[] }>()
const emit = defineEmits<{ created: [id: string] }>()
const open = defineModel<boolean>('open', { default: false })
const toast = useToast()

const form = reactive({ name: '', phone: '', title: '', product: '', valueIdr: null as number | null, stageId: '' })
const openStages = computed(() => props.stages.filter(s => s.kind === 'open').map(s => ({ label: s.name, value: s.id })))
watch(open, (v) => {
  if (!v) return
  Object.assign(form, { name: '', phone: '', title: '', product: '', valueIdr: null, stageId: openStages.value[0]?.value ?? '' })
})

const saving = ref(false)
async function submit() {
  saving.value = true
  try {
    const lead = await $fetch('/api/leads', {
      method: 'POST',
      body: {
        name: form.name.trim() || undefined,
        phone: form.phone.trim(),
        title: form.title.trim() || undefined,
        product: form.product.trim() || undefined,
        valueIdr: form.valueIdr ?? undefined,
        stageId: form.stageId || undefined
      }
    })
    open.value = false
    toast.add({ title: 'Lead dibuat', color: 'success' })
    emit('created', lead.id)
  } catch (err) {
    toast.add({ title: errorMessage(err), color: 'error' })
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <UModal
    v-model:open="open"
    title="Lead baru"
    description="Untuk pelanggan yang datang lewat telepon, datang langsung, atau rekomendasi."
  >
    <template #body>
      <form
        id="new-lead"
        class="space-y-3"
        @submit.prevent="submit"
      >
        <div class="grid grid-cols-2 gap-3">
          <UFormField label="Nama">
            <UInput
              v-model="form.name"
              autofocus
              class="w-full"
            />
          </UFormField>
          <UFormField
            label="Nomor WhatsApp"
            required
          >
            <UInput
              v-model="form.phone"
              placeholder="0812…"
              inputmode="tel"
              class="w-full"
            />
          </UFormField>
        </div>
        <UFormField label="Judul">
          <UInput
            v-model="form.title"
            placeholder="mis. Bekam keluarga 4 orang"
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
        </div>
        <UFormField label="Tahap awal">
          <USelect
            v-model="form.stageId"
            :items="openStages"
            class="w-full"
          />
        </UFormField>
      </form>
    </template>
    <template #footer>
      <div class="flex justify-end gap-2 w-full">
        <UButton
          label="Batal"
          color="neutral"
          variant="ghost"
          @click="open = false"
        />
        <UButton
          type="submit"
          form="new-lead"
          label="Buat lead"
          :loading="saving"
          :disabled="form.phone.trim().length < 6"
        />
      </div>
    </template>
  </UModal>
</template>
