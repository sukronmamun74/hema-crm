<script setup lang="ts">
import type { FormSubmitEvent } from '@nuxt/ui'
import type { z } from 'zod'
import { loginSchema } from '#shared/schemas/auth'

definePageMeta({ layout: 'auth' })
useSeoMeta({ title: 'Masuk — HEMA CRM' })

const route = useRoute()
const { fetch: refreshSession } = useUserSession()
const state = reactive({ email: '', password: '' })
const loading = ref(false)
const error = ref('')

async function onSubmit(event: FormSubmitEvent<z.output<typeof loginSchema>>) {
  loading.value = true
  error.value = ''
  try {
    const res = await $fetch('/api/auth/login', { method: 'POST', body: event.data })
    if (res.next === '2fa') return navigateTo({ path: '/two-factor', query: route.query })
    await refreshSession()
    await navigateTo(res.next === '2fa-setup' ? '/settings/security' : safeRedirect(route.query.redirect))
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
        Masuk
      </h1>
      <p class="text-sm text-muted">
        Gunakan akun yang diberikan admin kamu.
      </p>
    </div>

    <UAlert
      v-if="error"
      color="error"
      variant="subtle"
      icon="i-lucide-circle-alert"
      :title="error"
    />

    <UForm
      :schema="loginSchema"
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
          placeholder="nama@bisnis.com"
          class="w-full"
          autofocus
        />
      </UFormField>
      <UFormField
        label="Password"
        name="password"
      >
        <PasswordInput
          v-model="state.password"
          autocomplete="current-password"
        />
      </UFormField>
      <UButton
        type="submit"
        block
        :loading="loading"
      >
        Masuk
      </UButton>
    </UForm>

    <div class="text-center">
      <ULink
        to="/forgot-password"
        class="text-sm text-muted hover:text-default"
      >
        Lupa password?
      </ULink>
    </div>
  </div>
</template>
