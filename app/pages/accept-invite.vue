<script setup lang="ts">
definePageMeta({ layout: 'auth' })
useSeoMeta({ title: 'Terima undangan — HEMA CRM' })

const route = useRoute()
const token = typeof route.query.token === 'string' ? route.query.token : ''
const { loggedIn, fetch: refreshSession } = useUserSession()

const { data: invite, error: inviteError } = await useFetch('/api/auth/invite', {
  query: { token },
  immediate: !!token
})

const name = ref('')
const password = ref('')
const confirm = ref('')
const loading = ref(false)
const error = ref('')

async function submit() {
  error.value = ''
  if (password.value !== confirm.value) return (error.value = 'Konfirmasi password tidak sama')
  loading.value = true
  try {
    const res = await $fetch('/api/auth/accept-invite', { method: 'POST', body: { token, name: name.value, password: password.value } })
    await refreshSession()
    await navigateTo(res.next === '2fa-setup' ? '/settings/security' : '/')
  } catch (err) {
    error.value = errorMessage(err)
  } finally {
    loading.value = false
  }
}
</script>

<template>
  <div class="space-y-5">
    <UAlert
      v-if="loggedIn"
      color="warning"
      variant="subtle"
      title="Kamu sedang masuk dengan akun lain"
      description="Keluar terlebih dahulu untuk menerima undangan ini."
    />
    <UAlert
      v-else-if="!token || inviteError"
      color="error"
      variant="subtle"
      icon="i-lucide-link-2-off"
      title="Undangan tidak valid atau sudah kedaluwarsa"
      description="Minta admin mengirim undangan baru."
    />
    <template v-else-if="invite">
      <div>
        <h1 class="text-lg font-semibold text-highlighted">
          Gabung ke {{ invite.workspace }}
        </h1>
        <p class="text-sm text-muted">
          Kamu diundang sebagai <strong class="text-default">{{ invite.roleLabel }}</strong> dengan email {{ invite.email }}.
        </p>
      </div>
      <form
        class="space-y-4"
        @submit.prevent="submit"
      >
        <UAlert
          v-if="error"
          color="error"
          variant="subtle"
          :title="error"
        />
        <UFormField
          label="Nama lengkap"
          required
        >
          <UInput
            v-model="name"
            autocomplete="name"
            class="w-full"
            autofocus
          />
        </UFormField>
        <UFormField
          label="Password"
          required
        >
          <PasswordInput
            v-model="password"
            autocomplete="new-password"
          />
          <template #help>
            <PasswordHint
              :password="password"
              :email="invite.email"
              :name="name"
            />
          </template>
        </UFormField>
        <UFormField
          label="Ulangi password"
          required
        >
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
          Buat akun
        </UButton>
      </form>
    </template>
  </div>
</template>
