import { Fragment, useEffect, useMemo, useRef, useState } from 'react'
import { ArrowLeft, Building2, Check, Clock, MessagesSquare, Search, Send, Store, Users } from 'lucide-react'
import { format, isToday, isYesterday, parseISO } from 'date-fns'
import { useStore } from '@/store/useStore'
import { useIsMobile } from '@/hooks/useMediaQuery'
import { getEmployee } from '@/data/selectors'
import { cn } from '@/lib/utils'
import { Avatar, AvatarStack, Button } from '@/components/ui'

const conversationKinds = {
  group: { icon: Users, color: 'bg-purple-100 text-purple-900 dark:bg-purple-950 dark:text-purple-200' },
  store: { icon: Store, color: 'bg-sky-100 text-sky-900 dark:bg-sky-950 dark:text-sky-200' },
  department: { icon: Building2, color: 'bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-200' },
  shift: { icon: Clock, color: 'bg-teal-100 text-teal-900 dark:bg-teal-950 dark:text-teal-200' },
}

function conversationDay(date: Date) {
  if (isToday(date)) return 'Today'
  if (isYesterday(date)) return 'Yesterday'
  return format(date, 'EEE, MMM d, yyyy')
}

export default function Messages() {
  const isMobile = useIsMobile()
  const threads = useStore((s) => s.threads)
  const currentUserId = useStore((s) => s.currentUserId)
  const sendMessage = useStore((s) => s.sendMessage)
  const readThread = useStore((s) => s.readThread)
  const [activeId, setActiveId] = useState<string | null>(null)
  const [query, setQuery] = useState('')
  const [unreadOnly, setUnreadOnly] = useState(false)
  const [drafts, setDrafts] = useState<Record<string, string>>({})
  const scrollRef = useRef<HTMLDivElement>(null)
  const active = threads.find((t) => t.id === activeId) ?? (isMobile ? undefined : threads[0])
  const draft = active ? (drafts[active.id] ?? '') : ''
  const filtered = useMemo(() => {
    const term = query.trim().toLowerCase()
    return threads.filter((thread) => {
      if (unreadOnly && !thread.unread) return false
      return thread.name.toLowerCase().includes(term)
    })
  }, [threads, query, unreadOnly])

  useEffect(() => {
    if (active?.unread) readThread(active.id)
  }, [active?.id, active?.unread, readThread])

  useEffect(() => {
    const scroll = scrollRef.current
    if (scroll) scroll.scrollTop = scroll.scrollHeight
  }, [active?.messages.length, active?.id, isMobile])

  function send() {
    if (!draft.trim() || !active) return
    sendMessage(active.id, draft.trim())
    setDrafts((all) => ({ ...all, [active.id]: '' }))
  }

  return (
    <div className="mx-auto flex h-[calc(100dvh-10.5rem)] min-h-[330px] w-full max-w-[1400px] overflow-hidden rounded-2xl border border-border bg-card shadow-card lg:h-[calc(100dvh-8.5rem)]">
      {(!isMobile || !active) && (
        <section
          aria-label="Conversations"
          className="flex w-full min-w-0 flex-col md:w-[36%] md:min-w-[300px] md:max-w-[370px] md:shrink-0 md:border-r md:border-border"
        >
          <div className="space-y-4 p-4">
            <div className="flex items-center justify-between gap-2">
              <h1 className="text-2xl font-bold tracking-tight">Messages</h1>
              <button
                aria-pressed={unreadOnly}
                onClick={() => setUnreadOnly(!unreadOnly)}
                className={cn(
                  'inline-flex min-h-9 shrink-0 items-center gap-1 rounded-lg border px-3 text-sm font-semibold focus-ring',
                  unreadOnly
                    ? 'border-primary bg-primary text-primary-foreground'
                    : 'border-input hover:bg-secondary',
                )}
              >
                {unreadOnly && <Check size={15} aria-hidden />} Unread
              </button>
            </div>
            <label className="flex h-11 items-center gap-2 rounded-lg border border-input bg-background px-3 focus-within:ring-2 focus-within:ring-ring">
              <Search className="shrink-0 text-muted-foreground" aria-hidden size={18} />
              <input
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                type="search"
                aria-label="Search conversations"
                placeholder="Search conversations"
                className="h-full w-full min-w-0 bg-transparent text-base outline-none placeholder:text-muted-foreground"
              />
            </label>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-3">
            {filtered.map((thread) => {
              const group = thread.kind === 'direct' ? null : conversationKinds[thread.kind]
              const last = thread.messages[thread.messages.length - 1]
              const lastTime = last && parseISO(last.createdAt)
              const author = last?.senderId === currentUserId ? 'You' : getEmployee(last?.senderId)?.firstName
              const selected = thread.id === active?.id
              return (
                <button
                  key={thread.id}
                  onClick={() => setActiveId(thread.id)}
                  aria-current={selected ? 'true' : undefined}
                  className={cn(
                    'flex w-full items-center gap-3 rounded-xl px-3 py-4 text-left transition-colors focus-ring',
                    selected ? 'bg-primary/10' : 'hover:bg-secondary/70',
                  )}
                >
                  {group ? (
                    <span
                      className={cn('grid h-10 w-10 shrink-0 place-items-center rounded-xl', group.color)}
                    >
                      <group.icon size={21} aria-hidden />
                    </span>
                  ) : (
                    <Avatar name={thread.name} />
                  )}
                  <span className="min-w-0 flex-1">
                    <span className="flex items-baseline justify-between gap-2">
                      <span
                        className={cn(
                          'line-clamp-2 text-base font-bold leading-tight tracking-tight [overflow-wrap:anywhere]',
                          selected && 'text-primary',
                        )}
                      >
                        {thread.name}
                      </span>
                      {lastTime && (
                        <time
                          dateTime={last.createdAt}
                          className="shrink-0 text-xs font-medium text-muted-foreground tabular"
                        >
                          {format(lastTime, isToday(lastTime) ? 'h:mm a' : 'MMM d')}
                        </time>
                      )}
                    </span>
                    <span className="mt-1 flex items-center justify-between gap-2">
                      <span
                        className={cn(
                          'truncate text-sm',
                          thread.unread ? 'font-semibold text-foreground' : 'text-muted-foreground',
                        )}
                      >
                        {last ? [author, last.body].filter(Boolean).join(': ') : 'No messages yet'}
                      </span>
                      {thread.unread > 0 && (
                        <span className="grid h-5 min-w-5 shrink-0 place-items-center rounded-full bg-primary px-1.5 text-xs font-bold text-primary-foreground">
                          {thread.unread}
                        </span>
                      )}
                    </span>
                  </span>
                </button>
              )
            })}
            {!filtered.length && (
              <p role="status" className="px-4 py-8 text-center text-sm text-muted-foreground">
                {!threads.length
                  ? 'No conversations yet.'
                  : query.trim()
                    ? 'No matching conversations.'
                    : 'No unread conversations.'}
              </p>
            )}
          </div>
        </section>
      )}

      {active ? (
        <section aria-label={active.name} className="flex min-w-0 flex-1 flex-col">
          <div className="flex items-center gap-3 border-b border-border p-4 sm:px-6">
            {isMobile && (
              <button
                onClick={() => setActiveId(null)}
                aria-label="All conversations"
                className="grid h-10 w-10 shrink-0 place-items-center rounded-lg hover:bg-secondary focus-ring"
              >
                <ArrowLeft size={20} />
              </button>
            )}
            <div className="min-w-0 flex-1">
              <h2 className="truncate text-lg font-bold tracking-tight">{active.name}</h2>
              <p className="text-sm text-muted-foreground">
                <span className="capitalize">{active.kind}</span> · {active.participantIds.length} people
              </p>
            </div>
            <AvatarStack
              names={active.participantIds.map((id) => getEmployee(id)?.name ?? '?')}
              max={isMobile ? 2 : 4}
            />
          </div>
          <div
            ref={scrollRef}
            role="log"
            aria-label="Messages"
            className="min-h-0 flex-1 space-y-5 overflow-y-auto bg-background/45 p-4 sm:p-6"
          >
            {active.messages.map((message, index) => {
              const mine = message.senderId === currentUserId
              const sender = getEmployee(message.senderId)
              const sent = parseISO(message.createdAt)
              const previous = active.messages[index - 1]
              const newDay = !previous || parseISO(previous.createdAt).toDateString() !== sent.toDateString()
              return (
                <Fragment key={message.id}>
                  {newDay && (
                    <div className="flex items-center gap-4 text-sm font-semibold text-muted-foreground before:h-px before:flex-1 before:bg-border after:h-px after:flex-1 after:bg-border">
                      {conversationDay(sent)}
                    </div>
                  )}
                  <div className={cn('flex items-start gap-2.5', mine && 'justify-end')}>
                    {!mine && sender && <Avatar name={sender.name} size="sm" />}
                    <div className="min-w-0 max-w-[85%] sm:max-w-[76%]">
                      <p
                        className={cn(
                          'mb-1 flex items-center gap-2 px-1 text-xs text-muted-foreground',
                          mine && 'justify-end',
                        )}
                      >
                        <span className="text-sm font-semibold text-foreground">
                          {mine ? 'You' : (sender?.firstName ?? 'Team member')}
                        </span>
                        <time dateTime={message.createdAt} className="tabular">
                          {format(sent, 'h:mm a')}
                        </time>
                      </p>
                      <div
                        className={cn(
                          'whitespace-pre-wrap rounded-2xl px-4 py-2.5 text-base leading-relaxed [overflow-wrap:anywhere]',
                          mine
                            ? 'rounded-tr-md bg-primary text-primary-foreground'
                            : 'rounded-tl-md border border-border bg-card',
                        )}
                      >
                        {message.body}
                      </div>
                    </div>
                  </div>
                </Fragment>
              )
            })}
            {!active.messages.length && (
              <p className="py-8 text-center text-base text-muted-foreground">No messages yet.</p>
            )}
          </div>

          <form
            className="flex items-end gap-2 border-t border-border p-3 sm:p-4"
            onSubmit={(event) => {
              event.preventDefault()
              send()
            }}
          >
            <textarea
              rows={1}
              value={draft}
              onChange={(event) => setDrafts({ ...drafts, [active.id]: event.target.value })}
              onKeyDown={(event) => {
                if (event.key !== 'Enter' || event.shiftKey || event.nativeEvent.isComposing) return
                event.preventDefault()
                send()
              }}
              placeholder={`Message ${active.name}…`}
              aria-label={`Message ${active.name}`}
              className="max-h-36 min-h-12 min-w-0 flex-1 resize-none rounded-xl border border-input bg-background px-3.5 py-3 text-base leading-5 placeholder:text-muted-foreground focus-ring [field-sizing:content]"
            />
            <Button
              type="submit"
              size="icon"
              className="h-12 w-12 shrink-0"
              disabled={!draft.trim()}
              aria-label="Send"
            >
              <Send size={19} />
            </Button>
          </form>
        </section>
      ) : (
        !isMobile && (
          <div className="grid flex-1 place-content-center justify-items-center gap-3 text-muted-foreground">
            <MessagesSquare size={34} />
            <p>Select a conversation</p>
          </div>
        )
      )}
    </div>
  )
}
