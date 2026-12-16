<script setup lang="ts">
import { forgotPasswordSchema } from '#shared/schemas/auth'

definePageMeta({ layout: 'auth' })
useSeoMeta({ title: 'Lupa password — HEMA CRM' })

const state = reactive({ email: '' })
const sent = ref(false)
const loading = ref(false)
const error = ref('')

async function onSubmit() {
  loading.value = true
  error.value = ''
  try {
    await $fetch('/api/auth/password/forgot', { method: 'POST', body: state })
    sent.value = true
  } catch (err) {
    error.value = errorMessage(err)
  } finally {
    loading.value = false
  }
}
</script>

<template>
  <div class="space-y-5">
    <div>
      <h1 class="text-lg font-semibold text-highlighted">
        Lupa password
      </h1>
      <p class="text-sm text-muted">
        Kami kirim tautan untuk membuat password baru.
      </p>
    </div>

    <UAlert
      v-if="sent"
      color="success"
      variant="subtle"
      icon="i-lucide-mail-check"
      title="Jika email terdaftar, tautan sudah dikirim."
      description="Tautan berlaku 30 menit. Belum menerima email? Hubungi admin/owner untuk bantuan."
    />
    <template v-else>
      <UAlert
        v-if="error"
        color="error"
        variant="subtle"
        :title="error"
      />
      <UForm
        :schema="forgotPasswordSchema"
        :state="state"
        class="space-y-4"
        @submit="onSubmit"
      >
        <UFormField
          label="Email"
          name="email"
        >
          <UInput
            v-model="state.email"
            type="email"
            autocomplete="username"
            class="w-full"
            autofocus
          />
        </UFormField>
        <UButton
          type="submit"
          block
          :loading="loading"
        >
          Kirim tautan
        </UButton>
      </UForm>
    </template>

    <div class="text-center">
      <ULink
        to="/login"
        class="text-sm text-muted hover:text-default"
      >
        Kembali ke halaman masuk
      </ULink>
    </div>
  </div>
</template>
