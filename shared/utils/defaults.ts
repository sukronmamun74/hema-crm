// Default sales pipeline (frd.md FR-LEAD-02, colors from design.md §7.5).
export const DEFAULT_STAGES = [
  { name: 'Baru', kind: 'open', color: 'neutral' },
  { name: 'Dihubungi', kind: 'open', color: 'info' },
  { name: 'Tertarik', kind: 'open', color: 'primary' },
  { name: 'Negosiasi', kind: 'open', color: 'warning' },
  { name: 'Closing', kind: 'won', color: 'success' },
  { name: 'Gagal', kind: 'lost', color: 'error' }
] as const
