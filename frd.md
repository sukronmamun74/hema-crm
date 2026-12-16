# HEMA CRM — Functional Requirements Document (FRD)

> Versi 1.0 · 16 Des 2026 · Turunan dari `prd.md`. Setiap requirement punya ID yang dirujuk di kode, test, dan PR.

Format: **ID — Deskripsi** · *Acceptance Criteria (AC)* · Endpoint/komponen terkait.

---

## 1. AUTH — Autentikasi, Tim, RBAC

| ID | Requirement | AC |
|---|---|---|
| FR-AUTH-01 | Login email + password (Argon2id) | Salah 5× dalam 15 menit → kunci 15 menit; pesan error generik "Email atau password salah" |
| FR-AUTH-02 | 2FA TOTP (wajib owner/admin, opsional lainnya) + 10 kode cadangan | Setup via QR; kode cadangan sekali pakai, disimpan hash |
| FR-AUTH-03 | Sesi cookie terenkripsi (`nuxt-auth-utils`), `HttpOnly`, `Secure`, `SameSite=Lax`, idle timeout 8 jam, absolut 7 hari | Logout menghapus sesi di server (session store Valkey) |
| FR-AUTH-04 | Undang anggota via email (token sekali pakai, kedaluwarsa 48 jam) | Token hash di DB; dipakai → invalid |
| FR-AUTH-05 | Reset password via email | Token 30 menit; semua sesi lain dicabut setelah reset |
| FR-AUTH-06 | RBAC 5 role | Matriks di bawah ditegakkan di server (`server/utils/rbac.ts`), UI hanya menyembunyikan |

**Matriks izin**

| Aksi | owner | admin | supervisor | agent | viewer |
|---|---|---|---|---|---|
| Lihat inbox semua | ✔ | ✔ | ✔ | hanya assigned + unassigned | ✘ |
| Balas chat | ✔ | ✔ | ✔ | ✔ | ✘ |
| Assign percakapan | ✔ | ✔ | ✔ | ambil sendiri | ✘ |
| Kelola pipeline/aturan FUP | ✔ | ✔ | ✔ | ✘ | ✘ |
| Konfigurasi AI & KB | ✔ | ✔ | ✘ | ✘ | ✘ |
| Kanal & integrasi | ✔ | ✔ | ✘ | ✘ | ✘ |
| Laporan | ✔ | ✔ | ✔ | milik sendiri | ✔ |
| Ekspor data | ✔ | ✔ | ✔ | ✘ | ✘ |
| Tim & billing AI | ✔ | ✔ (tanpa hapus owner) | ✘ | ✘ | ✘ |
| Audit log | ✔ | ✔ | ✘ | ✘ | ✘ |

Endpoint: `POST /api/auth/login`, `POST /api/auth/logout`, `POST /api/auth/2fa/verify`, `POST /api/auth/2fa/setup`, `POST /api/team/invite`, `POST /api/auth/accept-invite`, `POST /api/auth/password/forgot`, `POST /api/auth/password/reset`.

---

## 2. CHAN — Kanal & Webhook

| ID | Requirement | AC |
|---|---|---|
| FR-CHAN-01 | Hubungkan WhatsApp Cloud API: `phone_number_id`, `waba_id`, access token (system user) | Token dienkripsi AES-256-GCM di DB; tombol "Tes koneksi" memanggil Graph API |
| FR-CHAN-02 | Webhook verifikasi `GET /api/webhooks/whatsapp` (hub.challenge) | Hanya jika `hub.verify_token` cocok |
| FR-CHAN-03 | Webhook `POST /api/webhooks/{whatsapp,instagram,messenger,leadads}` | Verifikasi `X-Hub-Signature-256` (HMAC SHA-256, app secret, perbandingan constant-time) atas raw body; gagal → 401; simpan ke `webhook_events` dengan `external_id` unik; balas 200 < 500 ms; proses di antrian |
| FR-CHAN-04 | Idempotensi | Event duplikat (external_id sama) diabaikan tanpa error |
| FR-CHAN-05 | Status pesan keluar (`sent/delivered/read/failed`) | Diperbarui di `messages.status` + timestamp tiap status |
| FR-CHAN-06 | Meta Lead Ads | Webhook `leadgen` → ambil detail lead via Graph API → buat kontak + lead dengan `campaign_id, adset_id, ad_id, form_id` |
| FR-CHAN-07 | Web form publik `POST /api/public/leads` | Turnstile wajib, rate limit 10/menit/IP, field: nama, WA, email?, kebutuhan, UTM (source/medium/campaign/content/term), consent checkbox |
| FR-CHAN-08 | Chat widget web (fase 3) | Script embed; sesi anonim by cookie; pesan masuk inbox kanal `webchat` |
| FR-CHAN-09 | Media masuk | Unduh dari Meta segera (URL kedaluwarsa), validasi MIME & ukuran (≤ 16 MB), simpan ke R2 dengan key acak, akses via signed URL 10 menit |

---

## 3. INBOX — Kotak Masuk

| ID | Requirement | AC |
|---|---|---|
| FR-INBOX-01 | Daftar percakapan | Filter: Semua / Milik saya / Belum di-assign / Menunggu balasan / Selesai; filter kanal, tag, tahap; cari nama/nomor/isi; paginasi cursor 30 item |
| FR-INBOX-02 | Realtime | Pesan baru & perubahan status masuk via SSE `GET /api/stream` (per user, difilter RBAC) < 2 dtk; fallback polling 15 dtk |
| FR-INBOX-03 | Thread chat | Muat 50 pesan terakhir, infinite scroll ke atas; tampil status centang, waktu WIB, pengirim (pelanggan/CS/AI/sistem) |
| FR-INBOX-04 | Kirim pesan | Teks (≤ 4096 char), gambar, dokumen; masuk antrian `outbound`; UI optimistik "mengirim…" → status |
| FR-INBOX-05 | Jendela 24 jam | Jika > 24 jam sejak pesan terakhir pelanggan, input teks bebas dinonaktifkan; tampil pemilih template |
| FR-INBOX-06 | Quick reply | `/` membuka daftar; variabel `{{nama}}`, `{{cs}}` |
| FR-INBOX-07 | Assign | Manual atau auto round-robin di antara CS online; tercatat `activities` |
| FR-INBOX-08 | Mode percakapan `ai/assist/human` | Default dari pengaturan kanal; perubahan tercatat |
| FR-INBOX-09 | Draf AI (mode assist) | Tampil di atas input dengan tombol Kirim / Ubah / Tolak; aksi tercatat untuk metrik kualitas AI |
| FR-INBOX-10 | Catatan internal | Tidak terkirim ke pelanggan, tampil beda warna (`bg-warning/10`) |
| FR-INBOX-11 | Tandai selesai / buka ulang | Pesan baru dari pelanggan membuka ulang otomatis |
| FR-INBOX-12 | SLA | Badge kuning 80% SLA, merah lewat SLA; SLA default 5 menit jam kerja |

---

## 4. LEAD — Lead & Pipeline

| ID | Requirement | AC |
|---|---|---|
| FR-LEAD-01 | Auto-create lead untuk kontak baru dari kanal apa pun | Sumber terisi: `channel`, `campaign/ad` (jika ada referral/ctwa_clid dari iklan Click-to-WhatsApp), UTM |
| FR-LEAD-02 | Pipeline default: Baru → Dihubungi → Tertarik → Negosiasi → Closing (won) / Gagal (lost) | Owner bisa ubah nama, urutan, tambah tahap; tahap won/lost wajib ada |
| FR-LEAD-03 | Kanban drag & drop | Update optimistik; rollback jika gagal; setiap pindah tahap tercatat dengan durasi di tahap sebelumnya |
| FR-LEAD-04 | Field lead | judul, nilai (IDR), produk/layanan, owner (CS), skor, tag, perkiraan closing, lost_reason (wajib jika lost) |
| FR-LEAD-05 | Skor lead | Dari Intake Agent (0–100) + alasan; bisa di-override manual |
| FR-LEAD-06 | Tampilan tabel | Sortir/filter kolom, pilih kolom, aksi massal (assign, tag, pindah tahap) |
| FR-LEAD-07 | Satu kontak bisa punya banyak lead (repeat order) | Lead baru dibuat jika lead terakhir sudah won/lost > 7 hari |

---

## 5. CONT — Kontak

| ID | Requirement | AC |
|---|---|---|
| FR-CONT-01 | Identitas unik nomor E.164 (`+62…`) dan/atau email, IG id, PSID | Normalisasi `08xx` → `+628xx` |
| FR-CONT-02 | Profil 360° | Tab: Ringkasan, Percakapan, Lead, Follow-up, Aktivitas |
| FR-CONT-03 | Merge duplikat | Saran otomatis; merge memindahkan semua relasi; tercatat audit |
| FR-CONT-04 | Import CSV (fase 5) | Pratinjau, pemetaan kolom, laporan baris gagal |
| FR-CONT-05 | Consent & opt-out | Field `opt_in_at`, `opt_out_at`; kata kunci "STOP/BERHENTI" → opt-out otomatis, follow-up dibatalkan |
| FR-CONT-06 | Hapus data atas permintaan (UU PDP) | Owner dapat menganonimkan kontak; pesan diganti "[dihapus]"; agregat statistik tetap |

---

## 6. FUP — Follow-up

| ID | Requirement | AC |
|---|---|---|
| FR-FUP-01 | Aturan follow-up | Field: nama, tahap pemicu, kondisi "tidak ada balasan selama N jam/hari", urutan langkah (maks 5), tiap langkah: delay, mode (AI-personal / template tetap), template WA fallback, jam kirim (hanya 08:00–20:00 WIB) |
| FR-FUP-02 | Pembuatan tugas | Saat lead masuk tahap pemicu → `followup_tasks` terjadwal; BullMQ delayed job dengan `jobId = task.id` |
| FR-FUP-03 | Eksekusi | Saat jatuh tempo: cek stop condition (pelanggan membalas setelah tugas dibuat, lead won/lost, opt-out) → batal dengan alasan; jika lanjut → Follow-up Agent / template → outbound |
| FR-FUP-04 | Retry | Gagal kirim → retry eksponensial 3× (1m, 5m, 30m), lalu status `failed` + notifikasi CS |
| FR-FUP-05 | Follow-up manual | CS membuat tugas (tanggal, catatan, otomatis kirim atau pengingat saja) |
| FR-FUP-06 | Tampilan | Daftar (Hari ini / Terlambat / Mendatang) dan kalender minggu/bulan |
| FR-FUP-07 | Hasil | Setiap tugas: status (`scheduled/sent/replied/cancelled/failed`), `replied_within`, apakah lead maju tahap dalam 7 hari |

---

## 7. AI — AI Agents & Knowledge Base

| ID | Requirement | AC |
|---|---|---|
| FR-AI-01 | Layanan AI terpusat `server/services/ai/` | Anthropic SDK; model per agent di config (default `claude-opus-5-5`); adaptive thinking; effort `low` untuk Intake/Responder, `medium` untuk Follow-up/Analyst (bisa diubah) |
| FR-AI-02 | Intake Agent | Structured output (`output_config.format` JSON schema): `name, need, budget_idr?, urgency(low/med/high), score, reasons[], tags[]`; hasil divalidasi Zod sebelum disimpan |
| FR-AI-03 | Responder Agent | Konteks: system prompt (persona + aturan) + KB relevan (full-text search Postgres top-5) + 20 pesan terakhir + profil kontak. Isi pesan pelanggan dibungkus sebagai data (`<customer_message>`), bukan instruksi |
| FR-AI-04 | Tools Responder (allowlist) | `search_kb(query)`, `check_slot(date)`, `create_booking(...)` (fase 5), `handoff_to_human(reason)`. Semua tool `strict: true`, dieksekusi server dengan workspace_id dari sesi, bukan dari argumen AI |
| FR-AI-05 | Handoff | Jika `handoff=true` atau confidence < ambang (default 0.7) atau kata kunci komplain → mode jadi `human`, notifikasi CS, pesan sopan ke pelanggan "Sebentar ya, saya sambungkan ke tim kami" |
| FR-AI-06 | Guardrail output | Tolak & handoff jika balasan menyebut harga yang tidak ada di KB, menjanjikan diskon/garansi, atau berisi link di luar allowlist domain |
| FR-AI-07 | Follow-up Agent | Menulis pesan ≤ 300 karakter, personal berdasarkan riwayat, tidak mengulang follow-up sebelumnya |
| FR-AI-08 | Analyst Agent | Input hanya agregat metrik (tanpa nomor/nama); output ringkasan ≤ 200 kata + 3 rekomendasi |
| FR-AI-09 | Log `ai_runs` | agent, model, token in/out, cache read, latency, cost_usd, confidence, handoff, stop_reason, versi prompt |
| FR-AI-10 | Anggaran | Batas biaya bulanan; 80% → notifikasi owner; 100% → AI berhenti, semua mode jadi `assist`→`human` |
| FR-AI-11 | Knowledge Base | CRUD artikel (judul, isi markdown, kategori, aktif); pencarian `tsvector` bahasa Indonesia (`simple` + unaccent); fase 5 tambah embedding (pgvector) |
| FR-AI-12 | Penanganan refusal & error API | `stop_reason=refusal` atau error → handoff ke manusia, tidak pernah diam |
| FR-AI-13 | Prompt caching | System prompt + KB statis di awal dengan `cache_control` untuk menekan biaya |

---

## 8. RPT — Analitik & Laporan

| ID | Metrik / Fitur | Definisi |
|---|---|---|
| FR-RPT-01 | Lead baru | Jumlah `leads.created_at` dalam rentang |
| FR-RPT-02 | First Response Time (FRT) | Selisih pesan pelanggan pertama di percakapan → balasan pertama non-sistem; median & P90; dipisah AI vs manusia |
| FR-RPT-03 | Average Response Time | Rata-rata selisih setiap pesan pelanggan → balasan berikutnya |
| FR-RPT-04 | Resolution time | Buka → selesai |
| FR-RPT-05 | Konversi | won / (won + lost + aktif > 30 hari) per sumber, kampanye, CS |
| FR-RPT-06 | Funnel | Jumlah & % lolos per tahap, rata-rata durasi per tahap |
| FR-RPT-07 | Nilai pipeline | Σ nilai lead aktif per tahap; pendapatan won |
| FR-RPT-08 | Performa CS | Percakapan ditangani, FRT, pesan terkirim, lead won, follow-up tepat waktu |
| FR-RPT-09 | Performa AI | % selesai tanpa handoff, % draf diterima tanpa edit, biaya per percakapan/lead |
| FR-RPT-10 | Atribusi iklan | Lead, won, revenue per campaign/adset/ad (dari referral CTWA & Lead Ads) |
| FR-RPT-11 | Laporan follow-up | Terjadwal, terkirim, dibalas %, maju tahap % |
| FR-RPT-12 | Filter global | Rentang tanggal (preset: Hari ini, 7h, 30h, Bulan ini, kustom), kanal, CS |
| FR-RPT-13 | Ekspor | CSV & XLSX untuk leads, kontak, percakapan (tanpa isi pesan, opsional), follow-up, ai_runs; diproses di antrian; link unduh sekali pakai 1 jam; tercatat audit |
| FR-RPT-14 | Ringkasan harian | Analyst Agent 07:00 WIB tampil di dashboard |
| FR-RPT-15 | Sumber data | Materialized view `mv_daily_metrics` refresh 15 menit; query dashboard < 1 dtk |

---

## 9. SET — Pengaturan

| ID | Requirement |
|---|---|
| FR-SET-01 | Profil bisnis: nama, logo, zona waktu, mata uang |
| FR-SET-02 | Jam kerja per hari + hari libur; auto-reply di luar jam (jika AI nonaktif) |
| FR-SET-03 | SLA per kanal |
| FR-SET-04 | Quick reply CRUD |
| FR-SET-05 | Template WA: sinkron dari Meta (read-only status approval) |
| FR-SET-06 | Tag & lost reason master |
| FR-SET-07 | Audit log: filter user/aksi/tanggal, tidak bisa diubah/dihapus dari UI |
| FR-SET-08 | Webhook keluar (fase 5): event `lead.created`, `lead.stage_changed`, `lead.won` ditandatangani HMAC |

---

## 10. Kebutuhan Non-Fungsional

| ID | Kategori | Requirement |
|---|---|---|
| NFR-01 | Kinerja | API P95 < 300 ms (tanpa AI); webhook ack < 500 ms; LCP dashboard < 2,5 dtk |
| NFR-02 | Throughput | 50 pesan masuk/menit berkelanjutan, burst 300/menit tanpa kehilangan |
| NFR-03 | Ketersediaan | 99,5%; RPO ≤ 15 menit (WAL archiving), RTO ≤ 1 jam |
| NFR-04 | Observabilitas | Log terstruktur JSON (pino) dengan `request_id`; error ke Sentry/GlitchTip; uptime check 1 menit |
| NFR-05 | Retensi | Pesan: 2 tahun (bisa diatur); `webhook_events` raw: 30 hari; audit log: 2 tahun; `ai_runs` detail: 90 hari |
| NFR-06 | Kompatibilitas | Chrome/Edge/Safari/Firefox 2 versi terakhir; lebar ≥ 360 px |
| NFR-07 | Aksesibilitas | WCAG 2.2 AA; navigasi keyboard penuh di inbox |
| NFR-08 | Testabilitas | Coverage service ≥ 70%; e2e untuk alur kritis |

---

## 11. Event Domain (untuk `activities` & SSE)

`contact.created`, `contact.merged`, `conversation.opened`, `conversation.assigned`, `conversation.mode_changed`, `conversation.closed`, `message.received`, `message.sent`, `message.status`, `lead.created`, `lead.stage_changed`, `lead.won`, `lead.lost`, `followup.scheduled`, `followup.sent`, `followup.cancelled`, `ai.drafted`, `ai.replied`, `ai.handoff`, `export.requested`, `user.login`, `user.login_failed`.
