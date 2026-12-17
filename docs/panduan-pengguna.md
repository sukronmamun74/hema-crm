# Panduan Pengguna HEMA CRM (roadmap 4.8)

Panduan singkat untuk **CS** (bagian A) dan **Owner/Admin** (bagian B). Bahan pelatihan 1 jam: baca bagian A bersama, lalu praktik di akun demo.

---

## A. Untuk CS

### 1. Masuk
1. Buka alamat CRM, isi email & password.
2. Owner/Admin wajib kode 2FA dari aplikasi authenticator (Google Authenticator, Authy, dll.).
3. Jangan pernah membagikan password atau kode 2FA ke siapa pun — termasuk yang mengaku "admin". Tim HEMA tidak akan memintanya.

### 2. Inbox — membalas chat
- **Inbox** berisi semua chat dari WhatsApp, Instagram, Messenger, dan chat website dalam satu daftar. Ikon kecil menunjukkan asal kanal.
- Filter: *Semua*, *Saya*, *Belum diambil*, *Menunggu*, *Selesai*. Chat yang belum dibalas melewati batas waktu (SLA) diberi tanda.
- Klik chat → tulis balasan → **Kirim**. Centang biru = terbaca pelanggan.
- **Catatan internal**: pindah ke mode *Catatan* (kotak pesan berwarna kuning) — hanya terlihat oleh tim, tidak terkirim ke pelanggan.
- **Balasan cepat**: ketik `/` di kotak pesan untuk memilih template jawaban.
- **Jendela 24 jam WhatsApp**: setelah 24 jam sejak pesan terakhir pelanggan, WhatsApp hanya mengizinkan **template resmi**. Kotak pesan akan memberi tahu dan menawarkan template.

### 3. Draf AI
- Mode percakapan (pojok kanan atas chat): **Manusia**, **AI bantu (draf)**, **AI otomatis**.
- Pada mode **AI bantu (draf)**, AI menyiapkan draf di atas kotak pesan. Baca dulu → **Pakai draf** (bisa diedit) atau abaikan.
- AI hanya memakai info dari Knowledge Base. Bila draf diblokir pengaman (misalnya menyebut harga yang tidak ada di daftar), tulis balasan sendiri.
- Mode **AI otomatis**: AI membalas sendiri, tapi selalu menyerahkan ke CS bila pelanggan komplain, AI ragu, atau jawabannya diblokir pengaman. Chat yang diserahkan otomatis pindah ke mode **Manusia** dan tercatat alasannya di riwayat.
- Ubah mode ke **Manusia** untuk menghentikan AI di chat itu.

### 4. Lead
- **Lead** = calon pelanggan. Dibuat otomatis dari chat pertama, form website, atau iklan Lead Ads.
- Tampilan papan (kanban): geser kartu antar tahap (Baru → Dihubungi → Tertarik → Negosiasi → Closing/Gagal).
- Isi **nilai** dan **produk** saat closing — dipakai di laporan pendapatan.
- Skor AI (0–100) membantu memilih lead yang paling siap; skor yang Anda ubah manual tidak akan ditimpa AI.

### 5. Follow-up
- Menu **Follow-up** berisi tugas hari ini dan yang terlambat.
- Follow-up otomatis berjalan sesuai aturan yang diatur Owner (misal H+1, H+3). Tugas manual: tandai **Selesai**, **Batal**, atau **Jadwalkan ulang**.
- Pelanggan yang membalas **STOP** otomatis berhenti menerima follow-up — jangan dikirimi pesan promosi lagi.

### 6. Kontak
- Riwayat lengkap tiap pelanggan: semua chat lintas kanal, lead, dan aktivitas.
- "Mengaku nomor X (belum terverifikasi)" pada pengunjung chat website artinya nomor itu belum dicek. Pastikan ke pelanggan sebelum menggabungkan dengan kontak WhatsApp.
- **Gabungkan duplikat** (Admin/Owner): di halaman kontak, bagian *Kemungkinan duplikat*.

### 7. Etika & keamanan data
- Jangan memotret layar data pelanggan atau mengirimnya ke grup pribadi.
- Jangan meminta OTP, PIN, password, atau nomor kartu ke pelanggan — sistem memblokir jawaban AI seperti itu, CS pun tidak boleh.
- Hanya sebutkan rekening/nomor WA resmi yang ada di Knowledge Base.
- Pelanggan minta datanya dihapus → teruskan ke Owner (lihat B.6).

---

## B. Untuk Owner / Admin

### 1. Tim & akses (Pengaturan → Tim)
- Undang anggota lewat email; tautan undangan berlaku 48 jam.
- Peran: **Owner** (semua), **Admin** (kelola tim/kanal/aturan), **Supervisor** (lihat & atur semua chat, laporan tim), **CS / Agent** (chat & lead miliknya), **Viewer** (hanya melihat).
- Nonaktifkan akun karyawan yang keluar **di hari yang sama**.

### 2. Kanal (Pengaturan → Kanal)
- Hubungkan WhatsApp Cloud API, Instagram, Messenger, Lead Ads, dan chat website.
- **Chat website**: salin kode embed, isi *Domain yang diizinkan* dengan alamat website Anda — widget tidak tampil di domain lain.
- **Template WhatsApp**: tombol *Sinkronkan* mengambil template yang sudah disetujui Meta.

### 3. Pengaturan bisnis
- **Jam operasional** dan **balasan di luar jam** (dikirim sekali per percakapan).
- **SLA respons** per kanal (menit) — dipakai penanda di Inbox dan laporan.

### 4. AI (menu AI)
- **Knowledge Base**: tulis harga, layanan, jam, area, rekening & nomor WA resmi. AI hanya boleh menyebut harga/nomor yang ada di sini — perbarui setiap ada perubahan harga.
- **Mode percakapan**: Manusia / AI bantu (draf) / AI otomatis. Mulai dengan AI bantu minimal 2 minggu, cek tingkat draf yang dipakai tanpa edit di Laporan, baru pertimbangkan AI otomatis.
- **Budget bulanan**: peringatan di 80%; di 100% AI berhenti otomatis dan chat AI otomatis diserahkan ke CS. Chat website dibatasi maksimal 30% budget.

### 5. Laporan
- Periode: Hari ini, 7 hari, 30 hari, Bulan ini, Kustom. Filter kanal dan CS.
- Isi: lead baru, closing, pendapatan, konversi, waktu respons pertama (median & p90), funnel, sumber & kampanye iklan, performa CS, kinerja AI, follow-up.
- **Ekspor** (Owner/Admin): pilih data & format → masukkan kode 2FA → file siap dalam beberapa detik, **hanya bisa diunduh sekali** dan kedaluwarsa 1 jam. Simpan file di tempat aman; berisi data pribadi.

### 6. Hak pelanggan (UU PDP)
- **Akses/salinan data**: buka halaman kontak, atau ekspor data kontak.
- **Koreksi**: ubah di halaman kontak.
- **Hapus**: halaman kontak → *Anonimkan* → ketik `HAPUS` + kode 2FA. Permanen: nama, nomor, isi pesan, dan media dihapus; statistik tetap ada tanpa identitas.
- Tanggapi permintaan paling lambat 3 × 24 jam. Halaman **/privacy** menjelaskan hak ini ke pelanggan — lengkapi nama usaha, alamat, email, dan WhatsApp lewat pengaturan server (`NUXT_PUBLIC_LEGAL_*`) sebelum go-live.

### 7. Keamanan akun & audit
- **Pengaturan → Log Audit**: siapa login, mengubah peran, mengekspor, menganonimkan, dll.
- Simpan kode cadangan 2FA di tempat aman (password manager). Kehilangan HP + kode cadangan = minta developer membuka kunci lewat server.
- Bila curiga akun diambil alih: ikuti `docs/ops/incident-runbook.md` bagian E.

### 8. Checklist mingguan Owner
- [ ] Cek Laporan: waktu respons, lead tanpa tindak lanjut, kinerja AI.
- [ ] Cek alert monitoring & status backup (Uptime Kuma).
- [ ] Perbarui Knowledge Base bila ada perubahan harga/promo.
- [ ] Tinjau anggota tim yang aktif.

**Tahunan:** tinjau kontak yang tidak berinteraksi > 2 tahun (Kontak → urutkan berdasarkan aktivitas terakhir) lalu anonimkan yang tidak diperlukan — ini janji di Kebijakan Privasi.
