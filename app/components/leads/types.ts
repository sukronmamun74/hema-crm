export interface LeadItem {
  id: string
  title: string | null
  product: string | null
  valueIdr: number | null
  score: number | null
  status: 'open' | 'won' | 'lost'
  stageId: string
  ownerId: string | null
  ownerName: string | null
  tags: string[]
  source: string | null
  stageEnteredAt: string
  createdAt: string
  contactId: string
  contactName: string | null
  phone: string | null
  optedOut: boolean
  nextFollowupAt: string | null
}

export interface StageItem {
  id: string
  name: string
  kind: 'open' | 'won' | 'lost'
  color: string
  position: number
}

export type BadgeColor = 'neutral' | 'primary' | 'secondary' | 'info' | 'success' | 'warning' | 'error'
export const stageColor = (c: string): BadgeColor =>
  (['neutral', 'primary', 'secondary', 'info', 'success', 'warning', 'error'].includes(c) ? c : 'neutral') as BadgeColor
