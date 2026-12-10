"use client"

import { useCallback, useEffect, useMemo, useState } from "react"
import {
    fetchCustomerDetail,
    fetchCustomers,
    fetchCustomerSyncStatus,
    openMessagingThreadFromCustomer,
    refreshCustomerRollups,
    sendCustomerScheduleSms,
    syncCustomersData,
} from "@/lib/api"
import type { GdCustomer, GdInvoice, GdJob, IncomeSyncMeta, SegmentRules } from "@/lib/types"
import { IconCopy, IconSearch } from "./icons"
import SegmentsPanel from "./SegmentsPanel"

interface CustomersViewProps {
    showToast: (msg: string) => void
    onOpenMessages?: (threadId: string) => void
    onCreateCampaign?: (segmentId: string) => void
}

type DetailTab = "overview" | "jobs" | "invoices"
type CustomersMode = "roster" | "segments"

function formatMoney(value: number) {
    return new Intl.NumberFormat("en-US", {
        style: "currency",
        currency: "USD",
        maximumFractionDigits: 0,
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

function monthsSince(value?: string | null) {
    if (!value) return null
    const ms = Date.parse(value)
    if (!Number.isFinite(ms)) return null
    return Math.floor((Date.now() - ms) / (30 * 24 * 60 * 60 * 1000))
}

function formatRelativeMonths(value?: string | null) {
    const months = monthsSince(value)
    if (months == null) return null
    if (months < 1) return "<1 mo"
    if (months === 1) return "1 mo"
    return `${months} mo`
}

function customerSubtitle(customer: GdCustomer) {
    return (
        [customer.primaryCity || customer.primaryZip, customer.phone].filter(Boolean).join(" · ") ||
        customer.email ||
        "No contact info"
    )
}

function customerAddress(customer: GdCustomer) {
    return (
        [customer.primaryAddress, customer.primaryCity, customer.primaryZip]
            .filter(Boolean)
            .join(", ") || "No address on file"
    )
}

type SmsTemplateId = "schedule" | "reminder" | "checkin" | "followup"

function customerFirstName(customer: GdCustomer) {
    return (
        customer.firstName ||
        String(customer.fullName || "")
            .trim()
            .split(/\s+/)[0] ||
        "there"
    )
}

function buildSmsTemplate(customer: GdCustomer, templateId: SmsTemplateId) {
    const firstName = customerFirstName(customer)
    const link = customer.scheduleUrl
    const stop = "Reply STOP to opt out."

    switch (templateId) {
        case "reminder":
            return (
                `Hi ${firstName}, friendly reminder from SoCal Solar Pro — ` +
                `your solar panels may be due for a cleaning. Book a day here: ${link} ${stop}`
            )
        case "checkin":
            return (
                `Hi ${firstName}! Just checking in from SoCal Solar Pro. ` +
                `If you'd like us to come clean your panels, grab a day here: ${link} ${stop}`
            )
        case "followup":
            return (
                `Hi ${firstName}, following up from SoCal Solar Pro. ` +
                `Whenever you're ready for another cleaning, you can schedule here: ${link} ${stop}`
            )
        case "schedule":
        default:
            return (
                `Hi ${firstName}! It's SoCal Solar Pro — ready for another solar panel cleaning? ` +
                `Pick an open day here: ${link} ${stop}`
            )
    }
}

const SMS_TEMPLATES: { id: SmsTemplateId; label: string; hint: string }[] = [
    { id: "schedule", label: "Schedule", hint: "Rebook / book a day" },
    { id: "reminder", label: "Reminder", hint: "Due for cleaning" },
    { id: "checkin", label: "Check-in", hint: "Soft touch" },
    { id: "followup", label: "Follow-up", hint: "After no reply" },
]

function estimateSmsSegments(text: string) {
    const len = text.length
    if (len === 0) return 0
    if (len <= 160) return 1
    return Math.ceil(len / 153)
}

export default function CustomersView({
    showToast,
    onOpenMessages,
    onCreateCampaign,
}: CustomersViewProps) {
    const [mode, setMode] = useState<CustomersMode>("roster")
    const [searchInput, setSearchInput] = useState("")
    const [search, setSearch] = useState("")
    const [staleMonths, setStaleMonths] = useState<number | null>(6)
    const [segmentFilter, setSegmentFilter] = useState<SegmentRules | null>(null)
    const [activeSegmentName, setActiveSegmentName] = useState<string | null>(null)
    const [customers, setCustomers] = useState<GdCustomer[]>([])
    const [total, setTotal] = useState(0)
    const [dbTotal, setDbTotal] = useState(0)
    const [datedCount, setDatedCount] = useState(0)
    const [filterCounts, setFilterCounts] = useState({ all: 0, stale6: 0, stale12: 0 })
    const [loading, setLoading] = useState(true)
    const [syncing, setSyncing] = useState(false)
    const [customerSync, setCustomerSync] = useState<IncomeSyncMeta | null>(null)
    const [jobsSync, setJobsSync] = useState<IncomeSyncMeta | null>(null)
    const [selectedId, setSelectedId] = useState<string | null>(null)
    const [detailTab, setDetailTab] = useState<DetailTab>("overview")
    const [detail, setDetail] = useState<{
        customer: GdCustomer
        invoices: GdInvoice[]
        jobs: GdJob[]
    } | null>(null)
    const [detailLoading, setDetailLoading] = useState(false)
    const [smsMessage, setSmsMessage] = useState("")
    const [smsTemplateId, setSmsTemplateId] = useState<SmsTemplateId | "custom">("schedule")
    const [sendingSms, setSendingSms] = useState(false)

    useEffect(() => {
        const t = setTimeout(() => setSearch(searchInput.trim()), 280)
        return () => clearTimeout(t)
    }, [searchInput])

    const loadList = useCallback(
        async (options?: { silent?: boolean }) => {
            if (!options?.silent) setLoading(true)
            try {
                const [list, syncStatus] = await Promise.all([
                    fetchCustomers({
                        search: search || segmentFilter?.search || undefined,
                        staleMonths:
                            segmentFilter?.staleMonths != null
                                ? segmentFilter.staleMonths
                                : staleMonths ?? undefined,
                        invoiceStaleMonths: segmentFilter?.invoiceStaleMonths ?? undefined,
                        tags: segmentFilter?.tags?.length ? segmentFilter.tags : undefined,
                        tagsAny: segmentFilter?.tagsAny?.length
                            ? segmentFilter.tagsAny
                            : undefined,
                        hasPhone: segmentFilter?.hasPhone || undefined,
                        city: segmentFilter?.city || undefined,
                        minJobs: segmentFilter?.minJobs ?? undefined,
                        minInvoices: segmentFilter?.minInvoices ?? undefined,
                        limit: 500,
                    }),
                    fetchCustomerSyncStatus(),
                ])
                setCustomers(list.customers)
                setTotal(list.total)
                setDbTotal(list.dbTotal || list.total)
                setDatedCount(list.datedCount || 0)
                setFilterCounts(
                    list.filterCounts || {
                        all: list.total,
                        stale6: list.total,
                        stale12: list.total,
                    }
                )
                setCustomerSync(syncStatus.customers)
                setJobsSync(syncStatus.jobs)
                setSelectedId((prev) => {
                    if (prev && list.customers.some((c) => c.id === prev)) return prev
                    return list.customers[0]?.id || null
                })
                return list
            } catch (err) {
                showToast(err instanceof Error ? err.message : "Failed to load customers")
                return null
            } finally {
                if (!options?.silent) setLoading(false)
            }
        },
        [search, staleMonths, segmentFilter, showToast]
    )

    const applySegment = (rules: SegmentRules, segmentName?: string) => {
        setSegmentFilter(rules)
        setActiveSegmentName(segmentName || "Segment")
        if (rules.staleMonths != null) setStaleMonths(rules.staleMonths)
        else setStaleMonths(null)
        setMode("roster")
        showToast(`Showing “${segmentName || "segment"}” in Customers`)
    }

    const clearSegmentFilter = () => {
        setSegmentFilter(null)
        setActiveSegmentName(null)
        setStaleMonths(6)
    }

    useEffect(() => {
        loadList()
    }, [loadList])

    // One-time: rebuild last-service dates from invoices/jobs so 6+/12+ filters actually change
    useEffect(() => {
        let cancelled = false
        ;(async () => {
            try {
                await refreshCustomerRollups()
                if (!cancelled) await loadList({ silent: true })
            } catch {
                // Non-blocking — Full sync also refreshes rollups
            }
        })()
        return () => {
            cancelled = true
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [])

    useEffect(() => {
        if (!selectedId) {
            setDetail(null)
            setSmsMessage("")
            setSmsTemplateId("schedule")
            return
        }
        let cancelled = false
        ;(async () => {
            setDetailLoading(true)
            setDetailTab("overview")
            try {
                const data = await fetchCustomerDetail(selectedId)
                if (!cancelled) {
                    setDetail(data)
                    setSmsTemplateId("schedule")
                    setSmsMessage(buildSmsTemplate(data.customer, "schedule"))
                }
            } catch (err) {
                if (!cancelled) {
                    showToast(err instanceof Error ? err.message : "Failed to load customer")
                }
            } finally {
                if (!cancelled) setDetailLoading(false)
            }
        })()
        return () => {
            cancelled = true
        }
    }, [selectedId, showToast])

    const handleSync = async (mode: "full" | "incremental" = "incremental") => {
        setSyncing(true)
        try {
            const result = await syncCustomersData(mode)
            const custCount = result.customers?.customersUpserted ?? 0
            const jobCount = result.jobs?.jobsUpserted ?? 0
            showToast(
                result.jobsError
                    ? `Synced ${custCount} customers (jobs unavailable)`
                    : `Synced ${custCount} customers · ${jobCount} jobs`
            )
            await loadList({ silent: true })
        } catch (err) {
            showToast(err instanceof Error ? err.message : "Sync failed")
        } finally {
            setSyncing(false)
        }
    }

    const copyScheduleLink = async (url: string) => {
        try {
            await navigator.clipboard.writeText(url)
            showToast("Schedule link copied")
        } catch {
            showToast("Could not copy link")
        }
    }

    const handleSendSms = async () => {
        const customer = detail?.customer || selected
        if (!customer?.id || sendingSms) return
        if (!customer.phone) {
            showToast("This customer needs a phone number")
            return
        }
        if (!smsMessage.trim()) {
            showToast("Message can’t be empty")
            return
        }

        setSendingSms(true)
        try {
            const result = await sendCustomerScheduleSms(customer.id, {
                message: smsMessage.trim(),
                phone: customer.phone,
            })
            showToast(`Text sent to ${result.sms.to}`)
            setDetail((prev) =>
                prev
                    ? { ...prev, customer: { ...prev.customer, ...result.customer } }
                    : prev
            )
            setCustomers((prev) =>
                prev.map((c) =>
                    c.id === customer.id ? { ...c, ...result.customer } : c
                )
            )
        } catch (err) {
            showToast(err instanceof Error ? err.message : "Failed to send text")
        } finally {
            setSendingSms(false)
        }
    }

    const selected = useMemo(
        () => customers.find((c) => c.id === selectedId) || detail?.customer || null,
        [customers, selectedId, detail]
    )

    const lastSyncLabel = customerSync?.lastSyncAt
        ? `Full roster synced ${formatDate(customerSync.lastSyncAt)}`
        : dbTotal > 0
          ? `${dbTotal.toLocaleString()} from invoices — run Full sync to pull every GorillaDesk customer`
          : "Not synced yet — run Full sync"

    const filterOptions = [
        { id: 6 as number | null, label: "6+ months", count: filterCounts.stale6 },
        { id: 12 as number | null, label: "12+ months", count: filterCounts.stale12 },
        { id: null as number | null, label: "All", count: filterCounts.all },
    ]

    return (
        <div className="customers-view">
            <div className="customers-modebar panel">
                <div className="customers-modebar__tabs" role="tablist" aria-label="Customers sections">
                    <button
                        type="button"
                        className={`customers-mode ${mode === "roster" ? "customers-mode--active" : ""}`}
                        onClick={() => setMode("roster")}
                    >
                        Customers
                    </button>
                    <button
                        type="button"
                        className={`customers-mode ${mode === "segments" ? "customers-mode--active" : ""}`}
                        onClick={() => setMode("segments")}
                    >
                        Segments
                    </button>
                </div>
                <p className="customers-modebar__hint">
                    {mode === "segments"
                        ? "Build audiences by tags, last service, and invoice date for future SMS campaigns."
                        : "Synced GorillaDesk roster — text schedule links and open message threads."}
                </p>
            </div>

            {mode === "segments" ? (
                <SegmentsPanel
                    showToast={showToast}
                    onViewCustomers={applySegment}
                    onCreateCampaign={onCreateCampaign}
                />
            ) : (
                <>
            <div className="customers-topbar panel">
                <div className="customers-topbar__left">
                    <div className="search-input customers-search">
                        <IconSearch />
                        <input
                            type="search"
                            value={searchInput}
                            onChange={(e) => setSearchInput(e.target.value)}
                            placeholder="Search name, phone, city, address…"
                            aria-label="Search customers"
                        />
                    </div>
                    <div className="customers-filters" role="tablist" aria-label="Service recency">
                        {filterOptions.map((opt) => (
                            <button
                                key={String(opt.id)}
                                type="button"
                                className={`chip ${!segmentFilter && staleMonths === opt.id ? "chip--active" : ""}`}
                                onClick={() => {
                                    setSegmentFilter(null)
                                    setActiveSegmentName(null)
                                    setStaleMonths(opt.id)
                                }}
                            >
                                {opt.label}
                                <span className="customers-filter-count">{opt.count}</span>
                            </button>
                        ))}
                    </div>
                    {activeSegmentName && (
                        <button
                            type="button"
                            className="chip chip--active customers-segment-chip"
                            onClick={clearSegmentFilter}
                            title="Clear segment filter"
                        >
                            Segment: {activeSegmentName}
                            <span aria-hidden>×</span>
                        </button>
                    )}
                </div>
                <div className="customers-topbar__right">
                    <div className="customers-topbar__meta">
                        <p className="customers-sync-meta" title={jobsSync?.lastSyncAt || ""}>
                            {loading && !customers.length
                                ? "Loading…"
                                : `${total.toLocaleString()} shown · ${dbTotal.toLocaleString()} in DB`}
                            <span>· {lastSyncLabel}</span>
                        </p>
                        {datedCount === 0 && dbTotal > 0 && (
                            <p className="customers-sync-warn">
                                Service dates missing — run Full sync so 6+/12+ filters separate
                            </p>
                        )}
                    </div>
                    <button
                        type="button"
                        className="btn btn-ghost"
                        disabled={syncing}
                        onClick={() => handleSync("incremental")}
                    >
                        {syncing ? "Syncing…" : "Sync"}
                    </button>
                    <button
                        type="button"
                        className="btn btn-primary"
                        disabled={syncing}
                        onClick={() => handleSync("full")}
                    >
                        {syncing ? "Working…" : "Full sync"}
                    </button>
                </div>
            </div>

            <div className="customers-layout">
                <section className="customers-list panel" aria-label="Customer list">
                    {loading && !customers.length ? (
                        <div className="loading-state customers-loading">
                            <div className="spinner" />
                            <p>Loading customers…</p>
                        </div>
                    ) : customers.length === 0 ? (
                        <div className="customers-empty">
                            <p>No customers match this filter.</p>
                            <button
                                type="button"
                                className="btn btn-primary"
                                disabled={syncing}
                                onClick={() => handleSync("full")}
                            >
                                Run full sync
                            </button>
                        </div>
                    ) : (
                        <>
                            {loading && (
                                <div className="customers-list__refreshing">Updating…</div>
                            )}
                            {customers.map((customer) => {
                                const relative = formatRelativeMonths(customer.lastServiceDate)
                                const months = monthsSince(customer.lastServiceDate)
                                return (
                                    <button
                                        key={customer.id}
                                        type="button"
                                        className={`customers-row ${selectedId === customer.id ? "customers-row--active" : ""}`}
                                        onClick={() => setSelectedId(customer.id)}
                                    >
                                        <div className="customers-row__main">
                                            <strong>{customer.fullName || "Unnamed"}</strong>
                                            <span>{customerSubtitle(customer)}</span>
                                        </div>
                                        <div className="customers-row__meta">
                                            {relative ? (
                                                <span
                                                    className={`customers-pill ${months != null && months >= 6 ? "customers-pill--stale" : ""}`}
                                                >
                                                    {relative}
                                                </span>
                                            ) : (
                                                <span className="customers-pill customers-pill--muted">
                                                    No date
                                                </span>
                                            )}
                                        </div>
                                    </button>
                                )
                            })}
                            {total > customers.length && (
                                <p className="customers-list__more">
                                    Showing {customers.length} of {total}. Narrow search to find more.
                                </p>
                            )}
                        </>
                    )}
                </section>

                <section className="customers-detail panel" aria-label="Customer details">
                    {!selectedId ? (
                        <div className="customers-empty">
                            <p>Select a customer to view history and copy a schedule link.</p>
                        </div>
                    ) : detailLoading && !detail ? (
                        <div className="loading-state customers-loading">
                            <div className="spinner" />
                            <p>Loading customer…</p>
                        </div>
                    ) : (
                        <>
                            <div className="customers-detail__header">
                                <div>
                                    <h3>{(detail?.customer || selected)?.fullName || "Customer"}</h3>
                                    <p>{customerAddress(detail?.customer || selected!)}</p>
                                </div>
                                <div className="customers-detail__actions">
                                    <button
                                        type="button"
                                        className="btn btn-primary"
                                        onClick={() =>
                                            copyScheduleLink(
                                                (detail?.customer || selected)!.scheduleUrl
                                            )
                                        }
                                    >
                                        <IconCopy />
                                        Copy schedule link
                                    </button>
                                    <a
                                        className="btn btn-secondary customers-detail__open"
                                        href={(detail?.customer || selected)!.scheduleUrl}
                                        target="_blank"
                                        rel="noreferrer"
                                    >
                                        Open schedule
                                    </a>
                                    {onOpenMessages && (detail?.customer || selected)?.phone && (
                                        <button
                                            type="button"
                                            className="btn btn-secondary"
                                            onClick={async () => {
                                                const c = detail?.customer || selected
                                                if (!c) return
                                                try {
                                                    const result =
                                                        await openMessagingThreadFromCustomer(c.id)
                                                    onOpenMessages(result.threadId)
                                                } catch (err) {
                                                    showToast(
                                                        err instanceof Error
                                                            ? err.message
                                                            : "Could not open messages"
                                                    )
                                                }
                                            }}
                                        >
                                            Open messages
                                        </button>
                                    )}
                                </div>
                            </div>

                            <div className="customers-stats">
                                <div>
                                    <span>Paid</span>
                                    <strong>
                                        {formatMoney(detail?.customer.totalPaid ?? selected?.totalPaid ?? 0)}
                                    </strong>
                                </div>
                                <div>
                                    <span>Due</span>
                                    <strong>
                                        {formatMoney(detail?.customer.totalDue ?? selected?.totalDue ?? 0)}
                                    </strong>
                                </div>
                                <div>
                                    <span>Invoices</span>
                                    <strong>
                                        {detail?.customer.invoiceCount ?? selected?.invoiceCount ?? 0}
                                    </strong>
                                </div>
                                <div>
                                    <span>Jobs</span>
                                    <strong>
                                        {detail?.customer.jobCount ?? selected?.jobCount ?? 0}
                                    </strong>
                                </div>
                            </div>

                            <div className="customers-detail-tabs" role="tablist">
                                {(
                                    [
                                        { id: "overview", label: "Overview" },
                                        {
                                            id: "jobs",
                                            label: `Jobs${detail ? ` (${detail.jobs.length})` : ""}`,
                                        },
                                        {
                                            id: "invoices",
                                            label: `Invoices${detail ? ` (${detail.invoices.length})` : ""}`,
                                        },
                                    ] as const
                                ).map((tab) => (
                                    <button
                                        key={tab.id}
                                        type="button"
                                        role="tab"
                                        aria-selected={detailTab === tab.id}
                                        className={`customers-detail-tabs__btn ${detailTab === tab.id ? "customers-detail-tabs__btn--active" : ""}`}
                                        onClick={() => setDetailTab(tab.id)}
                                    >
                                        {tab.label}
                                    </button>
                                ))}
                            </div>

                            {detailLoading && (
                                <p className="customers-detail__loading">Refreshing details…</p>
                            )}

                            {detailTab === "overview" && (
                                <div className="customers-overview">
                                    <div className="customers-contact">
                                        <p>
                                            <span>Phone</span>
                                            {(detail?.customer || selected)?.phone ? (
                                                <a
                                                    href={`tel:${(detail?.customer || selected)?.phone}`}
                                                >
                                                    {(detail?.customer || selected)?.phone}
                                                </a>
                                            ) : (
                                                "—"
                                            )}
                                        </p>
                                        <p>
                                            <span>Email</span>
                                            {(detail?.customer || selected)?.email || "—"}
                                        </p>
                                        <p>
                                            <span>Last service</span>
                                            {formatDate(
                                                (detail?.customer || selected)?.lastServiceDate
                                            )}
                                        </p>
                                        <p>
                                            <span>Account</span>
                                            {(detail?.customer || selected)?.accountNumber || "—"}
                                        </p>
                                    </div>
                                    {!!(detail?.customer || selected)?.tags?.length && (
                                        <div className="customers-tags">
                                            {(detail?.customer || selected)!.tags.map((tag) => (
                                                <span key={tag} className="customers-tag">
                                                    {tag.replace(/_/g, " ")}
                                                </span>
                                            ))}
                                        </div>
                                    )}
                                    {(detail?.customer || selected)?.profileUrl && (
                                        <a
                                            className="customers-gd-link"
                                            href={(detail?.customer || selected)!.profileUrl}
                                            target="_blank"
                                            rel="noreferrer"
                                        >
                                            Open in GorillaDesk ↗
                                        </a>
                                    )}

                                    <div className="customers-sms">
                                        <div className="customers-sms__header">
                                            <div>
                                                <h4>Send schedule text</h4>
                                                <p>
                                                    From +1 (888) 356-7011 ·{" "}
                                                    {(detail?.customer || selected)?.phone ||
                                                        "No phone"}
                                                </p>
                                            </div>
                                            {(detail?.customer || selected)?.lastScheduleSmsAt && (
                                                <span className="customers-sms__sent">
                                                    Last sent{" "}
                                                    {formatDate(
                                                        (detail?.customer || selected)
                                                            ?.lastScheduleSmsAt
                                                    )}
                                                </span>
                                            )}
                                        </div>

                                        <div className="customers-sms__templates" role="group" aria-label="Message templates">
                                            {SMS_TEMPLATES.map((template) => (
                                                <button
                                                    key={template.id}
                                                    type="button"
                                                    className={`customers-sms__template ${smsTemplateId === template.id ? "customers-sms__template--active" : ""}`}
                                                    disabled={!detail?.customer && !selected}
                                                    onClick={() => {
                                                        const c = detail?.customer || selected
                                                        if (!c) return
                                                        setSmsTemplateId(template.id)
                                                        setSmsMessage(buildSmsTemplate(c, template.id))
                                                    }}
                                                >
                                                    <strong>{template.label}</strong>
                                                    <span>{template.hint}</span>
                                                </button>
                                            ))}
                                        </div>

                                        <div className="customers-sms__compose">
                                            <label className="customers-sms__label" htmlFor="customer-sms-message">
                                                Edit message
                                            </label>
                                            <textarea
                                                id="customer-sms-message"
                                                className="customers-sms__input"
                                                rows={4}
                                                value={smsMessage}
                                                onChange={(e) => {
                                                    setSmsMessage(e.target.value)
                                                    setSmsTemplateId("custom")
                                                }}
                                                placeholder="Write or pick a template…"
                                            />
                                        </div>

                                        <div className="customers-sms__preview-wrap">
                                            <p className="customers-sms__label">Preview</p>
                                            <div className="customers-sms__preview" aria-live="polite">
                                                <div className="customers-sms__preview-meta">
                                                    SoCal Solar Pro · +1 (888) 356-7011
                                                </div>
                                                <div className="customers-sms__bubble">
                                                    {smsMessage.trim()
                                                        ? smsMessage
                                                        : "Your message preview will show here."}
                                                </div>
                                                <div className="customers-sms__preview-to">
                                                    To {(detail?.customer || selected)?.phone || "—"}
                                                </div>
                                            </div>
                                        </div>

                                        <div className="customers-sms__footer">
                                            <span>
                                                {smsMessage.length}/1600 · ~{estimateSmsSegments(smsMessage)}{" "}
                                                segment{estimateSmsSegments(smsMessage) === 1 ? "" : "s"}
                                            </span>
                                            <div className="customers-sms__actions">
                                                <button
                                                    type="button"
                                                    className="btn btn-ghost"
                                                    disabled={!detail?.customer && !selected}
                                                    onClick={() => {
                                                        const c = detail?.customer || selected
                                                        if (!c) return
                                                        setSmsTemplateId("schedule")
                                                        setSmsMessage(buildSmsTemplate(c, "schedule"))
                                                    }}
                                                >
                                                    Reset
                                                </button>
                                                <button
                                                    type="button"
                                                    className="btn btn-primary"
                                                    disabled={
                                                        sendingSms ||
                                                        !smsMessage.trim() ||
                                                        !(detail?.customer || selected)?.phone
                                                    }
                                                    onClick={handleSendSms}
                                                >
                                                    {sendingSms ? "Sending…" : "Send text"}
                                                </button>
                                            </div>
                                        </div>
                                    </div>
                                </div>
                            )}

                            {detailTab === "jobs" && (
                                <div className="customers-section">
                                    {!detail || detail.jobs.length === 0 ? (
                                        <p className="customers-muted">
                                            No jobs synced yet. Run Full sync to pull job history.
                                        </p>
                                    ) : (
                                        <ul className="customers-timeline">
                                            {detail.jobs.map((job) => (
                                                <li key={job.id}>
                                                    <div>
                                                        <strong>{formatDate(job.date)}</strong>
                                                        <span>
                                                            {job.serviceName || "Job"}
                                                            {job.status ? ` · ${job.status}` : ""}
                                                        </span>
                                                    </div>
                                                    {(job.locationCity || job.locationAddress) && (
                                                        <em>
                                                            {[job.locationAddress, job.locationCity]
                                                                .filter(Boolean)
                                                                .join(", ")}
                                                        </em>
                                                    )}
                                                </li>
                                            ))}
                                        </ul>
                                    )}
                                </div>
                            )}

                            {detailTab === "invoices" && (
                                <div className="customers-section">
                                    {!detail || detail.invoices.length === 0 ? (
                                        <p className="customers-muted">
                                            No invoices for this customer yet. Sync Income if needed.
                                        </p>
                                    ) : (
                                        <ul className="customers-timeline">
                                            {detail.invoices.map((inv) => (
                                                <li key={inv.id}>
                                                    <div>
                                                        <strong>
                                                            {formatDate(inv.date)} ·{" "}
                                                            {formatMoney(inv.total)}
                                                        </strong>
                                                        <span>
                                                            #{inv.number || inv.id.slice(0, 6)} ·{" "}
                                                            {inv.status}
                                                            {inv.locationCity
                                                                ? ` · ${inv.locationCity}`
                                                                : ""}
                                                        </span>
                                                    </div>
                                                </li>
                                            ))}
                                        </ul>
                                    )}
                                </div>
                            )}
                        </>
                    )}
                </section>
            </div>
                </>
            )}
        </div>
    )
}
