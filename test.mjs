import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile, mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises'
import { readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Readable } from 'node:stream'
import { createPicker } from './lib/say.js'

const isolated = await mkdtemp(join(tmpdir(), 'dsh-say-widget-test-'))
const previousHome = process.env.DSH_HOME
process.env.DSH_HOME = isolated
const { default: plugin } = await import('./index.js')
async function optionalAsset(path) {
  try {
    return await readFile(new URL(path, import.meta.url))
  } catch (err) {
    if (err.code !== 'ENOENT') throw err
    return null
  }
}
test.after(async () => {
  if (previousHome === undefined) delete process.env.DSH_HOME
  else process.env.DSH_HOME = previousHome
  await rm(isolated, { recursive: true, force: true })
})

function start(t, { clearCache = true } = {}) {
  if (clearCache) rmSync(join(isolated, '.dshsayw-says.json'), { force: true })
  const routes = new Map(), events = new Map(), cleanup = [], taps = []
  const conn = { requestRejection: req => req.denied ? 401 : null }
  const context = {
    effect(fn) { cleanup.push(fn()) },
    on(event, fn) { events.set(event, fn); return () => events.delete(event) },
    inject(_names, fn) { fn(context) },
    get() { return conn },
    webServer: {
      register(route) {
        assert.ok(route.path.startsWith('/dsh-say-widget/'))
        assert.ok(!routes.has(route.path), route.path)
        routes.set(route.path, route)
        return () => routes.delete(route.path)
      },
      tapIndex(fn) { taps.push(fn); return () => taps.pop() },
    },
  }
  plugin.apply(context)
  t.after(() => {
    cleanup.reverse().forEach(fn => fn())
    assert.equal(routes.size, 0)
    assert.equal(events.size, 0)
    assert.equal(taps.length, 0)
  })
  async function request(path, extra = {}) {
    const url = '/dsh-say-widget/' + path
    const route = routes.get(url.split('?')[0])
    const result = {}
    const res = { writeHead(status, headers) { this.statusCode = status; result.headers = headers },
      end(body) { result.body = body; result.status = this.statusCode } }
    const { body, ...overrides } = extra
    const req = Object.assign(Readable.from(body ? [Buffer.from(JSON.stringify(body))] : []),
      { url, method: 'GET', headers: { host: '127.0.0.1:4492' }, ...overrides })
    await route.handler(req, res)
    return result
  }
  assert.equal(routes.get('/dsh-say-widget/say.json').auth, 'required')
  return { request, events, taps, draw: () => request('say.json') }
}

test('only the requested URL is used, one download for concurrent clicks, no blank or consecutive duplicate lines', async t => {
  const fetch = t.mock.method(globalThis, 'fetch', async () => Response.json({
    ok: true, says: [null, {}, { say: 123 }, { say: '  ' }, { say: ' 早 ' }, { say: '早' }, { say: '💊' }],
  }))
  const { draw } = start(t)
  assert.equal(fetch.mock.callCount(), 0)
  const results = await Promise.all(Array.from({ length: 40 }, async () => {
    const response = await draw()
    assert.equal(response.headers['Cache-Control'], 'no-store')
    return JSON.parse(response.body).say
  }))
  assert.equal(fetch.mock.callCount(), 1)
  const [url, options] = fetch.mock.calls[0].arguments
  assert.equal(url, 'https://shenjack.top:10007/api/say')
  assert.equal(options.credentials, 'omit')
  assert.deepEqual(new Set(results), new Set(['早', '💊']))
  results.slice(1).forEach((line, i) => assert.notEqual(line, results[i]))
})

test('upstream errors can be retried; a single usable line remains usable', async t => {
  const responses = [new Response('', { status: 500 }), new Response('not JSON'),
    Response.json({ ok: false, says: [{ say: 'no' }] }), Response.json({ ok: true, says: [{ say: '\n' }] }),
    Response.json({ ok: true, says: [{ say: '唯一一句' }] })]
  t.mock.method(globalThis, 'fetch', async () => responses.shift())
  const { draw } = start(t)
  for (let i = 0; i < 4; i++) assert.equal((await draw()).status, 503)
  for (let i = 0; i < 2; i++) assert.deepEqual(JSON.parse((await draw()).body), { say: '唯一一句' })
})

test('original widget and renamed clone inject independently; artwork and menus are served from the clone', async t => {
  const { request, events, taps } = start(t)
  const original = '<script defer src="/dsh-whale/widget.js"></script>'
  const html = taps[0](original + '</body>')
  assert.ok(html.includes(original))
  assert.match(html, /src="\/dsh-say-widget\/widget\.js"/)
  assert.equal(taps[0](html), html)
  const table = [{ kind: 'script-src', src: '/dsh-whale/widget.js' }]
  events.get('webserver/index-inject')(table)
  events.get('webserver/index-inject')(table)
  assert.equal(table.length, 2)
  assert.match(table[1].text, /\/dsh-say-widget\/widget\.js/)
  const image = await request('image.png')
  const character = await optionalAsset('./character.png')
  if (character) assert.deepEqual(image.body, character)
  else assert.equal(image.status, 404)
  const widget = (await request('widget.js')).body
  assert.match(widget, /FRAME_CLASSIC_BIG_D/)
  assert.match(widget, /function openBubbleEditor\(/)
  assert.match(widget, /function openSoundSettingsPanel\(/)
  const onClick = widget.slice(widget.indexOf('function whaleClick()'), widget.indexOf('function bubbleNext()'))
  assert.match(onClick, /fetch\('\/dsh-say-widget\/say\.json'/)
  assert.doesNotMatch(onClick, /balance|refresh\(/i)
  const dragEnd = widget.slice(widget.indexOf('function endDrag('), widget.indexOf('function endDrag(') + 1600)
  assert.doesNotMatch(dragEnd, /refresh\(true\)/)
  assert.equal((await request('say.json', { denied: true })).status, 401)
  assert.equal((await request('say.json', { method: 'POST' })).status, 405)
  assert.equal(JSON.parse((await request('update-check.json')).body).local, true)
})

test('expired list stays available through a failed refresh and recovers', async () => {
  let time = 0, loads = 0
  const draw = createPicker(new AbortController().signal, async () => {
    if (++loads === 2) throw Error('offline')
    return [loads === 1 ? 'old' : 'new']
  }, () => time)
  assert.equal(await draw(), 'old')
  time += 1_800_001
  assert.equal(await draw(), 'old')
  await new Promise(setImmediate)
  assert.equal(await draw(), 'old')
  assert.equal(loads, 2)
  time += 60_001
  assert.equal(await draw(), 'old')
  await new Promise(setImmediate)
  assert.equal(await draw(), 'new')
  assert.equal(loads, 3)
})

test('persists a successful list and uses it offline after a new picker is created', async () => {
  const file = join(isolated, 'persisted-says.json')
  const first = createPicker(new AbortController().signal, async () => ['离线可用的一句'], () => 0, file)
  assert.equal(await first(), '离线可用的一句')
  const saved = JSON.parse(readFileSync(file, 'utf8'))
  assert.deepEqual(saved.lines, ['离线可用的一句'])
  const offline = createPicker(new AbortController().signal, async () => { throw Error('offline') }, () => 0, file)
  assert.equal(await offline(), '离线可用的一句')
  assert.equal(await offline(), '离线可用的一句')
})

test('a fresh successful refresh replaces the persisted list and corrupt caches are ignored', async () => {
  const file = join(isolated, 'refresh-says.json')
  let time = 0, loads = 0
  const picker = createPicker(new AbortController().signal, async () => {
    loads++
    return loads === 1 ? ['旧的一句'] : ['新的一句']
  }, () => time, file)
  assert.equal(await picker(), '旧的一句')
  time += 30 * 60 * 1000 + 1
  assert.equal(await picker(), '旧的一句')
  await new Promise(setImmediate)
  assert.equal(await picker(), '新的一句')
  assert.deepEqual(JSON.parse(readFileSync(file, 'utf8')).lines, ['新的一句'])

  await writeFile(file, '{"version":1,"lines":[""]}')
  const recovered = createPicker(new AbortController().signal, async () => ['恢复的一句'], () => time, file)
  assert.equal(await recovered(), '恢复的一句')
})

test('the installed host route serves persisted say lines while offline', async t => {
  const cacheFile = join(isolated, '.dshsayw-says.json')
  await writeFile(cacheFile, JSON.stringify({ version: 1, lines: ['断网也能看'] }))
  t.mock.method(globalThis, 'fetch', async () => { throw Error('offline') })
  const { draw } = start(t, { clearCache: false })
  const result = await draw()
  assert.equal(result.status, 200)
  assert.deepEqual(JSON.parse(result.body), { say: '断网也能看' })
})

test('built-in roles respect installed artwork and preserve custom roles', async t => {
  const { request } = start(t)
  const list = async () => JSON.parse((await request('roles.json')).body).roles
  const png = await optionalAsset('./assets/houyi-de-qu.png')
  assert.deepEqual((await list()).map(r => r.name), png ? ['猴区', '猴咦的区'] : ['猴区'])
  const dir = join(isolated, 'say-widget-roles')
  await mkdir(dir, { recursive: true })
  await writeFile(join(dir, 'roles.json'), JSON.stringify({ version: 1, roles: [
    { id: 'default', name: '猴头虫', pinnedAt: null, createdAt: 0 },
    { id: 'custom_test', name: '自定义角色', pinnedAt: 10, createdAt: 1 },
  ] }))
  const roles = await list()
  assert.deepEqual(roles.map(r => [r.name, r.pinned, r.builtin]), [
    ['自定义角色', true, false], ['猴区', false, true], ...(png ? [['猴咦的区', false, true]] : []),
  ])
  if (!png) {
    assert.equal((await request('role-image.png?id=houyi-de-qu')).status, 404)
    return
  }
  const plush = roles.find(r => r.id === 'houyi-de-qu')
  const image = await request(plush.url.replace('/dsh-say-widget/', ''))
  assert.equal(image.status, 200)
  assert.equal(image.headers['Content-Type'], 'image/png')
  assert.deepEqual(image.body, png)
  assert.equal(image.body[25], 6, 'PNG color type is RGBA')
  assert.equal((await request('role-delete.json', { method: 'POST', body: { id: plush.id } })).status, 400)
  const pin = await request('role-pin.json', { method: 'POST', body: { id: plush.id, pinned: true } })
  assert.equal(pin.status, 200)
  assert.equal((await list())[0].id, plush.id)
})
