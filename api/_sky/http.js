/** JSON over HTTP with a timeout. Every source takes `fetch` so tests can swap it. */
export async function fetchJson(url, { fetch = globalThis.fetch, timeoutMs = 4000 } = {}) {
  const res = await fetch(url, {
    headers: { Accept: 'application/json', 'User-Agent': 'portfolio-sky/1.0' },
    signal: AbortSignal.timeout?.(timeoutMs),
  })
  if (!res.ok) throw new Error(`${new URL(url).host} ${res.status}`)
  return res.json()
}
