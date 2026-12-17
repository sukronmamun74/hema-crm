<script setup lang="ts">
import { LEGAL_VERSION } from '#shared/utils/legal'

// Public terms for the customer-facing chat and forms. Template: the owner reviews and fills it.
definePageMeta({ layout: 'legal' })
useSeoMeta({ title: 'Syarat Layanan', robots: 'index,follow' })

const legal = useRuntimeConfig().public.legal
const company = legal.company || '[Nama usaha]'
const email = legal.email || '[email kontak]'
const updated = new Intl.DateTimeFormat('id-ID', { dateStyle: 'long', timeZone: 'Asia/Jakarta' }).format(new Date(`${LEGAL_VERSION.slice(0, 10)}T00:00:00+07:00`))

const sections: { title: string, items: string[] }[] = [
  {
    title: '1. Layanan chat & formulir',
    items: [
      `Chat website, WhatsApp, Instagram, Messenger, dan formulir disediakan ${company} untuk menjawab pertanyaan dan menerima pemesanan.`,
      'Jam layanan petugas mengikuti jam operasional yang tertera. Di luar jam itu, pesan tetap diterima dan dibalas pada jam kerja berikutnya.'
    ]
  },
  {
    title: '2. Jawaban dari asisten AI',
    items: [
      'Sebagian jawaban dapat disusun oleh asisten AI berdasarkan informasi resmi layanan kami.',
      'Harga, jadwal, dan ketentuan yang mengikat adalah yang dikonfirmasi petugas atau tercantum di daftar harga resmi. Bila ada perbedaan, yang berlaku adalah informasi resmi.',
      'Anda dapat meminta dilayani petugas manusia kapan saja.'
    ]
  },
  {
    title: '3. Pembayaran yang aman',
    items: [
      'Kami tidak pernah meminta kode OTP, PIN, password, atau nomor kartu lewat chat.',
      'Nomor rekening dan nomor WhatsApp resmi hanya yang tercantum di website dan profil resmi kami. Abaikan pesan yang meminta transfer ke rekening lain dan laporkan ke kami.'
    ]
  },
  {
    title: '4. Penggunaan yang wajar',
    items: [
      'Dilarang mengirim spam, konten melanggar hukum, atau mencoba mengganggu sistem (termasuk memanipulasi asisten AI).',
      'Kami dapat membatasi atau menutup percakapan yang melanggar ketentuan ini.'
    ]
  },
  {
    title: '5. Berhenti menerima pesan',
    items: ['Balas “STOP” di WhatsApp untuk berhenti menerima pesan tindak lanjut. Anda tetap bisa menghubungi kami lagi kapan saja.']
  },
  {
    title: '6. Data pribadi',
    items: ['Pengolahan data pribadi Anda diatur dalam Kebijakan Privasi kami.']
  },
  {
    title: '7. Hukum yang berlaku & kontak',
    items: [`Ketentuan ini tunduk pada hukum Republik Indonesia. Pertanyaan atau keluhan: ${email}.`]
  }
]
</script>

<template>
  <article class="space-y-8">
    <header class="space-y-2">
      <h1 class="text-3xl font-bold text-highlighted">
        Syarat Layanan
      </h1>
      <p class="text-sm text-muted">
        Berlaku sejak {{ updated }} · versi {{ LEGAL_VERSION }}
      </p>
    </header>
    <section
      v-for="s in sections"
      :key="s.title"
      class="space-y-3"
    >
      <h2 class="text-lg font-semibold text-highlighted">
        {{ s.title }}
      </h2>
      <ul class="list-disc ps-5 space-y-1.5 text-default">
        <li
          v-for="item in s.items"
          :key="item"
        >
          {{ item }}
        </li>
      </ul>
    </section>
    <p class="text-sm text-muted">
      Lihat juga
      <ULink
        to="/privacy"
        class="text-primary underline"
      >Kebijakan Privasi</ULink>.
    </p>
  </article>
</template>
