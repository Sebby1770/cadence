import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fetchOperational, subscribeOperational } from './remote'

const channel = vi.hoisted(() => ({
  on: vi.fn(),
  subscribe: vi.fn<(callback: (status: string) => void) => void>(),
}))
const from = vi.hoisted(() => vi.fn())
const removeChannel = vi.hoisted(() => vi.fn())
vi.mock('@/lib/supabase', () => ({
  getSupabase: () => ({ channel: () => channel, removeChannel, from }),
}))

describe('operational sync', () => {
  let page: EventTarget & { hidden: boolean }
  let network: { onLine: boolean }
  let browser: EventTarget
  let stop: (() => void) | undefined
  const advance = (ms: number) => vi.advanceTimersByTimeAsync(ms)

  beforeEach(() => {
    vi.useFakeTimers()
    vi.clearAllMocks()
    page = Object.assign(new EventTarget(), { hidden: false })
    browser = new EventTarget()
    network = { onLine: true }
    vi.stubGlobal('document', page)
    vi.stubGlobal('window', browser)
    vi.stubGlobal('navigator', network)
  })
  afterEach(() => {
    stop?.()
    vi.unstubAllGlobals()
    vi.useRealTimers()
  })

  it('keeps rosters readable on the previous schema but surfaces other clock read failures', async () => {
    let code = 'PGRST205'
    from.mockImplementation((table) => ({
      select: vi.fn().mockReturnThis(), eq: vi.fn().mockReturnThis(), order: vi.fn().mockReturnThis(),
      range: async () => ({ data: [], count: 0, error: table === 'time_entries' ? { code } : null }),
    }))
    const ops = await fetchOperational('test')
    expect(ops).toMatchObject({ clockUnavailable: true, timeEntries: [], shifts: [] })
    stop = subscribeOperational('test', vi.fn(), ops?.clockUnavailable)
    expect(channel.on.mock.calls.map((call) => call[1].table)).not.toContain('time_entries')
    code = '42501'
    await expect(fetchOperational('test')).rejects.toMatchObject({ code })
  })

  it('polls a stalled handshake and a failed channel, then switches back to events after reconnect', async () => {
    const refresh = vi.fn()
    stop = subscribeOperational('test', refresh)
    const status = channel.subscribe.mock.calls[0][0]
    await advance(30_300)
    expect(refresh).toHaveBeenCalledTimes(1)
    status('CHANNEL_ERROR')
    status('TIMED_OUT')
    await advance(30_000)
    expect(refresh).toHaveBeenCalledTimes(2)
    status('SUBSCRIBED')
    await advance(300)
    expect(refresh).toHaveBeenCalledTimes(3)
    await advance(60_000)
    expect(refresh).toHaveBeenCalledTimes(3)
    channel.on.mock.calls[0][2]()
    channel.on.mock.calls[1][2]()
    await advance(300)
    expect(refresh).toHaveBeenCalledTimes(4)
    status('CLOSED')
    await advance(30_300)
    expect(refresh).toHaveBeenCalledTimes(5)
  })

  it('pauses while hidden or offline, refreshes on recovery, and removes all work on teardown', async () => {
    const refresh = vi.fn()
    stop = subscribeOperational('test', refresh)
    const status = channel.subscribe.mock.calls[0][0]
    page.hidden = true
    page.dispatchEvent(new Event('visibilitychange'))
    await advance(60_000)
    page.hidden = false
    page.dispatchEvent(new Event('visibilitychange'))
    await advance(300)
    expect(refresh).toHaveBeenCalledTimes(1)
    network.onLine = false
    browser.dispatchEvent(new Event('offline'))
    await advance(60_000)
    expect(refresh).toHaveBeenCalledTimes(1)
    network.onLine = true
    browser.dispatchEvent(new Event('online'))
    await advance(300)
    expect(refresh).toHaveBeenCalledTimes(2)
    channel.on.mock.calls[0][2]()
    stop()
    expect(removeChannel).toHaveBeenCalledWith(channel)
    status('CHANNEL_ERROR')
    browser.dispatchEvent(new Event('online'))
    page.dispatchEvent(new Event('visibilitychange'))
    await advance(60_000)
    expect(refresh).toHaveBeenCalledTimes(2)
    expect(vi.getTimerCount()).toBe(0)
  })

  it('coalesces changes received while a refresh is in flight', async () => {
    let finish!: () => void
    const refresh = vi.fn().mockImplementationOnce(() => new Promise<void>((resolve) => { finish = resolve }))
    stop = subscribeOperational('test', refresh)
    channel.subscribe.mock.calls[0][0]('SUBSCRIBED')
    await advance(300)
    channel.on.mock.calls[0][2]()
    channel.on.mock.calls[1][2]()
    await advance(1000)
    expect(refresh).toHaveBeenCalledTimes(1)
    finish()
    await advance(300)
    expect(refresh).toHaveBeenCalledTimes(2)
  })
})
