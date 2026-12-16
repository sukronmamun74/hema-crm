# Threat model — Fase 2 (CHAN, INBOX, LEAD, CONT, FUP)

Disusun oleh **litar** sebelum implementasi (CLAUDE.md §3 langkah 1). Kontrol di bawah wajib dipenuhi sukron dan menjadi checklist review.

## MUST
1. **SEC-CHAN-1 Token**: disimpan `encryptString`; tidak pernah dikembalikan API (hanya `configured` + 4 karakter terakhir); ubah butuh owner/admin + 2FA + audit `channel.update`; dikirim di header `Authorization`, bukan query string.
2. **SEC-CHAN-2 Tes koneksi**: `phone_number_id`/`waba_id` `^\d{5,20}$`; host tetap `graph.facebook.com`; error Graph tidak diteruskan ke klien.
3. **SEC-WH-1/4 Signature**: raw body ≤ 1 MB (panjang aktual), HMAC diverifikasi sebelum parse JSON, header hilang/rusak → 401 (`safeEqual`); GET hanya jika `hub.mode=subscribe` dan verify token cocok.
4. **SEC-WH-3 Idempotensi & tenancy**: `external_id` per item (`wamid` / `wamid:status`); `ON CONFLICT DO NOTHING`; job `jobId = webhook_event.id`; workspace hanya dari `channels.external_id` terdaftar; ID tak dikenal dibuang.
5. **SEC-WH-8 Worker tenancy**: worker = `hema_app`, semua kerja di `withWorkspace`; RLS untuk tabel baru; nomor dinormalisasi libphonenumber; teks dipotong 4096.
6. **SEC-CONT-5 Opt-out**: kata kunci utuh (`STOP`/`BERHENTI`, trim + case-fold); hapus job & batalkan tugas; worker outbound cek ulang `opt_out_at` saat kirim.
7. **SEC-INBOX-5 Jendela 24 jam**: dicek di API dan di worker, dari timestamp Meta pesan masuk terakhir; teks bebas di luar jendela → 422.
8. **SEC-INBOX-4 Outbound**: `requirePermission`; agent hanya percakapan miliknya/unassigned; `jobId = message.id`; retry hanya 429/5xx; status tidak boleh mundur.
9. **SEC-MEDIA-1 Unduh**: `media_id` digit; host allowlist + `redirect: manual`; batas 16 MB streaming; MIME dari magic bytes (tanpa SVG/HTML); key UUID acak; non-gambar `Content-Disposition: attachment`.
10. **SEC-MEDIA-2 Akses**: hanya setelah cek otorisasi percakapan; dev disk lewat handler terautentikasi dengan regex key.
11. **SEC-SSE-1 Stream**: `requireAuth`; `resolveSession` ulang ≤ 30 dtk; visibilitas dicek per event; payload hanya ID + metadata minimal; maks 5 koneksi/user; heartbeat < 100 dtk.
12. **SEC-INBOX-10 Catatan & quick reply**: catatan tidak pernah masuk worker outbound; variabel diganti string biasa, render teks.
13. **SEC-LEAD-1 Aksi massal**: semua ID harus terlihat & jumlah cocok; tahap milik pipeline lead; assignee anggota aktif; tercatat `activities`.
14. **SEC-FUP-1 Follow-up**: job hanya membawa `task.id`; worker baca ulang & cek stop condition, opt-out, jam 08–20 WIB, jendela 24 jam.
15. **SEC-PUB-1 Form publik**: Turnstile siteverify (success, hostname, action, remoteip); rate limit 10/menit/IP; Zod strict, consent wajib; respons generik; tidak menimpa data kontak; tidak memicu pesan teks bebas.
16. **SEC-DEV-1 Simulator**: hanya terdaftar di dev (tidak ada di `.output`), guard 404 di produksi, tanpa toggle env, butuh owner + CSRF, menandatangani payload dan POST ke webhook asli; CI memeriksa string rute tidak ada di `.output`.

## SHOULD
Purge payload `webhook_events` setelah diproses + N hari · alert > 20 webhook 401 / 5 menit · redaksi log untuk nomor/wamid · pub/sub revoke sesi · rate limit inbound per kontak · audit `contact.opt_out` & `conversation.assign`.

## Tes negatif yang diharapkan saat review
Signature salah/hilang/`sha1=` → 401 · body > 1 MB → 413 · `wamid` ganda → 1 pesan · batch 3 → 3 baris · `phone_number_id` asing → tidak ada kontak · agent membalas/membaca/menerima SSE percakapan milik orang lain → 403/tanpa event · teks bebas di luar 24 jam → 422 · opt-out setelah antre → tidak terkirim · "tolong stop dulu" tidak opt-out, " Stop " opt-out · media: redirect asing diblokir, 17 MB dibatalkan, HTML menyamar .jpg ditolak · catatan tidak pernah terkirim · nama kontak `{{cs}}<script>` tampil literal · aksi massal dengan satu ID asing → ditolak semua · form: Turnstile salah → 4xx, permintaan ke-11 → 429, nomor lama → nama tidak berubah · GET kanal tanpa token · build produksi: rute simulator 404 dan tidak ada di `.output`.
