import { timestamp, uuid } from 'drizzle-orm/pg-core'
import { v7 as uuidv7 } from 'uuid'

/** UUID v7 primary key (time-ordered, not guessable). SEC-AZ-4 */
export const id = () => uuid('id').primaryKey().$defaultFn(() => uuidv7())

export const createdAt = () => timestamp('created_at', { withTimezone: true }).notNull().defaultNow()
export const updatedAt = () => timestamp('updated_at', { withTimezone: true }).notNull().defaultNow().$onUpdate(() => new Date())
export const deletedAt = () => timestamp('deleted_at', { withTimezone: true })

export const ROLES = ['owner', 'admin', 'supervisor', 'agent', 'viewer'] as const
export type Role = typeof ROLES[number]
