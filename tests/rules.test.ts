import { describe, expect, test } from 'vitest'
import { SLA_HOURS, canMove, dueDate, isFinished, isOverdue, label, needsReason, nextStatuses } from '../src/shared/tickets.ts'
import { timeLeft } from '../src/web/format.ts'
import { query } from '../src/web/api.ts'

describe('due dates', () => {
  const created = new Date('2026-12-01T09:00:00Z')
  test.each(Object.entries(SLA_HOURS))('%s tickets are due %i hours after they are raised', (priority, hours) => {
    expect(dueDate(priority as keyof typeof SLA_HOURS, created).getTime() - created.getTime()).toBe(hours * 3_600_000)
  })

  test('a ticket is overdue only while it is unfinished and past its due time', () => {
    const now = new Date('2026-12-02T09:00:00Z')
    const past = '2026-12-02T08:00:00Z'
    expect(isOverdue({ status: 'open', dueAt: past }, now)).toBe(true)
    expect(isOverdue({ status: 'resolved', dueAt: past }, now)).toBe(false)
    expect(isOverdue({ status: 'open', dueAt: '2026-12-02T10:00:00Z' }, now)).toBe(false)
  })
})

describe('status rules', () => {
  test('allowed moves', () => {
    expect(canMove('open', 'in_progress')).toBe(true)
    expect(canMove('resolved', 'in_progress')).toBe(true) // reopened
    expect(canMove('open', 'closed')).toBe(false) // must be resolved first
    expect(canMove('waiting', 'escalated')).toBe(false)
    expect(nextStatuses('closed')).toEqual([])
  })

  test('escalating and resolving need a reason; nothing else does', () => {
    expect(needsReason('escalated')).toBe(true)
    expect(needsReason('resolved')).toBe(true)
    expect(needsReason('in_progress')).toBe(false)
  })

  test('resolved and closed tickets are finished', () => {
    expect(isFinished('resolved')).toBe(true)
    expect(isFinished('closed')).toBe(true)
    expect(isFinished('escalated')).toBe(false)
  })

  test('labels read naturally', () => {
    expect(label('in_progress')).toBe('In progress')
    expect(label('urgent')).toBe('Urgent')
  })
})

describe('formatting', () => {
  const now = new Date('2026-12-01T09:00:00Z')
  test.each([
    ['2026-12-01T09:00:20Z', '1 min'],
    ['2026-12-01T09:45:00Z', '45 min'],
    ['2026-12-01T12:00:00Z', '3 h'],
    ['2026-12-01T06:00:00Z', '3 h'], // in the past too
    ['2026-12-05T09:00:00Z', '4 days'],
  ])('time until %s is %s', (iso, expected) => expect(timeLeft(iso, now)).toBe(expected))

  test('filters become a query string, leaving out empty ones', () => {
    expect(query({})).toBe('')
    expect(query({ status: 'open', q: '  printer ', overdue: true, page: 2 })).toBe('?status=open&q=printer&overdue=true&page=2')
    expect(query({ page: 1, q: ' ' })).toBe('')
  })
})
