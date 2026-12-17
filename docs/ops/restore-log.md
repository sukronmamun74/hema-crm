# Log Uji Restore (roadmap 4.5)

Isi setiap uji restore. Target: **RTO ≤ 1 jam** (dari keputusan restore sampai aplikasi melayani lagi), **RPO 24 jam** (Fase 0–2) / **≤ 15 menit** (Fase 3+, pgBackRest).

| Tanggal | Lingkungan | Backup yang dipakai | Durasi restore | Verifikasi | Hasil | Oleh |
|---|---|---|---|---|---|---|
| 17 Des 2026 | **Lokal (drill)**, Postgres 16 | Dump DB dev → gzip → age (kunci uji sekali pakai) | Backup 0,1 dtk · restore 0,4 dtk (DB demo 47 KB) | 0 tabel bukan milik `hema_owner`; jumlah baris 8 tabel inti sama persis (contacts 25, conversations 23, messages 51, leads 25, activities 77, users 16, audit_logs 337, ai_runs 7); 14 kebijakan RLS ikut ter-restore | ✅ Lulus (prosedur) | sukron |
| _belum_ | **Staging** dengan backup R2 asli | `hema-<STAMP>.sql.zst.age` terbaru | | | ⏳ Wajib sebelum go-live | Owner + litar |

Catatan drill lokal: membuktikan pipeline enkripsi/dekripsi dan bahwa restore mempertahankan kepemilikan tabel serta RLS. **Bukan** pengganti uji di staging dengan backup R2 sungguhan dan ukuran data produksi (waktu restore akan lebih lama; ukur dan catat di baris berikutnya). Drill lokal memakai Postgres 16, sedangkan produksi `postgres:17`: drill staging **wajib** memakai image 17 yang sama dengan produksi agar perbedaan versi `pg_dump`/`pg_restore` ketahuan sebelum hari H.
