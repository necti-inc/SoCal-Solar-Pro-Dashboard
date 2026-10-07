"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import {
    deleteMessagingThread,
    fetchMessagingThread,
    fetchMessagingThreads,
    fetchMessagingUnreadCount,
    replyMessagingThread,
} from "@/lib/api"
import type { SmsMessage, SmsThread } from "@/lib/types"
import { IconSearch, IconTrash } from "./icons"

interface MessagingViewProps {
    showToast: (msg: string) => void
    initialThreadId?: string | null
    onUnreadChange?: (count: number) => void
}

function formatTime(value?: string | null) {
    if (!value) return ""
    const d = new Date(value)
    if (Number.isNaN(d.getTime())) return ""
    const now = new Date()
    const sameDay =
        d.getFullYear() === now.getFullYear() &&
        d.getMonth() === now.getMonth() &&
        d.getDate() === now.getDate()
    if (sameDay) {
        return d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" })
    }
    return d.toLocaleDateString("en-US", {
        month: "short",
        day: "numeric",
        hour: "numeric",
        minute: "2-digit",
    })
}

function displayName(thread: SmsThread) {
    return thread.customerName || thread.phoneE164 || thread.phoneDigits || "Unknown"
}

function initials(thread: SmsThread) {
    const name = String(thread.customerName || "").trim()
    if (name) {
        const parts = name.split(/\s+/).filter(Boolean)
        if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase()
        return `${parts[0][0] || ""}${parts[1][0] || ""}`.toUpperCase()
    }
    const digits = thread.phoneDigits || thread.phoneE164 || "?"
    return digits.replace(/\D/g, "").slice(-2) || "?"
}

export default function MessagingView({
    showToast,
    initialThreadId = null,
    onUnreadChange,
}: MessagingViewProps) {
    const [searchInput, setSearchInput] = useState("")
    const [search, setSearch] = useState("")
    const [threads, setThreads] = useState<SmsThread[]>([])
    const [selectedId, setSelectedId] = useState<string | null>(initialThreadId)
    const [thread, setThread] = useState<SmsThread | null>(null)
    const [messages, setMessages] = useState<SmsMessage[]>([])
    const [loadingList, setLoadingList] = useState(true)
    const [loadingThread, setLoadingThread] = useState(false)
    const [reply, setReply] = useState("")
    const [sending, setSending] = useState(false)
    const [deleting, setDeleting] = useState(false)
    const bottomRef = useRef<HTMLDivElement>(null)

    useEffect(() => {
        const t = setTimeout(() => setSearch(searchInput.trim()), 250)
        return () => clearTimeout(t)
    }, [searchInput])

    const refreshUnread = useCallback(async () => {
        try {
            const data = await fetchMessagingUnreadCount()
            onUnreadChange?.(data.messages || 0)
        } catch {
            // non-blocking
        }
    }, [onUnreadChange])

    const loadThreads = useCallback(
        async (options?: { silent?: boolean }) => {
            if (!options?.silent) setLoadingList(true)
            try {
                const data = await fetchMessagingThreads({
                    search: search || undefined,
                    limit: 150,
                })
                setThreads(data.threads)
                setSelectedId((prev) => {
                    if (prev && data.threads.some((t) => t.id === prev)) return prev
                    if (initialThreadId && data.threads.some((t) => t.id === initialThreadId)) {
                        return initialThreadId
                    }
                    return prev || data.threads[0]?.id || null
                })
                await refreshUnread()
            } catch (err) {
                showToast(err instanceof Error ? err.message : "Failed to load messages")
            } finally {
                if (!options?.silent) setLoadingList(false)
            }
        },
        [search, showToast, refreshUnread, initialThreadId]
    )

    useEffect(() => {
        loadThreads()
    }, [loadThreads])

    useEffect(() => {
        if (!selectedId) {
            setThread(null)
            setMessages([])
            return
        }
        // Show list row immediately while messages load
        const fromList = threads.find((t) => t.id === selectedId) || null
        if (fromList) setThread(fromList)

        let cancelled = false
        ;(async () => {
            setLoadingThread(true)
            try {
                const data = await fetchMessagingThread(selectedId)
                if (cancelled) return
                setThread(data.thread)
                setMessages(data.messages)
                setThreads((prev) =>
                    prev.map((t) =>
                        t.id === selectedId ? { ...t, unreadCount: 0 } : t
                    )
                )
                await refreshUnread()
            } catch (err) {
                if (!cancelled) {
                    showToast(err instanceof Error ? err.message : "Failed to open conversation")
                }
            } finally {
                if (!cancelled) setLoadingThread(false)
            }
        })()
        return () => {
            cancelled = true
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps -- intentionally only refetch when selection changes
    }, [selectedId, showToast, refreshUnread])

    useEffect(() => {
        bottomRef.current?.scrollIntoView({ behavior: "smooth" })
    }, [messages.length, selectedId])

    useEffect(() => {
        const interval = setInterval(() => loadThreads({ silent: true }), 20000)
        return () => clearInterval(interval)
    }, [loadThreads])

    const handleSend = async () => {
        if (!selectedId || !reply.trim() || sending) return
        setSending(true)
        try {
            const result = await replyMessagingThread(selectedId, reply.trim())
            setMessages((prev) => [...prev, result.message])
            setThread(result.thread)
            setThreads((prev) => {
                const next = prev.map((t) =>
                    t.id === selectedId
                        ? {
                              ...t,
                              ...result.thread,
                              unreadCount: 0,
                          }
                        : t
                )
                next.sort((a, b) => {
                    const aMs = a.lastMessageAt ? Date.parse(a.lastMessageAt) : 0
                    const bMs = b.lastMessageAt ? Date.parse(b.lastMessageAt) : 0
                    return bMs - aMs
                })
                return next
            })
            setReply("")
            showToast("Reply sent")
        } catch (err) {
            showToast(err instanceof Error ? err.message : "Failed to send reply")
        } finally {
            setSending(false)
        }
    }

    const handleDelete = async () => {
        if (!selectedId || deleting) return
        const label = thread ? displayName(thread) : "this conversation"
        if (
            !window.confirm(
                `Delete conversation with ${label}? This removes the thread and its messages from Messages. If they text again, a new conversation will appear.`
            )
        ) {
            return
        }

        const deletedId = selectedId
        setDeleting(true)
        try {
            await deleteMessagingThread(deletedId)
            const remaining = threads.filter((t) => t.id !== deletedId)
            setThreads(remaining)
            setSelectedId(remaining[0]?.id || null)
            setThread(null)
            setMessages([])
            setReply("")
            await refreshUnread()
            showToast("Conversation deleted")
        } catch (err) {
            showToast(err instanceof Error ? err.message : "Failed to delete conversation")
        } finally {
            setDeleting(false)
        }
    }

    return (
        <div className="messaging-view">
            <aside className="messaging-list panel">
                <div className="messaging-list__toolbar">
                    <div className="search-input">
                        <IconSearch />
                        <input
                            type="search"
                            value={searchInput}
                            onChange={(e) => setSearchInput(e.target.value)}
                            placeholder="Search conversations…"
                            aria-label="Search conversations"
                        />
                    </div>
                </div>

                {loadingList && !threads.length ? (
                    <div className="loading-state customers-loading">
                        <div className="spinner" />
                        <p>Loading conversations…</p>
                    </div>
                ) : threads.length === 0 ? (
                    <div className="customers-empty">
                        <p>No conversations yet.</p>
                        <p>Send a schedule text from Customers, or wait for an inbound reply.</p>
                    </div>
                ) : (
                    <div className="messaging-list__rows">
                        {threads.map((item) => (
                            <button
                                key={item.id}
                                type="button"
                                className={[
                                    "messaging-row",
                                    selectedId === item.id ? "messaging-row--active" : "",
                                    item.unreadCount > 0 ? "messaging-row--unread" : "",
                                ]
                                    .filter(Boolean)
                                    .join(" ")}
                                onClick={() => setSelectedId(item.id)}
                            >
                                <span className="messaging-avatar" aria-hidden>
                                    {initials(item)}
                                </span>
                                <div className="messaging-row__main">
                                    <div className="messaging-row__top">
                                        <strong>{displayName(item)}</strong>
                                        <time>{formatTime(item.lastMessageAt)}</time>
                                    </div>
                                    <div className="messaging-row__bottom">
                                        <span>{item.lastMessagePreview || "No messages yet"}</span>
                                        {item.unreadCount > 0 && (
                                            <em className="messaging-unread">{item.unreadCount}</em>
                                        )}
                                    </div>
                                </div>
                            </button>
                        ))}
                    </div>
                )}
            </aside>

            <section className="messaging-thread panel">
                {!selectedId ? (
                    <div className="customers-empty">
                        <p>Select a conversation to view and reply.</p>
                    </div>
                ) : loadingThread && !messages.length ? (
                    <div className="loading-state customers-loading">
                        <div className="spinner" />
                        <p>Loading thread…</p>
                    </div>
                ) : (
                    <>
                        <header className="messaging-thread__header">
                            <div>
                                <h3>{thread ? displayName(thread) : "Conversation"}</h3>
                                <p>
                                    {thread?.phoneE164 || ""}
                                    {thread?.customerId ? " · Linked customer" : " · Unknown sender"}
                                </p>
                            </div>
                            <div className="messaging-thread__actions">
                                {thread?.scheduleUrl && (
                                    <a
                                        className="btn btn-secondary"
                                        href={thread.scheduleUrl}
                                        target="_blank"
                                        rel="noreferrer"
                                    >
                                        Open schedule
                                    </a>
                                )}
                                <button
                                    type="button"
                                    className="btn btn-ghost messaging-delete"
                                    onClick={handleDelete}
                                    disabled={deleting}
                                    title="Delete conversation"
                                >
                                    <IconTrash />
                                    {deleting ? "Deleting…" : "Delete"}
                                </button>
                            </div>
                        </header>

                        <div className="messaging-thread__messages">
                            {messages.length === 0 ? (
                                <p className="customers-muted">
                                    No messages in this thread yet. Send a reply below.
                                </p>
                            ) : (
                                messages.map((msg) => (
                                    <div
                                        key={msg.id}
                                        className={`messaging-bubble messaging-bubble--${msg.direction}`}
                                    >
                                        <p>{msg.body}</p>
                                        <span>
                                            {formatTime(msg.createdAt)}
                                            {msg.direction === "outbound" && msg.status
                                                ? ` · ${msg.status}`
                                                : ""}
                                        </span>
                                    </div>
                                ))
                            )}
                            <div ref={bottomRef} />
                        </div>

                        <div className="messaging-composer">
                            <textarea
                                rows={3}
                                value={reply}
                                onChange={(e) => setReply(e.target.value)}
                                placeholder="Type a reply… (e.g. pricing, scheduling help)"
                                onKeyDown={(e) => {
                                    if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
                                        e.preventDefault()
                                        handleSend()
                                    }
                                }}
                            />
                            <div className="messaging-composer__footer">
                                <span>⌘/Ctrl + Enter to send</span>
                                <button
                                    type="button"
                                    className="btn btn-primary"
                                    disabled={sending || !reply.trim()}
                                    onClick={handleSend}
                                >
                                    {sending ? "Sending…" : "Send reply"}
                                </button>
                            </div>
                        </div>
                    </>
                )}
            </section>
        </div>
    )
}
