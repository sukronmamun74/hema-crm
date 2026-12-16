<script setup lang="ts">
import type { NuxtError } from '#app'

const props = defineProps<{ error: NuxtError }>()

const TITLES: Record<number, string> = {
  401: 'Silakan masuk dulu',
  403: 'Kamu tidak punya akses',
  404: 'Halaman tidak ditemukan',
  429: 'Terlalu banyak percobaan'
}
const code = computed(() => props.error.statusCode ?? 500)
const title = computed(() => TITLES[code.value] ?? 'Terjadi kesalahan')
// Never surface raw server messages for 5xx (they may contain internals).
const message = computed(() => code.value >= 500
  ? 'Maaf, ada gangguan di sistem. Coba lagi beberapa saat lagi.'
  : (props.error.statusMessage || props.error.message))

useSeoMeta({ title: `${title.value} — HEMA CRM` })
</script>

<template>
  <UApp>
    <UError
      :error="{ statusCode: code, statusMessage: title, message }"
      :clear="{ label: 'Kembali ke Dashboard', color: 'primary' }"
      redirect="/"
    />
  </UApp>
</template>
