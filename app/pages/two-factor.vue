<script setup lang="ts">
definePageMeta({ layout: 'auth' })
useSeoMeta({ title: 'Verifikasi dua langkah — HEMA CRM' })

const route = useRoute()
const { fetch: refreshSession } = useUserSession()
const useBackup = ref(false)
const pin = ref<number[]>([])
const backupCode = ref('')
const loading = ref(false)
const error = ref('')

async function submit() {
  const code = useBackup.value ? backupCode.value : pin.value.join('')
  if (!code) return
  loading.value = true
  error.value = ''
  try {
    await $fetch('/api/auth/2fa/verify', { method: 'POST', body: { code } })
    await refreshSession()
    await navigateTo(safeRedirect(route.query.redirect))
  } catch (err) {
    error.value = errorMessage(err)
    pin.value = []
    if ((err as { statusCode?: number }).statusCode === 401 && error.value.includes('masuk ulang')) {
      setTimeout(() => navigateTo('/login'), 1500)
    }
  } finally {
    loading.value = false
  }
}

// Digits can be 0, so count filled slots explicitly instead of filter(Boolean).
const filled = (v: (number | undefined | null)[]) => v.filter(d => d !== undefined && d !== null && `${d}` !== '').length

watch(pin, (v) => {
  if (filled(v) === 6 && !loading.value) submit()
})
</script>

<template>
  <div class="space-y-5">
    <div>
      <h1 class="text-lg font-semibold text-highlighted">
        Verifikasi dua langkah
      </h1>
      <p class="text-sm text-muted">
        {{ useBackup ? 'Masukkan salah satu kode cadangan kamu.' : 'Masukkan 6 digit dari aplikasi authenticator.' }}
      </p>
    </div>

    <UAlert
      v-if="error"
      color="error"
      variant="subtle"
      icon="i-lucide-circle-alert"
      :title="error"
    />

    <form
      class="space-y-4"
      @submit.prevent="submit"
    >
      <div
        v-if="!useBackup"
        class="flex justify-center"
      >
        <UPinInput
          v-model="pin"
          :length="6"
          type="number"
          otp
          size="xl"
          autofocus
          aria-label="Kode verifikasi 6 digit"
        />
      </div>
      <UInput
        v-else
        v-model="backupCode"
        placeholder="xxxxx-xxxxx"
        autocomplete="one-time-code"
        class="w-full"
        autofocus
      />
      <UButton
        type="submit"
        block
        :loading="loading"
      >
        Verifikasi
      </UButton>
    </form>

    <div class="flex justify-between text-sm">
      <UButton
        variant="link"
        color="neutral"
        :padded="false"
        @click="useBackup = !useBackup; error = ''"
      >
        {{ useBackup ? 'Pakai aplikasi authenticator' : 'Pakai kode cadangan' }}
      </UButton>
      <ULink
        to="/login"
        class="text-muted hover:text-default"
      >
        Kembali
      </ULink>
    </div>
  </div>
</template>
