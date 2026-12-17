import fs from 'node:fs'
import path from 'node:path'

const SOURCE = 'https://shenjack.top:10007/api/say'
const CACHE_MS = 30 * 60 * 1000
const CACHE_VERSION = 1

function normalizeLines(lines) {
  if (!Array.isArray(lines)) return []
  return [...new Set(lines
    .filter(item => typeof item === 'string')
    .map(item => item.trim())
    .filter(Boolean))]
}

function readCache(file) {
  if (!file) return []
  try {
    const parsed = JSON.parse(fs.readFileSync(file, 'utf8'))
    if (!parsed || parsed.version !== CACHE_VERSION) return []
    return normalizeLines(parsed.lines)
  } catch {
    return []
  }
}

function writeCache(file, lines) {
  if (!file) return
  const temp = `${file}.${process.pid}.${Math.random().toString(36).slice(2)}.tmp`
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true })
    fs.writeFileSync(temp, JSON.stringify({ version: CACHE_VERSION, savedAt: new Date().toISOString(), lines }), 'utf8')
    fs.renameSync(temp, file)
  } catch {
    try { fs.unlinkSync(temp) } catch {}
  }
}

async function loadList(signal) {
  const response = await fetch(SOURCE, {
    signal: AbortSignal.any([signal, AbortSignal.timeout(8000)]),
    redirect: 'error', credentials: 'omit', headers: { Accept: 'application/json' },
  })
  if (!response.ok) throw new Error(`HTTP ${response.status}`)
  const data = await response.json()
  if (data?.ok !== true || !Array.isArray(data.says)) throw new Error('Invalid say list')
  const lines = normalizeLines(data.says.map(item => item?.say))
  if (!lines.length) throw new Error('Empty say list')
  return lines
}

// One list per plugin instance. Persist successful downloads for offline restarts.
export function createPicker(signal, load = loadList, now = Date.now, cacheFile = '') {
  let list = readCache(cacheFile), expires = 0, pending, previous
  function refresh() {
    if (!pending) {
      pending = load(signal).then(lines => {
        const valid = normalizeLines(lines)
        if (!valid.length) throw new Error('Empty say list')
        list = valid
        expires = now() + CACHE_MS
        writeCache(cacheFile, list)
      }).catch(() => {
        if (list.length) expires = now() + 60_000
      }).finally(() => { pending = undefined })
    }
    return pending
  }
  return async () => {
    if (!list.length) await refresh()
    else if (now() >= expires) void refresh() // Serve cached lines while refreshing.
    if (!list.length) throw new Error('Say list unavailable')
    const skip = list.length > 1 ? list.indexOf(previous) : -1
    let index = Math.floor(Math.random() * (list.length - Number(skip >= 0)))
    if (skip >= 0 && index >= skip) index++
    previous = list[index]
    return previous
  }
}
