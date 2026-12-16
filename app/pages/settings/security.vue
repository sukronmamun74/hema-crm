<script setup lang="ts">
import { requires2fa } from '#shared/utils/permissions'

useSeoMeta({ title: 'Keamanan akun — HEMA CRM' })

const { user, fetch: refreshSession, clear } = useUserSession()
const toast = useToast()

const setup = ref<{ qr: string, secret: string } | null>(null)
const code = ref('')
const loading = ref(false)
const error = ref('')
const backupCodes = ref<string[]>([])
const showCodes = ref(false)
const regenOpen = ref(false)
const regenCode = ref('')

const mustEnable = computed(() => !!user.value && requires2fa(user.value.role) && !user.value.twoFactorEnabled)

async function startSetup() {
  loading.value = true
  error.value = ''
  try {
    setup.value = await $fetch('/api/auth/2fa/setup', { method: 'POST' })
  } catch (err) {
    error.value = errorMessage(err)
  } finally {
    loading.value = false
  }
}

async function enable() {
  loading.value = true
  error.value = ''
  try {
    const res = await $fetch('/api/auth/2fa/enable', { method: 'POST', body: { code: code.value } })
    backupCodes.value = res.backupCodes
    showCodes.value = true
    setup.value = null
    code.value = ''
    await refreshSession()
    toast.add({ title: 'Verifikasi dua langkah aktif', color: 'success', icon: 'i-lucide-shield-check' })
  } catch (err) {
    error.value = errorMessage(err)
  } finally {
    loading.value = false
  }
}

async function regenerate() {
  loading.value = true
  try {
    const res = await $fetch('/api/auth/2fa/backup-codes', { method: 'POST', body: { code: regenCode.value } })
    regenOpen.value = false
    regenCode.value = ''
    backupCodes.value = res.backupCodes
    showCodes.value = true
  } catch (err) {
    toast.add({ title: errorMessage(err), color: 'error' })
  } finally {
    loading.value = false
  }
}

async function logoutAll() {
  await $fetch('/api/auth/logout-all', { method: 'POST' })
  await clear()
  await navigateTo('/login')
}
</script>

<template>
  <div class="space-y-6">
    <UAlert
      v-if="mustEnable"
      color="warning"
      variant="subtle"
      icon="i-lucide-shield-alert"
      title="Wajib: aktifkan verifikasi dua langkah"
      description="Sebagai owner/admin, akun kamu memegang akses ke seluruh data pelanggan. Aktifkan 2FA untuk mulai memakai aplikasi."
    />

    <UPageCard
      title="Verifikasi dua langkah (2FA)"
      description="Selain password, masuk butuh kode 6 digit dari aplikasi authenticator di HP (Google Authenticator, Microsoft Authenticator, 2FAS, dll)."
      variant="outline"
    >
      <div
        v-if="user?.twoFactorEnabled"
        class="flex flex-wrap items-center justify-between gap-3"
      >
        <UBadge
          color="success"
          variant="subtle"
          icon="i-lucide-shield-check"
          size="lg"
        >
          Aktif
        </UBadge>
        <UButton
          color="neutral"
          variant="outline"
          icon="i-lucide-key-round"
          @click="regenOpen = true"
        >
          Buat ulang kode cadangan
        </UButton>
      </div>

      <div
        v-else-if="!setup"
        class="space-y-3"
      >
        <UAlert
          v-if="error"
          color="error"
          variant="subtle"
          :title="error"
        />
        <UButton
          icon="i-lucide-shield-plus"
          :loading="loading"
          @click="startSetup"
        >
          Aktifkan 2FA
        </UButton>
      </div>

      <div
        v-else
        class="grid gap-6 sm:grid-cols-[auto_1fr] items-start"
      >
        <img
          :src="setup.qr"
          alt="QR code untuk aplikasi authenticator"
          class="size-48 rounded-lg bg-white p-2 border border-default"
        >
        <div class="space-y-4">
          <ol class="list-decimal ps-5 text-sm text-toned space-y-1">
            <li>Buka aplikasi authenticator, pilih tambah akun, lalu scan QR ini.</li>
            <li>Tidak bisa scan? Masukkan kode ini secara manual:</li>
          </ol>
          <code class="block break-all rounded-md bg-elevated px-3 py-2 text-sm font-mono text-highlighted">{{ setup.secret }}</code>
          <form
            class="space-y-3"
            @submit.prevent="enable"
          >
            <UAlert
              v-if="error"
              color="error"
              variant="subtle"
              :title="error"
            />
            <UFormField label="3. Masukkan 6 digit yang muncul di aplikasi">
              <UInput
                v-model="code"
                inputmode="numeric"
                autocomplete="one-time-code"
                maxlength="6"
                placeholder="123456"
                class="w-40 font-mono"
              />
            </UFormField>
            <UButton
              type="submit"
              :loading="loading"
              :disabled="code.length !== 6"
            >
              Konfirmasi & aktifkan
            </UButton>
          </form>
        </div>
      </div>
    </UPageCard>

    <UPageCard
      title="Sesi masuk"
      description="Keluar dari semua perangkat jika kamu curiga akunmu dipakai orang lain atau HP/laptop hilang."
      variant="outline"
    >
      <div>
        <UButton
          color="error"
          variant="soft"
          icon="i-lucide-log-out"
          @click="logoutAll"
        >
          Keluar dari semua perangkat
        </UButton>
      </div>
    </UPageCard>

    <BackupCodesModal
      v-model:open="showCodes"
      :codes="backupCodes"
    />

    <UModal
      v-model:open="regenOpen"
      title="Buat ulang kode cadangan"
      description="Kode cadangan lama tidak akan berlaku lagi."
    >
      <template #body>
        <UFormField label="Kode 6 digit dari aplikasi authenticator">
          <UInput
            v-model="regenCode"
            inputmode="numeric"
            maxlength="6"
            class="w-40 font-mono"
          />
        </UFormField>
      </template>
      <template #footer>
        <UButton
          :loading="loading"
          :disabled="regenCode.length !== 6"
          @click="regenerate"
        >
          Buat ulang
        </UButton>
      </template>
    </UModal>
  </div>
</template>
