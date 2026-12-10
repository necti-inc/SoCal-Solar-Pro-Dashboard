export type LeadStatus =
    | "new"
    | "contacted"
    | "customer_scheduled"
    | "scheduled"
    | "completed"
    | "lost"

const LEGACY_STATUS_MAP: Record<string, LeadStatus> = {
    follow_up: "contacted",
    qualified: "contacted",
    won: "completed",
}

export const STATUS_CONFIG: Record<
    LeadStatus,
    { label: string; color: string; bg: string }
> = {
    new: { label: "New", color: "#068DD4", bg: "#E8F6FC" },
    contacted: { label: "Contacted", color: "#7C3AED", bg: "#F3E8FF" },
    customer_scheduled: { label: "Customer Scheduled", color: "#0D9488", bg: "#CCFBF1" },
    scheduled: { label: "Scheduled", color: "#2563EB", bg: "#DBEAFE" },
    completed: { label: "Completed", color: "#16A34A", bg: "#DCFCE7" },
    lost: { label: "Lost", color: "#6B7280", bg: "#F3F4F6" },
}

export const PIPELINE_STATUSES: LeadStatus[] = [
    "new",
    "contacted",
    "customer_scheduled",
    "scheduled",
    "completed",
    "lost",
]

export function normalizeStatus(status?: string | null): LeadStatus {
    if (!status) return "new"
    if (status in STATUS_CONFIG) return status as LeadStatus
    return LEGACY_STATUS_MAP[status] || "new"
}

export interface Lead {
    id: string
    fullname: string
    phonenumber: string
    email: string
    homeaddress: string
    city: string
    zipcode: string
    numberofpanels: number
    stories: string
    price: number
    discountApplied?: boolean
    discountAmount?: number | null
    discountedPrice?: number | null
    discountType?: string | null
    discountReason?: string | null
    travelDistanceInMiles?: number
    travelDuration?: string
    status: LeadStatus
    priority: string
    source: string
    utmSource?: string | null
    utmMedium?: string | null
    utmCampaign?: string | null
    notes: string
    assignedTo?: string | null
    lastContactedAt?: string | null
    generatedMessage?: string | null
    messageGeneratedAt?: string | null
    messageStatus?: string | null
    scheduledDate?: string | null
    scheduledAt?: string | null
    calendarEventId?: string | null
    gorillaDeskCustomerId?: string | null
    gorillaDeskPushedAt?: string | null
    gorillaDeskStatus?: string | null
    createdAt?: string | null
    updatedAt?: string | null
}

export interface LeadStats {
    total: number
    byStatus: Record<string, number>
    bySource: Record<string, number>
    sourceSummary?: Array<{ id: string; label: string; count: number }>
    today: number
    thisWeek: number
}

export interface QuoteBreakdownLine {
    label: string
    amount: number
}

export interface QuoteResult {
    price: number
    basePrice: number
    additionalPanelCost: number
    travelSurcharge: number
    travelDistanceInMiles: number
    travelDuration: string
    numberofpanels: number
    stories: string
    city: string
    breakdown: QuoteBreakdownLine[]
    officeAddress: string
}

export type PhoneQuoteOutcome = "won" | "lost"

export interface QuoteCloseOffer {
    type: "six_month_program" | "seasonal"
    label: string
    originalPrice: number
    discountAmount: number
    discountedPrice: number
    reason: string
    pitch: string
}

export interface GdInvoice {
    id: string
    number: string
    status: string
    signStatus: string
    date: string | null
    total: number
    subtotal: number
    taxAmount: number
    amountPaid: number
    amountDue: number
    state: string
    customerId: string
    customerName: string
    customerEmail: string
    customerPhone: string
    customerTags: string[]
    customerStatus: string
    customerAccountNumber: string
    customerProfileUrl: string
    locationName: string
    locationAddress: string
    locationCity: string
    locationState: string
    locationZip: string
    items: Array<{
        id: string
        name: string
        quantity: number
        cost: number
        total: number
    }>
    gdCreated?: string | null
    gdUpdated?: string | null
    syncedAt?: string | null
}

export interface IncomeTagStat {
    tag: string
    invoices: number
    revenue: number
    outstanding: number
}

export interface IncomeMonthStat {
    month: string
    invoices: number
    revenue: number
    outstanding: number
}

export interface IncomeSummary {
    invoiceCount: number
    customerCount: number
    revenue: number
    outstanding: number
    paidCount: number
    byStatus: Record<string, number>
    byTag: IncomeTagStat[]
    byMonth: IncomeMonthStat[]
}

export interface IncomeSyncMeta {
    status?: string
    mode?: string
    lastSyncAt?: string | null
    lastFullSyncAt?: string | null
    lastIncrementalSyncAt?: string | null
    tags?: string[]
    lastResult?: {
        pages?: number
        invoicesUpserted?: number
        customersUpserted?: number
    } | null
    error?: string | null
}

export interface IncomeFilters {
    tags?: string[]
    search?: string
    status?: string
    dateFrom?: string | null
    dateTo?: string | null
}

export interface GdCustomer {
    id: string
    accountNumber: string
    firstName: string
    lastName: string
    fullName: string
    email: string
    phone: string
    phones: Array<{ id: string; phone: string; type: string }>
    company: string
    profileUrl: string
    sourceName: string
    tags: string[]
    state: string
    status: string
    locations: Array<{
        id: string
        name: string
        address: string
        address2: string
        city: string
        state: string
        zip: string
        note: string
    }>
    primaryAddress: string
    primaryCity: string
    primaryState: string
    primaryZip: string
    invoiceCount: number
    jobCount: number
    totalPaid: number
    totalDue: number
    lastInvoiceAmount?: number | null
    lastInvoiceDate: string | null
    lastJobDate: string | null
    lastServiceDate: string | null
    lastServiceDateMs: number | null
    gdCreated?: string | null
    gdUpdated?: string | null
    syncedAt?: string | null
    scheduleUrl: string
    lastScheduleSmsAt?: string | null
    lastScheduleSmsTo?: string | null
    lastScheduleSmsStatus?: string | null
}

export interface GdJob {
    id: string
    number: string
    status: string
    state: string
    date: string | null
    serviceName: string
    notes: string
    customerId: string
    customerName: string
    locationName: string
    locationAddress: string
    locationCity: string
    locationState: string
    locationZip: string
    gdCreated?: string | null
    gdUpdated?: string | null
    syncedAt?: string | null
}

export interface CustomerFilters {
    search?: string
    tags?: string[]
    tagsAny?: string[]
    staleMonths?: number | null
    invoiceStaleMonths?: number | null
    lastServiceBefore?: string | null
    lastServiceAfter?: string | null
    lastInvoiceBefore?: string | null
    lastInvoiceAfter?: string | null
    hasPhone?: boolean
    minJobs?: number | null
    minInvoices?: number | null
    city?: string
    limit?: number
    offset?: number
}

export interface SegmentRules {
    search?: string
    tags?: string[]
    tagsAny?: string[]
    staleMonths?: number | null
    invoiceStaleMonths?: number | null
    lastServiceBefore?: string | null
    lastServiceAfter?: string | null
    lastInvoiceBefore?: string | null
    lastInvoiceAfter?: string | null
    hasPhone?: boolean
    minJobs?: number | null
    minInvoices?: number | null
    city?: string
}

export interface CustomerSegment {
    id: string
    name: string
    description: string
    rules: SegmentRules
    createdAt?: string | null
    updatedAt?: string | null
    matchCount?: number | null
}

export type CampaignStatus =
    | "draft"
    | "scheduled"
    | "sending"
    | "sent"
    | "partial"
    | "failed"

export type CampaignScheduleType = "immediate" | "once" | "monthly"

export interface SmsCampaign {
    id: string
    name: string
    channel: "sms"
    status: CampaignStatus
    segmentId: string | null
    segmentName: string
    messageTemplate: string
    scheduleType?: CampaignScheduleType
    scheduledAt?: string | null
    timezone?: string
    recipientCount: number
    sentCount: number
    failedCount: number
    skippedCount: number
    convertedCount?: number
    runCount?: number
    createdAt?: string | null
    updatedAt?: string | null
    sentAt?: string | null
    lastError?: string | null
    fromNumber?: string
    duplicatedFrom?: string | null
    duplicatedFromName?: string | null
}

export interface SmsCampaignRecipient {
    id: string
    campaignId: string
    customerId: string | null
    customerName: string
    phone: string
    status: "pending" | "sent" | "failed" | "skipped"
    body: string
    error?: string | null
    telnyxId?: string | null
    sentAt?: string | null
    converted?: boolean
    convertedAt?: string | null
    convertedScheduledDate?: string | null
    convertedLeadId?: string | null
    conversionSource?: string | null
}

export interface SmsThread {
    id: string
    phoneE164: string
    phoneDigits: string
    customerId: string | null
    customerName: string
    lastMessageAt: string | null
    lastMessagePreview: string
    lastDirection: "inbound" | "outbound" | null
    unreadCount: number
    updatedAt?: string | null
    scheduleUrl?: string | null
}

export interface SmsMessage {
    id: string
    threadId: string
    direction: "inbound" | "outbound"
    body: string
    from: string
    to: string
    telnyxId?: string | null
    status: string
    customerId?: string | null
    type?: string
    createdAt?: string | null
}
