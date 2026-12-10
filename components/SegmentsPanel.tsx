"use client"

import { useCallback, useEffect, useMemo, useState } from "react"
import {
    createSegment,
    deleteSegment,
    fetchCustomerTags,
    fetchSegmentCustomers,
    fetchSegments,
    previewSegment,
} from "@/lib/api"
import type { CustomerSegment, GdCustomer, SegmentRules } from "@/lib/types"

interface SegmentsPanelProps {
    showToast: (msg: string) => void
    onViewCustomers: (rules: SegmentRules, segmentName?: string) => void
    onCreateCampaign?: (segmentId: string) => void
}

const EMPTY_RULES: SegmentRules = {
    tags: [],
    tagsAny: [],
    staleMonths: 6,
    invoiceStaleMonths: null,
    hasPhone: true,
    search: "",
    city: "",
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

function describeRules(rules: SegmentRules) {
    const parts: string[] = []
    if (rules.staleMonths) parts.push(`Last service ${rules.staleMonths}+ mo`)
    if (rules.invoiceStaleMonths) parts.push(`Last invoice ${rules.invoiceStaleMonths}+ mo`)
    if (rules.tags?.length) parts.push(`Tags: ${rules.tags.join(", ")}`)
    if (rules.tagsAny?.length) parts.push(`Any tag: ${rules.tagsAny.join(", ")}`)
    if (rules.hasPhone) parts.push("Has phone")
    if (rules.city) parts.push(`City: ${rules.city}`)
    if (rules.search) parts.push(`Search: ${rules.search}`)
    return parts.length ? parts.join(" · ") : "No filters"
}

export default function SegmentsPanel({
    showToast,
    onViewCustomers,
    onCreateCampaign,
}: SegmentsPanelProps) {
    const [segments, setSegments] = useState<CustomerSegment[]>([])
    const [suggested, setSuggested] = useState<
        Array<{ name: string; description: string; rules: SegmentRules }>
    >([])
    const [tags, setTags] = useState<string[]>([])
    const [loading, setLoading] = useState(true)
    const [saving, setSaving] = useState(false)
    const [previewTotal, setPreviewTotal] = useState<number | null>(null)
    const [previewing, setPreviewing] = useState(false)
    const [selectedId, setSelectedId] = useState<string | null>(null)
    const [members, setMembers] = useState<GdCustomer[]>([])
    const [membersTotal, setMembersTotal] = useState(0)
    const [loadingMembers, setLoadingMembers] = useState(false)

    const [name, setName] = useState("")
    const [description, setDescription] = useState("")
    const [rules, setRules] = useState<SegmentRules>(EMPTY_RULES)
    const [selectedTags, setSelectedTags] = useState<string[]>([])
    const [customTag, setCustomTag] = useState("")

    const load = useCallback(async () => {
        setLoading(true)
        try {
            const [segData, tagList] = await Promise.all([fetchSegments(), fetchCustomerTags()])
            setSegments(segData.segments)
            setSuggested(segData.suggested || [])
            setTags(tagList)
            setSelectedId((prev) => {
                if (prev && segData.segments.some((s) => s.id === prev)) return prev
                return segData.segments[0]?.id || null
            })
        } catch (err) {
            showToast(err instanceof Error ? err.message : "Failed to load segments")
        } finally {
            setLoading(false)
        }
    }, [showToast])

    useEffect(() => {
        load()
    }, [load])

    useEffect(() => {
        if (!selectedId) {
            setMembers([])
            setMembersTotal(0)
            return
        }
        let cancelled = false
        ;(async () => {
            setLoadingMembers(true)
            try {
                const data = await fetchSegmentCustomers(selectedId, { limit: 100 })
                if (cancelled) return
                setMembers(data.customers)
                setMembersTotal(data.total)
                setSegments((prev) =>
                    prev.map((s) =>
                        s.id === selectedId ? { ...s, matchCount: data.total } : s
                    )
                )
            } catch (err) {
                if (!cancelled) {
                    showToast(err instanceof Error ? err.message : "Failed to load segment")
                }
            } finally {
                if (!cancelled) setLoadingMembers(false)
            }
        })()
        return () => {
            cancelled = true
        }
    }, [selectedId, showToast])

    const selected = useMemo(
        () => segments.find((s) => s.id === selectedId) || null,
        [segments, selectedId]
    )

    const draftRules = useMemo(
        () => ({
            ...rules,
            tags: selectedTags,
        }),
        [rules, selectedTags]
    )

    const runPreview = async () => {
        setPreviewing(true)
        try {
            const data = await previewSegment(draftRules)
            setPreviewTotal(data.total)
            showToast(`${data.total.toLocaleString()} customers match`)
        } catch (err) {
            showToast(err instanceof Error ? err.message : "Preview failed")
        } finally {
            setPreviewing(false)
        }
    }

    const handleCreate = async () => {
        if (!name.trim()) {
            showToast("Give the segment a name")
            return
        }
        setSaving(true)
        try {
            const result = await createSegment({
                name: name.trim(),
                description: description.trim(),
                rules: draftRules,
            })
            showToast(`Segment saved · ${result.segment.matchCount ?? 0} customers`)
            setName("")
            setDescription("")
            setRules(EMPTY_RULES)
            setSelectedTags([])
            setPreviewTotal(null)
            await load()
            setSelectedId(result.segment.id)
        } catch (err) {
            showToast(err instanceof Error ? err.message : "Failed to save segment")
        } finally {
            setSaving(false)
        }
    }

    const handleCreateSuggested = async (item: {
        name: string
        description: string
        rules: SegmentRules
    }) => {
        if (segments.some((s) => s.name === item.name)) {
            const existing = segments.find((s) => s.name === item.name)
            if (existing) setSelectedId(existing.id)
            showToast("That segment already exists")
            return
        }
        setSaving(true)
        try {
            const result = await createSegment(item)
            showToast(`Added “${item.name}” · ${result.segment.matchCount ?? 0} customers`)
            await load()
            setSelectedId(result.segment.id)
        } catch (err) {
            showToast(err instanceof Error ? err.message : "Failed to add segment")
        } finally {
            setSaving(false)
        }
    }

    const handleDelete = async (segment: CustomerSegment) => {
        if (
            !window.confirm(
                `Delete segment “${segment.name}”? Customers stay in GorillaDesk — only this saved filter is removed.`
            )
        ) {
            return
        }
        try {
            await deleteSegment(segment.id)
            showToast("Segment deleted")
            if (selectedId === segment.id) setSelectedId(null)
            await load()
        } catch (err) {
            showToast(err instanceof Error ? err.message : "Failed to delete segment")
        }
    }

    const toggleTag = (tag: string) => {
        setSelectedTags((prev) =>
            prev.includes(tag) ? prev.filter((t) => t !== tag) : [...prev, tag]
        )
        setPreviewTotal(null)
    }

    const addCustomTag = () => {
        const tag = customTag.trim()
        if (!tag) return
        setSelectedTags((prev) => (prev.includes(tag) ? prev : [...prev, tag]))
        if (!tags.includes(tag)) setTags((prev) => [...prev, tag].sort((a, b) => a.localeCompare(b)))
        setCustomTag("")
        setPreviewTotal(null)
    }

    return (
        <div className="segments-panel">
            <div className="segments-layout">
                <section className="segments-list panel">
                    <div className="segments-list__header">
                        <h3>Saved segments</h3>
                        <p>Live counts from your synced customer roster</p>
                    </div>

                    {loading && !segments.length ? (
                        <div className="loading-state customers-loading">
                            <div className="spinner" />
                            <p>Loading segments…</p>
                        </div>
                    ) : segments.length === 0 ? (
                        <div className="customers-empty">
                            <p>No segments yet. Use a suggested starter or build one below.</p>
                        </div>
                    ) : (
                        <div className="segments-list__rows">
                            {segments.map((segment) => (
                                <button
                                    key={segment.id}
                                    type="button"
                                    className={`segments-row ${selectedId === segment.id ? "segments-row--active" : ""}`}
                                    onClick={() => setSelectedId(segment.id)}
                                >
                                    <div className="segments-row__main">
                                        <strong>{segment.name}</strong>
                                        <span>{describeRules(segment.rules)}</span>
                                    </div>
                                    <em className="segments-count">
                                        {(segment.matchCount ?? 0).toLocaleString()}
                                    </em>
                                </button>
                            ))}
                        </div>
                    )}

                    {suggested.length > 0 && (
                        <div className="segments-suggested">
                            <h4>Quick start</h4>
                            <div className="segments-suggested__list">
                                {suggested.map((item) => (
                                    <button
                                        key={item.name}
                                        type="button"
                                        className="btn btn-secondary segments-suggested__btn"
                                        disabled={saving}
                                        onClick={() => handleCreateSuggested(item)}
                                    >
                                        {item.name}
                                    </button>
                                ))}
                            </div>
                        </div>
                    )}
                </section>

                <section className="segments-detail panel">
                    {selected ? (
                        <>
                            <header className="segments-detail__header">
                                <div>
                                    <h3>{selected.name}</h3>
                                    <p>
                                        {selected.description || describeRules(selected.rules)}
                                    </p>
                                </div>
                                <div className="segments-detail__actions">
                                    {onCreateCampaign && (
                                        <button
                                            type="button"
                                            className="btn btn-primary"
                                            onClick={() => onCreateCampaign(selected.id)}
                                        >
                                            Create campaign
                                        </button>
                                    )}
                                    <button
                                        type="button"
                                        className="btn btn-secondary"
                                        onClick={() =>
                                            onViewCustomers(selected.rules, selected.name)
                                        }
                                    >
                                        View in Customers
                                    </button>
                                    <button
                                        type="button"
                                        className="btn btn-ghost messaging-delete"
                                        onClick={() => handleDelete(selected)}
                                    >
                                        Delete
                                    </button>
                                </div>
                            </header>

                            <div className="segments-detail__meta">
                                <span>
                                    {(selected.matchCount ?? membersTotal).toLocaleString()}{" "}
                                    matching
                                </span>
                                <span>Updated {formatDate(selected.updatedAt)}</span>
                            </div>

                            <div className="segments-members">
                                {loadingMembers ? (
                                    <div className="loading-state customers-loading">
                                        <div className="spinner" />
                                        <p>Loading members…</p>
                                    </div>
                                ) : members.length === 0 ? (
                                    <div className="customers-empty">
                                        <p>No customers match this segment right now.</p>
                                    </div>
                                ) : (
                                    members.map((customer) => (
                                        <div key={customer.id} className="segments-member">
                                            <div>
                                                <strong>{customer.fullName || "Unnamed"}</strong>
                                                <span>
                                                    {[customer.primaryCity, customer.phone]
                                                        .filter(Boolean)
                                                        .join(" · ") || "No contact"}
                                                </span>
                                            </div>
                                            <span className="customers-pill customers-pill--muted">
                                                {customer.lastServiceDate
                                                    ? formatDate(customer.lastServiceDate)
                                                    : "No date"}
                                            </span>
                                        </div>
                                    ))
                                )}
                                {membersTotal > members.length && (
                                    <p className="customers-list__more">
                                        Showing {members.length} of {membersTotal}. Open in
                                        Customers to work the full list.
                                    </p>
                                )}
                            </div>
                        </>
                    ) : (
                        <div className="customers-empty">
                            <p>Select a segment to preview matching customers.</p>
                        </div>
                    )}
                </section>
            </div>

            <section className="segments-builder panel">
                <div className="segments-builder__header">
                    <div>
                        <h3>Build a segment</h3>
                        <p>
                            Filter by tags, last service, last invoice, and phone — foundation for
                            future SMS campaigns.
                        </p>
                    </div>
                    {previewTotal != null && (
                        <span className="segments-preview-badge">
                            {previewTotal.toLocaleString()} match
                        </span>
                    )}
                </div>

                <div className="segments-builder__grid">
                    <label className="field">
                        <span>Name</span>
                        <input
                            type="text"
                            value={name}
                            onChange={(e) => setName(e.target.value)}
                            placeholder="e.g. Riverside due for cleaning"
                        />
                    </label>
                    <label className="field">
                        <span>Description</span>
                        <input
                            type="text"
                            value={description}
                            onChange={(e) => setDescription(e.target.value)}
                            placeholder="Optional note for the team"
                        />
                    </label>
                    <label className="field">
                        <span>Last service older than</span>
                        <select
                            value={rules.staleMonths ?? ""}
                            onChange={(e) => {
                                setRules((prev) => ({
                                    ...prev,
                                    staleMonths: e.target.value
                                        ? Number(e.target.value)
                                        : null,
                                }))
                                setPreviewTotal(null)
                            }}
                        >
                            <option value="">Any / no filter</option>
                            <option value="3">3+ months</option>
                            <option value="6">6+ months</option>
                            <option value="12">12+ months</option>
                            <option value="18">18+ months</option>
                            <option value="24">24+ months</option>
                        </select>
                    </label>
                    <label className="field">
                        <span>Last invoice older than</span>
                        <select
                            value={rules.invoiceStaleMonths ?? ""}
                            onChange={(e) => {
                                setRules((prev) => ({
                                    ...prev,
                                    invoiceStaleMonths: e.target.value
                                        ? Number(e.target.value)
                                        : null,
                                }))
                                setPreviewTotal(null)
                            }}
                        >
                            <option value="">Any / no filter</option>
                            <option value="3">3+ months</option>
                            <option value="6">6+ months</option>
                            <option value="12">12+ months</option>
                            <option value="18">18+ months</option>
                            <option value="24">24+ months</option>
                        </select>
                    </label>
                    <label className="field">
                        <span>City contains</span>
                        <input
                            type="text"
                            value={rules.city || ""}
                            onChange={(e) => {
                                setRules((prev) => ({ ...prev, city: e.target.value }))
                                setPreviewTotal(null)
                            }}
                            placeholder="e.g. Riverside"
                        />
                    </label>
                    <label className="field segments-builder__checkbox">
                        <span>Require phone number</span>
                        <input
                            type="checkbox"
                            checked={!!rules.hasPhone}
                            onChange={(e) => {
                                setRules((prev) => ({ ...prev, hasPhone: e.target.checked }))
                                setPreviewTotal(null)
                            }}
                        />
                    </label>
                </div>

                <div className="segments-tags">
                    <span className="segments-tags__label">Must include tags</span>
                    {tags.length > 0 ? (
                        <div className="segments-tags__list">
                            {tags.map((tag) => (
                                <button
                                    key={tag}
                                    type="button"
                                    className={`chip ${selectedTags.includes(tag) ? "chip--active" : ""}`}
                                    onClick={() => toggleTag(tag)}
                                >
                                    {tag}
                                </button>
                            ))}
                        </div>
                    ) : (
                        <p className="customers-muted">
                            No tags synced yet — run Full sync on Customers, or type a tag below.
                        </p>
                    )}
                    <div className="segments-tags__custom">
                        <input
                            type="text"
                            value={customTag}
                            onChange={(e) => setCustomTag(e.target.value)}
                            placeholder="Add a tag name (exact GorillaDesk tag)"
                            onKeyDown={(e) => {
                                if (e.key === "Enter") {
                                    e.preventDefault()
                                    addCustomTag()
                                }
                            }}
                        />
                        <button
                            type="button"
                            className="btn btn-secondary"
                            disabled={!customTag.trim()}
                            onClick={addCustomTag}
                        >
                            Add tag
                        </button>
                    </div>
                    {selectedTags.length > 0 && (
                        <p className="segments-tags__selected">
                            Selected: {selectedTags.join(", ")}
                        </p>
                    )}
                </div>

                <div className="segments-builder__footer">
                    <button
                        type="button"
                        className="btn btn-secondary"
                        disabled={previewing || saving}
                        onClick={runPreview}
                    >
                        {previewing ? "Counting…" : "Preview count"}
                    </button>
                    <button
                        type="button"
                        className="btn btn-primary"
                        disabled={saving || !name.trim()}
                        onClick={handleCreate}
                    >
                        {saving ? "Saving…" : "Save segment"}
                    </button>
                </div>
            </section>
        </div>
    )
}
