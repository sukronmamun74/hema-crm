<script setup lang="ts">
defineProps<{ autocomplete?: string, placeholder?: string }>()
const model = defineModel<string>({ default: '' })
const show = ref(false)
</script>

<template>
  <UInput
    v-model="model"
    :type="show ? 'text' : 'password'"
    :autocomplete="autocomplete"
    :placeholder="placeholder"
    class="w-full"
    :ui="{ trailing: 'pe-1' }"
  >
    <template #trailing>
      <UButton
        color="neutral"
        variant="link"
        size="sm"
        :icon="show ? 'i-lucide-eye-off' : 'i-lucide-eye'"
        :aria-label="show ? 'Sembunyikan password' : 'Tampilkan password'"
        :aria-pressed="show"
        @click="show = !show"
      />
    </template>
  </UInput>
</template>
