<script setup lang="ts">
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

type ChannelType = 'whatsapp' | 'messenger' | 'instagram' | 'lead_ads' | 'webchat'
const TYPES: { value: ChannelType, label: string, help: string }[] = [
  { value: 'whatsapp', label: 'WhatsApp', help: 'Meta for Developers → WhatsApp → API Setup.' },
  { value: 'messenger', label: 'Messenger', help: 'Page ID dan Page access token dari Meta Business Suite.' },
  { value: 'instagram', label: 'Instagram DM', help: 'Halaman Facebook yang terhubung ke akun Instagram profesional.' },
  { value: 'lead_ads', label: 'Lead Ads', help: 'Form iklan (Instant Form) dari halaman ini masuk otomatis sebagai lead.' },
  { value: 'webchat', label: 'Chat widget', help: 'Widget chat untuk dipasang di website Anda.' }
]
const FIELDS: Record<ChannelType, string[]> = {
  whatsapp: ['name', 'phoneNumberId', 'wabaId', 'accessToken', 'defaultMode'],
  messenger: ['name', 'pageId', 'accessToken', 'defaultMode'],
  instagram: ['name', 'pageId', 'igId', 'accessToken', 'defaultMode'],
  lead_ads: ['name', 'pageId', 'accessToken'],
  webchat: ['name', 'originsText', 'title', 'greeting', 'defaultMode']
}
const DEFAULT_NAMES: Record<ChannelType, string> = { whatsapp: 'WhatsApp Utama', messenger: 'Messenger', instagram: 'Instagram', lead_ads: 'Lead Ads', webchat: 'Chat Website' }

const addOpen = ref(false)
const addType = ref<ChannelType>('whatsapp')
const form = reactive({
  name: 'WhatsApp Utama', phoneNumberId: '', wabaId: '', pageId: '', igId: '', accessToken: '',
  originsText: '', title: '', greeting: '', defaultMode: 'assist' as 'ai' | 'assist' | 'human'
})
const has = (f: string) => FIELDS[addType.value].includes(f)
const splitOrigins = (t: string) => t.split(/[\s,]+/).map(o => o.trim().replace(/\/$/, '')).filter(Boolean)
/** Only the active type's fields: the server schemas are strict. */
const payload = computed(() => {
  const out: Record<string, unknown> = { type: addType.value }
  for (const f of FIELDS[addType.value]) {
    if (f === 'originsText') out.allowedOrigins = splitOrigins(form.originsText)
    else if ((f === 'title' || f === 'greeting') && !form[f]) continue
    else out[f] = form[f as keyof typeof form]
  }
  return out
})
function openAdd(type: ChannelType) {
  addType.value = type
  form.name = DEFAULT_NAMES[type]
  form.defaultMode = type === 'webchat' ? 'assist' : form.defaultMode
  addOpen.value = true
}
const parsedErrors = computed(() => {
  const r = channelCreateSchema.safeParse(payload.value)
  return r.success ? [] : r.error.issues.map(i => i.message)
})
const saving = ref(false)
async function create() {
  if (parsedErrors.value.length) return
  saving.value = true
  try {
    await $fetch('/api/channels', { method: 'POST', body: payload.value })
    addOpen.value = false
    form.accessToken = ''
    toast.add({ title: 'Kanal terhubung.', color: 'success' })
    await refresh()
  } catch (err) {
    toast.add({ title: errorMessage(err), color: 'error' })
  } finally {
    saving.value = false
  }
}

const siteOrigin = useRequestURL().origin
const embedFor = (key: string) => `<script src="${siteOrigin}/widget.js" data-key="${key}" async></` + 'script>'
async function copyEmbed(key: string) {
  await navigator.clipboard.writeText(embedFor(key))
  toast.add({ title: 'Kode disalin', color: 'success', icon: 'i-lucide-clipboard-check' })
}
type Ch = NonNullable<typeof channels.value>[number]
const widgetFor = ref<Ch>()
const widgetForm = reactive({ originsText: '', title: '', greeting: '' })
function editWidget(c: Ch) {
  widgetFor.value = c
  widgetForm.originsText = c.allowedOrigins.join('\n')
  widgetForm.title = c.title ?? ''
  widgetForm.greeting = c.greeting ?? ''
}
async function saveWidget() {
  if (!widgetFor.value) return
  await patch(widgetFor.value.id, { allowedOrigins: splitOrigins(widgetForm.originsText), title: widgetForm.title, greeting: widgetForm.greeting })
  widgetFor.value = undefined
}
function subtitle(c: Ch) {
  if (c.type === 'whatsapp') return c.displayPhone ?? `ID ${c.externalId}`
  if (c.type === 'webchat') return c.allowedOrigins.length ? c.allowedOrigins.join(', ') : 'Belum ada domain diizinkan'
  return `${c.pageName ?? 'Halaman'} · ID ${c.pageId ?? c.externalId}`
}
const typeLabel = (t: string) => TYPES.find(x => x.value === t)?.label ?? t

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
      description="Hubungkan WhatsApp, Instagram, Messenger, Lead Ads, dan chat widget website agar semua pesan masuk ke satu Inbox."
      variant="naked"
      orientation="horizontal"
    >
      <UDropdownMenu
        :items="TYPES.map(t => ({ label: t.label, icon: channelIcon(t.value), onSelect: () => openAdd(t.value) }))"
        :content="{ align: 'end' }"
      >
        <UButton
          icon="i-lucide-plus"
          trailing-icon="i-lucide-chevron-down"
          class="w-fit lg:ms-auto"
        >
          Hubungkan kanal
        </UButton>
      </UDropdownMenu>
    </UPageCard>

    <UPageCard
      v-for="c in channels"
      :key="c.id"
      variant="outline"
    >
      <div class="flex flex-wrap items-start gap-4">
        <div class="size-10 rounded-lg bg-primary/10 flex items-center justify-center">
          <UIcon
            :name="channelIcon(c.type)"
            class="size-5 text-primary"
          />
        </div>
        <div class="flex-1 min-w-48">
          <p class="font-semibold text-highlighted">
            {{ c.name }}
            <UBadge
              color="neutral"
              variant="outline"
              size="sm"
              class="ms-1"
            >
              {{ typeLabel(c.type) }}
            </UBadge>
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
            {{ subtitle(c) }}
          </p>
          <p class="text-xs text-muted mt-1">
            Token: {{ c.simulated || c.type === 'webchat' ? 'tidak perlu' : c.tokenConfigured ? 'tersimpan terenkripsi' : 'belum diisi' }}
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
          v-if="c.type !== 'lead_ads'"
          :model-value="c.defaultMode"
          :items="MODES"
          size="sm"
          class="w-44"
          aria-label="Mode default percakapan baru"
          @update:model-value="(v) => patch(c.id, { defaultMode: v })"
        />
        <UButton
          v-if="c.type !== 'webchat'"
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
          v-if="c.type === 'webchat'"
          size="sm"
          color="neutral"
          variant="outline"
          icon="i-lucide-settings-2"
          @click="editWidget(c)"
        >
          Atur widget
        </UButton>
        <UButton
          v-if="!c.simulated && c.type !== 'webchat'"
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
      <div
        v-if="c.type === 'webchat'"
        class="mt-4 space-y-2"
      >
        <p class="text-sm text-muted">
          Tempel kode ini sebelum tag penutup body di website Anda:
        </p>
        <div class="flex items-start gap-2">
          <code class="flex-1 text-xs font-mono bg-elevated rounded-md p-3 break-all">{{ embedFor(c.externalId) }}</code>
          <UButton
            size="sm"
            color="neutral"
            variant="ghost"
            icon="i-lucide-copy"
            aria-label="Salin kode"
            @click="copyEmbed(c.externalId)"
          />
        </div>
      </div>
    </UPageCard>

    <UPageCard
      v-if="!channels?.length"
      variant="subtle"
    >
      <UEmpty
        icon="i-lucide-unplug"
        title="Belum ada kanal"
        description="Hubungkan WhatsApp, Instagram, Messenger, atau pasang chat widget untuk mulai menerima chat."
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
      :title="`Hubungkan ${typeLabel(addType)}`"
      :description="`${TYPES.find(t => t.value === addType)?.help ?? ''} Token disimpan terenkripsi dan tidak bisa dilihat lagi.`"
    >
      <template #body>
        <form
          id="channel-form"
          class="space-y-4"
          @submit.prevent="create"
        >
          <UFormField label="Nama kanal">
            <UInput
              v-model="form.name"
              class="w-full"
            />
          </UFormField>
          <UFormField
            v-if="has('phoneNumberId')"
            label="Phone number ID"
          >
            <UInput
              v-model="form.phoneNumberId"
              inputmode="numeric"
              class="w-full font-mono"
            />
          </UFormField>
          <UFormField
            v-if="has('wabaId')"
            label="WhatsApp Business Account ID"
          >
            <UInput
              v-model="form.wabaId"
              inputmode="numeric"
              class="w-full font-mono"
            />
          </UFormField>
          <UFormField
            v-if="has('pageId')"
            label="Facebook Page ID"
          >
            <UInput
              v-model="form.pageId"
              inputmode="numeric"
              class="w-full font-mono"
            />
          </UFormField>
          <UFormField
            v-if="has('igId')"
            label="Instagram account ID"
            help="ID akun Instagram profesional yang terhubung ke halaman di atas."
          >
            <UInput
              v-model="form.igId"
              inputmode="numeric"
              class="w-full font-mono"
            />
          </UFormField>
          <UFormField
            v-if="has('accessToken')"
            :label="addType === 'whatsapp' ? 'Access token (System User, permanen)' : 'Page access token (permanen)'"
          >
            <PasswordInput
              v-model="form.accessToken"
              autocomplete="off"
            />
          </UFormField>
          <UFormField
            v-if="has('originsText')"
            label="Domain website yang diizinkan"
            help="Satu per baris, contoh: https://bekamhomecare.id. Widget hanya bisa dipasang di domain ini."
          >
            <UTextarea
              v-model="form.originsText"
              :rows="2"
              class="w-full font-mono"
            />
          </UFormField>
          <UFormField
            v-if="has('title')"
            label="Judul widget (opsional)"
          >
            <UInput
              v-model="form.title"
              placeholder="Chat dengan kami"
              class="w-full"
            />
          </UFormField>
          <UFormField
            v-if="has('greeting')"
            label="Sapaan pembuka (opsional)"
          >
            <UTextarea
              v-model="form.greeting"
              :rows="2"
              placeholder="Halo! Ada yang bisa kami bantu?"
              class="w-full"
            />
          </UFormField>
          <UFormField
            v-if="has('defaultMode')"
            label="Mode default"
          >
            <USelect
              v-model="form.defaultMode"
              :items="MODES"
              class="w-full"
            />
          </UFormField>
          <UAlert
            v-if="parsedErrors.length && (form.accessToken || form.originsText || form.pageId || form.phoneNumberId)"
            color="warning"
            variant="subtle"
            icon="i-lucide-info"
            :description="parsedErrors[0]"
          />
        </form>
      </template>
      <template #footer>
        <UButton
          type="submit"
          form="channel-form"
          :loading="saving"
          :disabled="parsedErrors.length > 0"
        >
          Simpan
        </UButton>
      </template>
    </UModal>

    <UModal
      :open="!!widgetFor"
      title="Atur chat widget"
      @update:open="(v) => !v && (widgetFor = undefined)"
    >
      <template #body>
        <div class="space-y-4">
          <UFormField
            label="Domain website yang diizinkan"
            help="Satu per baris."
          >
            <UTextarea
              v-model="widgetForm.originsText"
              :rows="3"
              class="w-full font-mono"
            />
          </UFormField>
          <UFormField label="Judul widget">
            <UInput
              v-model="widgetForm.title"
              class="w-full"
            />
          </UFormField>
          <UFormField label="Sapaan pembuka">
            <UTextarea
              v-model="widgetForm.greeting"
              :rows="2"
              class="w-full"
            />
          </UFormField>
        </div>
      </template>
      <template #footer>
        <UButton @click="saveWidget">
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
