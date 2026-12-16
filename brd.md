# HEMA CRM — Business Requirements Document (BRD)

> Versi 1.0 · 16 Des 2026

## 1. Latar Belakang

Bisnis menerima calon pelanggan dari iklan Meta, Instagram, WhatsApp, dan website. Saat ini:
- Lead tercecer di banyak HP/akun, tidak ada satu sumber data.
- Respons lambat di luar jam kerja → lead dingin dan pindah ke kompetitor.
- Follow-up tergantung ingatan CS; banyak lead tidak pernah dihubungi ulang.
- Pemilik tidak tahu sumber iklan mana yang benar-benar menghasilkan penjualan, dan tidak bisa menilai performa CS secara objektif.

## 2. Tujuan Bisnis

| ID | Tujuan | Ukuran Keberhasilan (KPI) | Target 3 bulan setelah go-live |
|---|---|---|---|
| BO-1 | Respons lebih cepat | Median *first response time* (FRT) | < 1 menit (AI), < 5 menit (manusia, jam kerja) |
| BO-2 | Tidak ada lead terlewat | % lead dengan minimal 1 balasan | ≥ 99% |
| BO-3 | Follow-up konsisten | % lead aktif yang di-follow-up sesuai jadwal | ≥ 95% |
| BO-4 | Konversi naik | Lead → closing | +20% dari baseline |
| BO-5 | Data lengkap & dapat dipercaya | Laporan harian otomatis tanpa input manual | 100% hari kerja |
| BO-6 | Efisiensi biaya CS | Jumlah percakapan yang diselesaikan AI tanpa manusia | ≥ 40% |
| BO-7 | Atribusi iklan | % lead dengan sumber/kampanye tercatat | ≥ 90% |

Baseline diukur 2 minggu pertama (Fase 1) dari data yang mulai tercatat.

## 3. Ruang Lingkup

### Dalam lingkup
- Omnichannel inbox: WhatsApp Business Platform (Cloud API), Instagram DM, Facebook Messenger, Meta Lead Ads, web form/widget.
- Manajemen lead & pipeline, kontak, follow-up otomatis.
- AI agent untuk kualifikasi, balas chat, follow-up, dan ringkasan analitik.
- Dashboard & laporan, ekspor data.
- Multi-user dengan role.

### Di luar lingkup (v1)
- Aplikasi mobile native (cukup PWA/web responsif).
- Pembayaran/invoice terintegrasi (fase berikutnya).
- Telepon/VoIP.
- Kampanye broadcast massal (risiko blokir nomor; dipertimbangkan v2 dengan pembatasan ketat).

## 4. Pemangku Kepentingan

| Peran | Kepentingan | Role di aplikasi |
|---|---|---|
| Pemilik bisnis | Omzet, efisiensi, visibilitas data | owner |
| Supervisor CS | Distribusi kerja, kualitas layanan | supervisor |
| CS / Sales | Membalas cepat, tidak kehilangan konteks | agent |
| Tim marketing / iklan | Kualitas lead per kampanye | viewer (laporan) |
| Pelanggan | Dibalas cepat & ramah, data aman | — |

## 5. Kebutuhan Bisnis

| ID | Kebutuhan | Prioritas |
|---|---|---|
| BR-01 | Semua lead dari semua kanal masuk ke satu tempat secara otomatis | Must |
| BR-02 | Setiap pesan pelanggan dibalas cepat, termasuk di luar jam kerja | Must |
| BR-03 | Follow-up berjalan otomatis sesuai aturan yang bisa diubah sendiri oleh pemilik | Must |
| BR-04 | Pemilik melihat data lengkap: jumlah lead, sumber, tahap, konversi, kecepatan respons, performa per CS & AI | Must |
| BR-05 | CS bisa mengambil alih percakapan dari AI kapan saja | Must |
| BR-06 | Jawaban AI berdasarkan informasi bisnis yang benar (harga, layanan, jadwal) | Must |
| BR-07 | Data pelanggan aman dan sesuai UU PDP | Must |
| BR-08 | Biaya operasional rendah (infra < Rp500 rb/bulan di luar biaya AI & Meta) | Should |
| BR-09 | Data bisa diekspor (CSV/XLSX) | Should |
| BR-10 | Notifikasi lead panas ke CS (browser push / WA internal) | Should |
| BR-11 | Booking jadwal layanan langsung dari chat | Could |

## 6. Asumsi & Batasan

- Bisnis memiliki akun Meta Business terverifikasi dan nomor khusus untuk WhatsApp Cloud API (nomor tidak boleh sedang dipakai di aplikasi WhatsApp biasa).
- Pesan di luar jendela 24 jam wajib memakai template WhatsApp yang disetujui Meta dan dikenai biaya per percakapan oleh Meta.
- Biaya Claude API dibayar per token; diperkirakan kecil per percakapan, dipantau di halaman AI (tabel `ai_runs`).
- Database di-host di VPS Contabo (keputusan pemilik).

## 7. Risiko Bisnis

| Risiko | Dampak | Mitigasi |
|---|---|---|
| AI memberi info salah (harga/janji) | Komplain, rugi | Mode `assist` di awal, KB terkurasi, guardrail "tidak boleh menjanjikan diskon", handoff otomatis |
| Nomor WA terblokir | Kanal utama mati | Hanya Cloud API resmi, patuhi opt-in & template, tidak broadcast massal |
| VPS down | Lead hilang | Webhook Meta retry + monitoring + backup + runbook restore < 1 jam |
| Kebocoran data pelanggan | Hukum & reputasi | Kontrol di `security.md`, enkripsi, audit log |
| Biaya AI membengkak | Margin turun | Batas anggaran bulanan per workspace, alert 80% |

## 8. Persetujuan

| Peran | Nama | Tanggal | Tanda tangan |
|---|---|---|---|
| Pemilik bisnis | | | |
| Orkestrator | | | |
