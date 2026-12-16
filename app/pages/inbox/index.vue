<template>
  <UDashboardPanel
    id="inbox-empty"
    class="hidden lg:flex"
  >
    <template #body>
      <div class="flex flex-1 items-center justify-center">
        <UEmpty
          icon="i-lucide-message-square-text"
          title="Pilih percakapan"
          description="Klik salah satu percakapan di kiri untuk membaca dan membalas."
        />
      </div>
    </template>
  </UDashboardPanel>
</template>
