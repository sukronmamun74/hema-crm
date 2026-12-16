# HEMA CRM — Design System

> Versi 1.0 · 16 Des 2026 · Berbasis Nuxt UI 4 Design System & CSS Variables
> Ref: https://ui.nuxt.com/raw/docs/getting-started/theme/design-system.md · https://ui.nuxt.com/raw/docs/getting-started/theme/css-variables.md

## 1. Prinsip

1. **Cepat dipindai** — CS melihat ratusan chat/hari: hierarki jelas, kepadatan tinggi, tanpa dekorasi berlebihan.
2. **Status selalu terlihat** — kanal, SLA, mode AI, tahap lead punya warna & ikon konsisten.
3. **Token, bukan hex** — semua warna lewat token semantik Nuxt UI, sehingga dark mode & rebrand cukup ubah satu file.
4. **Komponen bawaan dulu** — pakai komponen Nuxt UI 4; komponen kustom hanya membungkus komponen Nuxt UI.
5. **Aksesibel** — kontras AA, fokus terlihat, semua aksi bisa dengan keyboard.

## 2. Warna Semantik (app.config.ts)

Nuxt UI 4 memakai 7 warna semantik yang dipetakan ke palet Tailwind:

```ts
// app/app.config.ts
export default defineAppConfig({
  ui: {
    colors: {
      primary: 'emerald',   // brand HEMA: hijau = tumbuh, cocok dengan nuansa WhatsApp
      secondary: 'indigo',  // aksen AI
      success: 'green',
      info: 'sky',
      warning: 'amber',
      error: 'rose',
      neutral: 'zinc'
    }
  }
})
```

| Warna | Pemakaian di HEMA CRM |
|---|---|
| `primary` | Tombol utama, link, tab aktif, tahap aktif |
| `secondary` | Semua hal terkait AI: badge "AI", draf AI, halaman AI |
| `success` | Lead won, pesan terkirim/dibaca, koneksi kanal OK |
| `info` | Info netral, follow-up terjadwal |
| `warning` | SLA 80%, catatan internal, jendela 24 jam hampir habis |
| `error` | SLA lewat, lead lost, gagal kirim, handoff komplain |
| `neutral` | Teks, border, background, UI umum |

## 3. Design Token — CSS Variables

```css
/* app/assets/css/main.css */
@import "tailwindcss";
@import "@nuxt/ui";

@theme static {
  --font-sans: 'Inter', system-ui, sans-serif;
  --font-mono: 'JetBrains Mono', ui-monospace, monospace;

  /* palet brand kustom opsional (contoh jika ingin hijau khusus HEMA) */
  --color-hema-50:  #ecfdf5;
  --color-hema-500: #10b981;
  --color-hema-600: #059669;
  --color-hema-950: #022c22;
}

:root {
  --ui-radius: 0.5rem;            /* dasar radius; rounded-md dll diturunkan dari ini */
  --ui-header-height: 3.5rem;
  --ui-primary: var(--ui-color-primary-600);   /* kontras lebih baik di light mode */
}

.dark {
  --ui-primary: var(--ui-color-primary-400);
  --ui-bg: var(--ui-color-neutral-950);
}
```

### 3.1 Token yang dipakai di komponen

| Kebutuhan | Class utility (token) |
|---|---|
| Teks utama / sekunder / redup / tertegas | `text-default`, `text-toned`, `text-muted`, `text-dimmed`, `text-highlighted` |
| Teks berwarna | `text-primary`, `text-error`, … |
| Background halaman / elevasi / redup / terima | `bg-default`, `bg-elevated`, `bg-muted`, `bg-accented`, `bg-inverted` |
| Border | `border-default`, `border-muted`, `border-accented` |
| Radius | `rounded-sm/md/lg` (turunan `--ui-radius`) |

**Dilarang:** `text-gray-500`, `bg-[#fff]`, `text-emerald-600` langsung di komponen → gunakan token di atas atau prop `color`.

## 4. Tipografi

| Level | Class | Pemakaian |
|---|---|---|
| Display | `text-2xl font-semibold text-highlighted` | Judul halaman |
| H2 | `text-lg font-semibold text-highlighted` | Judul section/card |
| Body | `text-sm text-default` | Isi chat, tabel (density tinggi) |
| Caption | `text-xs text-muted` | Waktu, metadata |
| Angka KPI | `text-3xl font-semibold tabular-nums` | Kartu KPI |

## 5. Spasi & Layout

- Skala spasi Tailwind (4 px). Padding panel `p-4 sm:p-6`; gap list `gap-2`; gap section `gap-6`.
- Layout dashboard: `UDashboardGroup` → `UDashboardSidebar` (collapsible, resizable) + `UDashboardPanel` (header `UDashboardNavbar`, body, footer).
- Inbox: 3 panel (daftar 320 px · chat fleksibel · profil 360 px), panel profil jadi `USlideover` < 1280 px.
- Breakpoint: mobile < 640, tablet 640–1023, desktop ≥ 1024, wide ≥ 1280.

## 6. Pemetaan Komponen Nuxt UI 4

| Kebutuhan | Komponen |
|---|---|
| Kerangka app | `UApp`, `UDashboardGroup`, `UDashboardSidebar`, `UDashboardPanel`, `UDashboardNavbar`, `UDashboardToolbar`, `UDashboardSearch` (Ctrl+K) |
| Navigasi | `UNavigationMenu` (vertical di sidebar), `UBreadcrumb`, `UTabs` |
| Chat | `UChatMessages`, `UChatMessage`, `UChatPrompt`, `UChatPromptSubmit` |
| Tabel | `UTable` (TanStack: sorting, column visibility, row selection), `UPagination` |
| Form | `UForm` + Zod schema, `UFormField`, `UInput`, `UTextarea`, `USelect`, `USelectMenu`, `UInputMenu`, `UInputTags`, `UCheckbox`, `USwitch`, `URadioGroup`, `UInputNumber`, `UPinInput` (2FA) |
| Tanggal | `UCalendar`, `UPopover` |
| Overlay | `UModal`, `USlideover`, `UDrawer` (mobile), `UDropdownMenu`, `UContextMenu`, `UTooltip` |
| Umpan balik | `useToast` / `UToast`, `UAlert`, `UProgress`, `USkeleton`, `UBanner` |
| Data kecil | `UBadge`, `UChip` (indikator online/unread), `UAvatar`, `UAvatarGroup`, `UKbd`, `UTimeline` (riwayat aktivitas) |
| Kosong/Error | `UEmpty`, `UError` |
| Tema | `UColorModeButton` |

## 7. Pola Visual Domain

### 7.1 Kanal
| Kanal | Ikon | Badge |
|---|---|---|
| WhatsApp | `i-simple-icons-whatsapp` | `color="success" variant="subtle"` |
| Instagram | `i-simple-icons-instagram` | `color="secondary" variant="subtle"` |
| Messenger | `i-simple-icons-messenger` | `color="info" variant="subtle"` |
| Lead Ads | `i-lucide-megaphone` | `color="warning" variant="subtle"` |
| Web | `i-lucide-globe` | `color="neutral" variant="subtle"` |

### 7.2 Mode percakapan
| Mode | Tampilan |
|---|---|
| AI | `UBadge color="secondary" icon="i-lucide-sparkles"` "AI" |
| Assist | `UBadge color="secondary" variant="outline" icon="i-lucide-wand-2"` "Assist" |
| Manusia | `UBadge color="neutral" icon="i-lucide-user"` "Manusia" |

### 7.3 SLA
Normal: tanpa badge · 80%: `color="warning"` "2m lagi" · Lewat: `color="error"` "Telat 3m".

### 7.4 Bubble chat
| Pengirim | Gaya |
|---|---|
| Pelanggan | kiri, `bg-elevated` |
| CS | kanan, `bg-primary text-inverted` |
| AI | kanan, `bg-secondary/10 border border-secondary/30` + label kecil "AI" |
| Catatan internal | tengah lebar penuh, `bg-warning/10 text-warning` ikon gembok |
| Sistem | tengah, `text-xs text-dimmed` |

### 7.5 Tahap lead (default)
Baru `neutral` · Dihubungi `info` · Tertarik `primary` · Negosiasi `warning` · Closing `success` · Gagal `error`.

## 8. Ikonografi

Lucide via `i-lucide-*`. Ukuran default `size-4` di dalam teks, `size-5` di tombol ikon. Ikon kanal via `simple-icons`.

## 9. Gerak

Transisi bawaan Nuxt UI. Durasi 150–200 ms. Hormati `prefers-reduced-motion`. Tidak ada animasi pada daftar chat saat pesan masuk selain highlight 1 dtk `bg-primary/5`.

## 10. Copywriting

- Bahasa Indonesia santai-profesional, "kamu" untuk UI internal.
- Tombol = kata kerja: "Kirim", "Simpan", "Jadwalkan follow-up".
- Empty state memberi aksi: "Belum ada lead. Hubungkan WhatsApp untuk mulai menerima lead."
- Error manusiawi + aksi: "Pesan gagal terkirim. Coba lagi".
- Angka: format `id-ID` (`Rp 1.250.000`, `12,5%`). Waktu relatif < 24 jam ("5 mnt lalu"), lalu `16 Des, 14.05`.

## 11. Aksesibilitas

- Kontras teks ≥ 4.5:1 (cek setelah mengubah `--ui-primary`).
- Semua tombol ikon punya `aria-label`.
- Shortcut keyboard inbox (`defineShortcuts`): `j/k` pindah percakapan, `r` balas, `e` selesai, `a` assign, `Ctrl+K` cari, `?` bantuan.
- Live region untuk pesan masuk (`aria-live="polite"`).
