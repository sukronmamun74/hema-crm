<script setup lang="ts">
import type { FormSubmitEvent } from '@nuxt/ui'
import type { z } from 'zod'
import { channelCreateSchema } from '#shared/schemas/inbox'

definePageMeta({ permission: 'channels:manage' })
useSeoMeta({ title: 'Kanal — HEMA CRM' })

const toast = useToast()
const { data: channels, refresh } = await useFetch('/api/channels', { key: 'channels', default: () => [] })
const MODES = [
  { label: 'Manusia', value: 'human' },
  { label: 'AI bantu (draf)', value: 'assist' },
  { label: 'AI otomatis', value: 'ai' }
]

const addOpen = ref(false)
const form = reactive({ name: 'WhatsApp Utama', phoneNumberId: '', wabaId: '', accessToken: '', defaultMode: 'assist' as const })
async function create(e: FormSubmitEvent<z.output<typeof channelCreateSchema>>) {
  try {
    await $fetch('/api/channels', { method: 'POST', body: e.data })
    addOpen.value = false
    form.accessToken = ''
    toast.add({ title: 'Kanal terhubung. Klik "Tes koneksi" untuk memastikan.', color: 'success' })
    await refresh()
  } catch (err) {
    toast.add({ title: errorMessage(err), color: 'error' })
  }
}

const testing = ref<string>()
async function test(id: string) {
  testing.value = id
  try {
    const r = await $fetch(`/api/channels/${id}/test`, { method: 'POST' }) as { ok: boolean, displayPhone?: string | null, message?: string }
    toast.add(r.ok ? { title: `Terhubung${r.displayPhone ? ` · ${r.displayPhone}` : ''}`, color: 'success', icon: 'i-lucide-plug-zap' } : { title: r.message ?? 'Gagal', color: 'error' })
    await refresh()
  } finally {
    testing.value = undefined
  }
}

async function patch(id: string, body: Record<string, unknown>) {
  try {
    await $fetch(`/api/channels/${id}`, { method: 'PATCH', body })
    toast.add({ title: 'Disimpan', color: 'success' })
    await refresh()
  } catch (err) {
    toast.add({ title: errorMessage(err), color: 'error' })
  }
}

const tokenFor = ref<string>()
const newToken = ref('')
async function saveToken() {
  if (!tokenFor.value) return
  await patch(tokenFor.value, { accessToken: newToken.value })
  tokenFor.value = undefined
  newToken.value = ''
}

// Dev-only helper: the simulator route does not exist in production builds.
const isDev = import.meta.dev
const simForm = reactive({ phone: '+6281298765432', name: 'Sari Wulandari', text: 'Halo kak, mau tanya harga bekam di rumah untuk daerah Bekasi?' })
async function simSetup() {
  if (!import.meta.dev) return
  await $fetch('/api/dev/simulate', { method: 'POST', body: { action: 'setup' } })
  await refresh()
}
async function simSend() {
  if (!import.meta.dev) return
  try {
    await $fetch('/api/dev/simulate', { method: 'POST', body: { action: 'inbound', ...simForm } })
    toast.add({ title: 'Pesan simulasi dikirim. Buka Inbox.', color: 'success' })
  } catch (err) {
    toast.add({ title: errorMessage(err), color: 'error' })
  }
}
</script>

<template>
  <div class="space-y-6">
    <UPageCard
      title="Kanal pesan"
      description="Hubungkan nomor WhatsApp Business (Cloud API) agar chat pelanggan masuk ke Inbox."
      variant="naked"
      orientation="horizontal"
    >
      <UButton
        icon="i-simple-icons-whatsapp"
        class="w-fit lg:ms-auto"
        @click="addOpen = true"
      >
        Hubungkan WhatsApp
      </UButton>
    </UPageCard>

    <UPageCard
      v-for="c in channels"
      :key="c.id"
      variant="outline"
    >
      <div class="flex flex-wrap items-start gap-4">
        <div class="size-10 rounded-lg bg-success/10 flex items-center justify-center">
          <UIcon
            name="i-simple-icons-whatsapp"
            class="size-5 text-success"
          />
        </div>
        <div class="flex-1 min-w-48">
          <p class="font-semibold text-highlighted">
            {{ c.name }}
            <UBadge
              v-if="c.simulated"
              color="warning"
              variant="subtle"
              size="sm"
              class="ms-1"
            >
              Simulasi (dev)
            </UBadge>
          </p>
          <p class="text-sm text-muted">
            {{ c.displayPhone ?? `ID ${c.externalId}` }}
          </p>
          <p class="text-xs text-muted mt-1">
            Token: {{ c.simulated ? 'tidak perlu' : c.tokenConfigured ? 'tersimpan terenkripsi' : 'belum diisi' }}
            · Dicek: {{ fmtDateTime(c.lastCheckedAt) }}
          </p>
        </div>
        <UBadge
          :color="c.status === 'active' ? 'success' : c.status === 'error' ? 'error' : 'neutral'"
          variant="subtle"
        >
          {{ c.status === 'active' ? 'Aktif' : c.status === 'error' ? 'Bermasalah' : 'Nonaktif' }}
        </UBadge>
      </div>
      <div class="flex flex-wrap items-center gap-2 mt-4">
        <USelect
          :model-value="c.defaultMode"
          :items="MODES"
          size="sm"
          class="w-44"
          aria-label="Mode default percakapan baru"
          @update:model-value="(v) => patch(c.id, { defaultMode: v })"
        />
        <UButton
          size="sm"
          color="neutral"
          variant="outline"
          icon="i-lucide-plug-zap"
          :loading="testing === c.id"
          @click="test(c.id)"
        >
          Tes koneksi
        </UButton>
        <UButton
          v-if="!c.simulated"
          size="sm"
          color="neutral"
          variant="outline"
          icon="i-lucide-key-round"
          @click="tokenFor = c.id"
        >
          Ganti token
        </UButton>
        <UButton
          size="sm"
          color="neutral"
          variant="ghost"
          @click="patch(c.id, { status: c.status === 'disabled' ? 'active' : 'disabled' })"
        >
          {{ c.status === 'disabled' ? 'Aktifkan' : 'Nonaktifkan' }}
        </UButton>
      </div>
    </UPageCard>

    <UPageCard
      v-if="!channels?.length"
      variant="subtle"
    >
      <UEmpty
        icon="i-lucide-unplug"
        title="Belum ada kanal"
        description="Hubungkan WhatsApp Business untuk mulai menerima chat."
      />
    </UPageCard>

    <UPageCard
      v-if="isDev"
      title="Simulator WhatsApp (hanya mode dev)"
      description="Mengirim pesan pura-pura dari pelanggan lewat jalur webhook yang sama dengan Meta. Tidak ada di versi produksi."
      variant="subtle"
    >
      <div class="grid gap-3 sm:grid-cols-2">
        <UFormField label="Nomor pelanggan">
          <UInput
            v-model="simForm.phone"
            class="w-full"
          />
        </UFormField>
        <UFormField label="Nama profil WA">
          <UInput
            v-model="simForm.name"
            class="w-full"
          />
        </UFormField>
        <UFormField
          label="Pesan"
          class="sm:col-span-2"
        >
          <UTextarea
            v-model="simForm.text"
            class="w-full"
          />
        </UFormField>
      </div>
      <div class="flex gap-2">
        <UButton
          color="neutral"
          variant="outline"
          @click="simSetup"
        >
          Buat kanal simulasi
        </UButton>
        <UButton
          icon="i-lucide-send"
          @click="simSend"
        >
          Kirim sebagai pelanggan
        </UButton>
      </div>
    </UPageCard>

    <UModal
      v-model:open="addOpen"
      title="Hubungkan WhatsApp Cloud API"
      description="Ambil data ini dari Meta for Developers → WhatsApp → API Setup. Token disimpan terenkripsi dan tidak bisa dilihat lagi."
    >
      <template #body>
        <UForm
          id="channel-form"
          :schema="channelCreateSchema"
          :state="form"
          class="space-y-4"
          @submit="create"
        >
          <UFormField
            label="Nama kanal"
            name="name"
          >
            <UInput
              v-model="form.name"
              class="w-full"
            />
          </UFormField>
          <UFormField
            label="Phone number ID"
            name="phoneNumberId"
          >
            <UInput
              v-model="form.phoneNumberId"
              inputmode="numeric"
              class="w-full font-mono"
            />
          </UFormField>
          <UFormField
            label="WhatsApp Business Account ID"
            name="wabaId"
          >
            <UInput
              v-model="form.wabaId"
              inputmode="numeric"
              class="w-full font-mono"
            />
          </UFormField>
          <UFormField
            label="Access token (System User, permanen)"
            name="accessToken"
          >
            <PasswordInput
              v-model="form.accessToken"
              autocomplete="off"
            />
          </UFormField>
          <UFormField
            label="Mode default"
            name="defaultMode"
          >
            <USelect
              v-model="form.defaultMode"
              :items="MODES"
              class="w-full"
            />
          </UFormField>
        </UForm>
      </template>
      <template #footer>
        <UButton
          type="submit"
          form="channel-form"
        >
          Simpan
        </UButton>
      </template>
    </UModal>

    <UModal
      :open="!!tokenFor"
      title="Ganti access token"
      @update:open="(v) => !v && (tokenFor = undefined)"
    >
      <template #body>
        <PasswordInput
          v-model="newToken"
          autocomplete="off"
        />
      </template>
      <template #footer>
        <UButton
          :disabled="newToken.length < 20"
          @click="saveToken"
        >
          Simpan token
        </UButton>
      </template>
    </UModal>
  </div>
</template>
