const SOURCE = 'https://shenjack.top:10007/api/say'
const CACHE_MS = 30 * 60 * 1000

async function loadList(signal) {
  const response = await fetch(SOURCE, {
    signal: AbortSignal.any([signal, AbortSignal.timeout(8000)]),
    redirect: 'error', credentials: 'omit', headers: { Accept: 'application/json' },
  })
  if (!response.ok) throw new Error(`HTTP ${response.status}`)
  const data = await response.json()
  if (data?.ok !== true || !Array.isArray(data.says)) throw new Error('Invalid say list')
  const lines = data.says.map(item => typeof item?.say === 'string' ? item.say.trim() : '').filter(Boolean)
  if (!lines.length) throw new Error('Empty say list')
  return [...new Set(lines)]
}

// One list per plugin instance. Concurrent first clicks share the download, not the draw.
export function createPicker(signal, load = loadList, now = Date.now) {
  let list = [], expires = 0, pending, previous
  function refresh() {
    if (!pending) {
      pending = load(signal).then(lines => {
        list = lines
        expires = now() + CACHE_MS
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
