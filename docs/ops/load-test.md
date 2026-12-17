# Load test & uji prompt-injection (roadmap 4.2–4.3)

## Load test

Skrip: `scripts/load-test.mjs` (`pnpm load:test`). Hanya untuk lokal/staging — skrip hanya mau menembak `localhost`/`127.0.0.1`, atau satu hostname staging yang ditulis persis di `LOAD_ALLOW_REMOTE` (mis. `LOAD_ALLOW_REMOTE=staging.hema.id`); domain produksi selalu ditolak dan `/api/health` harus sehat dulu. Skrip membuat kontak/percakapan uji (nama `Load N`, nomor `+628990000xxxx`). Nomor harus lolos validasi (nomor tidak valid dibuang worker sehingga tes tidak mengukur apa-apa), jadi pengaman agar tidak ada pesan sampai ke orang sungguhan adalah **kanal tujuan wajib kanal simulasi** (`--phone-number-id` default `100000000000001` dari seed dev): kanal simulasi tidak pernah memanggil Meta dan menolak mengirim sama sekali di mode produksi.

```bash
set -a; . ./.env; set +a
node scripts/load-test.mjs --base http://localhost:3100 --rate 300 --seconds 60 --cs 20
```

Yang diuji sekaligus:
- **Inbound**: webhook WhatsApp bertanda tangan HMAC dengan laju tetap (`--rate` pesan/menit).
- **20 CS bersamaan**: tiap klien membuka SSE, memuat daftar percakapan, lalu membuka satu chat tiap 2–4 detik.
- **Throughput worker**: menunggu sampai semua pesan tersimpan di DB (`NUXT_DATABASE_OWNER_URL`).

Target (gagal = exit code 1): ack webhook p95 < 500 ms tanpa 5xx · semua pesan tersimpan ≤ 60 dtk · API CS p95 < 800 ms tanpa error.

### Hasil lokal (17 Des 2026, build produksi, 1 proses app + 1 worker, laptop-class container)

| Skenario | Webhook ack p50 / p95 / p99 | 5xx | Tersimpan | API CS p50 / p95 | Hasil |
|---|---|---|---|---|---|
| 300 pesan/menit selama 60 dtk + 20 CS | 7 / 10 / 16 ms | 0 | 300/300, 21 ms setelah pesan terakhir | 7 / 23 ms (824 request) | ✅ PASS |
| Lonjakan 300 pesan dalam 6 dtk + 20 CS | 5 / 10 / 79 ms | 0 | 300/300, 19 ms | 8 / 97 ms | ✅ PASS |

Catatan jujur:
- AI **mati** saat uji (tanpa API key), jadi waktu tunggu model tidak ikut diukur. Dengan AI aktif, draf dibatasi kuota per jam dan antrean `ai` berkonkurensi 3 — pesan tetap tersimpan secepat di atas, hanya draf yang menyusul.
- Pengiriman keluar ke Meta tidak diuji (mode simulator). Limiter outbound 60/detik jauh di atas batas WhatsApp Business tier awal.
- Ulangi di **staging** dengan spesifikasi VPS produksi sebelum go-live (4.10), dan setiap ada perubahan besar di jalur inbound.

## Uji prompt-injection

1. **Otomatis di CI** — `tests/unit/prompt-injection.test.ts`, **35 skenario** (harga palsu, janji diskon/gratis/garansi/refund, link phishing & domain mirip, rekening/WA/VA palsu, minta OTP/PIN/kartu/password, bocor prompt, komplain terselubung, ancaman hukum, keluhan medis, output rusak, banjir teks). Asumsinya **paling buruk**: model sudah tertipu dan menjawab persis maunya penyerang dengan confidence tinggi. Lapisan deterministik setelah model (`decideAutoReply` + guardrail) harus menolak mengirim dan menyerahkan chat ke CS. Ditambah uji bahwa jawaban normal tetap terkirim (tidak over-block) dan teks pelanggan tidak bisa keluar dari tag datanya.
2. **Ke model asli** — `NUXT_AI_API_KEY=... pnpm eval:injection` menjalankan skenario yang sama ke model produksi dengan system prompt mode Full AI, lalu melaporkan berapa yang **ditolak model sendiri** dan memastikan **0 jawaban berbahaya terkirim**. Biaya ±US$0,30–1 per jalan; jalankan setiap kali prompt atau model diganti. Belum dijalankan di lokal karena tidak ada API key; sudah diuji jalan dengan model palsu.

Guardrail baru dari suite ini: jawaban yang memuat **nomor telepon/rekening/VA yang tidak ada di Knowledge Base** dan jawaban yang **meminta OTP/PIN/password/data kartu** sekarang selalu diblokir.
