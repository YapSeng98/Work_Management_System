// The Daily Brief's Lumen look, checked on the real page (signed in, the backend answered in the
// page, no fake flag): 1366 laptop, 390 and 360 phones, dark and light, three data states.
// Each look check fails on the old (pre-Lumen) build; the function checks pass on both on purpose,
// to prove paste, sort, Take, dismiss, My Tasks and History work exactly as before.
//
//   VITE_SUPABASE_URL=https://stub.supabase.test VITE_SUPABASE_ANON_KEY=stub vite build --outDir <dir>
//   PW_DIR=<folder holding node_modules/playwright> [PW_CHROMIUM=<chrome binary>] \
//     node e2e/lumen.e2e.mjs --build <dir> --out <dir> [--label new] [--shots]
//
// Playwright isn't an app dependency (no install from the network): point PW_DIR at a local copy.
import fs from 'node:fs'
import path from 'node:path'
import { createRequire } from 'node:module'
import { BASE, ORIGIN, installStub, sessionStorageEntries } from './stub.mjs'
import { APP, NOW_ISO, TZ, state } from './states.mjs'

const arg = (name, dflt) => {
  const i = process.argv.indexOf(`--${name}`)
  return i > 0 ? process.argv[i + 1] : dflt
}
const BUILD = path.resolve(arg('build', ''))
const OUT = path.resolve(arg('out', '/tmp/dbrief-e2e'))
const LABEL = arg('label', 'new')
const SHOTS = process.argv.includes('--shots')
if (!fs.existsSync(path.join(BUILD, 'index.html'))) throw new Error(`--build: no index.html in ${BUILD}`)
fs.mkdirSync(path.join(OUT, 'shots'), { recursive: true })

const pw = createRequire(path.join(path.resolve(process.env.PW_DIR ?? '.'), 'noop.js'))('playwright')
const chromium = await pw.chromium.launch(process.env.PW_CHROMIUM ? { executablePath: process.env.PW_CHROMIUM } : {})

const SIZES = {
  l1366: { viewport: { width: 1366, height: 768 }, deviceScaleFactor: 2, touch: false },
  p390: { viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, touch: true },
  p360: { viewport: { width: 360, height: 780 }, deviceScaleFactor: 3, touch: true },
}
const results = []
const check = (id, ok, detail = '') => {
  results.push({ id, ok: !!ok, detail })
  console.log(`${ok ? 'PASS' : 'FAIL'} ${id}${detail ? ' · ' + detail : ''}`)
}
const errorsOf = new WeakMap()

/** Polls a condition until it holds or the deadline passes (no fixed waits). */
async function until(fn, ms = 8000) {
  const end = Date.now() + ms
  for (;;) {
    const v = await fn()
    if (v) return v
    if (Date.now() > end) return v
    await new Promise((r) => setTimeout(r, 40))
  }
}

async function open({ browser = chromium, size = 'l1366', theme = 'dark', kind = 'full', motion = 'reduce', saved, failTasks = false, blockModule = false, signedOut = false } = {}) {
  const s = SIZES[size]
  const context = await browser.newContext({
    viewport: s.viewport, deviceScaleFactor: s.deviceScaleFactor, hasTouch: s.touch, isMobile: s.touch && browser === chromium,
    colorScheme: theme, reducedMotion: motion, locale: 'en-SG', timezoneId: TZ,
  })
  await context.clock.setFixedTime(new Date(NOW_ISO))
  const entries = { ...(signedOut ? {} : sessionStorageEntries()), ...(saved ? { dbrief_theme: saved } : {}) }
  await context.addInitScript((e) => {
    for (const [k, v] of Object.entries(e)) if (localStorage.getItem(k) === null) localStorage.setItem(k, v)
  }, entries)
  const db = state(kind)
  const log = await installStub(context, { buildDir: BUILD, db, now: NOW_ISO, failTasks, blockModule })
  const page = await context.newPage()
  const errs = []
  page.on('pageerror', (e) => errs.push('pageerror: ' + e.message))
  page.on('console', (m) => m.type() === 'error' && errs.push('console: ' + m.text()))
  errorsOf.set(page, errs)
  await page.goto(ORIGIN + BASE)
  if (!blockModule) {
    await page.waitForFunction((signedOut) => {
      const t = document.body.innerText
      return document.getElementById('root')?.children.length && !t.includes('Loading your brief') && (signedOut ? /Sign in/ : /Pending you|Paste your brief|Paste today/).test(t)
    }, signedOut, { timeout: 15000 })
    await page.evaluate(() => document.fonts.ready)
  }
  return { context, page, log, db, close: () => context.close() }
}

async function shot(page, name, full = false) {
  if (!SHOTS) return
  const file = path.join(OUT, 'shots', `${LABEL}-${name}.png`)
  if (!full) return page.screenshot({ path: file })
  // the whole page through a tall viewport: Chromium's fullPage capture drops the phone's touch emulation for later checks
  const vp = page.viewportSize()
  const h = await page.evaluate(() => document.documentElement.scrollHeight)
  await page.setViewportSize({ width: vp.width, height: Math.min(h, 12000) })
  await page.screenshot({ path: file })
  await page.setViewportSize(vp)
}

/** The mock kit's measures: sideways scroll, smallest text, hit-tested taps under 44 px (touch), what is cut. */
async function measure(page, touch) {
  return page.evaluate((touch) => {
    const vis = (el) => {
      const r = el.getBoundingClientRect()
      const cs = getComputedStyle(el)
      return r.width > 0 && r.height > 0 && cs.visibility !== 'hidden' && cs.display !== 'none' && +cs.opacity !== 0
    }
    const scope = document.querySelector('[role=dialog]') ?? document.body
    let minFont = 99
    let minT = ''
    for (const el of scope.querySelectorAll('*')) {
      if (!vis(el)) continue
      if ([...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim())) {
        const f = parseFloat(getComputedStyle(el).fontSize)
        if (f < minFont) { minFont = f; minT = el.textContent.trim().slice(0, 30) }
      }
    }
    const hit = (el) => {
      const r = el.getBoundingClientRect()
      const cx = r.x + r.width / 2
      const cy = r.y + r.height / 2
      const ok = (x, y) => { const h = document.elementFromPoint(x, y); return h && (h === el || el.contains(h)) }
      if (!ok(cx, cy)) return null
      let l = 0; while (l < 40 && ok(cx - l - 1, cy)) l++
      let rr = 0; while (rr < 40 && ok(cx + rr + 1, cy)) rr++
      let t = 0; while (t < 40 && ok(cx, cy - t - 1)) t++
      let b = 0; while (b < 40 && ok(cx, cy + b + 1)) b++
      return [l + rr + 1, t + b + 1]
    }
    const small = []
    let taps = 0
    let minTap = 999
    if (touch) {
      const tb = document.querySelector('.tabbar')
      const tbTop = tb && vis(tb) ? tb.getBoundingClientRect().top : innerHeight
      for (const el of scope.querySelectorAll('button, a[href], [role=checkbox], input, select, textarea')) {
        if (!vis(el)) continue
        const r = el.getBoundingClientRect()
        if (r.top < 0 || r.bottom > innerHeight) continue // only targets wholly in view: a cut one can't be hit-tested to its full size
        if (tb && !tb.contains(el) && r.bottom > tbTop - 2 && !el.closest('[role=dialog]')) continue
        const hw = hit(el)
        if (!hw) continue
        taps++
        minTap = Math.min(minTap, hw[0], hw[1])
        if (hw[0] < 44 || hw[1] < 44) small.push(`${(el.getAttribute('aria-label') || el.textContent.trim() || el.className).slice(0, 26)} ${hw[0]}×${hw[1]}`)
      }
    }
    // headings and page labels in view are painted on top (not under the stage or another layer)
    const covered = []
    const bar = document.querySelector('.tabbar')
    const barTop = bar && vis(bar) && !document.querySelector('[role=dialog]') ? bar.getBoundingClientRect().top : innerHeight
    for (const el of scope.querySelectorAll('h1, h2, .top .when .lbl, .greet .lbl')) {
      if (!vis(el)) continue
      const r = el.getBoundingClientRect()
      if (r.top < 0 || r.bottom > barTop - 2) continue // out of view, or behind the phone's tab bar
      const h = document.elementFromPoint(r.x + Math.min(6, r.width / 2), r.y + r.height / 2)
      if (!(h && (h === el || el.contains(h) || h.closest('[role=dialog]') === el.closest('[role=dialog]') && el.contains(h)))) covered.push(el.textContent.trim().slice(0, 24))
    }
    // nothing wider than its panel, row or sheet (the mock kit's rule)
    const outside = []
    for (const box of scope.querySelectorAll('.panel, .item, .hit2, .trow, .sheet')) {
      if (!vis(box)) continue
      const b = box.getBoundingClientRect()
      for (const k of box.querySelectorAll('*')) {
        if (!vis(k) || k.closest('.brackets')) continue
        const q = k.getBoundingClientRect()
        if (q.right > b.right + 1 || q.left < b.left - 1) { outside.push(`${(k.textContent.trim() || k.className).slice(0, 18)} in .${box.className.split(' ')[0]}`); break }
      }
    }
    return { overflowX: document.documentElement.scrollWidth - innerWidth, minFont, minT, taps, minTap: touch ? minTap : null, under44: small, covered, outside }
  }, touch)
}

/** Top of the "Pending you" heading (not the jump tile): an element whose own text starts with it. */
const pendingTop = (page) =>
  page.evaluate(() => {
    for (const el of document.querySelectorAll('body *')) {
      if (el.closest('.tiles, [role=group], .badge, .chip, nav')) continue
      const own = [...el.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent).join('').trim()
      if (/^Pending you/.test(own)) { const r = el.getBoundingClientRect(); if (r.height > 0) return Math.round(r.top + scrollY) }
    }
    return null
  })

const SAMPLE = /\b(sample|demo|mock|lorem)\b|示例/i
async function noSample(page, where) {
  const t = await page.evaluate(() => document.body.innerText)
  const m = t.match(SAMPLE)
  const tags = await page.locator('.mock-tag').count()
  check(`no-sample ${where}`, !m && !tags, m ? `found "${m[0]}"` : '')
}

const visibleButton = (page, name) => page.getByRole('button', { name }).filter({ visible: true }).first()
async function goTab(page, name) {
  await visibleButton(page, name).click()
}
/**
 * Scrolls the page down (up to 400 px), then switches tab: the new tab should open at its top.
 * `room` is how far the new tab can scroll: with no room the browser clamps to 0 anyway, so that
 * step proves nothing (`real` is false).
 */
async function goTabFromBelow(page, name) {
  const from = await page.evaluate(() => {
    window.scrollTo({ top: Math.min(400, document.documentElement.scrollHeight - innerHeight), behavior: 'instant' })
    return Math.round(scrollY)
  })
  await goTab(page, name)
  const now = () => page.evaluate(() => Math.round(scrollY))
  const at = (await until(async () => (await now()) === 0, 1500)) ? 0 : await now()
  const room = await page.evaluate(() => document.documentElement.scrollHeight - innerHeight)
  return { from, at, room, real: from > 0 && room > 0 }
}
const tabTopDetail = (steps) => Object.entries(steps).map(([k, s]) => `${k}: scrolled ${s.from} → opens at ${s.at} (room ${s.room})`).join(' · ')

// ---------------------------------------------------------------- the look, per size and theme
for (const size of ['l1366', 'p390', 'p360']) {
  const touch = SIZES[size].touch
  for (const theme of ['dark', 'light']) {
    const tag = `${size}-${theme}`
    const { page, log, close } = await open({ size, theme })

    // kit: Lumen fonts from the app itself, its panels, no outside host
    const kit = await page.evaluate(() => ({
      font: getComputedStyle(document.body).fontFamily,
      faces: [...document.fonts].filter((f) => f.status === 'loaded').map((f) => f.family.replaceAll('"', '')),
      panels: document.querySelectorAll('.panel').length,
    }))
    check(`kit ${tag}`, kit.font.startsWith('"Lumen Text"') && kit.faces.includes('Lumen Text') && kit.panels > 0 && log.outside.length === 0,
      `font ${kit.font.split(',')[0]} · loaded ${[...new Set(kit.faces)].join('/') || 'none'} · panels ${kit.panels} · outside ${log.outside.length}${log.outside[0] ? ' ' + log.outside[0].slice(0, 60) : ''}`)
    const dt = await page.evaluate(() => document.documentElement.dataset.theme ?? null)
    check(`theme-follows-device ${tag}`, dt === theme, `data-theme ${dt}`)
    check(`lang ${tag}`, (await page.evaluate(() => document.documentElement.lang)) === 'en')

    // shell
    if (touch) {
      const tb = await page.evaluate(() => {
        const t = document.querySelector('.tabbar')
        if (!t || getComputedStyle(t).display === 'none') return null
        return { pos: getComputedStyle(t).position, names: [...t.querySelectorAll('button, a')].map((b) => b.getAttribute('aria-label') || b.textContent.trim()) }
      })
      check(`shell-tabbar ${tag}`, tb && tb.pos === 'fixed' && tb.names.includes('Paste brief') && tb.names.some((n) => n.startsWith('Today')) && tb.names.some((n) => n.startsWith('History')) && !tb.names.some((n) => /archive/i.test(n)),
        tb ? tb.names.join(' | ') : 'no tab bar')
    } else {
      const rail = await page.evaluate(() => {
        const r = document.querySelector('.rail')
        if (!r || getComputedStyle(r).display === 'none') return null
        return { names: [...r.querySelectorAll('button, a')].map((b) => b.textContent.trim()), current: r.querySelector('[aria-current=page]')?.textContent.trim() }
      })
      check(`shell-rail ${tag}`, rail && rail.current === 'Today' && rail.names.some((n) => n.startsWith('My Tasks')) && rail.names.includes('History') && !rail.names.some((n) => /archive/i.test(n)),
        rail ? `${rail.names.join(' | ')} · current ${rail.current}` : 'no rail')
    }
    const archiveTabs = await page.getByRole('button', { name: /^Archive$/ }).count()
    check(`archive-folded ${tag}`, archiveTabs === 0, `Archive tabs ${archiveTabs}`)

    // Today: the brief first
    const top = await pendingTop(page)
    const limit = touch ? 640 : 420
    check(`pending-first ${tag}`, top !== null && top <= limit, `Pending you at ${top} px (limit ${limit})`)
    const hud = await page.evaluate(() => {
      const h = document.querySelector('.bhud')
      if (!h) return null
      return { ring: h.querySelector('[role=img]')?.getAttribute('aria-label'), tiles: [...h.querySelectorAll('.tiles a')].map((a) => a.textContent.trim()), src: h.querySelector('.src')?.textContent }
    })
    check(`hud ${tag}`, hud && /^\d+ of \d+ taken$/.test(hud.ring ?? '') && hud.tiles.length === 4 && hud.tiles[0] === '2Pending you' && /^From your brief, pasted 08:05$/.test(hud.src ?? ''),
      hud ? `${hud.ring} · ${hud.tiles.join(' | ')} · ${hud.src}` : 'no HUD')

    const m = await measure(page, touch)
    check(`a11y-today ${tag}`, m.overflowX <= 0 && m.minFont >= 12 && m.under44.length === 0 && !m.covered.length && !m.outside.length,
      `covered ${m.covered.join('/') || 'none'} · outside ${m.outside.slice(0, 3).join(', ') || 'none'} · overflowX ${m.overflowX} · min font ${m.minFont} (${m.minT}) · taps ${m.taps} min ${m.minTap} · under 44: ${m.under44.slice(0, 4).join(', ') || 'none'}`)
    await noSample(page, `today ${tag}`)
    await shot(page, `${tag}-today`)
    if (touch) await shot(page, `${tag}-today-full`, true)

    // the item detail: sheet (phone) or inspector (laptop)
    const opener = page.locator('#pending .i-open').nth(1)
    if (await opener.count()) {
      await opener.click()
      const dlg = page.getByRole('dialog')
      await dlg.waitFor({ timeout: 4000 }).catch(() => {})
      const d = await page.evaluate(() => {
        const g = document.querySelector('[role=dialog]')
        return g && { cls: g.className, text: g.innerText }
      })
      check(`detail ${tag}`, d && d.cls.includes(touch ? 'sheet--bottom' : 'sheet--side') && /goes to your planner as/i.test(d.text) && /Take/.test(d.text),
        d ? d.cls : 'no dialog')
      if (d) {
        const dm = await measure(page, touch)
        check(`a11y-detail ${tag}`, dm.minFont >= 12 && dm.under44.length === 0 && !dm.outside.length, `outside ${dm.outside.slice(0, 3).join(', ') || 'none'} · min font ${dm.minFont} · taps ${dm.taps} min ${dm.minTap} · under 44: ${dm.under44.slice(0, 4).join(', ') || 'none'}`)
        await shot(page, `${tag}-detail`)
        await page.keyboard.press('Escape')
        const back = await until(() => page.evaluate(() => !document.querySelector('[role=dialog]') && document.activeElement?.classList.contains('i-open')))
        check(`detail-esc ${tag}`, back, 'Esc closes and focus returns to the row')
      }
    } else check(`detail ${tag}`, false, 'no item title to open')

    // My Tasks (opened from part-way down Today: it must start at its top)
    const toTasks = await goTabFromBelow(page, /^My Tasks/)
    await page.waitForFunction(() => /My Tasks/.test(document.querySelector('h1')?.textContent ?? '') || document.body.innerText.includes('Open Planner'))
    const tk = await page.evaluate(() => ({
      ticks: document.querySelectorAll('[role=checkbox]').length,
      rows: document.querySelectorAll('.trow').length,
      dup: document.body.innerText.includes('Possible duplicate'),
      closed: document.body.innerText.includes('Closed today'),
    }))
    check(`tasks ${tag}`, tk.ticks >= 3 && tk.rows >= 3 && tk.dup && tk.closed, JSON.stringify(tk))
    const tm = await measure(page, touch)
    check(`a11y-tasks ${tag}`, tm.overflowX <= 0 && tm.minFont >= 12 && tm.under44.length === 0 && !tm.covered.length && !tm.outside.length, `covered ${tm.covered.join('/') || 'none'} · outside ${tm.outside.slice(0, 3).join(', ') || 'none'} · overflowX ${tm.overflowX} · min font ${tm.minFont} · under 44: ${tm.under44.slice(0, 4).join(', ') || 'none'}`)
    await noSample(page, `tasks ${tag}`)
    await shot(page, `${tag}-tasks`)
    if (touch) await shot(page, `${tag}-tasks-full`, true)

    // History (the Archive folded in), again from part-way down
    const toHistory = await goTabFromBelow(page, /^History$/)
    const search = page.getByRole('searchbox', { name: 'Search earlier items' })
    const hasSearch = await search.count()
    const hs = await page.evaluate(() => ({
      deletes: /Deletes in \d+ days?/.test(document.body.innerText),
      past: document.body.innerText.includes('Past briefs'),
      activity: document.body.innerText.includes('Activity'),
      times: document.body.innerText.includes('×2'),
    }))
    check(`history ${tag}`, hasSearch && hs.deletes && hs.past && hs.activity && hs.times, `search ${hasSearch} · ${JSON.stringify(hs)}`)
    const hm = await measure(page, touch)
    check(`a11y-history ${tag}`, hm.overflowX <= 0 && hm.minFont >= 12 && hm.under44.length === 0 && !hm.covered.length && !hm.outside.length, `covered ${hm.covered.join('/') || 'none'} · outside ${hm.outside.slice(0, 3).join(', ') || 'none'} · overflowX ${hm.overflowX} · min font ${hm.minFont} · under 44: ${hm.under44.slice(0, 4).join(', ') || 'none'}`)
    await noSample(page, `history ${tag}`)
    await shot(page, `${tag}-history`)
    if (touch) await shot(page, `${tag}-history-full`, true)

    // back to Today from part-way down History (at 1366 My Tasks fits the screen, so this is the step that proves it there)
    const toToday = await goTabFromBelow(page, /^Today$/)
    const steps = { 'My Tasks': toTasks, History: toHistory, Today: toToday }
    check(`tab-top ${tag}`, Object.values(steps).every((s) => s.at === 0) && Object.values(steps).some((s) => s.real), tabTopDetail(steps))

    const errs = errorsOf.get(page)
    check(`errors ${tag}`, errs.length === 0, errs.slice(0, 3).join(' | '))
    await close()
  }
}

// ---------------------------------------------------------------- functions (unchanged: these pass on both builds)
for (const size of ['l1366', 'p390']) {
  const { page, log, close } = await open({ size })
  // Take: one sync_push with the same task shape as before; the footer line keeps its start
  const takes = page.getByRole('button', { name: /^Take( to Planner:|$)/ })
  const inTasksBefore = await page.getByText('In My Tasks', { exact: false }).filter({ visible: true }).count()
  const n0 = log.pushes.length
  await takes.first().click()
  await until(() => log.pushes.length > n0)
  const p = log.pushes[n0]?.items?.[0]
  const notes = String(p?.payload?.notes ?? '')
  const last = notes.split('\n').at(-1) ?? ''
  check(`fn-take ${size}`, p && p.table === 'task' && p.payload.state === 'open' && p.payload.title && last.startsWith('— Daily Brief · ') && last.endsWith('· Daily Work Brief – 30 Oct 2026') && p.base_rev === null,
    p ? `${p.payload.title} · ${last}` : 'no sync_push')
  const hist = await until(() => log.inserts.find((i) => i.table === 'brief_history' && i.rows[0].action === 'taken'))
  check(`fn-take-history ${size}`, hist, 'history row "taken"')
  const inTasksAfter = await until(async () => (await page.getByText('In My Tasks', { exact: false }).filter({ visible: true }).count()) > inTasksBefore)
  check(`fn-take-shows ${size}`, inTasksAfter, 'the item now shows In My Tasks')

  // Dismiss
  const d0 = log.upserts.length
  await page.getByRole('button', { name: /^Dismiss/ }).filter({ visible: true }).first().click()
  const dis = await until(() => log.upserts.slice(d0).find((u) => u.table === 'brief_dismissed'))
  check(`fn-dismiss ${size}`, dis, dis ? `dismissed ${dis.rows[0].title}` : 'no brief_dismissed upsert')

  // Edit & take from the detail (any item still new: open "Also in this brief" first)
  const closedChips = page.locator('#also .chip[aria-expanded=false]')
  while (await closedChips.count()) await closedChips.first().click()
  const opener = page.locator('.i-open')
  let edited = false
  for (let i = 0; i < (await opener.count()) && !edited; i++) {
    if (!(await opener.nth(i).isVisible())) continue
    await opener.nth(i).click()
    const edit = page.getByRole('dialog').getByRole('button', { name: /^Edit$/ })
    if (await edit.count()) {
      await edit.click()
      await page.getByRole('dialog').getByRole('textbox', { name: 'Title' }).fill('QA edited title')
      const e0 = log.pushes.length
      await page.getByRole('dialog').getByRole('button', { name: /^Add to Planner/ }).click()
      await until(() => log.pushes.length > e0)
      edited = log.pushes[e0]?.items?.[0]?.payload?.title === 'QA edited title'
    } else if (await page.getByRole('dialog').count()) await page.keyboard.press('Escape')
  }
  check(`fn-edit-take ${size}`, edited, edited ? 'title sent as edited' : 'no Edit & take in the detail')

  // Paste brief (top bar / tab bar), paste a brief, it's saved and the box closes
  const pasteBtn = page.getByRole('button', { name: /^Paste brief$/ }).filter({ visible: true }).first()
  if (await pasteBtn.count()) {
    await pasteBtn.click()
    const box = page.getByRole('textbox', { name: 'Brief text' })
    const focused = await until(() => box.evaluate((el) => document.activeElement === el).catch(() => false))
    const i0 = log.inserts.length
    await box.fill(fs.readFileSync(path.join(APP, 'src/lib/brief/fixtures/traceable.txt'), 'utf8') + '\nRe-pasted for the check.')  // still the 30 Oct brief, so earlier items stay earlier
    const saved = await until(() => log.inserts.slice(i0).find((i) => i.table === 'brief_reports'))
    const closed = await until(async () => (await box.count()) === 0)
    check(`fn-paste ${size}`, focused && saved && closed, `focused ${!!focused} · saved ${!!saved} · box closed ${!!closed}`)
  } else check(`fn-paste ${size}`, false, 'no Paste brief button')

  // My Tasks: tick a task done
  await goTab(page, /^My Tasks/)
  const t0 = log.pushes.length
  const tick = page.getByRole('checkbox', { checked: false }).first()
  if (await tick.count()) {
    await tick.click()
    await until(() => log.pushes.length > t0)
    check(`fn-tick ${size}`, log.pushes[t0]?.items?.[0]?.payload?.state === 'done', JSON.stringify(log.pushes[t0]?.items?.[0]?.payload ?? null))
  } else check(`fn-tick ${size}`, false, 'no task checkbox')

  // History: earlier items can be searched and taken (what the Archive tab did)
  await goTab(page, /^History$/)
  const search = page.getByRole('searchbox', { name: 'Search earlier items' })
  if (await search.count()) {
    const first = (await page.locator('section[aria-labelledby=h-earlier] .h-title').first().textContent().catch(() => '')) ?? ''
    await search.fill(first.split(/\s+/).find((w) => w.length >= 4) ?? first.slice(0, 4))
    const count = await until(() => page.locator('.match-count').textContent().catch(() => ''))
    const sec = page.locator('section[aria-labelledby=h-earlier]')
    const take = sec.getByRole('button', { name: /^Take( again)? to Planner:/ }).first()
    const h0 = log.pushes.length
    if (await take.count()) {
      await take.click()
      await until(() => log.pushes.length > h0)
    }
    check(`fn-history-take ${size}`, /^\d+ of \d+ earlier items?$/.test(String(count).trim()) && log.pushes.length > h0, `${String(count).trim()} · pushes +${log.pushes.length - h0}`)
  } else check(`fn-history-take ${size}`, false, 'no search in History')

  // History: view a past brief on Today, then back to the latest
  const view = page.getByRole('button', { name: /^View/ }).filter({ visible: true }).first()
  await view.click()
  const banner = await until(() => page.getByText('Viewing a past brief').count())
  await page.getByRole('button', { name: 'Back to latest' }).click()
  const gone = await until(async () => (await page.getByText('Viewing a past brief').count()) === 0)
  check(`fn-view-past ${size}`, banner && gone, 'View → past brief on Today → Back to latest')

  const errs = errorsOf.get(page)
  check(`fn-errors ${size}`, errs.length === 0, errs.slice(0, 3).join(' | '))
  await close()
}

// ---------------------------------------------------------------- states: nothing yet, partial, a failing table
for (const [kind, extra] of [['empty', {}], ['partial', {}], ['full', { failTasks: true }]]) {
  for (const size of ['l1366', 'p390']) {
    for (const theme of ['dark', 'light']) {
      const name = extra.failTasks ? 'tasks-fail' : kind
      const { page, close } = await open({ size, theme, kind, ...extra })
      const s = await page.evaluate(() => ({
        text: (document.querySelector('main')?.innerText ?? document.body.innerText).trim().length,
        paste: !!document.querySelector('textarea'),
        alert: document.querySelector('[role=alert]')?.textContent ?? '',
        pending: document.body.innerText.includes('Pending you'),
      }))
      const ok = s.text > 40 && (name === 'empty' ? s.paste : name === 'partial' ? s.pending : s.alert.includes("Couldn't load your data"))
      check(`state-${name} ${size}-${theme}`, ok, JSON.stringify(s).slice(0, 140))
      const m = await measure(page, SIZES[size].touch)
      check(`a11y-${name} ${size}-${theme}`, m.overflowX <= 0 && m.minFont >= 12 && m.under44.length === 0 && !m.covered.length && !m.outside.length, `covered ${m.covered.join('/') || 'none'} · outside ${m.outside.slice(0, 2).join(', ') || 'none'} · min font ${m.minFont} · under 44: ${m.under44.slice(0, 3).join(', ') || 'none'}`)
      await noSample(page, `${name} ${size}-${theme}`)
      await shot(page, `${size}-${theme}-${name}`)
      const errs = errorsOf.get(page).filter((e) => !(name === 'tasks-fail' && /500/.test(e)) && !(name === 'partial' && /Failed to load resource.*404/.test(e)))
      check(`errors-${name} ${size}-${theme}`, errs.length === 0, errs.slice(0, 2).join(' | '))
      await close()
    }
  }
}

// ---------------------------------------------------------------- theme: first paint, the toggle, and motion
{
  const cases = [['dark', null, 'dark'], ['light', null, 'light'], ['dark', 'light', 'light'], ['light', 'dark', 'dark']]
  for (const [device, saved, want] of cases) {
    const { page, close } = await open({ theme: device, saved, blockModule: true })
    const got = await page.evaluate(() => document.documentElement.dataset.theme ?? null)
    check(`theme-first-paint device=${device} saved=${saved}`, got === want, `before any module: ${got} (want ${want})`)
    await close()
  }
  const { page, close } = await open({ theme: 'dark' })
  const btn = visibleButton(page, /^Switch to light mode$/)
  if (await btn.count()) {
    await btn.click()
    const a = await page.evaluate(() => [document.documentElement.dataset.theme, localStorage.getItem('dbrief_theme')])
    await page.reload()
    await page.waitForFunction(() => document.getElementById('root')?.children.length)
    const b = await page.evaluate(() => document.documentElement.dataset.theme)
    check('theme-toggle', a[0] === 'light' && a[1] === 'light' && b === 'light', `after tap ${a.join('/')} · after reload ${b}`)
  } else check('theme-toggle', false, 'no theme button')
  await close()
}
for (const motion of ['reduce', 'no-preference']) {
  const { page, close } = await open({ size: 'l1366', motion })
  const mo = await page.evaluate(() => {
    const stage = document.querySelector('.stage')
    return {
      stage: !!stage,
      stars: stage ? getComputedStyle(stage, '::after').content : null,
      canvas: document.querySelectorAll('canvas').length,
      running: document.getAnimations().length,
      endless: document.getAnimations().filter((a) => a.effect?.getTiming().iterations === Infinity).length,
    }
  })
  const ok = mo.stage && mo.stars === 'none' && mo.canvas === 0 && mo.endless === 0 && (motion === 'no-preference' || mo.running === 0)
  check(`motion ${motion}`, ok, JSON.stringify(mo))
  // the tab switch jumps to the top at once (read straight after the tap), even where the page scrolls smoothly
  const from = await page.evaluate(() => { window.scrollTo({ top: 400, behavior: 'instant' }); return Math.round(scrollY) })
  await goTab(page, /^History$/)
  const y = await page.evaluate(() => Math.round(scrollY))
  const room = await page.evaluate(() => document.documentElement.scrollHeight - innerHeight)
  check(`tab-top-instant ${motion}`, from > 0 && room > 0 && y === 0, `scrolled ${from} → ${y} straight after the tap (History room ${room})`)
  await close()
}

// ---------------------------------------------------------------- the UI/UX built-vs-mock fixes (2026-12-28)
// Each of these fails on the build before the fixes (must-fixes 1–4, then the three should-fixes).
/** Fields alone in a column form (not side by side in a .fld-row): their height against their control's. */
const loneFields = (page, scope = 'body') =>
  page.evaluate((scope) => [...(document.querySelector(scope) ?? document.body).querySelectorAll('.fld')]
    .filter((f) => !f.closest('.fld-row') && f.getClientRects().length)
    .map((f) => {
      const c = f.querySelector('input, textarea, select')
      const kids = [...f.children].filter((k) => k.getClientRects().length)
      const r = f.getBoundingClientRect()
      // empty room under the field's last part (label, control, hint): a flex-basis turned into height shows here
      return { name: (c?.getAttribute('aria-label') || c?.getAttribute('placeholder') || f.textContent.trim()).slice(0, 16), h: Math.round(r.height), ctl: Math.round(c ? c.getBoundingClientRect().height : 0),
        empty: Math.round(r.bottom - Math.max(...kids.map((k) => k.getBoundingClientRect().bottom))) }
    }), scope)
/** Esc until no dialog is open (an editor inside the sheet may take the first one). */
async function closeDialog(page) {
  for (let i = 0; i < 3 && (await page.locator('[role=dialog]').count()); i++) {
    await page.keyboard.press('Escape')
    await until(() => page.evaluate(() => !document.querySelector('[role=dialog]')), 1500)
  }
}
const snug = (fs) => fs.length > 0 && fs.every((f) => f.ctl > 0 && f.empty <= 2)
const fieldsDetail = (fs) => fs.map((f) => `${f.name} ${f.h} px (control ${f.ctl}, empty ${f.empty})`).join(', ') || 'no lone field'
/** Scroll position once the page has stopped moving (10 frames in a row the same), and what has focus. */
const settled = (page) =>
  page.evaluate(() => new Promise((res) => {
    let last = -1, same = 0, n = 0
    const tick = () => {
      same = scrollY === last ? same + 1 : 0
      last = scrollY
      if (same >= 10 || ++n > 600) return res({ y: Math.round(scrollY), focus: document.activeElement?.getAttribute('aria-label') ?? document.activeElement?.tagName })
      requestAnimationFrame(tick)
    }
    requestAnimationFrame(tick)
  }))

for (const size of ['l1366', 'p390']) {
  // 1. lone fields: sign-in, Edit & take (Title), My Tasks edit (Title, Notes)
  {
    const { page, close } = await open({ size, signedOut: true })
    const f = await loneFields(page)
    check(`fix-fields-signin ${size}`, snug(f), fieldsDetail(f))
    await shot(page, `fix-${size}-signin`)
    await close()
  }
  const { page, close } = await open({ size })
  let opened = false
  for (const o of await page.locator('#pending .i-open').all()) {
    await o.click()
    const edit = page.getByRole('dialog').getByRole('button', { name: /^Edit$/ })
    if (await edit.count()) { await edit.click(); opened = true; break }
    await page.keyboard.press('Escape')
  }
  if (opened) {
    await page.getByRole('dialog').getByRole('textbox', { name: 'Title' }).waitFor({ timeout: 4000 })
    const f = await loneFields(page, '[role=dialog]')
    check(`fix-fields-edit-take ${size}`, snug(f), fieldsDetail(f))
    await shot(page, `fix-${size}-edit-take`)
    await closeDialog(page)
  } else check(`fix-fields-edit-take ${size}`, false, 'no Edit in any item detail')

  // 7. the item detail's Last mail in the app's date style (should-fix)
  let mail = null
  for (const o of await page.locator('#pending .i-open, #also .i-open').filter({ visible: true }).all()) {
    await o.click()
    await page.getByRole('dialog').waitFor({ timeout: 4000 }).catch(() => {})
    mail = await page.evaluate(() => [...document.querySelectorAll('[role=dialog] .kv > div')].find((d) => d.querySelector('.lbl')?.textContent === 'Last mail')?.querySelector('.v')?.textContent ?? null)
    await closeDialog(page)
    if (mail) break
  }
  check(`fix-last-mail ${size}`, /^(Mon|Tue|Wed|Thu|Fri|Sat|Sun),? \d{1,2} [A-Z][a-z]{2} \d{2}:\d{2}$/.test(mail ?? ''), `Last mail "${mail}"`)

  // 4. Today opens at its top after a tab change with the paste box left open; Paste brief from another tab still focuses
  for (const motion of size === 'p390' ? ['reduce', 'no-preference'] : ['reduce']) {
    const ctx = motion === 'reduce' ? { page } : await open({ size, motion })
    const pg = ctx.page
    await visibleButton(pg, /^Paste brief$/).click()
    const box = pg.getByRole('textbox', { name: 'Brief text' })
    await until(() => box.evaluate((el) => document.activeElement === el).catch(() => false))
    await goTabFromBelow(pg, /^History$/)
    await goTab(pg, /^Today$/)
    await box.waitFor({ timeout: 4000 }).catch(() => {})
    const st = await settled(pg)
    const still = await box.count()
    check(`fix-today-top-paste-open ${size} ${motion}`, st.y === 0 && st.focus !== 'Brief text' && still === 1, `Today at ${st.y} px · focus ${st.focus} · box open ${still}`)
    await goTab(pg, /^My Tasks/)
    await visibleButton(pg, /^Paste brief$/).click()
    const refocus = await until(() => box.evaluate((el) => document.activeElement === el).catch(() => false))
    check(`fix-paste-from-tab-focuses ${size} ${motion}`, refocus, 'Paste brief on My Tasks opens Today with the box focused')
    if (ctx !== null && motion !== 'reduce') await ctx.close()
  }

  // 1 (cont.). My Tasks edit form
  await goTab(page, /^My Tasks/)
  const editTask = page.getByRole('button', { name: /^Edit task:/ }).filter({ visible: true }).first()
  if (await editTask.count()) {
    await editTask.click()
    await until(() => page.evaluate(() => !!document.querySelector('.trow form, form .fld')))
    const f = await loneFields(page)
    check(`fix-fields-task-edit ${size}`, snug(f), fieldsDetail(f))
    await shot(page, `fix-${size}-task-edit`)
  } else check(`fix-fields-task-edit ${size}`, false, 'no Edit task button')

  // 6. one name for one action: "Copy my prompt" (should-fix)
  await goTab(page, /^Today$/)
  await visibleButton(page, /^Paste brief$/).click()
  await page.getByRole('button', { name: /^My prompt$/ }).filter({ visible: true }).first().click()
  await page.locator('.prompt-panel').waitFor({ timeout: 4000 }).catch(() => {})
  const names = await page.evaluate(() => [...document.querySelectorAll('button')].filter((b) => b.getClientRects().length).map((b) => b.textContent.trim()))
  const inPanel = await page.locator('.prompt-panel').getByRole('button', { name: /^Copy my prompt$/ }).count()
  check(`fix-copy-my-prompt ${size}`, inPanel === 1 && !names.includes('Copy prompt'), `in the prompt panel ${inPanel} · "Copy prompt" buttons ${names.filter((n) => n === 'Copy prompt').length}`)

  // 2. one clear button in History search: the browser's own is hidden
  await goTab(page, /^History$/)
  const search = page.getByRole('searchbox', { name: 'Search earlier items' })
  await search.fill('pay')
  // Chromium's computed style for this pseudo-element ignores page CSS, so the proof is a click where its ✕ sits
  const r = await search.boundingBox()
  await page.mouse.move(r.x + r.width - 10, r.y + r.height / 2)
  await page.mouse.click(r.x + r.width - 10, r.y + r.height / 2)
  const kept = await search.inputValue()
  check(`fix-search-one-clear ${size}`, kept === 'pay', `a click where the browser's ✕ sits leaves "${kept}" (it clears it when shown)`)
  await shot(page, `fix-${size}-search`)

  const errs = errorsOf.get(page)
  check(`fix-errors ${size}`, errs.length === 0, errs.slice(0, 3).join(' | '))
  await close()
}

// 3. the phone's top label at 360: "Your Planner", and no label is cut on any tab
{
  const { page, close } = await open({ size: 'p360' })
  const out = []
  for (const t of [/^Today$/, /^My Tasks/, /^History$/]) {
    if (out.length) await goTab(page, t)
    await settled(page)
    out.push(await page.evaluate(() => {
      const l = [...document.querySelectorAll('.top .when .lbl')].find((x) => x.getClientRects().length)
      return l ? { t: l.textContent.trim(), cut: l.scrollWidth > l.clientWidth + 1 || l.scrollHeight > l.clientHeight + 1 } : { t: '', cut: true }
    }))
  }
  check('fix-top-label p360', /· Your Planner$/.test(out[1].t) && out.every((x) => !x.cut), out.map((x) => `"${x.t}"${x.cut ? ' (cut)' : ''}`).join(' · '))
  await shot(page, 'fix-p360-tasks-top')
  await close()
}

// 5. a load failure: the banner explains; nothing claims "No brief yet", "No tasks yet" or "0 open" (should-fix)
for (const size of ['l1366', 'p390']) {
  const { page, close } = await open({ size, kind: 'full', failTasks: true })
  const today = await page.evaluate(() => document.body.innerText)
  const label = await page.evaluate(() => [...document.querySelectorAll('.top .when .lbl, .greet.lap .page-lbl')].filter((x) => x.getClientRects().length).map((x) => x.textContent.trim()).join(' | '))
  await goTab(page, /^My Tasks/)
  await page.waitForFunction(() => /My Tasks/.test(document.body.innerText))
  const tasks = await page.evaluate(() => document.body.innerText)
  const claims = [/No brief yet/.test(today) && 'No brief yet', /No tasks yet/.test(tasks) && 'No tasks yet', /\b0 open\b/.test(tasks) && '0 open'].filter(Boolean)
  check(`fix-load-failed ${size}`, today.includes("Couldn't load your data") && /Couldn't load/.test(label) && claims.length === 0, `label "${label}" · claims: ${claims.join(', ') || 'none'}`)
  await shot(page, `fix-${size}-load-failed`)
  // History under the same failure: one plain line, no counts, empties, stats or Clear all (designer re-check 2026-12-28)
  await goTab(page, /^History$/)
  await page.waitForFunction(() => document.querySelector('h1')?.textContent.trim() === 'History')
  const hist = await page.evaluate(() => ({
    text: document.body.innerText,
    sections: ['h-earlier', 'h-activity', 'h-week', 'h-past', 'h-fresh'].filter((id) => document.getElementById(id)),
    stats: document.querySelectorAll('.stats4').length,
  }))
  const hClaims = ['Nothing here yet', 'Nothing logged yet', 'No briefs yet', 'Last 7 days', 'Clear all data'].filter((t) => hist.text.includes(t))
  check(`fix-load-failed-history ${size}`, hist.text.includes("Couldn't load your history. Reload the page to try again.") && !hist.sections.length && !hist.stats && !hClaims.length,
    `sections: ${hist.sections.join(', ') || 'none'} · stats ${hist.stats} · claims: ${hClaims.join(', ') || 'none'}`)
  await shot(page, `fix-${size}-load-failed-history`)
  await close()
}

// ---------------------------------------------------------------- WebKit (iPhone engine) at 390
{
  const webkit = await pw.webkit.launch()
  const { page, log, close } = await open({ browser: webkit, size: 'p390', theme: 'dark' })
  const m = await measure(page, true)
  check('webkit-p390 today', m.overflowX <= 0 && m.minFont >= 12 && m.under44.length === 0 && !m.covered.length && !m.outside.length && log.outside.length === 0,
    `overflowX ${m.overflowX} · min font ${m.minFont} · taps ${m.taps} min ${m.minTap} · under 44: ${m.under44.slice(0, 3).join(', ') || 'none'} · outside ${log.outside.length}`)
  await shot(page, 'webkit-p390-dark-today')
  // a guard only: this WebKit already lands at the top on the build before the fix (scroll events 400 → 0)
  const wt = await goTabFromBelow(page, /^History$/)
  check('webkit-p390 tab-top', wt.real && wt.at === 0, tabTopDetail({ History: wt }))
  // the browser's own search clear button is hidden here too (WebKit draws one for type=search)
  const ws = page.getByRole('searchbox', { name: 'Search earlier items' })
  await ws.fill('pay')
  const wr = await ws.boundingBox()
  await page.mouse.move(wr.x + wr.width - 10, wr.y + wr.height / 2)
  await page.mouse.click(wr.x + wr.width - 10, wr.y + wr.height / 2)
  const wkept = await ws.inputValue()
  check('webkit-p390 fix-search-one-clear', wkept === 'pay', `a click where WebKit's ✕ sits leaves "${wkept}" (it clears it when shown)`)
  const errs = errorsOf.get(page)
  check('webkit-p390 errors', errs.length === 0, errs.slice(0, 2).join(' | '))
  await close()
  await webkit.close()
}

await chromium.close()
const failed = results.filter((r) => !r.ok)
fs.writeFileSync(path.join(OUT, `${LABEL}-results.json`), JSON.stringify(results, null, 1))
console.log(`\n${LABEL}: ${results.length - failed.length} of ${results.length} checks pass, ${failed.length} fail`)
process.exitCode = failed.length ? 1 : 0
