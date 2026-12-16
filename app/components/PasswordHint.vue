<script setup lang="ts">
import { passwordProblem } from '#shared/utils/password-policy'

const props = defineProps<{ password: string, email?: string, name?: string }>()
const problem = computed(() => props.password ? passwordProblem(props.password, { email: props.email, name: props.name }) : null)
</script>

<template>
  <p
    v-if="password"
    class="text-xs flex items-center gap-1"
    :class="problem ? 'text-warning' : 'text-success'"
  >
    <UIcon
      :name="problem ? 'i-lucide-triangle-alert' : 'i-lucide-check'"
      class="size-3.5"
    />
    {{ problem ?? 'Password cukup kuat' }}
  </p>
  <p
    v-else
    class="text-xs text-dimmed"
  >
    Minimal 10 karakter. Kalimat pendek yang mudah diingat lebih aman daripada kata acak pendek.
  </p>
</template>
