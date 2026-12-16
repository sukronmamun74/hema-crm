<script setup lang="ts">
import type { TableColumn } from '@nuxt/ui'
import type { AppRole } from '#shared/utils/permissions'
import { ROLE_LABEL, assignableRoles } from '#shared/utils/permissions'

definePageMeta({ permission: 'team:view' })
useSeoMeta({ title: 'Tim — HEMA CRM' })

interface Member {
  id: string
  name: string
  email: string
  role: AppRole
  active: boolean
  twoFactorEnabled: boolean
  lastLoginAt: string | null
}
interface Invite { id: string, email: string, role: AppRole, expiresAt: string }

const { user } = useUserSession()
const { can } = usePermissions()
const toast = useToast()
const { data, refresh } = await useFetch<{ members: Member[], invites: Invite[] }>('/api/team')

const canManage = computed(() => can('team:manage'))
const roleOptions = computed(() => assignableRoles(user.value?.role).map(r => ({ label: ROLE_LABEL[r], value: r })))
const dateFmt = new Intl.DateTimeFormat('id-ID', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Jakarta' })
const fmt = (v: string | null) => (v ? dateFmt.format(new Date(v)) : '—')

function editable(m: Member) {
  return canManage.value && m.id !== user.value?.id && assignableRoles(user.value?.role).includes(m.role)
}

async function update(m: Member, body: { role?: AppRole, active?: boolean }) {
  try {
    await $fetch(`/api/team/${m.id}`, { method: 'PATCH', body })
    toast.add({ title: 'Anggota diperbarui', color: 'success' })
  } catch (err) {
    toast.add({ title: errorMessage(err), color: 'error' })
  }
  await refresh()
}

async function revoke(inv: Invite) {
  try {
    await $fetch(`/api/team/invites/${inv.id}`, { method: 'DELETE' })
    toast.add({ title: 'Undangan dibatalkan', color: 'success' })
  } catch (err) {
    toast.add({ title: errorMessage(err), color: 'error' })
  }
  await refresh()
}

const columns: TableColumn<Member>[] = [
  { accessorKey: 'name', header: 'Anggota' },
  { accessorKey: 'role', header: 'Role' },
  { accessorKey: 'twoFactorEnabled', header: '2FA' },
  { accessorKey: 'lastLoginAt', header: 'Terakhir masuk' },
  { accessorKey: 'active', header: 'Status' }
]

// Invite modal
const inviteOpen = ref(false)
const inviteForm = reactive<{ email: string, role: AppRole }>({ email: '', role: 'agent' })
const inviteLink = ref('')
const inviting = ref(false)
const inviteError = ref('')

function openInvite() {
  inviteForm.email = ''
  inviteForm.role = 'agent'
  inviteLink.value = ''
  inviteError.value = ''
  inviteOpen.value = true
}

async function sendInvite() {
  inviting.value = true
  inviteError.value = ''
  try {
    const res = await $fetch('/api/team/invites', { method: 'POST', body: inviteForm })
    inviteLink.value = res.link
    await refresh()
  } catch (err) {
    inviteError.value = errorMessage(err)
  } finally {
    inviting.value = false
  }
}

async function copyLink() {
  await navigator.clipboard.writeText(inviteLink.value)
  toast.add({ title: 'Tautan undangan disalin', color: 'success', icon: 'i-lucide-copy-check' })
}
</script>

<template>
  <div class="space-y-6">
    <UPageCard
      title="Anggota tim"
      description="Atur siapa saja yang bisa membuka HEMA CRM dan apa yang boleh mereka lakukan."
      variant="naked"
      orientation="horizontal"
    >
      <UButton
        v-if="canManage"
        icon="i-lucide-user-plus"
        class="w-fit lg:ms-auto"
        @click="openInvite"
      >
        Undang anggota
      </UButton>
    </UPageCard>

    <UPageCard
      variant="subtle"
      :ui="{ container: 'p-0 sm:p-0 gap-y-0' }"
    >
      <UTable
        :data="data?.members ?? []"
        :columns="columns"
        :ui="{ th: 'first:ps-4', td: 'first:ps-4' }"
      >
        <template #name-cell="{ row }">
          <div class="flex items-center gap-3">
            <UAvatar
              :alt="row.original.name"
              size="sm"
            />
            <div class="min-w-0">
              <p class="font-medium text-highlighted truncate">
                {{ row.original.name }}
                <span
                  v-if="row.original.id === user?.id"
                  class="text-muted font-normal"
                >(kamu)</span>
              </p>
              <p class="text-muted text-xs truncate">
                {{ row.original.email }}
              </p>
            </div>
          </div>
        </template>
        <template #role-cell="{ row }">
          <USelect
            v-if="editable(row.original)"
            :model-value="row.original.role"
            :items="roleOptions"
            size="sm"
            class="w-36"
            :aria-label="`Role ${row.original.name}`"
            @update:model-value="(v) => update(row.original, { role: v as AppRole })"
          />
          <UBadge
            v-else
            color="neutral"
            variant="subtle"
          >
            {{ ROLE_LABEL[row.original.role] }}
          </UBadge>
        </template>
        <template #twoFactorEnabled-cell="{ row }">
          <UIcon
            :name="row.original.twoFactorEnabled ? 'i-lucide-shield-check' : 'i-lucide-shield-off'"
            :class="row.original.twoFactorEnabled ? 'text-success' : 'text-dimmed'"
            class="size-5"
          />
        </template>
        <template #lastLoginAt-cell="{ row }">
          <span class="text-muted">{{ fmt(row.original.lastLoginAt) }}</span>
        </template>
        <template #active-cell="{ row }">
          <USwitch
            v-if="editable(row.original)"
            :model-value="row.original.active"
            :label="row.original.active ? 'Aktif' : 'Nonaktif'"
            @update:model-value="(v) => update(row.original, { active: v })"
          />
          <UBadge
            v-else
            :color="row.original.active ? 'success' : 'neutral'"
            variant="subtle"
          >
            {{ row.original.active ? 'Aktif' : 'Nonaktif' }}
          </UBadge>
        </template>
      </UTable>
    </UPageCard>

    <UPageCard
      v-if="data?.invites.length"
      title="Undangan tertunda"
      variant="outline"
    >
      <ul class="divide-y divide-default">
        <li
          v-for="inv in data.invites"
          :key="inv.id"
          class="flex flex-wrap items-center justify-between gap-2 py-3"
        >
          <div>
            <p class="text-highlighted">
              {{ inv.email }}
            </p>
            <p class="text-xs text-muted">
              {{ ROLE_LABEL[inv.role] }} · berlaku sampai {{ fmt(inv.expiresAt) }}
            </p>
          </div>
          <UButton
            v-if="canManage"
            color="error"
            variant="ghost"
            icon="i-lucide-x"
            @click="revoke(inv)"
          >
            Batalkan
          </UButton>
        </li>
      </ul>
    </UPageCard>

    <UModal
      v-model:open="inviteOpen"
      title="Undang anggota"
      :description="inviteLink ? 'Bagikan tautan ini ke orang yang diundang. Tautan hanya ditampilkan sekali dan berlaku 48 jam.' : 'Orang yang diundang akan membuat password sendiri.'"
    >
      <template #body>
        <div
          v-if="inviteLink"
          class="space-y-3"
        >
          <UInput
            :model-value="inviteLink"
            readonly
            class="w-full font-mono"
            aria-label="Tautan undangan"
          />
          <UButton
            icon="i-lucide-copy"
            block
            @click="copyLink"
          >
            Salin tautan
          </UButton>
        </div>
        <form
          v-else
          id="invite-form"
          class="space-y-4"
          @submit.prevent="sendInvite"
        >
          <UAlert
            v-if="inviteError"
            color="error"
            variant="subtle"
            :title="inviteError"
          />
          <UFormField
            label="Email"
            required
          >
            <UInput
              v-model="inviteForm.email"
              type="email"
              class="w-full"
              placeholder="nama@bisnis.com"
            />
          </UFormField>
          <UFormField label="Role">
            <USelect
              v-model="inviteForm.role"
              :items="roleOptions"
              class="w-full"
            />
          </UFormField>
        </form>
      </template>
      <template #footer>
        <UButton
          v-if="!inviteLink"
          type="submit"
          form="invite-form"
          :loading="inviting"
        >
          Buat undangan
        </UButton>
        <UButton
          v-else
          color="neutral"
          variant="outline"
          @click="inviteOpen = false"
        >
          Tutup
        </UButton>
      </template>
    </UModal>
  </div>
</template>
