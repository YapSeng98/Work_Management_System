// The three data states for the real-page checks (ORG.md release gate): nothing yet, partial, full.
// Brief text comes only from the repo's made-up fixtures (src/lib/brief/fixtures); nothing here
// is the owner's data. The page clock is fixed at Fri 30 Oct 2026 10:12 SGT, the date of the
// newest fixture brief.
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

export const APP = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
export const NOW_ISO = '2026-10-30T02:12:00.000Z' // 10:12 in Singapore
export const TZ = 'Asia/Singapore'
const fx = (name) => fs.readFileSync(path.join(APP, 'src/lib/brief/fixtures', name), 'utf8')

const FOOT = '— Daily Brief · Do · Daily Work Brief – 30 Oct 2026'
const task = (id, title, notes, extra = {}) => ({ id, title, notes, state: 'open', priority: 2, due: '2026-10-30', rev: 3, deleted: false, updated_at: '2026-10-29T09:00:00.000Z', ...extra })

export function state(kind) {
  if (kind === 'empty') return { briefs: [], tasks: [], dismissed: [], history: [], settings: [] }
  if (kind === 'partial')
    // one older-format brief; no tasks or history yet; the prompt table not created (browser fallback)
    return {
      briefs: [{ id: 'b-daily', title: 'Daily Work Brief – 23 Oct 2026', brief_date: '2026-10-30', raw_text: fx('daily.txt'), created_at: '2026-10-30T00:20:00.000Z' }],
      tasks: [],
      dismissed: [],
      history: [],
      settings: null,
    }
  // full: three briefs on three days, taken / duplicate / closed-today tasks, a history with a repeat
  return {
    briefs: [
      { id: 'b-30', title: 'Daily Work Brief – 30 Oct 2026', brief_date: '2026-10-30', raw_text: fx('traceable.txt'), created_at: '2026-10-30T00:05:00.000Z' },
      { id: 'b-29', title: 'EXECUTIVE WORK BRIEF', brief_date: '2026-10-29', raw_text: fx('ownership-v3.txt'), created_at: '2026-10-29T00:10:00.000Z' },
      { id: 'b-26', title: 'Daily Work Brief – 26 Oct 2026', brief_date: '2026-10-26', raw_text: fx('priority.txt'), created_at: '2026-10-26T00:02:00.000Z' },
    ],
    tasks: [
      task('aaaaaaaa-0000-4000-8000-000000000001', 'Payroll export outage', `Next: Deploy the hotfix and send the ETA.\nTickets: INC0011111\nFrom: Priya Nair\n${FOOT}`, { priority: 1 }),
      task('aaaaaaaa-0000-4000-8000-000000000002', 'Payroll export follow-up', `Next: Confirm the fix held overnight.\nTickets: INC0011111\n${FOOT}`, { due: '2026-11-02' }),
      task('aaaaaaaa-0000-4000-8000-000000000003', 'Send RCA for duplicate invoices', `Tickets: SR2222222\n— Daily Brief · Schedule · Daily Work Brief – 26 Oct 2026`, { state: 'done', updated_at: '2026-10-30T01:30:00.000Z' }),
      task('aaaaaaaa-0000-4000-8000-000000000004', 'Plan the UAT sign-off', `Next: Book the sign-off call.\n— Daily Brief · Later · Daily Work Brief – 26 Oct 2026`, { priority: 4, due: null }),
    ],
    dismissed: [],
    history: [
      { id: 'h1', action: 'taken', title: 'Payroll export outage', quadrant: 'do', created_at: '2026-10-30T00:30:00.000Z' },
      { id: 'h2', action: 'done', title: 'Send RCA for duplicate invoices', quadrant: 'schedule', created_at: '2026-10-30T01:30:00.000Z' },
      { id: 'h3', action: 'taken', title: 'Payroll export follow-up', quadrant: 'do', created_at: '2026-10-29T03:00:00.000Z' },
      { id: 'h4', action: 'taken', title: 'Payroll export follow-up', quadrant: 'do', created_at: '2026-10-29T02:00:00.000Z' },
      { id: 'h5', action: 'dismissed', title: 'Year-End Support Roster', quadrant: null, created_at: '2026-10-26T05:00:00.000Z' },
    ],
    settings: [{ prompt: 'Summarise my mailbox into the Daily Work Brief layout, with the data section.', updated_at: '2026-10-20T01:00:00.000Z' }],
  }
}
