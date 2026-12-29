// A fake Supabase for the end-to-end checks: PostgREST tables, the Planner's sync_push RPC, a
// signed-in session and a quiet Realtime socket, all answered inside the browser (Playwright
// routes). The built app is served from the same origin, so nothing reaches a real server.
// Every request to any other host is blocked and recorded as an outside request.
import fs from 'node:fs'
import path from 'node:path'

export const ORIGIN = 'https://stub.supabase.test' // build with VITE_SUPABASE_URL=this
export const BASE = '/Work_Management_System/' // vite.config.ts base for builds
export const USER_ID = '11111111-2222-4333-8444-555555555555'

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.png': 'image/png' }
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url')

/** localStorage entries for a signed-in session (supabase-js keeps it under sb-<host's first label>-auth-token). */
export function sessionStorageEntries() {
  const exp = Math.floor(Date.parse('2030-01-01T00:00:00Z') / 1000)
  const user = { id: USER_ID, aud: 'authenticated', role: 'authenticated', email: 'qa-user@planner-account.com', app_metadata: { provider: 'email' }, user_metadata: {}, created_at: '2026-01-01T00:00:00Z' }
  const access = `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub: USER_ID, role: 'authenticated', aud: 'authenticated', exp })}.stub`
  return { 'sb-stub-auth-token': JSON.stringify({ access_token: access, token_type: 'bearer', expires_in: 3600, expires_at: exp, refresh_token: 'stub-refresh', user }) }
}

let seq = 0
const uuid = () => {
  seq++
  const h = seq.toString(16).padStart(12, '0')
  return `aaaaaaaa-bbbb-4ccc-8ddd-${h}`
}

/**
 * Install the routes on a browser context. `db` is the state (see states.mjs); it is changed in
 * place by the app's writes. Returns the log of what the app sent.
 */
export async function installStub(context, { buildDir, db, now, failTasks = false, blockModule = false }) {
  const log = { outside: [], pushes: [], inserts: [], deletes: [], upserts: [] }
  await context.route('**/*', async (route) => {
    const req = route.request()
    const url = new URL(req.url())
    if (url.origin !== ORIGIN) {
      log.outside.push(req.url())
      return route.abort('blockedbyclient')
    }
    // the app
    if (url.pathname.startsWith(BASE) && !url.pathname.startsWith('/rest/') && !url.pathname.startsWith('/auth/')) {
      let rel = decodeURIComponent(url.pathname.slice(BASE.length)) || 'index.html'
      if (rel.endsWith('/')) rel += 'index.html'
      const file = path.join(buildDir, rel)
      if (!file.startsWith(buildDir) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) return route.fulfill({ status: 404, body: 'not found' })
      if (blockModule && rel.startsWith('assets/') && rel.endsWith('.js')) return route.fulfill({ status: 200, contentType: 'text/javascript', body: '/* module held back by the test */' })
      return route.fulfill({ status: 200, contentType: TYPES[path.extname(file)] ?? 'application/octet-stream', body: fs.readFileSync(file) })
    }
    if (url.pathname.startsWith('/auth/v1/')) {
      const s = JSON.parse(sessionStorageEntries()['sb-stub-auth-token'])
      if (url.pathname.endsWith('/user')) return json(route, s.user)
      if (url.pathname.endsWith('/logout')) return route.fulfill({ status: 204 })
      return json(route, s)
    }
    if (url.pathname.startsWith('/rest/v1/')) return rest(route, req, url, db, log, now, failTasks)
    return route.fulfill({ status: 404, body: 'not found' })
  })
  // Realtime: accept the socket, answer joins and heartbeats, never push changes.
  await context.routeWebSocket(/realtime/, (ws) => {
    ws.onMessage((raw) => {
      let m
      try {
        m = JSON.parse(String(raw))
      } catch {
        return
      }
      const arr = Array.isArray(m)
      const [joinRef, ref, topic, event, payload] = arr ? m : [m.join_ref, m.ref, m.topic, m.event, m.payload]
      if (!ref) return
      let response = {}
      if (event === 'phx_join') {
        const pc = (payload?.config?.postgres_changes ?? []).map((c, i) => ({ ...c, id: 1000 + i }))
        response = { postgres_changes: pc }
      }
      const reply = { status: 'ok', response }
      ws.send(JSON.stringify(arr ? [joinRef, ref, topic, 'phx_reply', reply] : { topic, event: 'phx_reply', payload: reply, ref, join_ref: joinRef }))
    })
  })
  return log
}

function json(route, body, status = 200) {
  return route.fulfill({ status, contentType: 'application/json; charset=utf-8', body: JSON.stringify(body) })
}
const missing = (route, table) => json(route, { code: 'PGRST205', details: null, hint: null, message: `Could not find the table 'public.${table}' in the schema cache` }, 404)

function rest(route, req, url, db, log, now, failTasks) {
  const table = url.pathname.slice('/rest/v1/'.length)
  const method = req.method()
  const single = (req.headers()['accept'] ?? '').includes('vnd.pgrst.object')
  const body = req.postData() ? JSON.parse(req.postData()) : null
  const out = (rows) => {
    if (!single) return json(route, rows)
    if (rows.length !== 1) return json(route, { code: 'PGRST116', message: 'JSON object requested, multiple (or no) rows returned' }, 406)
    return json(route, rows[0])
  }
  const filters = [...url.searchParams.entries()].filter(([k]) => !['select', 'order', 'limit', 'on_conflict', 'columns'].includes(k))
  const keep = (row) =>
    filters.every(([k, v]) => {
      const [op, ...rest] = v.split('.')
      const val = rest.join('.')
      const cell = row[k]
      if (op === 'eq') return String(cell) === val
      if (op === 'neq') return String(cell) !== val
      if (op === 'lt') return String(cell) < val
      if (op === 'ilike') return String(cell ?? '').toLowerCase().includes(val.replaceAll('*', '').replaceAll('%', '').toLowerCase())
      return true
    })
  const newest = (rows) => [...rows].sort((a, b) => (a.created_at < b.created_at ? 1 : -1))
  const limit = Number(url.searchParams.get('limit') ?? 1e9)

  if (table === 'rpc/sync_push') {
    log.pushes.push(body)
    const results = body.items.map((it) => {
      const row = db.tasks.find((t) => t.id === it.client_uuid)
      const rev = (row?.rev ?? 0) + 1
      if (row) Object.assign(row, it.payload, { rev, updated_at: now })
      else db.tasks.push({ id: it.client_uuid, title: '', notes: '', state: 'open', priority: 3, due: null, deleted: false, ...it.payload, rev, updated_at: now })
      return { client_uuid: it.client_uuid, outcome: 'applied', rev }
    })
    return json(route, { results })
  }
  const store = { brief_reports: 'briefs', brief_dismissed: 'dismissed', brief_history: 'history', brief_settings: 'settings', tasks: 'tasks' }[table]
  if (!store) return json(route, { message: 'unknown table ' + table }, 404)
  if (db[store] === null) return missing(route, table)
  if (table === 'tasks' && failTasks) return json(route, { message: 'upstream timeout (test)' }, 500)

  if (method === 'GET') {
    let rows = db[store].filter(keep)
    if (table === 'tasks') rows = rows.filter((r) => !r.deleted)
    if (url.searchParams.get('order')?.startsWith('created_at')) rows = newest(rows)
    if (url.searchParams.get('order')?.startsWith('updated_at')) rows = [...rows].sort((a, b) => (a.updated_at < b.updated_at ? 1 : -1))
    return out(rows.slice(0, limit))
  }
  if (method === 'POST') {
    const list = Array.isArray(body) ? body : [body]
    const upsert = (req.headers()['prefer'] ?? '').includes('merge-duplicates')
    const made = list.map((r) => {
      if (store === 'settings') {
        db.settings = [{ ...r }]
        return db.settings[0]
      }
      if (store === 'dismissed') {
        const row = { created_at: now, ...r }
        db.dismissed = db.dismissed.filter((d) => d.item_key !== r.item_key).concat(row)
        return row
      }
      const row = { id: uuid(), created_at: now, ...r }
      db[store].push(row)
      return row
    })
    ;(upsert ? log.upserts : log.inserts).push({ table, rows: made })
    if (!(req.headers()['prefer'] ?? '').includes('return=representation')) return route.fulfill({ status: 201, body: '' })
    return out(made)
  }
  if (method === 'DELETE') {
    const gone = db[store].filter(keep)
    db[store] = db[store].filter((r) => !gone.includes(r))
    log.deletes.push({ table, n: gone.length, query: url.search })
    return route.fulfill({ status: 204, body: '' })
  }
  return json(route, { message: 'method ' + method }, 405)
}
