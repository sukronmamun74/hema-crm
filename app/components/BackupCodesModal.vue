<script setup lang="ts">
const props = defineProps<{ codes: string[] }>()
const open = defineModel<boolean>('open', { default: false })
const toast = useToast()
const confirmed = ref(false)

async function copy() {
  await navigator.clipboard.writeText(props.codes.join('\n'))
  toast.add({ title: 'Kode cadangan disalin', icon: 'i-lucide-copy-check', color: 'success' })
}

function download() {
  const blob = new Blob([`Kode cadangan HEMA CRM\nSetiap kode hanya bisa dipakai sekali.\n\n${props.codes.join('\n')}\n`], { type: 'text/plain' })
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = 'hema-crm-kode-cadangan.txt'
  a.click()
  URL.revokeObjectURL(a.href)
}
</script>

<template>
  <UModal
    v-model:open="open"
    title="Simpan kode cadangan"
    description="Pakai salah satu kode ini jika HP kamu hilang. Setiap kode hanya berlaku sekali dan tidak akan ditampilkan lagi."
    :dismissible="false"
    :close="false"
  >
    <template #body>
      <ul class="grid grid-cols-2 gap-2 font-mono text-sm">
        <li
          v-for="code in codes"
          :key="code"
          class="rounded-md bg-elevated px-3 py-2 text-center text-highlighted"
        >
          {{ code }}
        </li>
      </ul>
      <div class="flex gap-2 mt-4">
        <UButton
          icon="i-lucide-copy"
          color="neutral"
          variant="outline"
          @click="copy"
        >
          Salin
        </UButton>
        <UButton
          icon="i-lucide-download"
          color="neutral"
          variant="outline"
          @click="download"
        >
          Unduh .txt
        </UButton>
      </div>
      <UCheckbox
        v-model="confirmed"
        class="mt-4"
        label="Saya sudah menyimpan kode ini di tempat aman"
      />
    </template>
    <template #footer>
      <UButton
        block
        :disabled="!confirmed"
        @click="open = false"
      >
        Selesai
      </UButton>
    </template>
  </UModal>
</template>
