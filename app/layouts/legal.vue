<template>
  <div class="min-h-dvh bg-default">
    <header class="border-b border-default">
      <UContainer class="flex items-center justify-between h-14">
        <ULink
          to="/"
          class="flex items-center gap-2"
        >
          <UIcon
            name="i-lucide-message-square-heart"
            class="size-6 text-primary"
          />
          <span class="font-semibold text-highlighted">{{ company }}</span>
        </ULink>
        <nav class="flex gap-4 text-sm">
          <ULink
            to="/privacy"
            active-class="text-primary font-medium"
            inactive-class="text-muted hover:text-default"
          >
            Kebijakan Privasi
          </ULink>
          <ULink
            to="/terms"
            active-class="text-primary font-medium"
            inactive-class="text-muted hover:text-default"
          >
            Syarat Layanan
          </ULink>
        </nav>
      </UContainer>
    </header>
    <UContainer class="py-10 max-w-3xl">
      <slot />
    </UContainer>
  </div>
</template>

<script setup lang="ts">
const legal = useRuntimeConfig().public.legal
const company = computed(() => legal.company || 'HEMA')
</script>
