# HEMA CRM — Wireframe

> Versi 1.0 · 16 Des 2026 · Wireframe low-fidelity (ASCII). Komponen mengacu `design.md` §6.

## 0. Kerangka Global (layouts/default.vue)

```
┌──────────────┬──────────────────────────────────────────────────────────────┐
│ [≡] HEMA CRM │  UDashboardNavbar: Judul halaman        [Ctrl+K] [🔔3] [◐] [👤]│
│──────────────│──────────────────────────────────────────────────────────────│
│ 🏠 Dashboard │                                                              │
│ 💬 Inbox  12 │                                                              │
│ 🎯 Lead      │                 UDashboardPanel (isi halaman)                │
│ 👥 Kontak    │                                                              │
│ ⏰ Follow-up 5│                                                              │
│ 📊 Laporan   │                                                              │
│ ✨ AI        │                                                              │
│──────────────│                                                              │
│ ⚙ Pengaturan │                                                              │
│ 🟢 Online ▾  │                                                              │
└──────────────┴──────────────────────────────────────────────────────────────┘
UDashboardSidebar (collapsible, resizable)   Mobile: sidebar → UDrawer via tombol [≡]
```

## 1. Login & 2FA (layouts/auth.vue)

```
┌──────────────────────────────────────┐
│              HEMA CRM                │
│   ┌──────────────────────────────┐   │
│   │ Email     [________________] │   │
│   │ Password  [____________][👁] │   │
│   │ [Turnstile ✓]                │   │
│   │ [        Masuk         ]     │   │
│   │ Lupa password?               │   │
│   └──────────────────────────────┘   │
└──────────────────────────────────────┘
→ 2FA:  "Masukkan 6 digit dari aplikasi authenticator"  [_][_][_][_][_][_] (UPinInput)
        Gunakan kode cadangan
```

## 2. Dashboard (`/`)

```
┌ Dashboard ─────────────────────────── [Hari ini|7h|30h|Bulan ini|📅] [Kanal ▾] ┐
│┌──────────┐┌──────────┐┌──────────┐┌──────────┐┌──────────┐┌──────────┐        │
││Lead baru ││FRT median││Konversi  ││Pipeline  ││Selesai AI││FUP tepat │        │
││  48 ▲12% ││ 0:42 ▼   ││ 18,5% ▲  ││Rp 86 jt  ││  43%     ││  96%     │        │
│└──────────┘└──────────┘└──────────┘└──────────┘└──────────┘└──────────┘        │
│┌──────────────────────────────────────┐┌─────────────────────────────────────┐│
││ Lead masuk per hari (line, per kanal)││ ✨ Ringkasan AI hari ini            ││
││  ╱╲    ╱╲__╱                          ││ "Lead naik 12% dari IG Ads kampanye ││
││ ╱  ╲__╱                               ││  Promo Des. 6 lead panas belum..." ││
│└──────────────────────────────────────┘│ • Rekomendasi 1 • 2 • 3             ││
│┌──────────────────────┐┌──────────────┐└─────────────────────────────────────┘│
││ Funnel tahap          ││ Sumber lead  │┌─────────────────────────────────────┐│
││ Baru      ████████ 48 ││ (donut)      ││ Perlu perhatian                      ││
││ Dihubungi ██████   36 ││ WA 52%       ││ 🔴 3 chat lewat SLA       [Buka]    ││
││ Tertarik  ████     22 ││ IG 28% ...   ││ 🟡 5 follow-up terlambat  [Buka]    ││
││ Negosiasi ██       11 ││              ││ ✨ 2 handoff AI menunggu  [Buka]    ││
││ Closing   █         9 ││              │└─────────────────────────────────────┘│
│└──────────────────────┘└──────────────┘                                        │
└────────────────────────────────────────────────────────────────────────────────┘
```

## 3. Inbox (`/inbox`, `/inbox/[id]`) — layar utama CS

```
┌ Percakapan (320px) ──┬ Chat ───────────────────────────────────────┬ Profil (360px) ──┐
│[🔍 Cari...        ]  │ 👤 Budi Santoso  [WA] [Assist ▾] [Assign ▾] │ 👤 Budi Santoso   │
│[Semua|Saya|Belum|⏳]  │ +62 812-xxxx-1234 · Tahap: Tertarik  [✓Selesai]│ +62 812…  [WA]    │
│[Kanal▾][Tag▾][Tahap▾]│─────────────────────────────────────────────│ ──────────────── │
│──────────────────────│        ── Selasa, 16 Des ──                 │ Lead              │
│●Budi S.   [WA] 2m 🔴 │ ┌─────────────────────────┐                 │ Tahap [Tertarik▾] │
│ "Harganya berapa..." │ │ Halo kak, mau tanya     │ 14.02           │ Nilai Rp 1.500.000│
│ [Assist] Tertarik    │ │ paket bekam keluarga    │                 │ Skor ✨ 82 (panas)│
│──────────────────────│ └─────────────────────────┘                 │ "Butuh minggu ini,│
│ Sari W.   [IG] 5m    │              ┌───────────────────────────┐  │  4 orang"         │
│ "Oke kak, ditunggu"  │              │ ✨AI  Halo Kak Budi! Paket │  │ Sumber: IG Ads    │
│ [AI] Dihubungi       │              │ keluarga Rp1,5jt utk 4 org│  │ Kampanye: Promo Des│
│──────────────────────│              │ ...                ✓✓14.02│  │ ──────────────── │
│ Andi P.  [Web] 1j    │              └───────────────────────────┘  │ Tag [keluarga][+] │
│ ...                  │ ┌─────────────────────────┐                 │ ──────────────── │
│                      │ │ Bisa hari Sabtu?        │ 14.05           │ Follow-up         │
│                      │ └─────────────────────────┘                 │ ⏰ 17 Des 10.00   │
│                      │ ┌ 🔒 Catatan internal (Rina): cek slot sabtu┐│ [+ Jadwalkan]     │
│                      │─────────────────────────────────────────────│ ──────────────── │
│                      │┌✨ Draf AI (conf 0.86) ─────────────────────┐│ Catatan           │
│                      ││ Bisa kak, Sabtu 20 Des tersedia jam 09.00 ││ [______________] │
│                      ││ dan 13.00. Mau yang mana?                  ││ ──────────────── │
│                      ││          [Tolak] [Ubah] [Kirim ➤]          ││ Aktivitas (UTimeline)│
│                      │└────────────────────────────────────────────┘│ • Lead dibuat 14.02│
│                      │[📎][⚡/][🔒Catatan] Tulis pesan...      [➤]  │ • AI skor 82      │
│                      │ ⓘ Jendela 24 jam: sisa 23j 55m              │ • Assign → Rina   │
└──────────────────────┴─────────────────────────────────────────────┴──────────────────┘
Di luar 24 jam: composer diganti → [Pilih template WA ▾] [Pratinjau] [Kirim template]
Mobile: 1 panel per layar (daftar → chat → profil via USlideover)
```

## 4. Lead — Kanban (`/leads`)

```
┌ Lead ─────── [Kanban|Tabel]  [🔍] [Sumber▾][CS▾][Tanggal▾]        [+ Lead baru] ┐
│┌ Baru (12) ───┐┌ Dihubungi (8)┐┌ Tertarik (6)─┐┌ Negosiasi (3)┐┌ Closing ┐┌ Gagal ┐│
││ Rp 0         ││ Rp 4,5 jt    ││ Rp 9 jt      ││ Rp 6 jt      ││Rp 13 jt ││       ││
││┌────────────┐││┌────────────┐││┌────────────┐││              ││         ││       ││
│││Budi S. [WA]││││Sari W. [IG]││││...         │││              ││         ││       ││
│││Paket kel.  ││││Rp 750 rb   ││││            │││              ││         ││       ││
│││✨82 👤Rina  ││││✨64 👤Dedi  ││││            │││              ││         ││       ││
│││⏰ besok     ││││🔴 telat FUP││││            │││              ││         ││       ││
││└────────────┘││└────────────┘││└────────────┘││              ││         ││       ││
│└──────────────┘└──────────────┘└──────────────┘└──────────────┘└─────────┘└───────┘│
└───────────────────────────────────────────────────────────────────────────────────┘
Drag ke "Gagal" → UModal wajib pilih alasan kalah.
Tabel: UTable [☐][Nama][Kanal][Tahap][Nilai][Skor][CS][Sumber][Dibuat][FUP berikut] + aksi massal
```

## 5. Detail Lead / Kontak (`/leads/[id]`, `/contacts/[id]`)

```
┌ ← Budi Santoso ──────────────────────────────── [Buka chat] [⋯ Merge/Hapus data] ┐
│ [Ringkasan] [Percakapan] [Lead (2)] [Follow-up] [Aktivitas]                        │
│┌ Info kontak ─────────────┐┌ Lead aktif ────────────────────────────────────────┐ │
││ Nama, WA, email, IG       ││ Tahap ●──●──●──○──○   Nilai  Skor  CS  Perkiraan  │ │
││ Opt-in: 16 Des 14.02      ││ Sumber: IG Ads › Promo Des › Ad #3 · UTM ...      │ │
││ Tag                       ││ Durasi per tahap: Baru 3m · Dihubungi 1j ...      │ │
│└───────────────────────────┘└────────────────────────────────────────────────────┘ │
└───────────────────────────────────────────────────────────────────────────────────┘
```

## 6. Follow-up (`/followups`)

```
┌ Follow-up ──── [Daftar|Kalender]  [Hari ini 5][Terlambat 2][Mendatang 18]  [+ Manual]┐
│ ☐ Waktu      Kontak       Lead/Tahap     Jenis         Langkah  Status    Aksi        │
│ ☐ 10.00      Budi S. [WA] Tertarik       ✨ AI personal 1/3     Terjadwal [Kirim skrg]│
│ ☐ 09.00 🔴   Sari W. [IG] Dihubungi      Template      2/3      Terlambat [Buka chat] │
│ ☐ 13.00      Andi P.      Negosiasi      Pengingat     manual   Terjadwal [Selesai]   │
└───────────────────────────────────────────────────────────────────────────────────────┘
Kalender: UCalendar minggu/bulan, chip jumlah per hari, klik → daftar hari itu.
```

### 6.1 Aturan follow-up (`/settings/followup-rules`) — editor

```
┌ Aturan: "Lead Tertarik tidak membalas" ─────────────────────────── [Aktif ◉] [Simpan]┐
│ Pemicu: saat lead masuk tahap [Tertarik ▾] dan tidak membalas                         │
│ Berhenti jika: ☑ pelanggan membalas ☑ lead closing/gagal ☑ opt-out                    │
│ Jam kirim: 08.00 – 20.00 WIB                                                          │
│ ① setelah [1] [hari ▾]  Mode [✨ AI personal ▾]  Template fallback [promo_followup ▾]  │
│ ② setelah [3] [hari ▾]  Mode [Template ▾]        Template [cek_kabar ▾]               │
│ ③ setelah [7] [hari ▾]  Mode [Template ▾]        Template [penawaran_akhir ▾]         │
│ [+ Tambah langkah] (maks 5)                                                           │
└───────────────────────────────────────────────────────────────────────────────────────┘
```

## 7. Laporan (`/reports`)

```
┌ Laporan ─ [Ringkasan][Funnel][Kampanye Iklan][Tim CS][AI][Follow-up]  [📅][Ekspor ▾] ┐
│ Tim CS:                                                                              │
│ CS      Percakapan  FRT med  Pesan  Lead won  Revenue     FUP tepat   Rating draf AI │
│ Rina    132         1:05     840    14        Rp 21 jt    98%         —              │
│ Dedi    98          3:40     611    7         Rp 9 jt     91%         —              │
│ ✨ AI   410         0:08     1.920  —(assist) —           —           72% diterima   │
│                                                                                       │
│ Kampanye Iklan:                                                                       │
│ Kampanye     Ad set     Lead  Dihubungi  Won  Konversi  Revenue                       │
│ Promo Des    Keluarga   62    60         11   17,7%     Rp 16,5 jt                    │
└───────────────────────────────────────────────────────────────────────────────────────┘
Ekspor → UModal: pilih dataset, rentang, format (CSV/XLSX), [Minta ekspor] → toast + link unduh
```

## 8. AI (`/ai`, `/ai/knowledge`, `/ai/logs`)

```
┌ AI Agents ──────────────────────────────────────────────────────────────────────────┐
│ Anggaran bulan ini  ███████░░░ $34 / $50     Selesai tanpa manusia 43%   Handoff 61  │
│┌ Intake ────────┐┌ Responder ─────┐┌ Follow-up ────┐┌ Analyst ──────┐                 │
││ ◉ Aktif         ││ ◉ Aktif         ││ ◉ Aktif        ││ ○ Nonaktif     │                 │
││ Model [▾]       ││ Mode default    ││ Model [▾]      ││ Jadwal 07.00   │                 │
││ Effort [low ▾]  ││ [Assist ▾]      ││                ││                │                 │
││ [Atur]          ││ Ambang conf 0.7 ││ [Atur]         ││ [Atur]         │                 │
│└─────────────────┘└─────────────────┘└────────────────┘└────────────────┘                 │
│ Persona: Nama [Hema] Gaya [Ramah, singkat, pakai "Kak"]                                  │
│ Larangan: ☑ menjanjikan diskon ☑ menyebut harga di luar KB ☑ mengirim link lain          │
└─────────────────────────────────────────────────────────────────────────────────────────┘
Knowledge Base: UTable artikel [Judul][Kategori][Aktif][Diubah] + editor markdown (USlideover)
             + "Uji AI": kotak chat simulasi (UChatPrompt) untuk tes jawaban sebelum aktif.
Log AI: [Waktu][Agent][Percakapan][Conf][Handoff][Token][Biaya][Detail ▸]
```

## 9. Pengaturan (`/settings/*`)

```
┌ Pengaturan ───────────────────────────────────────────────────────────────────────┐
│ [Umum][Tim][Kanal][Pipeline][Aturan FUP][Template WA][Quick reply][Jam kerja][Audit]│
│ Kanal:                                                                              │
│ ┌ WhatsApp Business ─────────────── 🟢 Terhubung  +62 811-xxxx  [Tes] [Putuskan] ┐ │
│ ┌ Instagram ─────────────────────── ⚪ Belum      [Hubungkan]                     ┐ │
│ ┌ Facebook Lead Ads ─────────────── 🟢 2 form     [Atur]                          ┐ │
│ ┌ Web form ──────────────────────── Kode embed: <script src=".../widget.js"> [📋] ┐ │
│ Tim: UTable [Nama][Email][Role ▾][2FA ✓][Terakhir aktif][⋯]   [+ Undang]            │
└─────────────────────────────────────────────────────────────────────────────────────┘
```

## 10. State Penting

| State | Tampilan |
|---|---|
| Loading | `USkeleton` sesuai bentuk konten |
| Kosong | `UEmpty` + ikon + CTA |
| Error jaringan | `UAlert color="error"` + [Coba lagi] |
| SSE terputus | `UBanner color="warning"` "Koneksi realtime terputus, menyambung ulang…" |
| Tanpa izin | Halaman 403 dengan penjelasan role |
