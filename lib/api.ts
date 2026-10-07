import { config } from "./config"
import type {
    CustomerFilters,
    GdCustomer,
    GdInvoice,
    GdJob,
    IncomeFilters,
    IncomeSummary,
    IncomeSyncMeta,
    Lead,
    LeadStats,
    PhoneQuoteOutcome,
    QuoteCloseOffer,
    QuoteResult,
    SmsMessage,
    SmsThread,
} from "./types"
import { normalizeStatus } from "./types"

function getApiKey(): string {
    if (typeof window === "undefined") return ""
    return localStorage.getItem(config.storageKey) || ""
}

async function request<T>(path: string, options: RequestInit = {}): Promise<T> {
    const response = await fetch(`${config.apiUrl}${path}`, {
        ...options,
        headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${getApiKey()}`,
            ...(options.headers || {}),
        },
    })

    if (response.status === 401) {
        localStorage.removeItem(config.storageKey)
        throw new Error("UNAUTHORIZED")
    }

    if (!response.ok) {
        const error = await response.json().catch(() => ({}))
        throw new Error(error.error || "Request failed")
    }

    return response.json()
}

export async function fetchLeads(params?: {
    status?: string
    source?: string
    search?: string
}): Promise<Lead[]> {
    const query = new URLSearchParams()
    if (params?.status) query.set("status", params.status)
    if (params?.source) query.set("source", params.source)
    if (params?.search) query.set("search", params.search)

    const qs = query.toString()
    const data = await request<{ leads: Lead[] }>(`/leads${qs ? `?${qs}` : ""}`)
    return data.leads.map((lead) => ({ ...lead, status: normalizeStatus(lead.status) }))
}

export async function fetchLead(id: string): Promise<Lead> {
    const data = await request<{ lead: Lead }>(`/leads/${id}`)
    return { ...data.lead, status: normalizeStatus(data.lead.status) }
}

export async function fetchStats(): Promise<LeadStats> {
    return request<LeadStats>("/leads/stats")
}

export type LeadUpdatePayload = Partial<
    Pick<
        Lead,
        | "status"
        | "notes"
        | "priority"
        | "assignedTo"
        | "fullname"
        | "phonenumber"
        | "email"
        | "homeaddress"
        | "city"
        | "zipcode"
        | "numberofpanels"
        | "stories"
    >
> & {
    markContacted?: boolean
}

export async function updateLead(id: string, updates: LeadUpdatePayload): Promise<Lead> {
    const data = await request<{ lead: Lead }>(`/leads/${id}`, {
        method: "PATCH",
        body: JSON.stringify(updates),
    })
    return { ...data.lead, status: normalizeStatus(data.lead.status) }
}

export async function deleteLead(id: string): Promise<void> {
    await request<{ ok: boolean }>(`/leads/${id}`, { method: "DELETE" })
}

export async function regenerateMessage(
    id: string,
    status?: string
): Promise<Lead> {
    const data = await request<{ lead: Lead }>(`/leads/${id}/regenerate-message`, {
        method: "POST",
        body: JSON.stringify({ status }),
    })
    return { ...data.lead, status: normalizeStatus(data.lead.status) }
}

export type PushGorillaDeskResult = {
    lead: Lead
    alreadySynced: boolean
    gorillaDeskCustomerId: string
}

export async function pushLeadToGorillaDesk(id: string): Promise<PushGorillaDeskResult> {
    const data = await request<PushGorillaDeskResult>(`/leads/${id}/push-gorilladesk`, {
        method: "POST",
        body: JSON.stringify({}),
    })
    return {
        ...data,
        lead: { ...data.lead, status: normalizeStatus(data.lead.status) },
    }
}

export async function calculateQuote(input: {
    numberofpanels: number
    stories: string
    city: string
}): Promise<QuoteResult> {
    const data = await request<{ quote: QuoteResult }>("/quote/calculate", {
        method: "POST",
        body: JSON.stringify(input),
    })
    return data.quote
}

export async function getSixMonthProgramOffer(price: number): Promise<QuoteCloseOffer> {
    const data = await request<{ offer: QuoteCloseOffer }>("/quote/six-month-program", {
        method: "POST",
        body: JSON.stringify({ price }),
    })
    return data.offer
}

export async function generateSeasonalOffer(input: {
    price: number
    city: string
    numberofpanels: number
    stories: string
}): Promise<QuoteCloseOffer> {
    const data = await request<{ offer: QuoteCloseOffer }>("/quote/seasonal-discount", {
        method: "POST",
        body: JSON.stringify(input),
    })
    return data.offer
}

export async function savePhoneQuote(input: {
    outcome: PhoneQuoteOutcome
    fullname: string
    phonenumber?: string
    homeaddress?: string
    email?: string
    notes?: string
    numberofpanels: number
    stories: string
    city: string
    price: number
    basePrice: number
    additionalPanelCost: number
    travelSurcharge: number
    travelDistanceInMiles: number
    travelDuration: string
    discountApplied?: boolean
    discountAmount?: number | null
    discountedPrice?: number | null
    discountType?: string | null
    discountReason?: string | null
}): Promise<Lead> {
    const data = await request<{ lead: Lead }>("/leads/phone-quote", {
        method: "POST",
        body: JSON.stringify(input),
    })
    return { ...data.lead, status: normalizeStatus(data.lead.status) }
}

function incomeQuery(params?: IncomeFilters & { limit?: number; offset?: number }): string {
    const query = new URLSearchParams()
    if (params?.tags?.length) query.set("tags", params.tags.join(","))
    if (params?.search) query.set("search", params.search)
    if (params?.status && params.status !== "all") query.set("status", params.status)
    if (params?.dateFrom) query.set("dateFrom", params.dateFrom)
    if (params?.dateTo) query.set("dateTo", params.dateTo)
    if (params?.limit != null) query.set("limit", String(params.limit))
    if (params?.offset != null) query.set("offset", String(params.offset))
    const qs = query.toString()
    return qs ? `?${qs}` : ""
}

export async function syncIncomeData(mode: "auto" | "full" | "incremental" = "auto"): Promise<{
    ok: boolean
    mode: string
    pages: number
    invoicesUpserted: number
    customersUpserted: number
    sync: IncomeSyncMeta
}> {
    return request("/income/sync", {
        method: "POST",
        body: JSON.stringify({ mode }),
    })
}

export async function fetchIncomeSyncStatus(): Promise<IncomeSyncMeta> {
    const data = await request<{ sync: IncomeSyncMeta }>("/income/sync")
    return data.sync
}

export async function fetchIncomeTags(): Promise<string[]> {
    const data = await request<{ tags: string[] }>("/income/tags")
    return data.tags || []
}

export async function fetchIncomeSummary(params?: IncomeFilters): Promise<{
    summary: IncomeSummary
    sync: IncomeSyncMeta | null
}> {
    return request(`/income/summary${incomeQuery(params)}`)
}

export async function fetchIncomeInvoices(
    params?: IncomeFilters & { limit?: number; offset?: number }
): Promise<{
    invoices: GdInvoice[]
    total: number
    hasMore: boolean
}> {
    return request(`/income/invoices${incomeQuery(params)}`)
}

function customerQuery(params?: CustomerFilters) {
    const query = new URLSearchParams()
    if (params?.tags?.length) query.set("tags", params.tags.join(","))
    if (params?.search) query.set("search", params.search)
    if (params?.staleMonths != null) query.set("staleMonths", String(params.staleMonths))
    if (params?.limit != null) query.set("limit", String(params.limit))
    if (params?.offset != null) query.set("offset", String(params.offset))
    const qs = query.toString()
    return qs ? `?${qs}` : ""
}

export async function syncCustomersData(mode: "auto" | "full" | "incremental" = "auto"): Promise<{
    ok: boolean
    customers?: {
        customersUpserted?: number
        pages?: number
        sync?: IncomeSyncMeta
    }
    jobs?: {
        jobsUpserted?: number
        pages?: number
        sync?: IncomeSyncMeta
    }
    jobsError?: string | null
}> {
    return request("/customers/sync", {
        method: "POST",
        body: JSON.stringify({ mode }),
    })
}

export async function refreshCustomerRollups(): Promise<{ ok: boolean; updated: number }> {
    return request("/customers/refresh-rollups", { method: "POST" })
}

export async function fetchCustomerSyncStatus(): Promise<{
    customers: IncomeSyncMeta
    jobs: IncomeSyncMeta
}> {
    return request("/customers/sync")
}

export async function fetchCustomers(params?: CustomerFilters): Promise<{
    customers: GdCustomer[]
    total: number
    dbTotal: number
    datedCount: number
    filterCounts: {
        all: number
        stale6: number
        stale12: number
    }
    hasMore: boolean
}> {
    return request(`/customers${customerQuery(params)}`)
}

export async function fetchCustomerDetail(id: string): Promise<{
    customer: GdCustomer
    invoices: GdInvoice[]
    jobs: GdJob[]
}> {
    return request(`/customers/${encodeURIComponent(id)}`)
}

export async function sendCustomerScheduleSms(
    id: string,
    payload?: { message?: string; phone?: string }
): Promise<{
    ok: boolean
    sms: {
        id: string | null
        to: string
        status: string
        sentAt: string
    }
    customer: GdCustomer
}> {
    return request(`/customers/${encodeURIComponent(id)}/sms`, {
        method: "POST",
        body: JSON.stringify(payload || {}),
    })
}

export async function fetchMessagingUnreadCount(): Promise<{
    threads: number
    messages: number
}> {
    return request("/messaging/unread-count")
}

export async function fetchMessagingThreads(params?: {
    search?: string
    limit?: number
}): Promise<{ threads: SmsThread[]; total: number }> {
    const query = new URLSearchParams()
    if (params?.search) query.set("search", params.search)
    if (params?.limit != null) query.set("limit", String(params.limit))
    const qs = query.toString()
    return request(`/messaging/threads${qs ? `?${qs}` : ""}`)
}

export async function fetchMessagingThread(id: string): Promise<{
    thread: SmsThread
    messages: SmsMessage[]
}> {
    return request(`/messaging/threads/${encodeURIComponent(id)}`)
}

export async function replyMessagingThread(
    id: string,
    message: string
): Promise<{ ok: boolean; message: SmsMessage; thread: SmsThread }> {
    return request(`/messaging/threads/${encodeURIComponent(id)}/reply`, {
        method: "POST",
        body: JSON.stringify({ message }),
    })
}

export async function deleteMessagingThread(id: string): Promise<{
    ok: boolean
    deleted: boolean
    messagesDeleted: number
    threadId: string
}> {
    return request(`/messaging/threads/${encodeURIComponent(id)}`, {
        method: "DELETE",
    })
}

export async function openMessagingThreadFromCustomer(customerId: string): Promise<{
    ok: boolean
    thread: SmsThread
    threadId: string
}> {
    return request(`/messaging/threads/from-customer/${encodeURIComponent(customerId)}`, {
        method: "POST",
    })
}

export function isAuthenticated(): boolean {
    if (typeof window === "undefined") return false
    return !!getApiKey()
}

export function login(apiKey: string): void {
    localStorage.setItem(config.storageKey, apiKey)
}

export function logout(): void {
    localStorage.removeItem(config.storageKey)
}

export async function verifyApiKey(apiKey: string): Promise<boolean> {
    const response = await fetch(`${config.apiUrl}/health`, {
        headers: { Authorization: `Bearer ${apiKey}` },
    })
    return response.ok
}
