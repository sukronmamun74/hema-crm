<script setup lang="ts">
import { SLA_CHANNELS } from '#shared/schemas/settings'

definePageMeta({ permission: 'settings:manage' })
useSeoMeta({ title: 'Bisnis — HEMA CRM' })

const toast = useToast()
const { data, refresh } = await useFetch('/api/settings/workspace', { key: 'workspace-settings' })
const DAYS = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu']
const CH_LABEL: Record<string, string> = { whatsapp: 'WhatsApp', instagram: 'Instagram', messenger: 'Messenger', webchat: 'Chat website' }

interface DayForm { on: boolean, open: string, close: string }
const form = reactive({
  name: '',
  limitHours: false,
  days: [] as DayForm[],
  holidays: [] as string[],
  newHoliday: '',
  oohEnabled: false,
  oohText: '',
  sla: {} as Record<string, number>,
  tags: [] as string[],
  lostReasons: [] as string[]
})
function load() {
  const d = data.value
  if (!d) return
  form.name = d.name
  form.limitHours = !!d.businessHours
  form.days = DAYS.map((_, i) => {
    const h = d.businessHours?.[i]
    return h ? { on: true, open: h.open, close: h.close } : { on: !d.businessHours && i !== 0, open: '08:00', close: '20:00' }
  })
  form.holidays = [...d.holidays]
  form.oohEnabled = d.outOfHoursReply.enabled
  form.oohText = d.outOfHoursReply.text
  form.sla = { ...d.slaMinutes }
  form.tags = [...d.tags]
  form.lostReasons = [...d.lostReasons]
}
watch(data, load, { immediate: true })

function addHoliday() {
  if (form.newHoliday && !form.holidays.includes(form.newHoliday)) form.holidays = [...form.holidays, form.newHoliday].sort()
  form.newHoliday = ''
}
const fmtDay = (d: string) => new Intl.DateTimeFormat('id-ID', { dateStyle: 'medium', timeZone: 'UTC' }).format(new Date(`${d}T00:00:00Z`))

const saving = ref(false)
async function save() {
  saving.value = true
  try {
    await $fetch('/api/settings/workspace', {
      method: 'PATCH',
      body: {
        name: form.name,
        businessHours: form.limitHours ? form.days.map(d => (d.on ? { open: d.open, close: d.close } : null)) : null,
        holidays: form.holidays,
        outOfHoursReply: { enabled: form.oohEnabled, text: form.oohText },
        slaMinutes: form.sla,
        tags: form.tags,
        lostReasons: form.lostReasons
      }
    })
    toast.add({ title: 'Pengaturan disimpan', color: 'success' })
    await refresh()
  } catch (err) {
    toast.add({ title: errorMessage(err), color: 'error' })
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <form
    class="space-y-6"
    @submit.prevent="save"
  >
    <UPageCard
      title="Profil bisnis"
      description="Nama ini dipakai AI saat menyapa pelanggan. Zona waktu: Asia/Jakarta (WIB), mata uang: Rupiah."
      variant="naked"
    >
      <UFormField label="Nama bisnis">
        <UInput
          v-model="form.name"
          class="w-full max-w-md"
        />
      </UFormField>
    </UPageCard>

    <UPageCard
      title="Jam kerja"
      description="Dipakai untuk balasan otomatis di luar jam kerja."
      variant="outline"
    >
      <USwitch
        v-model="form.limitHours"
        label="Batasi jam kerja"
        description="Matikan bila tim melayani 24 jam."
      />
      <div
        v-if="form.limitHours"
        class="divide-y divide-default"
      >
        <div
          v-for="(d, i) in form.days"
          :key="i"
          class="flex flex-wrap items-center gap-3 py-2"
        >
          <USwitch
            v-model="d.on"
            :label="DAYS[i]"
            class="w-32"
          />
          <template v-if="d.on">
            <UInput
              v-model="d.open"
              type="time"
              class="w-32"
              :aria-label="`Buka ${DAYS[i]}`"
            />
            <span class="text-muted text-sm">sampai</span>
            <UInput
              v-model="d.close"
              type="time"
              class="w-32"
              :aria-label="`Tutup ${DAYS[i]}`"
            />
          </template>
          <span
            v-else
            class="text-sm text-muted"
          >Tutup</span>
        </div>
      </div>
      <UFormField
        label="Hari libur"
        help="Pada tanggal ini dianggap di luar jam kerja seharian."
      >
        <div class="flex gap-2">
          <UInput
            v-model="form.newHoliday"
            type="date"
            class="w-44"
          />
          <UButton
            color="neutral"
            variant="outline"
            icon="i-lucide-plus"
            :disabled="!form.newHoliday"
            @click="addHoliday"
          >
            Tambah
          </UButton>
        </div>
        <div class="flex flex-wrap gap-2 mt-2">
          <UBadge
            v-for="h in form.holidays"
            :key="h"
            color="neutral"
            variant="subtle"
            class="gap-1"
          >
            {{ fmtDay(h) }}
            <UButton
              icon="i-lucide-x"
              size="xs"
              color="neutral"
              variant="link"
              :aria-label="`Hapus ${h}`"
              class="p-0"
              @click="form.holidays = form.holidays.filter(x => x !== h)"
            />
          </UBadge>
        </div>
      </UFormField>
    </UPageCard>

    <UPageCard
      title="Balasan di luar jam kerja"
      description="Dikirim sekali per percakapan tiap 12 jam. Tidak dikirim bila percakapan dijawab AI otomatis."
      variant="outline"
    >
      <USwitch
        v-model="form.oohEnabled"
        label="Aktifkan balasan otomatis"
      />
      <UTextarea
        v-model="form.oohText"
        :rows="3"
        :disabled="!form.oohEnabled"
        class="w-full"
      />
    </UPageCard>

    <UPageCard
      title="Target respons pertama (SLA)"
      description="Batas waktu balasan pertama per kanal. Dipakai di dashboard dan laporan."
      variant="outline"
    >
      <div class="grid gap-3 sm:grid-cols-2">
        <UFormField
          v-for="ch in SLA_CHANNELS"
          :key="ch"
          :label="CH_LABEL[ch]"
        >
          <div class="flex items-center gap-2">
            <UInputNumber
              v-model="form.sla[ch]"
              :min="1"
              :max="1440"
              class="w-32"
            />
            <span class="text-sm text-muted">menit</span>
          </div>
        </UFormField>
      </div>
    </UPageCard>

    <UPageCard
      title="Tag & alasan gagal"
      description="Pilihan standar agar laporan rapi. Tekan Enter untuk menambah."
      variant="outline"
    >
      <UFormField label="Tag lead">
        <UInputTags
          v-model="form.tags"
          placeholder="mis. keluarga, weekend"
          class="w-full"
        />
      </UFormField>
      <UFormField label="Alasan lead gagal">
        <UInputTags
          v-model="form.lostReasons"
          class="w-full"
        />
      </UFormField>
    </UPageCard>

    <div class="flex justify-end">
      <UButton
        type="submit"
        :loading="saving"
        icon="i-lucide-save"
      >
        Simpan pengaturan
      </UButton>
    </div>
  </form>
</template>
