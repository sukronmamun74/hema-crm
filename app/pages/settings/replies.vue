<script setup lang="ts">
import { templateVariableCount } from '#shared/schemas/inbox'

definePageMeta({ permission: 'inbox:reply' })
useSeoMeta({ title: 'Balasan & template — HEMA CRM' })

const toast = useToast()
const { can } = usePermissions()
const { data: quickReplies, refresh: refreshQr } = await useFetch('/api/quick-replies', { key: 'quick-replies', default: () => [] })
const { data: templates, refresh: refreshTpl } = await useFetch('/api/templates', { key: 'templates', default: () => [] })

const qr = reactive({ shortcut: '', body: '' })
async function addQr() {
  try {
    await $fetch('/api/quick-replies', { method: 'POST', body: qr })
    qr.shortcut = ''
    qr.body = ''
    await refreshQr()
  } catch (err) {
    toast.add({ title: errorMessage(err), color: 'error' })
  }
}
async function delQr(id: string) {
  await $fetch(`/api/quick-replies/${id}`, { method: 'DELETE' }).catch(err => toast.add({ title: errorMessage(err), color: 'error' }))
  await refreshQr()
}

const tpl = reactive({ name: '', language: 'id', category: 'UTILITY' as const, body: '', approved: true })
async function addTpl() {
  try {
    await $fetch('/api/templates', { method: 'POST', body: tpl })
    tpl.name = ''
    tpl.body = ''
    await refreshTpl()
  } catch (err) {
    toast.add({ title: errorMessage(err), color: 'error' })
  }
}
const syncing = ref(false)
async function syncTpl() {
  syncing.value = true
  try {
    const r = await $fetch<{ synced: number, errors: string[], skipped: number }>('/api/templates/sync', { method: 'POST' })
    toast.add(r.errors.length
      ? { title: `Sebagian gagal: ${r.errors.join('; ')}`, color: 'warning' }
      : { title: r.synced ? `${r.synced} template disinkronkan dari Meta` : 'Tidak ada kanal WhatsApp asli untuk disinkronkan', color: r.synced ? 'success' : 'neutral' })
    await refreshTpl()
  } catch (err) {
    toast.add({ title: errorMessage(err), color: 'error' })
  } finally {
    syncing.value = false
  }
}
async function delTpl(id: string) {
  await $fetch(`/api/templates/${id}`, { method: 'DELETE' }).catch(err => toast.add({ title: errorMessage(err), color: 'error' }))
  await refreshTpl()
}
</script>

<template>
  <div class="space-y-6">
    <UPageCard
      title="Balasan cepat"
      description="Ketik / di kolom chat untuk memakainya. Variabel: {{nama}} = nama pelanggan, {{cs}} = nama kamu."
      variant="outline"
    >
      <ul
        v-if="quickReplies?.length"
        class="divide-y divide-default"
      >
        <li
          v-for="q in quickReplies"
          :key="q.id"
          class="flex items-start gap-3 py-2"
        >
          <code class="text-primary text-sm shrink-0">/{{ q.shortcut }}</code>
          <p class="text-sm text-toned flex-1 whitespace-pre-wrap">
            {{ q.body }}
          </p>
          <UButton
            v-if="can('pipeline:manage')"
            icon="i-lucide-trash-2"
            color="neutral"
            variant="ghost"
            size="xs"
            :aria-label="`Hapus /${q.shortcut}`"
            @click="delQr(q.id)"
          />
        </li>
      </ul>
      <p
        v-else
        class="text-sm text-muted"
      >
        Belum ada balasan cepat.
      </p>
      <form
        v-if="can('pipeline:manage')"
        class="grid gap-2 sm:grid-cols-[10rem_1fr_auto] items-start"
        @submit.prevent="addQr"
      >
        <UInput
          v-model="qr.shortcut"
          placeholder="harga"
          aria-label="Shortcut"
        >
          <template #leading>
            <span class="text-muted">/</span>
          </template>
        </UInput>
        <UTextarea
          v-model="qr.body"
          :rows="1"
          autoresize
          placeholder="Halo {{nama}}, harga paket bekam…"
          aria-label="Isi balasan"
        />
        <UButton
          type="submit"
          icon="i-lucide-plus"
          :disabled="!qr.shortcut || !qr.body"
        >
          Tambah
        </UButton>
      </form>
    </UPageCard>

    <UPageCard
      title="Template WhatsApp"
      description="Wajib untuk menghubungi pelanggan setelah 24 jam. Sinkronkan dari Meta agar status persetujuan selalu terbaru, atau daftarkan manual (nama & isi harus sama persis)."
      variant="outline"
    >
      <div
        v-if="can('channels:manage')"
        class="flex justify-end"
      >
        <UButton
          icon="i-lucide-refresh-cw"
          color="neutral"
          variant="outline"
          size="sm"
          :loading="syncing"
          @click="syncTpl"
        >
          Sinkron dari Meta
        </UButton>
      </div>
      <ul
        v-if="templates?.length"
        class="divide-y divide-default"
      >
        <li
          v-for="t in templates"
          :key="t.id"
          class="flex items-start gap-3 py-2"
        >
          <div class="flex-1">
            <p class="text-sm font-medium text-highlighted">
              {{ t.name }} <span class="text-muted font-normal">· {{ t.language }} · {{ t.category }}</span>
            </p>
            <p class="text-sm text-toned whitespace-pre-wrap">
              {{ t.body }}
            </p>
          </div>
          <UBadge
            :color="t.approved ? 'success' : 'neutral'"
            variant="subtle"
          >
            {{ t.approved ? 'Disetujui' : 'Draf' }}
          </UBadge>
          <UButton
            v-if="can('channels:manage')"
            icon="i-lucide-trash-2"
            color="neutral"
            variant="ghost"
            size="xs"
            :aria-label="`Hapus ${t.name}`"
            @click="delTpl(t.id)"
          />
        </li>
      </ul>
      <p
        v-else
        class="text-sm text-muted"
      >
        Belum ada template.
      </p>
      <form
        v-if="can('channels:manage')"
        class="space-y-2"
        @submit.prevent="addTpl"
      >
        <div class="grid gap-2 sm:grid-cols-3">
          <UInput
            v-model="tpl.name"
            placeholder="nama_template"
            aria-label="Nama template"
          />
          <UInput
            v-model="tpl.language"
            placeholder="id"
            aria-label="Bahasa"
          />
          <USelect
            v-model="tpl.category"
            :items="['UTILITY', 'MARKETING']"
            aria-label="Kategori"
          />
        </div>
        <UTextarea
          v-model="tpl.body"
          :rows="2"
          autoresize
          placeholder="Halo {{1}}, kami ingin menindaklanjuti pertanyaan Anda…"
          class="w-full"
          aria-label="Isi template"
        />
        <div class="flex items-center gap-3">
          <UCheckbox
            v-model="tpl.approved"
            label="Sudah disetujui Meta"
          />
          <span class="text-xs text-muted">{{ templateVariableCount(tpl.body) }} isian</span>
          <UButton
            type="submit"
            icon="i-lucide-plus"
            class="ms-auto"
            :disabled="!tpl.name || !tpl.body"
          >
            Tambah template
          </UButton>
        </div>
      </form>
    </UPageCard>
  </div>
</template>
