<template>
  <div class="min-h-dvh flex flex-col items-center justify-center gap-6 p-4 bg-muted">
    <div class="flex items-center gap-2">
      <UIcon
        name="i-lucide-message-square-heart"
        class="size-7 text-primary"
      />
      <span class="text-xl font-semibold text-highlighted">HEMA CRM</span>
    </div>
    <UCard class="w-full max-w-sm">
      <slot />
    </UCard>
    <p class="text-xs text-dimmed">
      Data pelanggan dilindungi. Jangan bagikan password atau kode verifikasi.
    </p>
    <nav class="flex gap-4 text-xs">
      <ULink
        to="/privacy"
        class="text-muted hover:text-default"
      >
        Kebijakan Privasi
      </ULink>
      <ULink
        to="/terms"
        class="text-muted hover:text-default"
      >
        Syarat Layanan
      </ULink>
    </nav>
  </div>
</template>
