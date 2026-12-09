export class RequestError extends Error {
  constructor(message: string, public statusCode = 502, public retryAfter?: number) { super(message) }
}

export const record = (value: unknown): Record<string, unknown> =>
  value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {}
export const array = (value: unknown): unknown[] => Array.isArray(value) ? value : []
export const string = (value: unknown): string => typeof value === 'string' ? value : ''
export function number(value: unknown): number | null {
  if (typeof value !== 'number' && (typeof value !== 'string' || !value.trim())) return null
  const parsed = Number(value)
  return Number.isFinite(parsed) ? parsed : null
}
export function pairs(value: unknown): [string, unknown][] {
  if (!Array.isArray(value)) return Object.entries(record(value))
  return value.flatMap(item => Array.isArray(item) && typeof item[0] === 'string' ? [[item[0], item[1]]] : [])
}

export class InfoClient {
  private cache = new Map<string, { value: unknown; expiresAt: number; weight: number }>()
  private pending = new Map<string, Promise<unknown>>()
  private upstreamRetryAt = 0
  private requests: { time: number; weight: number }[] = []

  constructor(
    private url = 'https://api.hyperliquid.xyz/info',
    private fetcher = fetch,
    private limit = 950,
    private now = Date.now,
  ) {}

  get(body: Record<string, unknown>, ttl: number, weight = 20, reserve = 0): Promise<unknown> {
    const key = JSON.stringify(body)
    const item = this.cache.get(key)
    if (item && item.expiresAt > this.now()) return Promise.resolve(item.value)
    const existing = this.pending.get(key)
    if (existing) return existing

    const request = this.fetchInfo(body, weight, reserve).then(value => {
      this.cache.delete(key)
      if (this.cache.size >= 300) this.cache.delete(this.cache.keys().next().value!)
      if (weight >= 100) {
        const largeKeys = [...this.cache].filter(([, item]) => item.weight >= 100).map(([key]) => key)
        if (largeKeys.length >= 20) this.cache.delete(largeKeys[0])
      }
      this.cache.set(key, { value, expiresAt: this.now() + ttl, weight })
      return value
    }).finally(() => this.pending.delete(key))
    this.pending.set(key, request)
    return request
  }

  private async fetchInfo(body: Record<string, unknown>, weight: number, reserve: number): Promise<unknown> {
    const time = this.now()
    if (time < this.upstreamRetryAt) throw new RequestError('Hyperliquid is rate-limiting requests.', 429, Math.ceil((this.upstreamRetryAt - time) / 1000))
    this.requests = this.requests.filter(item => item.time > time - 60_000)
    const used = this.requests.reduce((total, item) => total + item.weight, 0)
    let needed = used + weight + reserve - this.limit
    if (needed > 0) {
      let retryAt = time + 60_000
      for (const request of this.requests) {
        needed -= request.weight
        if (needed <= 0) {
          retryAt = request.time + 60_000
          break
        }
      }
      throw new RequestError('The dashboard reached its shared data request limit.', 429, Math.ceil((retryAt - time) / 1000))
    }
    const request = { time, weight }
    this.requests.push(request)
    try {
      const response = await this.fetcher(this.url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(8000),
      })
      if (response.status === 429) {
        const header = response.headers.get('Retry-After')
        const now = this.now()
        const seconds = header && /^\d+$/.test(header) ? Number(header) : (Date.parse(header ?? '') - now) / 1000
        const retryAfter = Number.isFinite(seconds) ? Math.max(1, Math.ceil(seconds)) : 30
        this.upstreamRetryAt = Math.max(this.upstreamRetryAt, now + retryAfter * 1000)
        throw new RequestError('Hyperliquid is rate-limiting requests.', 429, retryAfter)
      }
      if (!response.ok) throw new RequestError('Hyperliquid could not return this data.')
      const data = await response.json()
      if (Array.isArray(data) && (body.type === 'userFills' || body.type === 'userFillsByTime')) {
        // Reserve the full page while in flight, then charge for the returned fills.
        request.weight = 20 + Math.ceil(data.length / 20)
      }
      return data
    } catch (error) {
      if (error instanceof RequestError) throw error
      throw new RequestError('Hyperliquid is currently unreachable.')
    }
  }
}
