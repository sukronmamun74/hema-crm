import { describe, expect, it } from 'vitest'
import { stepOf } from '../../server/services/followup'
import { AUTO_TOOLS, HANDOFF_TEXT } from '../../server/services/ai/responder'
import { followupRuleSchema, followupRuleUpdateSchema } from '../../shared/schemas/crm'
import { kbArticleUpdateSchema } from '../../shared/schemas/kb'
import { checkDraft } from '../../server/services/ai/guardrails'

const rule = {
  delayMinutes: 60,
  message: 'satu',
  templateId: null,
  aiPersonal: true,
  extraSteps: [{ delayMinutes: 1440, message: 'dua' }, { delayMinutes: 2880, message: 'tiga', aiPersonal: true, templateId: '00000000-0000-4000-8000-000000000000' }]
}

describe('follow-up steps', () => {
  it('maps step numbers to the rule columns and extra steps', () => {
    expect(stepOf(rule, 0)).toEqual({ delayMinutes: 60, message: 'satu', templateId: null, aiPersonal: true })
    expect(stepOf(rule, 1)).toEqual({ delayMinutes: 1440, message: 'dua', templateId: null, aiPersonal: false })
    expect(stepOf(rule, 2)?.templateId).toBe('00000000-0000-4000-8000-000000000000')
    expect(stepOf(rule, 3)).toBeNull()
  })

  it('allows at most 5 steps and 1 hour between later steps', () => {
    const base = { name: 'Uji', triggerStageId: '00000000-0000-4000-8000-000000000000', delayMinutes: 60, message: 'x' }
    const step = { delayMinutes: 60, message: 'y' }
    expect(followupRuleSchema.safeParse({ ...base, extraSteps: Array(4).fill(step) }).success).toBe(true)
    expect(followupRuleSchema.safeParse({ ...base, extraSteps: Array(5).fill(step) }).success).toBe(false)
    expect(followupRuleSchema.safeParse({ ...base, extraSteps: [{ delayMinutes: 30, message: 'y' }] }).success).toBe(false)
  })

  it('PATCH schemas do not fill defaults for fields that were not sent', () => {
    expect(followupRuleUpdateSchema.parse({ name: 'Baru' })).toEqual({ name: 'Baru' })
    expect(kbArticleUpdateSchema.parse({ title: 'Judul baru' })).toEqual({ title: 'Judul baru' })
  })
})

describe('AI mode tools', () => {
  it('are strict and never take a workspace or tenant argument', () => {
    for (const t of AUTO_TOOLS) {
      expect(t.strict).toBe(true)
      expect(t.input_schema.additionalProperties).toBe(false)
      expect(Object.keys(t.input_schema.properties as object).some(k => /workspace|tenant|contact|id$/i.test(k))).toBe(false)
    }
    expect(AUTO_TOOLS.map(t => t.name).sort()).toEqual(['handoff_to_human', 'search_kb'])
  })

  it('handoff text passes its own guardrails', () => {
    expect(checkDraft(HANDOFF_TEXT, '')).toEqual([])
  })
})
