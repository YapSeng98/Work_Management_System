// The paste fix (QA 2026-12-30, the owner's "after I paste I can't add the task into Planner"), on the real page: signed in,
// the backend answered in the page (stub.mjs), the app's own empty state, Chromium 1366 and WebKit 390. Made-up pastes only.
//   VITE_SUPABASE_URL=https://stub.supabase.test VITE_SUPABASE_ANON_KEY=stub vite build --outDir <dir>
//   PW_DIR=<folder holding node_modules/playwright> [PW_CHROMIUM=<chrome>] node e2e/paste.e2e.mjs --build <dir>
// P-1 the numbered-section table paste (QA's v2) is read: 3 Pending you (1 to do today), 1 Waiting, 1 meeting, 2 FYI, the note shown
// P-2 a paste with no actions is never saved silently: it says which lines it didn't recognise, and the text stays in the box
// P-4 a meetings-only paste is saved, with "Found N meetings, no actions" (CR S4)
// P-3 a meeting whose "when" is long is shown as plain text, never in the narrow time column; a Take still reaches the Planner
// No fixed waits: every read waits for its condition.
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import { createRequire } from 'node:module'
import { BASE, ORIGIN, installStub, sessionStorageEntries } from './stub.mjs'
import { APP, NOW_ISO, TZ, state } from './states.mjs'

const arg = (name, dflt) => { const i = process.argv.indexOf(`--${name}`); return i > 0 ? process.argv[i + 1] : dflt }
const BUILD = path.resolve(arg('build', ''))
if (!fs.existsSync(path.join(BUILD, 'index.html'))) throw new Error(`--build: no index.html in ${BUILD}`)
const pw = createRequire(path.join(path.resolve(process.env.PW_DIR ?? '.'), 'noop.js'))('playwright')
const chromium = await pw.chromium.launch(process.env.PW_CHROMIUM ? { executablePath: process.env.PW_CHROMIUM } : {})
const wkDir = path.join(os.homedir(), 'Library/Caches/ms-playwright'), wk = fs.readdirSync(wkDir).filter((d) => d.startsWith('webkit-')).sort().pop()
const webkit = await pw.webkit.launch().catch(() => pw.webkit.launch({ executablePath: path.join(wkDir, wk, 'pw_run.sh') }))
const fx = (n) => fs.readFileSync(path.join(APP, 'src/lib/brief/fixtures', n), 'utf8')
const SHOTS = arg('shots', '')   // --shots <dir>: a full-page picture after P-1 and P-3, to look at
const shot = async (page, name) => { if (!SHOTS) return; fs.mkdirSync(SHOTS, { recursive: true }); const vp = page.viewportSize(), h = await page.evaluate(() => document.documentElement.scrollHeight); await page.setViewportSize({ width: vp.width, height: Math.min(h, 6000) }); await page.screenshot({ path: path.join(SHOTS, name + '.png') }); await page.setViewportSize(vp) }

let pass = 0, fail = 0
const check = (id, ok, detail = '') => { ok ? pass++ : fail++; console.log(`${ok ? 'PASS' : 'FAIL'} ${id}${detail ? ' · ' + String(detail).slice(0, 400) : ''}`) }
async function until(fn, ms = 8000) { const end = Date.now() + ms; for (;;) { const v = await fn().catch(() => null); if (v) return v; if (Date.now() > end) return v; await new Promise((r) => setTimeout(r, 40)) } }

async function open(browser, size) {
  const vp = size === 'l1366' ? { width: 1366, height: 768 } : { width: 390, height: 844 }
  const context = await browser.newContext({ viewport: vp, deviceScaleFactor: 2, hasTouch: size !== 'l1366', isMobile: size !== 'l1366' && browser === chromium, colorScheme: 'dark', reducedMotion: 'reduce', locale: 'en-SG', timezoneId: TZ })
  await context.clock.setFixedTime(new Date(NOW_ISO))
  await context.addInitScript((e) => { for (const [k, v] of Object.entries(e)) if (localStorage.getItem(k) === null) localStorage.setItem(k, v) }, sessionStorageEntries())
  const log = await installStub(context, { buildDir: BUILD, db: state('empty'), now: NOW_ISO })
  const page = await context.newPage(), errs = []
  page.on('pageerror', (e) => errs.push(e.message))
  await page.goto(ORIGIN + BASE)
  await page.waitForFunction(() => /Paste your brief|Paste today/.test(document.body.innerText), null, { timeout: 15000 })
  return { context, page, log, errs }
}
const paste = async (o, text) => { const box = o.page.getByRole('textbox', { name: 'Brief text' }); const i0 = o.log.inserts.length; await box.fill(text); return i0 }
const tiles = (page) => page.evaluate(() => [...document.querySelectorAll('.tiles a')].map((a) => a.textContent.replace(/\s+/g, '')))

for (const [browser, size, name] of [[chromium, 'l1366', 'chromium 1366'], [webkit, 'p390', 'webkit 390']]) {
  { // P-1
    const o = await open(browser, size)
    const i0 = await paste(o, fx('sections-v2.md'))
    const saved = await until(async () => o.log.inserts.slice(i0).find((i) => i.table === 'brief_reports'))
    const t = await until(async () => { const x = await tiles(o.page); return x.length ? x : null })
    check(`P-1 ${name}: the table paste is saved and read`, !!saved && JSON.stringify(t) === JSON.stringify(['3Pendingyou', '1Todotoday', '1Meetings', '1Waiting']), JSON.stringify(t))
    const meets = await o.page.evaluate(() => [...document.querySelectorAll('#meetings .mrow')].map((r) => [r.querySelector('.mt')?.textContent ?? null, r.querySelector('.r-title')?.textContent]))
    check(`P-1 ${name}: one meeting, its time in the time column`, JSON.stringify(meets) === JSON.stringify([['10:00', 'Release 7.3 go/no-go · Sara Koh — Bring the defect list']]), JSON.stringify(meets))
    const body = await o.page.evaluate(() => document.body.innerText), note = await o.page.evaluate(() => document.querySelector('.ai-body .note')?.textContent ?? '')
    check(`P-1 ${name}: the intro is the note from the summary, not an item; the rows are cards`, /^Note from your summary\s+The mailbox search indicates/.test(note) && body.includes('Re: [T-900111] Portal - Issue Encountered After Deployment') && !/\|---\|/.test(body) && !/mailbox search/i.test(await o.page.evaluate(() => [...document.querySelectorAll('#pending .r-title')].map((x) => x.textContent).join(' '))), note.slice(0, 120))
    await o.page.evaluate(() => { const d = document.querySelector('.unrec'); if (d) d.open = true })
    await shot(o.page, `P1-${size}`)
    check(`P-1 ${name}: 0 page errors`, o.errs.length === 0, o.errs.join(' | '))
    await o.context.close()
  }
  { // P-2
    const o = await open(browser, size)
    const free = 'Hi, here is my day.\nSent the weekly report.\nWill look at the vendor issue tomorrow.'
    const i0 = await paste(o, free)
    const msg = await until(async () => { const e = await o.page.locator('.paste .err').textContent(); return e && e.includes('nothing was saved') ? e : null })
    check(`P-2 ${name}: no actions: it says which lines it didn't recognise`, !!msg && msg.includes('Didn\'t recognise these lines, so nothing was saved: “Hi, here is my day.”, “Sent the weekly report.”, “Will look at the vendor issue tomorrow.”'), msg)
    check(`P-2 ${name}: nothing saved, and the text stays in the box`, !o.log.inserts.slice(i0).some((i) => i.table === 'brief_reports') && (await o.page.getByRole('textbox', { name: 'Brief text' }).inputValue()) === free)
    await o.context.close()
  }
  { // P-4 (CR S4): a meetings-only paste is saved, and says it found meetings and no actions
    const o = await open(browser, size)
    const i0 = await paste(o, 'Daily Work Brief — Thu 31 Dec 2026\n🔵 Meeting & Schedule\n10:00 - 10:30\nYear-end stand-up')
    const saved = await until(async () => o.log.inserts.slice(i0).find((i) => i.table === 'brief_reports'))
    const note = await until(async () => { const t = await o.page.evaluate(() => [...document.querySelectorAll('.ai-body .note')].map((x) => x.textContent).join(' | ')); return t || null })
    check(`P-4 ${name}: a meetings-only paste is saved with "Found 1 meeting, no actions."`, !!saved && /Found 1 meeting, no actions\./.test(note || ''), note)
    await o.context.close()
  }
  { // P-3
    const o = await open(browser, size)
    const text = ['Summary — 30 Oct 2026', '1. Action Required', '| Priority | Sender | Subject | One-line summary / action |', '|---|---|---|---|',
      '| 🔴 High | Priya Nair | Payroll export outage | Deploy the hotfix today |', '2. Meetings', '| Time | Meeting |', '|---|---|',
      '| Tomorrow after the steering committee, around 10:30 | Vendor sync |'].join('\n')
    const i0 = await paste(o, text)
    await until(async () => o.log.inserts.slice(i0).find((i) => i.table === 'brief_reports'))
    const m = await until(async () => o.page.evaluate(() => { const r = document.querySelector('#meetings .mrow'); return r ? { text: r.classList.contains('mrow--text'), mt: r.querySelector('.mt')?.textContent ?? null, title: r.querySelector('.r-title')?.textContent } : null }))
    await shot(o.page, `P3-${size}`)
    check(`P-3 ${name}: a long "when" is shown as text, not in the time column`, m && m.text && m.mt === null && m.title === 'Tomorrow after the steering committee, around 10:30 · Vendor sync', JSON.stringify(m))
    const take = o.page.getByRole('button', { name: /Take/ }).filter({ visible: true }).first()
    const p0 = o.log.pushes.length
    if (await take.count()) {
      await take.click()
      const sent = await until(async () => o.log.pushes.slice(p0).find((b) => JSON.stringify(b).includes('Payroll export outage')))
      check(`P-3 ${name}: Take on a table row sends it to the Planner (sync_push)`, !!sent, JSON.stringify(sent).slice(0, 200))
    } else check(`P-3 ${name}: Take on a table row still reaches the Planner`, false, 'no Take button')
    check(`P-3 ${name}: 0 page errors`, o.errs.length === 0, o.errs.join(' | '))
    await o.context.close()
  }
}
await chromium.close(); await webkit.close()
console.log(`\n${pass} passed, ${fail} failed`)
process.exit(fail ? 1 : 0)
