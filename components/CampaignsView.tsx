"use client"

import { useCallback, useEffect, useMemo, useState } from "react"
import {
    createCampaign,
    deleteCampaign,
    duplicateCampaign,
    fetchCampaign,
    fetchCampaigns,
    fetchSegments,
    previewCampaign,
    sendCampaign,
    updateCampaign,
} from "@/lib/api"
import type {
    CampaignScheduleType,
    CustomerSegment,
    SmsCampaign,
    SmsCampaignRecipient,
} from "@/lib/types"
import { IconCopy, IconTrash } from "./icons"

type ConfirmAction =
    | {
          type: "duplicate" | "delete"
          campaign: SmsCampaign
      }
    | {
          type: "send"
          campaignName: string
          recipientCount: number
      }
    | {
          type: "schedule"
          campaignName: string
          recipientCount: number
          whenLabel: string
      }

interface CampaignsViewProps {
    showToast: (msg: string) => void
    initialSegmentId?: string | null
    onConsumedInitialSegment?: () => void
}

type Mode = "list" | "compose" | "detail"

const DEFAULT_TEMPLATE =
    "Hi {{firstName}}! It's SoCal Solar Pro — ready for another solar panel cleaning? " +
    "Pick an open day here: {{scheduleUrl}} Reply STOP to opt out."

const FROM_NUMBER = "+18883567011"

function formatDate(value?: string | null) {
    if (!value) return "—"
    const d = new Date(value)
    if (Number.isNaN(d.getTime())) return "—"
    return d.toLocaleString("en-US", {
        month: "short",
        day: "numeric",
        hour: "numeric",
        minute: "2-digit",
    })
}

function formatPhonePretty(phone?: string | null) {
    const digits = String(phone || "").replace(/\D/g, "")
    if (digits.length === 11 && digits.startsWith("1")) {
        return `+1 (${digits.slice(1, 4)}) ${digits.slice(4, 7)}-${digits.slice(7)}`
    }
    if (digits.length === 10) {
        return `(${digits.slice(0, 3)}) ${digits.slice(3, 6)}-${digits.slice(6)}`
    }
    return phone || ""
}

function estimateSmsSegments(text: string) {
    const len = text.length
    if (len === 0) return 0
    if (len <= 160) return 1
    return Math.ceil(len / 153)
}

function statusLabel(status: string) {
    switch (status) {
        case "draft":
            return "Draft"
        case "scheduled":
            return "Scheduled"
        case "sending":
            return "Sending"
        case "sent":
            return "Sent"
        case "partial":
            return "Partial"
        case "failed":
            return "Failed"
        default:
            return status
    }
}

function toLocalInputValue(iso?: string | null) {
    if (!iso) return ""
    const d = new Date(iso)
    if (Number.isNaN(d.getTime())) return ""
    const pad = (n: number) => String(n).padStart(2, "0")
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`
}

function fromLocalInputValue(value: string) {
    if (!value) return null
    const d = new Date(value)
    if (Number.isNaN(d.getTime())) return null
    return d.toISOString()
}

function renderLocalPreview(template: string, sample?: {
    firstName?: string
    customerName?: string
    phone?: string
    body?: string
} | null) {
    if (sample?.body) return sample.body
    const firstName = sample?.firstName || "Alex"
    const fullName = sample?.customerName || "Alex Customer"
    return template
        .replace(/\{\{\s*firstName\s*\}\}/gi, firstName)
        .replace(/\{\{\s*fullName\s*\}\}/gi, fullName)
        .replace(
            /\{\{\s*scheduleUrl\s*\}\}/gi,
            "https://www.socalsolarpro.com/schedule?customer=preview"
        )
        .replace(/\{\{\s*city\s*\}\}/gi, "Riverside")
}

export default function CampaignsView({
    showToast,
    initialSegmentId = null,
    onConsumedInitialSegment,
}: CampaignsViewProps) {
    const [mode, setMode] = useState<Mode>("list")
    const [campaigns, setCampaigns] = useState<SmsCampaign[]>([])
    const [segments, setSegments] = useState<CustomerSegment[]>([])
    const [loading, setLoading] = useState(true)
    const [selectedId, setSelectedId] = useState<string | null>(null)
    const [detail, setDetail] = useState<SmsCampaign | null>(null)
    const [recipients, setRecipients] = useState<SmsCampaignRecipient[]>([])
    const [detailLoading, setDetailLoading] = useState(false)

    const [name, setName] = useState("")
    const [segmentId, setSegmentId] = useState("")
    const [message, setMessage] = useState(DEFAULT_TEMPLATE)
    const [scheduleType, setScheduleType] = useState<CampaignScheduleType>("immediate")
    const [scheduledLocal, setScheduledLocal] = useState("")
    const [preview, setPreview] = useState<Awaited<ReturnType<typeof previewCampaign>> | null>(
        null
    )
    const [previewing, setPreviewing] = useState(false)
    const [saving, setSaving] = useState(false)
    const [sending, setSending] = useState(false)
    const [draftId, setDraftId] = useState<string | null>(null)
    const [confirmAction, setConfirmAction] = useState<ConfirmAction | null>(null)
    const [actionBusy, setActionBusy] = useState(false)

    const loadList = useCallback(async () => {
        setLoading(true)
        try {
            const [campData, segData] = await Promise.all([fetchCampaigns(), fetchSegments()])
            setCampaigns(campData.campaigns)
            setSegments(segData.segments)
        } catch (err) {
            showToast(err instanceof Error ? err.message : "Failed to load campaigns")
        } finally {
            setLoading(false)
        }
    }, [showToast])

    useEffect(() => {
        loadList()
    }, [loadList])

    useEffect(() => {
        if (!initialSegmentId) return
        setSegmentId(initialSegmentId)
        setName("")
        setMessage(DEFAULT_TEMPLATE)
        setScheduleType("immediate")
        setScheduledLocal("")
        setPreview(null)
        setDraftId(null)
        setMode("compose")
        onConsumedInitialSegment?.()
    }, [initialSegmentId, onConsumedInitialSegment])

    useEffect(() => {
        if (mode !== "detail" || !selectedId) return
        let cancelled = false
        ;(async () => {
            setDetailLoading(true)
            try {
                const data = await fetchCampaign(selectedId)
                if (cancelled) return
                setDetail(data.campaign)
                setRecipients(data.recipients)
            } catch (err) {
                if (!cancelled) {
                    showToast(err instanceof Error ? err.message : "Failed to load campaign")
                }
            } finally {
                if (!cancelled) setDetailLoading(false)
            }
        })()
        return () => {
            cancelled = true
        }
    }, [mode, selectedId, showToast])

    // Live audience preview while composing
    useEffect(() => {
        if (mode !== "compose" || !segmentId) return
        const t = setTimeout(async () => {
            setPreviewing(true)
            try {
                const data = await previewCampaign({
                    segmentId,
                    messageTemplate: message,
                })
                setPreview(data)
            } catch {
                // silent while typing
            } finally {
                setPreviewing(false)
            }
        }, 450)
        return () => clearTimeout(t)
    }, [mode, segmentId, message])

    const selectedSegment = useMemo(
        () => segments.find((s) => s.id === segmentId) || null,
        [segments, segmentId]
    )

    const previewBody = useMemo(
        () => renderLocalPreview(message, preview?.samples?.[0] || null),
        [message, preview]
    )
    const previewPhone = preview?.samples?.[0]?.phone || "555-010-0000"
    const previewFrom = preview?.fromNumber || FROM_NUMBER

    const startCompose = () => {
        setDraftId(null)
        setName("")
        setSegmentId(segments[0]?.id || "")
        setMessage(DEFAULT_TEMPLATE)
        setScheduleType("immediate")
        setScheduledLocal("")
        setPreview(null)
        setMode("compose")
    }

    const openDetail = (id: string) => {
        setSelectedId(id)
        setMode("detail")
    }

    const schedulePayload = (activateSchedule: boolean) => {
        if (scheduleType === "immediate") {
            return {
                scheduleType: "immediate" as const,
                scheduledAt: null,
                activateSchedule: false,
            }
        }
        const iso = fromLocalInputValue(scheduledLocal)
        if (!iso) throw new Error("Pick a schedule date and time")
        return { scheduleType, scheduledAt: iso, activateSchedule }
    }

    const persistCampaign = async (activateSchedule: boolean) => {
        if (!segmentId) {
            showToast("Select a segment")
            return null
        }
        if (!name.trim()) {
            showToast("Give the campaign a name")
            return null
        }
        if (!message.trim()) {
            showToast("Message can’t be empty")
            return null
        }

        const schedule = schedulePayload(activateSchedule)
        if (draftId) {
            const result = await updateCampaign(draftId, {
                name: name.trim(),
                messageTemplate: message.trim(),
                ...schedule,
            })
            setDetail(result.campaign)
            return result.campaign
        }

        const result = await createCampaign({
            name: name.trim(),
            segmentId,
            messageTemplate: message.trim(),
            ...schedule,
        })
        setDraftId(result.campaign.id)
        setDetail(result.campaign)
        return result.campaign
    }

    const saveDraft = async () => {
        setSaving(true)
        try {
            const campaign = await persistCampaign(false)
            if (!campaign) return
            showToast(
                scheduleType === "immediate"
                    ? "Draft saved"
                    : "Draft saved — not scheduled yet"
            )
            await loadList()
        } catch (err) {
            showToast(err instanceof Error ? err.message : "Failed to save draft")
        } finally {
            setSaving(false)
        }
    }

    const handleScheduleOrSend = () => {
        if (!segmentId || !message.trim()) {
            showToast("Pick a segment and write a message first")
            return
        }
        const campaignName = name.trim() || "Untitled campaign"
        const recipientCount = preview?.recipientCount ?? 0

        if (scheduleType !== "immediate") {
            if (!scheduledLocal) {
                showToast("Pick a send time first")
                return
            }
            setConfirmAction({
                type: "schedule",
                campaignName,
                recipientCount,
                whenLabel: formatDate(fromLocalInputValue(scheduledLocal)),
            })
            return
        }

        setConfirmAction({
            type: "send",
            campaignName,
            recipientCount,
        })
    }

    const requestDuplicate = (campaign: SmsCampaign) => {
        setConfirmAction({ type: "duplicate", campaign })
    }

    const requestDelete = (campaign: SmsCampaign) => {
        if (campaign.status === "sending") return
        setConfirmAction({ type: "delete", campaign })
    }

    const closeConfirm = () => {
        if (actionBusy) return
        setConfirmAction(null)
    }

    const runConfirmedAction = async () => {
        if (!confirmAction || actionBusy) return
        const { type } = confirmAction
        setActionBusy(true)
        try {
            if (type === "duplicate") {
                const result = await duplicateCampaign(confirmAction.campaign.id)
                showToast(`Duplicated as “${result.campaign.name}”`)
                await loadList()
                setConfirmAction(null)
                setDraftId(result.campaign.id)
                setName(result.campaign.name)
                setSegmentId(result.campaign.segmentId || "")
                setMessage(result.campaign.messageTemplate || DEFAULT_TEMPLATE)
                setScheduleType("immediate")
                setScheduledLocal("")
                setPreview(null)
                setDetail(result.campaign)
                setSelectedId(result.campaign.id)
                setMode("compose")
            } else if (type === "delete") {
                const campaign = confirmAction.campaign
                await deleteCampaign(campaign.id)
                showToast("Campaign deleted")
                if (selectedId === campaign.id || draftId === campaign.id) {
                    setSelectedId(null)
                    setDraftId(null)
                    setDetail(null)
                    setMode("list")
                }
                setConfirmAction(null)
                await loadList()
            } else if (type === "schedule") {
                setSaving(true)
                const campaign = await persistCampaign(true)
                if (!campaign) return
                showToast(`Scheduled for ${formatDate(campaign.scheduledAt)}`)
                setConfirmAction(null)
                await loadList()
                setSelectedId(campaign.id)
                setMode("detail")
            } else if (type === "send") {
                setSending(true)
                let id = draftId
                if (!id) {
                    const campaign = await persistCampaign(false)
                    if (!campaign) return
                    id = campaign.id
                } else {
                    await updateCampaign(id, {
                        name: name.trim() || undefined,
                        messageTemplate: message.trim(),
                        scheduleType: "immediate",
                        scheduledAt: null,
                        activateSchedule: false,
                    }).catch(() => null)
                }

                const result = await sendCampaign(id)
                showToast(
                    `Campaign finished · ${result.sentCount} sent` +
                        (result.failedCount ? ` · ${result.failedCount} failed` : "")
                )
                setConfirmAction(null)
                await loadList()
                setSelectedId(id)
                setMode("detail")
            }
        } catch (err) {
            const fallback =
                type === "duplicate"
                    ? "Failed to duplicate"
                    : type === "delete"
                      ? "Failed to delete"
                      : type === "schedule"
                        ? "Failed to schedule"
                        : "Failed to send campaign"
            showToast(err instanceof Error ? err.message : fallback)
        } finally {
            setActionBusy(false)
            setSending(false)
            setSaving(false)
        }
    }

    const confirmTitle =
        confirmAction?.type === "duplicate"
            ? "Duplicate campaign?"
            : confirmAction?.type === "delete"
              ? "Delete campaign?"
              : confirmAction?.type === "schedule"
                ? "Schedule this campaign?"
                : confirmAction?.type === "send"
                  ? "Send this campaign?"
                  : ""

    const confirmBusyLabel =
        confirmAction?.type === "duplicate"
            ? "Duplicating campaign…"
            : confirmAction?.type === "delete"
              ? "Deleting campaign…"
              : confirmAction?.type === "schedule"
                ? "Scheduling campaign…"
                : confirmAction?.type === "send"
                  ? "Sending campaign…"
                  : "Working…"

    const confirmCta =
        confirmAction?.type === "duplicate"
            ? "Duplicate"
            : confirmAction?.type === "delete"
              ? "Delete"
              : confirmAction?.type === "schedule"
                ? "Confirm schedule"
                : "Send now"

    const confirmModal = confirmAction ? (
        <div
            className="campaigns-modal-overlay"
            onClick={closeConfirm}
            role="presentation"
        >
            <div
                className="campaigns-modal"
                role="dialog"
                aria-modal="true"
                aria-labelledby="campaigns-confirm-title"
                onClick={(e) => e.stopPropagation()}
            >
                {actionBusy ? (
                    <div className="campaigns-modal__loading">
                        <div className="spinner" />
                        <p>{confirmBusyLabel}</p>
                    </div>
                ) : (
                    <>
                        <h4 id="campaigns-confirm-title">{confirmTitle}</h4>
                        <p>
                            {confirmAction.type === "duplicate" ? (
                                <>
                                    Create a new draft from{" "}
                                    <strong>{confirmAction.campaign.name}</strong> with the same
                                    segment and message. The original stays as-is.
                                </>
                            ) : confirmAction.type === "delete" ? (
                                <>
                                    Permanently delete{" "}
                                    <strong>{confirmAction.campaign.name}</strong> and its delivery
                                    log. This cannot be undone.
                                </>
                            ) : confirmAction.type === "schedule" ? (
                                <>
                                    Schedule <strong>{confirmAction.campaignName}</strong> for{" "}
                                    <strong>{confirmAction.whenLabel}</strong>
                                    {confirmAction.recipientCount > 0
                                        ? ` · about ${confirmAction.recipientCount.toLocaleString()} recipient${confirmAction.recipientCount === 1 ? "" : "s"}`
                                        : ""}
                                    . Monthly campaigns re-check the live segment each run.
                                </>
                            ) : (
                                <>
                                    Send <strong>{confirmAction.campaignName}</strong> to{" "}
                                    <strong>
                                        {confirmAction.recipientCount.toLocaleString()} customer
                                        {confirmAction.recipientCount === 1 ? "" : "s"}
                                    </strong>{" "}
                                    now? This will text them immediately.
                                </>
                            )}
                        </p>
                        <div className="campaigns-modal__actions">
                            <button
                                type="button"
                                className="btn btn-ghost"
                                onClick={closeConfirm}
                            >
                                Cancel
                            </button>
                            <button
                                type="button"
                                className={
                                    confirmAction.type === "delete"
                                        ? "btn btn-primary campaigns-modal__danger"
                                        : "btn btn-primary"
                                }
                                onClick={() => void runConfirmedAction()}
                            >
                                {confirmCta}
                            </button>
                        </div>
                    </>
                )}
            </div>
        </div>
    ) : null

    if (mode === "compose") {
        return (
            <>
            <div className="campaigns-view">
                <div className="campaigns-compose panel">
                    <header className="campaigns-compose__header">
                        <div>
                            <button
                                type="button"
                                className="btn btn-ghost campaigns-back"
                                onClick={() => setMode("list")}
                            >
                                ← Campaigns
                            </button>
                            <h3>{draftId ? "Edit SMS campaign" : "New SMS campaign"}</h3>
                            <p>
                                Write the text, check the preview, then send now or schedule.
                            </p>
                        </div>
                    </header>

                    <div className="campaigns-compose__body">
                        <div className="campaigns-compose__form">
                            <div className="campaigns-compose__grid">
                                <label className="field">
                                    <span>Campaign name</span>
                                    <input
                                        type="text"
                                        value={name}
                                        onChange={(e) => setName(e.target.value)}
                                        placeholder="e.g. TEST_SEGMENT rebook push"
                                    />
                                </label>
                                <label className="field">
                                    <span>Segment</span>
                                    <select
                                        value={segmentId}
                                        onChange={(e) => setSegmentId(e.target.value)}
                                        disabled={!!draftId}
                                    >
                                        <option value="">Select a segment…</option>
                                        {segments.map((seg) => (
                                            <option key={seg.id} value={seg.id}>
                                                {seg.name}
                                                {seg.matchCount != null
                                                    ? ` (${seg.matchCount})`
                                                    : ""}
                                            </option>
                                        ))}
                                    </select>
                                </label>
                            </div>

                            {selectedSegment && (
                                <p className="campaigns-compose__segment-hint">
                                    Targeting <strong>{selectedSegment.name}</strong>
                                    {preview
                                        ? ` · ${preview.recipientCount.toLocaleString()} with phone`
                                        : selectedSegment.matchCount != null
                                          ? ` · ${selectedSegment.matchCount.toLocaleString()} in segment`
                                          : ""}
                                    {previewing ? " · updating…" : ""}
                                </p>
                            )}

                            <label className="field campaigns-compose__message">
                                <span>SMS message</span>
                                <textarea
                                    rows={5}
                                    value={message}
                                    onChange={(e) => setMessage(e.target.value)}
                                    placeholder="Write your campaign text…"
                                />
                                <div className="campaigns-compose__tokens">
                                    <span>Insert:</span>
                                    {[
                                        "{{firstName}}",
                                        "{{scheduleUrl}}",
                                        "{{fullName}}",
                                        "{{city}}",
                                    ].map((token) => (
                                        <button
                                            key={token}
                                            type="button"
                                            className="chip"
                                            onClick={() => setMessage((prev) => `${prev}${token}`)}
                                        >
                                            {token}
                                        </button>
                                    ))}
                                </div>
                                <span className="campaigns-compose__meta">
                                    {previewBody.length}/1600 · ~{estimateSmsSegments(previewBody)}{" "}
                                    segment
                                    {estimateSmsSegments(previewBody) === 1 ? "" : "s"} (after
                                    personalization)
                                </span>
                            </label>

                            <div className="campaigns-schedule">
                                <span className="campaigns-schedule__label">When to send</span>
                                <div className="campaigns-schedule__options">
                                    {(
                                        [
                                            ["immediate", "Send now"],
                                            ["once", "One-time schedule"],
                                            ["monthly", "Monthly"],
                                        ] as const
                                    ).map(([value, label]) => (
                                        <button
                                            key={value}
                                            type="button"
                                            className={`chip ${scheduleType === value ? "chip--active" : ""}`}
                                            onClick={() => {
                                                setScheduleType(value)
                                                if (value !== "immediate" && !scheduledLocal) {
                                                    const d = new Date(Date.now() + 60 * 60 * 1000)
                                                    setScheduledLocal(toLocalInputValue(d.toISOString()))
                                                }
                                            }}
                                        >
                                            {label}
                                        </button>
                                    ))}
                                </div>
                                {scheduleType !== "immediate" && (
                                    <label className="field campaigns-schedule__when">
                                        <span>
                                            {scheduleType === "monthly"
                                                ? "First send (then repeats monthly)"
                                                : "Send at"}
                                        </span>
                                        <input
                                            type="datetime-local"
                                            value={scheduledLocal}
                                            onChange={(e) => setScheduledLocal(e.target.value)}
                                        />
                                        <em>
                                            Times use your local timezone. Monthly campaigns re-pull
                                            the segment each month so new/removed customers adjust
                                            automatically.
                                        </em>
                                    </label>
                                )}
                            </div>

                            <div className="campaigns-compose__actions">
                                <button
                                    type="button"
                                    className="btn btn-secondary"
                                    disabled={saving || sending || actionBusy}
                                    onClick={saveDraft}
                                >
                                    {saving && scheduleType === "immediate"
                                        ? "Saving…"
                                        : "Save as draft"}
                                </button>
                                <button
                                    type="button"
                                    className="btn btn-primary"
                                    disabled={
                                        sending ||
                                        saving ||
                                        actionBusy ||
                                        !segmentId ||
                                        !message.trim()
                                    }
                                    onClick={handleScheduleOrSend}
                                >
                                    {scheduleType === "immediate"
                                        ? "Send campaign"
                                        : "Save and schedule"}
                                </button>
                            </div>
                        </div>

                        <aside className="campaigns-compose__preview-pane" aria-label="SMS preview">
                            <div className="campaigns-phone-preview">
                                <div className="campaigns-phone-preview__label">Preview</div>
                                <div className="campaigns-phone-preview__from">
                                    SoCal Solar Pro · {formatPhonePretty(previewFrom)}
                                </div>
                                <div className="campaigns-phone-preview__bubble">
                                    <p>{previewBody || "Your message will appear here…"}</p>
                                </div>
                                <div className="campaigns-phone-preview__to">
                                    To {formatPhonePretty(previewPhone)}
                                </div>
                            </div>
                        </aside>
                    </div>

                    {preview && (
                        <div className="campaigns-preview">
                            <div className="campaigns-preview__stats">
                                <div>
                                    <strong>{preview.recipientCount.toLocaleString()}</strong>
                                    <span>will be texted</span>
                                </div>
                                <div>
                                    <strong>{preview.skippedNoPhone.toLocaleString()}</strong>
                                    <span>skipped (no phone)</span>
                                </div>
                                {preview.capped && (
                                    <div>
                                        <strong>Cap {preview.maxRecipients}</strong>
                                        <span>per send for now</span>
                                    </div>
                                )}
                            </div>
                            <div className="campaigns-preview__list">
                                <h4>Recipients</h4>
                                {preview.recipientsPreview.map((c) => (
                                    <div key={c.id} className="campaigns-preview__row">
                                        <div>
                                            <strong>{c.fullName || "Unnamed"}</strong>
                                            <span>
                                                {[c.primaryCity, c.phone]
                                                    .filter(Boolean)
                                                    .join(" · ")}
                                            </span>
                                        </div>
                                    </div>
                                ))}
                            </div>
                        </div>
                    )}
                </div>
            </div>
            {confirmModal}
            </>
        )
    }

    if (mode === "detail" && selectedId) {
        return (
            <>
            <div className="campaigns-view">
                <div className="campaigns-detail panel">
                    <header className="campaigns-detail__header">
                        <div>
                            <button
                                type="button"
                                className="btn btn-ghost campaigns-back"
                                onClick={() => setMode("list")}
                            >
                                ← Campaigns
                            </button>
                            {detailLoading && !detail ? (
                                <p>Loading…</p>
                            ) : (
                                <>
                                    <h3>{detail?.name || "Campaign"}</h3>
                                    <p>
                                        {detail?.segmentName || "Segment"} ·{" "}
                                        <span
                                            className={`campaigns-status campaigns-status--${detail?.status}`}
                                        >
                                            {statusLabel(detail?.status || "")}
                                        </span>
                                        {detail?.scheduleType &&
                                            detail.scheduleType !== "immediate" && (
                                                <>
                                                    {" "}
                                                    · {detail.scheduleType}
                                                    {detail.scheduledAt
                                                        ? ` · next ${formatDate(detail.scheduledAt)}`
                                                        : ""}
                                                </>
                                            )}
                                    </p>
                                </>
                            )}
                        </div>
                        <div className="campaigns-detail__actions">
                            {detail && (
                                <button
                                    type="button"
                                    className="btn btn-secondary"
                                    disabled={actionBusy}
                                    onClick={() => requestDuplicate(detail)}
                                >
                                    Duplicate
                                </button>
                            )}
                            {(detail?.status === "draft" || detail?.status === "scheduled") && (
                                <button
                                    type="button"
                                    className="btn btn-primary"
                                    onClick={() => {
                                        if (!detail) return
                                        setDraftId(detail.id)
                                        setName(detail.name)
                                        setSegmentId(detail.segmentId || "")
                                        setMessage(detail.messageTemplate || DEFAULT_TEMPLATE)
                                        setScheduleType(detail.scheduleType || "immediate")
                                        setScheduledLocal(toLocalInputValue(detail.scheduledAt))
                                        setPreview(null)
                                        setMode("compose")
                                    }}
                                >
                                    Edit
                                </button>
                            )}
                            {detail && detail.status !== "sending" && (
                                <button
                                    type="button"
                                    className="btn btn-ghost messaging-delete"
                                    disabled={actionBusy}
                                    onClick={() => requestDelete(detail)}
                                >
                                    Delete
                                </button>
                            )}
                        </div>
                    </header>

                    {detail && (
                        <div className="campaigns-detail__stats campaigns-detail__stats--5">
                            <div>
                                <strong>{detail.recipientCount}</strong>
                                <span>Recipients</span>
                            </div>
                            <div>
                                <strong>{detail.sentCount}</strong>
                                <span>Sent</span>
                            </div>
                            <div>
                                <strong>{detail.convertedCount || 0}</strong>
                                <span>Booked</span>
                            </div>
                            <div>
                                <strong>
                                    {detail.sentCount
                                        ? `${Math.round(
                                              ((detail.convertedCount || 0) / detail.sentCount) * 100
                                          )}%`
                                        : "—"}
                                </strong>
                                <span>Convert rate</span>
                            </div>
                            <div>
                                <strong>{detail.failedCount}</strong>
                                <span>Failed</span>
                            </div>
                        </div>
                    )}

                    {detail?.messageTemplate && (
                        <div className="campaigns-detail__split">
                            <div className="campaigns-detail__message">
                                <h4>Message template</h4>
                                <p>{detail.messageTemplate}</p>
                                <span>
                                    Created {formatDate(detail.createdAt)}
                                    {detail.sentAt ? ` · Last sent ${formatDate(detail.sentAt)}` : ""}
                                    {detail.status === "scheduled" && detail.scheduledAt
                                        ? ` · Next ${formatDate(detail.scheduledAt)}`
                                        : ""}
                                </span>
                            </div>
                            <aside className="campaigns-phone-preview campaigns-phone-preview--detail">
                                <div className="campaigns-phone-preview__label">Preview</div>
                                <div className="campaigns-phone-preview__from">
                                    SoCal Solar Pro ·{" "}
                                    {formatPhonePretty(detail.fromNumber || FROM_NUMBER)}
                                </div>
                                <div className="campaigns-phone-preview__bubble">
                                    <p>
                                        {renderLocalPreview(detail.messageTemplate, {
                                            body: recipients.find((r) => r.status === "sent")?.body,
                                        })}
                                    </p>
                                </div>
                            </aside>
                        </div>
                    )}

                    <div className="campaigns-detail__recipients">
                        <h4>Delivery log</h4>
                        {detailLoading ? (
                            <div className="loading-state customers-loading">
                                <div className="spinner" />
                            </div>
                        ) : recipients.length === 0 ? (
                            <p className="customers-muted">
                                {detail?.status === "scheduled"
                                    ? `Scheduled for ${formatDate(detail.scheduledAt)} — waiting for the minute runner.`
                                    : detail?.status === "draft"
                                      ? "Not sent yet."
                                      : "No recipient rows recorded."}
                            </p>
                        ) : (
                            recipients.map((r) => (
                                <div key={r.id} className="campaigns-preview__row">
                                    <div>
                                        <strong>{r.customerName || "Unknown"}</strong>
                                        <span>
                                            {formatPhonePretty(r.phone) || r.phone}
                                            {r.converted && r.convertedScheduledDate
                                                ? ` · appt ${r.convertedScheduledDate}`
                                                : ""}
                                            {r.error ? ` · ${r.error}` : ""}
                                        </span>
                                    </div>
                                    <div className="campaigns-row__badges">
                                        <em
                                            className={`campaigns-status campaigns-status--${r.status}`}
                                        >
                                            {statusLabel(r.status)}
                                        </em>
                                        {r.status === "sent" || r.converted ? (
                                            <em
                                                className={`campaigns-status ${
                                                    r.converted
                                                        ? "campaigns-status--converted"
                                                        : "campaigns-status--no-booking"
                                                }`}
                                            >
                                                {r.converted ? "Booked" : "No booking"}
                                            </em>
                                        ) : null}
                                    </div>
                                </div>
                            ))
                        )}
                    </div>
                </div>
            </div>
            {confirmModal}
            </>
        )
    }

    return (
        <>
        <div className="campaigns-view">
            <div className="campaigns-topbar panel">
                <div>
                    <h3>SMS campaigns</h3>
                    <p>
                        Send now, schedule once, or repeat monthly to a live segment — one text per
                        person.
                    </p>
                </div>
                <button
                    type="button"
                    className="btn btn-primary"
                    onClick={startCompose}
                    disabled={!segments.length}
                >
                    New campaign
                </button>
            </div>

            {!segments.length && !loading && (
                <div className="panel customers-empty">
                    <p>Create a segment under Customers → Segments first, then come back here.</p>
                </div>
            )}

            <div className="campaigns-list panel">
                {loading && !campaigns.length ? (
                    <div className="loading-state customers-loading">
                        <div className="spinner" />
                        <p>Loading campaigns…</p>
                    </div>
                ) : campaigns.length === 0 ? (
                    <div className="customers-empty">
                        <p>No campaigns yet.</p>
                        <button
                            type="button"
                            className="btn btn-primary"
                            onClick={startCompose}
                            disabled={!segments.length}
                        >
                            Create SMS campaign
                        </button>
                    </div>
                ) : (
                    <div className="campaigns-list__rows">
                        {campaigns.map((campaign) => (
                            <div
                                key={campaign.id}
                                className="campaigns-row"
                                role="button"
                                tabIndex={0}
                                onClick={() => openDetail(campaign.id)}
                                onKeyDown={(e) => {
                                    if (e.key === "Enter" || e.key === " ") {
                                        e.preventDefault()
                                        openDetail(campaign.id)
                                    }
                                }}
                            >
                                <div className="campaigns-row__main">
                                    <strong>{campaign.name}</strong>
                                    <span>
                                        {campaign.segmentName || "Segment"}
                                        {campaign.scheduleType &&
                                        campaign.scheduleType !== "immediate"
                                            ? ` · ${campaign.scheduleType}`
                                            : ""}
                                        {" · "}
                                        {campaign.status === "scheduled"
                                            ? `next ${formatDate(campaign.scheduledAt)}`
                                            : formatDate(campaign.sentAt || campaign.createdAt)}
                                    </span>
                                </div>
                                <div className="campaigns-row__trail">
                                    <div
                                        className="campaigns-row__actions"
                                        onClick={(e) => e.stopPropagation()}
                                        onKeyDown={(e) => e.stopPropagation()}
                                    >
                                        <button
                                            type="button"
                                            className="campaigns-row__action"
                                            aria-label={`Duplicate ${campaign.name}`}
                                            title="Duplicate"
                                            disabled={actionBusy}
                                            onClick={() => requestDuplicate(campaign)}
                                        >
                                            <IconCopy />
                                        </button>
                                        {campaign.status !== "sending" && (
                                            <button
                                                type="button"
                                                className="campaigns-row__action campaigns-row__action--danger"
                                                aria-label={`Delete ${campaign.name}`}
                                                title="Delete"
                                                disabled={actionBusy}
                                                onClick={() => requestDelete(campaign)}
                                            >
                                                <IconTrash />
                                            </button>
                                        )}
                                    </div>
                                    <div className="campaigns-row__meta">
                                        <em
                                            className={`campaigns-status campaigns-status--${campaign.status}`}
                                        >
                                            {statusLabel(campaign.status)}
                                        </em>
                                        <span>
                                            {campaign.status === "draft" ||
                                            campaign.status === "scheduled"
                                                ? `${campaign.recipientCount} ready`
                                                : `${campaign.sentCount} sent` +
                                                  ((campaign.convertedCount || 0) > 0
                                                      ? ` · ${campaign.convertedCount} booked`
                                                      : "")}
                                        </span>
                                    </div>
                                </div>
                            </div>
                        ))}
                    </div>
                )}
            </div>
        </div>
        {confirmModal}
        </>
    )
}
