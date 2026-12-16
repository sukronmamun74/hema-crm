<script setup lang="ts">
import { passwordProblem } from '#shared/utils/password-policy'

definePageMeta({ layout: 'auth' })
useSeoMeta({ title: 'Password baru — HEMA CRM' })

const route = useRoute()
const token = computed(() => typeof route.query.token === 'string' ? route.query.token : '')
const password = ref('')
const confirm = ref('')
const done = ref(false)
const loading = ref(false)
const error = ref('')

async function submit() {
  error.value = ''
  const problem = passwordProblem(password.value)
  if (problem) return (error.value = problem)
  if (password.value !== confirm.value) return (error.value = 'Konfirmasi password tidak sama')
  loading.value = true
  try {
    await $fetch('/api/auth/password/reset', { method: 'POST', body: { token: token.value, password: password.value } })
    done.value = true
  } catch (err) {
    error.value = errorMessage(err)
  } finally {
    loading.value = false
  }
}
</script>

<template>
  <div class="space-y-5">
    <h1 class="text-lg font-semibold text-highlighted">
      Buat password baru
    </h1>

    <UAlert
      v-if="!token"
      color="error"
      variant="subtle"
      title="Tautan tidak lengkap. Minta tautan baru dari halaman lupa password."
    />
    <UAlert
      v-else-if="done"
      color="success"
      variant="subtle"
      icon="i-lucide-check"
      title="Password diperbarui"
      description="Semua perangkat lain sudah dikeluarkan. Silakan masuk dengan password baru."
    />
    <form
      v-else
      class="space-y-4"
      @submit.prevent="submit"
    >
      <UAlert
        v-if="error"
        color="error"
        variant="subtle"
        :title="error"
      />
      <UFormField label="Password baru">
        <PasswordInput
          v-model="password"
          autocomplete="new-password"
        />
        <template #help>
          <PasswordHint :password="password" />
        </template>
      </UFormField>
      <UFormField label="Ulangi password">
        <PasswordInput
          v-model="confirm"
          autocomplete="new-password"
        />
      </UFormField>
      <UButton
        type="submit"
        block
        :loading="loading"
      >
        Simpan password
      </UButton>
    </form>

    <div class="text-center">
      <ULink
        to="/login"
        class="text-sm text-muted hover:text-default"
      >
        Ke halaman masuk
      </ULink>
    </div>
  </div>
</template>
