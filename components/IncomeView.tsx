"use client"

import { useCallback, useEffect, useMemo, useState } from "react"
import {
    fetchIncomeInvoices,
    fetchIncomeSummary,
    fetchIncomeTags,
    syncIncomeData,
} from "@/lib/api"
import type { GdInvoice, IncomeSummary, IncomeSyncMeta } from "@/lib/types"
import { IconSearch } from "./icons"

type RangeKey = "30d" | "90d" | "ytd" | "12m" | "3y" | "all"

const STATUS_OPTIONS = [
    { id: "all", label: "All statuses" },
    { id: "paid", label: "Paid" },
    { id: "sent", label: "Sent" },
    { id: "partial,partial_paid,paid_partially", label: "Partial" },
    { id: "draft", label: "Draft" },
    { id: "void,write_off,failed", label: "Void / write-off" },
]

const RANGE_OPTIONS: { id: RangeKey; label: string }[] = [
    { id: "30d", label: "30 days" },
    { id: "90d", label: "90 days" },
    { id: "ytd", label: "YTD" },
    { id: "12m", label: "12 months" },
    { id: "3y", label: "3 years" },
    { id: "all", label: "All time" },
]

function formatMoney(value: number) {
    return new Intl.NumberFormat("en-US", {
        style: "currency",
        currency: "USD",
        maximumFractionDigits: 0,
    }).format(value || 0)
}

function formatMoneyExact(value: number) {
    return new Intl.NumberFormat("en-US", {
        style: "currency",
        currency: "USD",
    }).format(value || 0)
}

function formatDate(value?: string | null) {
    if (!value) return "—"
    const d = new Date(value)
    if (Number.isNaN(d.getTime())) return "—"
    return d.toLocaleDateString("en-US", {
        month: "short",
        day: "numeric",
        year: "numeric",
    })
}

function formatMonth(month: string) {
    const [y, m] = month.split("-")
    const d = new Date(Number(y), Number(m) - 1, 1)
    return d.toLocaleDateString("en-US", { month: "short", year: "2-digit" })
}

function startOfRange(range: RangeKey): string | null {
    const now = new Date()
    if (range === "all") return null
    if (range === "ytd") return `${now.getFullYear()}-01-01T00:00:00.000Z`
    const d = new Date(now)
    if (range === "30d") d.setDate(d.getDate() - 30)
    if (range === "90d") d.setDate(d.getDate() - 90)
    if (range === "12m") d.setFullYear(d.getFullYear() - 1)
    if (range === "3y") d.setFullYear(d.getFullYear() - 3)
    return d.toISOString()
}

function statusTone(status: string) {
    const s = status.toLowerCase()
    if (s === "paid") return "paid"
    if (s === "sent") return "sent"
    if (s.includes("partial")) return "partial"
    if (s === "draft") return "draft"
    return "other"
}

function formatTagLabel(tag: string) {
    return tag.replace(/_/g, " ")
}

interface IncomeViewProps {
    showToast: (msg: string) => void
}

export default function IncomeView({ showToast }: IncomeViewProps) {
    const [range, setRange] = useState<RangeKey>("12m")
    const [status, setStatus] = useState("all")
    const [search, setSearch] = useState("")
    const [searchInput, setSearchInput] = useState("")
    const [selectedTags, setSelectedTags] = useState<string[]>([])
    const [allTags, setAllTags] = useState<string[]>([])
    const [summary, setSummary] = useState<IncomeSummary | null>(null)
    const [invoices, setInvoices] = useState<GdInvoice[]>([])
    const [total, setTotal] = useState(0)
    const [sync, setSync] = useState<IncomeSyncMeta | null>(null)
    const [loading, setLoading] = useState(true)
    const [syncing, setSyncing] = useState(false)
    const [tagQuery, setTagQuery] = useState("")
    const [tagsOpen, setTagsOpen] = useState(false)

    useEffect(() => {
        if (typeof window === "undefined") return
        const mq = window.matchMedia("(min-width: 901px)")
        const syncOpen = () => setTagsOpen(mq.matches)
        syncOpen()
        mq.addEventListener("change", syncOpen)
        return () => mq.removeEventListener("change", syncOpen)
    }, [])

    const filters = useMemo(
        () => ({
            tags: selectedTags,
            search,
            status,
            dateFrom: startOfRange(range),
            dateTo: null as string | null,
        }),
        [selectedTags, search, status, range]
    )

    const load = useCallback(async () => {
        setLoading(true)
        try {
            const [summaryRes, invoiceRes, tags] = await Promise.all([
                fetchIncomeSummary(filters),
                fetchIncomeInvoices({ ...filters, limit: 100, offset: 0 }),
                fetchIncomeTags(),
            ])
            setSummary(summaryRes.summary)
            setSync(summaryRes.sync)
            setInvoices(invoiceRes.invoices)
            setTotal(invoiceRes.total)
            setAllTags(tags)
        } catch (err) {
            if (err instanceof Error && err.message === "UNAUTHORIZED") throw err
            showToast("Could not load income data")
        } finally {
            setLoading(false)
        }
    }, [filters, showToast])

    useEffect(() => {
        load().catch(() => {})
    }, [load])

    // First visit: pull ~3 years once so the income DB is seeded
    useEffect(() => {
        if (loading || syncing) return
        if (sync?.lastFullSyncAt) return
        let cancelled = false
        ;(async () => {
            setSyncing(true)
            try {
                const result = await syncIncomeData("full")
                if (cancelled) return
                setSync(result.sync)
                showToast(
                    `Imported ${result.invoicesUpserted} invoices from GorillaDesk`
                )
                await load()
            } catch (err) {
                if (!cancelled) {
                    showToast(err instanceof Error ? err.message : "Initial sync failed")
                }
            } finally {
                if (!cancelled) setSyncing(false)
            }
        })()
        return () => {
            cancelled = true
        }
        // intentionally only when sync meta first loads empty
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [loading, sync?.lastFullSyncAt])

    useEffect(() => {
        const timer = setTimeout(() => setSearch(searchInput.trim()), 250)
        return () => clearTimeout(timer)
    }, [searchInput])

    const runSync = async (mode: "auto" | "full" | "incremental") => {
        setSyncing(true)
        try {
            const result = await syncIncomeData(mode)
            setSync(result.sync)
            const added = result.invoicesUpserted
            showToast(
                added > 0
                    ? `Synced ${added} invoice${added === 1 ? "" : "s"} from GorillaDesk`
                    : "Income data is up to date"
            )
            await load()
        } catch (err) {
            showToast(err instanceof Error ? err.message : "Sync failed")
        } finally {
            setSyncing(false)
        }
    }

    const toggleTag = (tag: string) => {
        setSelectedTags((prev) =>
            prev.includes(tag) ? prev.filter((t) => t !== tag) : [...prev, tag]
        )
    }

    const visibleTags = useMemo(() => {
        const q = tagQuery.trim().toLowerCase()
        const sorted = [...allTags].sort((a, b) => a.localeCompare(b))
        if (!q) return sorted
        return sorted.filter((tag) => tag.toLowerCase().includes(q))
    }, [allTags, tagQuery])

    const maxMonthRevenue = Math.max(...(summary?.byMonth.map((m) => m.revenue) || [0]), 1)
    const topTags = (summary?.byTag || []).slice(0, 8)

    const renderInvoiceTags = (inv: GdInvoice, limit = 4) => (
        <div className="income-inline-tags">
            {(inv.customerTags || []).slice(0, limit).map((tag) => (
                <button
                    key={tag}
                    className={`chip chip--xs ${selectedTags.includes(tag) ? "chip--active" : ""}`}
                    onClick={() => toggleTag(tag)}
                >
                    {formatTagLabel(tag)}
                </button>
            ))}
            {(inv.customerTags || []).length > limit && (
                <span className="income-more-tags">+{inv.customerTags.length - limit}</span>
            )}
        </div>
    )

    return (
        <div className="income-view">
            <div className="income-hero panel">
                <div className="income-hero__copy">
                    <p className="income-hero__eyebrow">GorillaDesk income</p>
                    <h2 className="income-hero__title">Revenue & tags</h2>
                    <p className="income-hero__sub">
                        Filter by customer tag, search invoices, and review paid vs outstanding.
                    </p>
                </div>
                <div className="income-hero__actions">
                    <div className="income-sync-meta">
                        {sync?.lastSyncAt ? (
                            <>
                                <span>Last sync</span>
                                <strong>{formatDate(sync.lastSyncAt)}</strong>
                            </>
                        ) : (
                            <span>Not synced yet — tap Full sync to import ~3 years</span>
                        )}
                    </div>
                    <div className="income-hero__btns">
                        <button
                            className="btn btn-ghost"
                            onClick={() => runSync("incremental")}
                            disabled={syncing}
                        >
                            {syncing ? "Syncing…" : "Sync"}
                        </button>
                        <button
                            className="btn btn-primary"
                            onClick={() => runSync("full")}
                            disabled={syncing}
                        >
                            {syncing ? "Working…" : "Full sync"}
                        </button>
                    </div>
                </div>
            </div>

            {loading && !summary ? (
                <div className="loading-state">
                    <div className="spinner" />
                    <p>Loading income…</p>
                </div>
            ) : summary ? (
                <div className="stats-grid income-stats">
                    <div className="stat-tile">
                        <div className="stat-tile__accent" style={{ background: "#16A34A" }} />
                        <div className="stat-tile__content">
                            <span className="stat-tile__label">Paid revenue</span>
                            <span className="stat-tile__value">{formatMoney(summary.revenue)}</span>
                            <span className="stat-tile__hint">{summary.paidCount} paid invoices</span>
                        </div>
                    </div>
                    <div className="stat-tile">
                        <div className="stat-tile__accent" style={{ background: "#F59E0B" }} />
                        <div className="stat-tile__content">
                            <span className="stat-tile__label">Outstanding</span>
                            <span className="stat-tile__value">
                                {formatMoney(summary.outstanding)}
                            </span>
                            <span className="stat-tile__hint">Still due on open invoices</span>
                        </div>
                    </div>
                    <div className="stat-tile">
                        <div className="stat-tile__accent" style={{ background: "#068DD4" }} />
                        <div className="stat-tile__content">
                            <span className="stat-tile__label">Invoices</span>
                            <span className="stat-tile__value">{summary.invoiceCount}</span>
                            <span className="stat-tile__hint">Matching current filters</span>
                        </div>
                    </div>
                    <div className="stat-tile">
                        <div className="stat-tile__accent" style={{ background: "#7C3AED" }} />
                        <div className="stat-tile__content">
                            <span className="stat-tile__label">Customers</span>
                            <span className="stat-tile__value">{summary.customerCount}</span>
                            <span className="stat-tile__hint">With invoices in range</span>
                        </div>
                    </div>
                </div>
            ) : null}

            <div className="income-controls">
                <div className="toolbar income-toolbar">
                    <div className="search-input">
                        <IconSearch />
                        <input
                            type="search"
                            placeholder="Search name, invoice #, city…"
                            value={searchInput}
                            onChange={(e) => setSearchInput(e.target.value)}
                        />
                    </div>
                    <select
                        className="income-select"
                        value={status}
                        onChange={(e) => setStatus(e.target.value)}
                        aria-label="Invoice status"
                    >
                        {STATUS_OPTIONS.map((opt) => (
                            <option key={opt.id} value={opt.id}>
                                {opt.label}
                            </option>
                        ))}
                    </select>
                </div>

                <div className="income-range" role="tablist" aria-label="Date range">
                    {RANGE_OPTIONS.map((opt) => (
                        <button
                            key={opt.id}
                            className={`chip ${range === opt.id ? "chip--active" : ""}`}
                            onClick={() => setRange(opt.id)}
                        >
                            {opt.label}
                        </button>
                    ))}
                </div>

                <div className={`income-tags-panel panel ${tagsOpen ? "is-open" : ""}`}>
                    <div className="income-tags-panel__head">
                        <button
                            type="button"
                            className="income-tags-toggle"
                            onClick={() => setTagsOpen((open) => !open)}
                            aria-expanded={tagsOpen}
                        >
                            <h3 className="panel__title" style={{ marginBottom: 0 }}>
                                Customer tags
                            </h3>
                            <span className="income-tags-toggle__meta">
                                {selectedTags.length > 0
                                    ? `${selectedTags.length} selected`
                                    : `${allTags.length} tags`}
                                <span className="income-tags-toggle__chevron" aria-hidden>
                                    {tagsOpen ? "▴" : "▾"}
                                </span>
                            </span>
                        </button>
                        <div className="income-tags-panel__tools">
                            <input
                                type="search"
                                className="income-tag-search"
                                placeholder="Find a tag…"
                                value={tagQuery}
                                onChange={(e) => setTagQuery(e.target.value)}
                            />
                            {selectedTags.length > 0 && (
                                <button
                                    className="btn-ghost income-clear-tags"
                                    onClick={() => setSelectedTags([])}
                                >
                                    Clear
                                </button>
                            )}
                        </div>
                    </div>
                    {selectedTags.length > 0 && (
                        <div className="income-selected-tags">
                            {selectedTags.map((tag) => (
                                <button
                                    key={tag}
                                    className="chip chip--tag chip--active"
                                    onClick={() => toggleTag(tag)}
                                >
                                    {formatTagLabel(tag)} ×
                                </button>
                            ))}
                        </div>
                    )}
                    <div className="income-tags">
                        {visibleTags.length === 0 ? (
                            <p className="income-empty-hint">
                                {allTags.length === 0
                                    ? "Tags appear after the first sync."
                                    : "No tags match that search."}
                            </p>
                        ) : (
                            visibleTags.map((tag) => (
                                <button
                                    key={tag}
                                    className={`chip chip--tag ${selectedTags.includes(tag) ? "chip--active" : ""}`}
                                    onClick={() => toggleTag(tag)}
                                >
                                    {formatTagLabel(tag)}
                                </button>
                            ))
                        )}
                    </div>
                </div>
            </div>

            {loading && !summary ? null : summary ? (
                <>
                    <div className="income-grid">
                        <div className="panel">
                            <h2 className="panel__title">Monthly revenue</h2>
                            {summary.byMonth.length === 0 ? (
                                <p className="income-empty-hint">No invoices in this range.</p>
                            ) : (
                                <div className="bar-list">
                                    {summary.byMonth.map((row) => {
                                        const pct = (row.revenue / maxMonthRevenue) * 100
                                        return (
                                            <div key={row.month} className="bar-row">
                                                <div className="bar-row__header">
                                                    <span className="bar-row__label">
                                                        {formatMonth(row.month)}
                                                    </span>
                                                    <span className="bar-row__count">
                                                        {formatMoney(row.revenue)}
                                                    </span>
                                                </div>
                                                <div className="bar-track">
                                                    <div
                                                        className="bar-fill bar-fill--brand"
                                                        style={{ width: `${pct}%` }}
                                                    />
                                                </div>
                                                <div className="income-month-meta">
                                                    {row.invoices} invoice
                                                    {row.invoices === 1 ? "" : "s"}
                                                    {row.outstanding > 0
                                                        ? ` · ${formatMoney(row.outstanding)} due`
                                                        : ""}
                                                </div>
                                            </div>
                                        )
                                    })}
                                </div>
                            )}
                        </div>

                        <div className="panel">
                            <h2 className="panel__title">Top tags by revenue</h2>
                            {topTags.length === 0 ? (
                                <p className="income-empty-hint">
                                    No tagged revenue in this filter set.
                                </p>
                            ) : (
                                <div className="bar-list">
                                    {topTags.map((row) => {
                                        const max = topTags[0]?.revenue || 1
                                        const pct = (row.revenue / max) * 100
                                        return (
                                            <button
                                                key={row.tag}
                                                className="income-tag-row"
                                                onClick={() => toggleTag(row.tag)}
                                            >
                                                <div className="bar-row__header">
                                                    <span className="bar-row__label">
                                                        {formatTagLabel(row.tag)}
                                                    </span>
                                                    <span className="bar-row__count">
                                                        {formatMoney(row.revenue)}
                                                    </span>
                                                </div>
                                                <div className="bar-track">
                                                    <div
                                                        className="bar-fill"
                                                        style={{
                                                            width: `${pct}%`,
                                                            background: "#0D9488",
                                                        }}
                                                    />
                                                </div>
                                                <div className="income-month-meta">
                                                    {row.invoices} invoices
                                                    {selectedTags.includes(row.tag)
                                                        ? " · filtering"
                                                        : " · click to filter"}
                                                </div>
                                            </button>
                                        )
                                    })}
                                </div>
                            )}
                        </div>
                    </div>

                    <div className="panel income-table-panel">
                        <div className="income-table-panel__head">
                            <h2 className="panel__title" style={{ marginBottom: 0 }}>
                                Invoices
                            </h2>
                            <span className="income-table-count">
                                Showing {invoices.length} of {total}
                            </span>
                        </div>

                        {invoices.length === 0 ? (
                            <div className="empty-state" style={{ padding: "40px 16px" }}>
                                <h3>No invoices match</h3>
                                <p>Try clearing tags, widening the date range, or running a sync.</p>
                            </div>
                        ) : (
                            <>
                                <div className="income-card-list">
                                    {invoices.map((inv) => (
                                        <article key={inv.id} className="income-card">
                                            <div className="income-card__top">
                                                <div>
                                                    <div className="income-cust-name">
                                                        {inv.customerName || "Customer"}
                                                    </div>
                                                    <div className="income-cust-meta">
                                                        {formatDate(inv.date)} · #{inv.number}
                                                    </div>
                                                </div>
                                                <span
                                                    className={`income-status income-status--${statusTone(inv.status)}`}
                                                >
                                                    {inv.status || "—"}
                                                </span>
                                            </div>
                                            <div className="income-card__service">
                                                {inv.items?.[0]?.name ||
                                                    [inv.locationCity, inv.locationZip]
                                                        .filter(Boolean)
                                                        .join(", ") ||
                                                    "—"}
                                            </div>
                                            {renderInvoiceTags(inv, 3)}
                                            <div className="income-card__money">
                                                <div>
                                                    <span>Paid</span>
                                                    <strong>{formatMoneyExact(inv.amountPaid)}</strong>
                                                </div>
                                                <div>
                                                    <span>Due</span>
                                                    <strong
                                                        className={
                                                            inv.amountDue > 0
                                                                ? "income-card__due"
                                                                : undefined
                                                        }
                                                    >
                                                        {formatMoneyExact(inv.amountDue)}
                                                    </strong>
                                                </div>
                                            </div>
                                        </article>
                                    ))}
                                </div>

                                <div className="income-table-wrap">
                                    <table className="income-table">
                                        <thead>
                                            <tr>
                                                <th>Date</th>
                                                <th>Invoice</th>
                                                <th>Customer</th>
                                                <th>Tags</th>
                                                <th>Status</th>
                                                <th className="num">Paid</th>
                                                <th className="num">Due</th>
                                            </tr>
                                        </thead>
                                        <tbody>
                                            {invoices.map((inv) => (
                                                <tr key={inv.id}>
                                                    <td>{formatDate(inv.date)}</td>
                                                    <td>
                                                        <div className="income-inv-num">
                                                            #{inv.number}
                                                        </div>
                                                        <div className="income-inv-item">
                                                            {inv.items?.[0]?.name ||
                                                                inv.locationCity ||
                                                                "—"}
                                                        </div>
                                                    </td>
                                                    <td>
                                                        <div className="income-cust-name">
                                                            {inv.customerName || "—"}
                                                        </div>
                                                        <div className="income-cust-meta">
                                                            {[inv.locationCity, inv.locationZip]
                                                                .filter(Boolean)
                                                                .join(" · ") ||
                                                                inv.customerEmail ||
                                                                inv.customerPhone ||
                                                                "—"}
                                                        </div>
                                                    </td>
                                                    <td>{renderInvoiceTags(inv)}</td>
                                                    <td>
                                                        <span
                                                            className={`income-status income-status--${statusTone(inv.status)}`}
                                                        >
                                                            {inv.status || "—"}
                                                        </span>
                                                    </td>
                                                    <td className="num">
                                                        {formatMoneyExact(inv.amountPaid)}
                                                    </td>
                                                    <td className="num">
                                                        {formatMoneyExact(inv.amountDue)}
                                                    </td>
                                                </tr>
                                            ))}
                                        </tbody>
                                    </table>
                                </div>
                            </>
                        )}
                    </div>
                </>
            ) : null}
        </div>
    )
}
