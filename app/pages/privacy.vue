<script setup lang="ts">
import { LEGAL_VERSION } from '#shared/utils/legal'

// Public privacy policy (UU No. 27/2022 PDP, security.md §13). The text is a template the owner
// must review (ideally with a lawyer) and fill via NUXT_PUBLIC_LEGAL_* before going live.
definePageMeta({ layout: 'legal' })
useSeoMeta({ title: 'Kebijakan Privasi', robots: 'index,follow' })

const legal = useRuntimeConfig().public.legal
const company = legal.company || '[Nama usaha]'
const email = legal.email || '[email kontak]'
const whatsapp = legal.whatsapp || '[nomor WhatsApp resmi]'
const address = legal.address || '[alamat usaha]'
const updated = new Intl.DateTimeFormat('id-ID', { dateStyle: 'long', timeZone: 'Asia/Jakarta' }).format(new Date(`${LEGAL_VERSION.slice(0, 10)}T00:00:00+07:00`))

type Section = { title: string, body?: string[], items?: string[] }
const sections: Section[] = [
  {
    title: '1. Siapa kami',
    body: [`${company} (“kami”) adalah pengendali data pribadi untuk layanan chat, formulir, dan komunikasi pelanggan kami. Alamat: ${address}.`]
  },
  {
    title: '2. Data yang kami kumpulkan',
    items: [
      'Identitas & kontak: nama, nomor WhatsApp, email (jika Anda isi), nama profil WhatsApp/Instagram/Messenger.',
      'Isi komunikasi: pesan, foto, dokumen, dan catatan suara yang Anda kirim ke kami.',
      'Data minat & transaksi: layanan yang ditanyakan, jadwal, nilai pesanan.',
      'Data teknis terbatas: alamat IP dan jenis perangkat saat Anda memakai formulir atau chat di website (untuk keamanan dan mencegah spam).',
      'Asal kunjungan: kampanye iklan atau parameter UTM yang membawa Anda ke kami.'
    ]
  },
  {
    title: '3. Untuk apa data dipakai',
    items: [
      'Menjawab pertanyaan dan melayani pemesanan Anda.',
      'Mengirim tindak lanjut (follow-up) yang berkaitan dengan pertanyaan atau pesanan Anda.',
      'Menjaga kualitas layanan, mencegah penipuan dan penyalahgunaan.',
      'Menyusun laporan internal dalam bentuk statistik yang tidak menampilkan identitas Anda.'
    ]
  },
  {
    title: '4. Dasar pemrosesan',
    body: ['Persetujuan yang Anda berikan saat mengisi formulir atau memulai chat, serta pelaksanaan permintaan Anda (misalnya pemesanan layanan). Anda dapat menarik persetujuan kapan saja (lihat bagian 8).']
  },
  {
    title: '5. Penggunaan AI',
    body: ['Kami memakai asisten AI (Anthropic) untuk membantu menyusun jawaban dan menilai kebutuhan Anda. AI diarahkan hanya menjawab dari informasi layanan kami, dan sistem dirancang untuk menahan jawaban yang menyebut harga di luar daftar, janji, link atau nomor yang tidak resmi, serta menyerahkan keluhan ke petugas manusia. Bila ragu, minta dilayani petugas. Isi percakapan tidak dipakai penyedia AI untuk melatih model mereka.']
  },
  {
    title: '6. Pihak ketiga yang memproses data',
    items: [
      'Meta Platforms (WhatsApp, Instagram, Messenger) — saluran pesan yang Anda pilih.',
      'Anthropic — pemrosesan AI untuk menyusun jawaban.',
      'Cloudflare — keamanan website, pencegahan bot, dan penyimpanan file terenkripsi.',
      'Contabo — server tempat database kami berjalan.',
      'Layanan pemantauan error (Sentry/GlitchTip) — hanya jenis error teknis yang sudah disensor, tanpa isi chat, nomor, atau email Anda.',
      'Penyedia email — untuk mengirim email akun dan pemberitahuan ke tim kami.'
    ],
    body: ['Sebagian penyedia memproses data di luar Indonesia. Kami hanya memakai penyedia dengan perlindungan data yang setara atau lebih tinggi dan perjanjian pemrosesan data. Kami tidak menjual data pribadi Anda.']
  },
  {
    title: '7. Berapa lama data disimpan',
    items: [
      'Data kontak dan riwayat chat: selama diperlukan untuk melayani Anda. Kami meninjau kontak yang tidak berinteraksi lebih dari 2 tahun secara berkala (minimal setahun sekali) untuk dihapus atau dianonimkan. Anda bisa meminta penghapusan kapan saja.',
      'Data teknis webhook dari platform pesan: 30–90 hari, lalu dihapus otomatis.',
      'Cadangan (backup) database terenkripsi: 30 hari, lalu terhapus otomatis. Snapshot server: 7 hari.',
      'Statistik tanpa identitas dapat disimpan lebih lama.'
    ]
  },
  {
    title: '8. Hak Anda',
    items: [
      'Mengetahui dan mendapat salinan data pribadi Anda.',
      'Memperbaiki data yang salah.',
      'Meminta penghapusan atau penganoniman data Anda.',
      'Menarik persetujuan dan berhenti menerima pesan — cukup balas “STOP” di WhatsApp.',
      'Mengajukan keberatan atas pemrosesan otomatis (AI); Anda selalu bisa meminta dilayani petugas manusia.'
    ],
    body: [`Ajukan lewat email ${email} atau WhatsApp ${whatsapp}. Kami menanggapi paling lambat 3 x 24 jam dan menyelesaikan permintaan sesuai jangka waktu UU PDP. Kami mungkin meminta verifikasi identitas agar data Anda tidak diberikan ke orang lain.`]
  },
  {
    title: '9. Keamanan',
    body: ['Data dikirim lewat koneksi terenkripsi (HTTPS), akses petugas dibatasi sesuai peran, akun pengelola wajib verifikasi dua langkah, data sensitif dan cadangan dienkripsi, dan setiap akses penting dicatat. Bila terjadi kegagalan pelindungan data yang berdampak pada Anda, kami memberi tahu Anda dan otoritas paling lambat 3 x 24 jam sesuai UU PDP.']
  },
  {
    title: '10. Anak-anak',
    body: ['Layanan kami tidak ditujukan untuk anak di bawah 18 tahun tanpa pendampingan orang tua atau wali.']
  },
  {
    title: '11. Perubahan kebijakan',
    body: ['Bila kebijakan ini berubah, kami memperbarui tanggal di bawah. Perubahan penting akan kami beritahukan sebelum berlaku.']
  }
]
</script>

<template>
  <article class="space-y-8">
    <header class="space-y-2">
      <h1 class="text-3xl font-bold text-highlighted">
        Kebijakan Privasi
      </h1>
      <p class="text-sm text-muted">
        Berlaku sejak {{ updated }} · versi {{ LEGAL_VERSION }}
      </p>
      <p class="text-default">
        Kami menghargai kepercayaan Anda. Halaman ini menjelaskan data apa yang kami kumpulkan saat Anda menghubungi {{ company }}, untuk apa, dengan siapa dibagikan, dan bagaimana Anda mengendalikannya, sesuai Undang-Undang No. 27 Tahun 2022 tentang Pelindungan Data Pribadi.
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
      <ul
        v-if="s.items"
        class="list-disc ps-5 space-y-1.5 text-default"
      >
        <li
          v-for="item in s.items"
          :key="item"
        >
          {{ item }}
        </li>
      </ul>
      <p
        v-for="p in s.body ?? []"
        :key="p"
        class="text-default"
      >
        {{ p }}
      </p>
    </section>

    <UAlert
      color="neutral"
      variant="subtle"
      icon="i-lucide-mail"
      title="Kontak pelindungan data"
      :description="`${company} · ${email} · WhatsApp ${whatsapp}`"
    />
  </article>
</template>
