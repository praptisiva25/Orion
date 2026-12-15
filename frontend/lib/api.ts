
import type {
  Application,
  AuthUser,
  CustomerProfile,
  KycDocument,
  Notification,
  UnreadCount,
  BankingProduct,
  SupportTicket,
  UpdateProfileRequest,
  CreateTicketRequest,
  TicketMessage,
  TicketAssignmentHistory,
  AdminDashboard,
  AdminCustomer,
  AdminOfficer,
  AdminAccount,
  AdminSupportTicket,
  AdminTicketMessage,
  AdminAuditLog,
  AdminSentimentDistribution,
  AdminSentimentTrends,
  AdminTicketSentimentInsightsPage,
  NextBestActionResponse,
  TicketAiWorkflowResponse,
} from "@/types/banking";

const API_URL = process.env.NEXT_PUBLIC_API_URL;

export class ApiError extends Error {
  constructor(
    message: string,
    public status: number
  ) {
    super(message);
    this.name = "ApiError";
  }
}

export async function apiRequest<T>(
  endpoint: string,
  options: RequestInit = {}
): Promise<T> {
  if (!API_URL) {
    throw new Error("API URL is not configured.");
  }

  const token =
    typeof window !== "undefined"
      ? sessionStorage.getItem("token")
      : null;

  const headers = new Headers(options.headers);

  if (token) {
    headers.set("Authorization", `Bearer ${token}`);
  }

  if (
    options.body &&
    !(options.body instanceof FormData) &&
    !headers.has("Content-Type")
  ) {
    headers.set("Content-Type", "application/json");
  }

  let response: Response;
  try {
    response = await fetch(`${API_URL}${endpoint}`, {
      ...options,
      headers,
      cache: "no-store",
    });
  } catch (error) {
    if (error instanceof Error && error.name === "AbortError") throw error;
    throw new Error(
      typeof navigator !== "undefined" && !navigator.onLine
        ? "You're currently offline. Check your internet connection and try again."
        : "We couldn't connect to Orion Bank. Please try again in a moment."
    );
  }

  const responseText = await response.text();

  let data: unknown = null;

  if (responseText) {
    try {
      data = JSON.parse(responseText);
    } catch {
      data = responseText;
    }
  }

  if (!response.ok) {
    let message = `Request failed (${response.status}).`;
    if (response.status === 401) {
      message = "Your session has expired. Please sign in again.";
    } else if (response.status === 503 || response.status === 502 || response.status === 504) {
      message = "Orion Bank is temporarily unavailable. Please try again in a moment.";
    } else if (response.status >= 500) {
      message = "Something went wrong while processing your request. Please try again. If the problem continues, contact support.";
    } else if (typeof data === "string" && data.trim() && !data.includes(" at ") && !data.includes("System.") && !data.includes(" ---> ")) {
      message = data;
    } else if (Array.isArray(data)) {
      message = data.filter((item): item is string => typeof item === "string").join(" ") || message;
    } else if (typeof data === "object" && data !== null) {
      if ("message" in data && typeof data.message === "string" && !data.message.includes(" at ") && !data.message.includes("System.")) message = data.message;
      else if ("detail" in data && typeof data.detail === "string" && !data.detail.includes(" at ") && !data.detail.includes("System.")) message = data.detail;
      else if ("title" in data && typeof data.title === "string" && !data.title.includes("System.")) message = data.title;
      else if ("errors" in data && Array.isArray(data.errors)) {
        message = data.errors.filter((item): item is string => typeof item === "string").join(" ") || message;
      }
    }

    throw new ApiError(message, response.status);
  }

  return data as T;
}

async function apiFileRequest(endpoint: string): Promise<Blob> {
  if (!API_URL) throw new Error("API URL is not configured.");
  const token = typeof window !== "undefined"
    ? sessionStorage.getItem("token")
    : null;
  let response: Response;
  try {
    response = await fetch(`${API_URL}${endpoint}`, {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
      cache: "no-store",
    });
  } catch (error) {
    if (error instanceof Error && error.name === "AbortError") throw error;
    throw new Error(
      typeof navigator !== "undefined" && !navigator.onLine
        ? "You're currently offline. Check your internet connection and try again."
        : "We couldn't connect to Orion Bank. Please try again in a moment."
    );
  }
  if (!response.ok) {
    let message = `Request failed (${response.status}).`;
    try {
      const data = await response.json();
      if (typeof data.message === "string") message = data.message;
    } catch {
      // Keep the status based message for non-JSON error responses.
    }
    throw new ApiError(message, response.status);
  }
  return response.blob();
}

export const bankingApi = {
  getKnowledgeBaseDocuments: () => apiRequest<Array<{ document_id: string; versions: Array<Record<string, unknown>> }>>("/api/admin/knowledge-base/documents"),
  uploadKnowledgeBaseDocument: (file: File, manifest: Record<string, unknown>) => {
    const form = new FormData(); form.append("file", file); form.append("manifest_json", JSON.stringify(manifest));
    return apiRequest<{ message: string; document_id: string; document_version: string; content_hash: string; chunk_count: number; indexed_count: number; review_status: string }>("/api/admin/knowledge-base/documents", { method: "POST", body: form });
  },
  deleteKnowledgeBaseDocument: (id: string) => apiRequest<{ message: string }>(`/api/admin/knowledge-base/documents/${encodeURIComponent(id)}`, { method: "DELETE" }),
  approveKnowledgeBaseDocument: (id: string, version: string, contentHash: string) =>
    apiRequest<{ message: string; reviewer: string; review_status: string; chunk_count: number; indexed_count: number }>(
      `/api/admin/knowledge-base/documents/${encodeURIComponent(id)}/${encodeURIComponent(version)}/approve`,
      { method: "POST", body: JSON.stringify({ reviewedContentHash: contentHash }) }
    ),
  getCurrentUser: () => apiRequest<AuthUser>("/api/auth/me"),

  getAdminDashboard: () => apiRequest<AdminDashboard>("/api/admin/dashboard/summary"),
  getAdminSentimentDistribution: () =>
    apiRequest<AdminSentimentDistribution>("/api/admin/sentiment-analytics/distribution"),
  getAdminSentimentTrends: (fromDate?: string, toDate?: string) => {
    const params = new URLSearchParams();
    if (fromDate) params.set("fromDate", fromDate);
    if (toDate) params.set("toDate", toDate);
    return apiRequest<AdminSentimentTrends>(`/api/admin/sentiment-analytics/trends${params.size ? `?${params}` : ""}`);
  },
  getAdminTicketSentimentInsights: (options: { label?: string; page?: number; pageSize?: number } = {}) => {
    const params = new URLSearchParams();
    if (options.label) params.set("label", options.label);
    if (options.page !== undefined) params.set("page", String(options.page));
    if (options.pageSize !== undefined) params.set("pageSize", String(options.pageSize));
    return apiRequest<AdminTicketSentimentInsightsPage>(`/api/admin/sentiment-analytics/tickets${params.size ? `?${params}` : ""}`);
  },
  getAdminCustomers: (search = "", isActive?: boolean) => {
    const params = new URLSearchParams();
    if (search.trim()) params.set("search", search.trim());
    if (isActive !== undefined) params.set("isActive", String(isActive));
    return apiRequest<AdminCustomer[]>(`/api/admin/customers${params.size ? `?${params}` : ""}`);
  },
  getAdminCustomer: (id: number) => apiRequest<AdminCustomer>(`/api/admin/customers/${id}`),
  setAdminCustomerStatus: (id: number, isActive: boolean) =>
    apiRequest<{ message: string; id: number; isActive: boolean }>(`/api/admin/customers/${id}/status?isActive=${isActive}`, { method: "PUT" }),

  getAdminOfficers: () => apiRequest<AdminOfficer[]>("/api/admin/officers"),
  getAdminAdmins: () => apiRequest<AdminAccount[]>("/api/admin/officers/admins"),
  createAdminProfile: (data: { fullName: string; email: string; password: string }) =>
    apiRequest<{ message: string; adminId: number; fullName: string; email: string; role: string }>("/api/admin/officers/admins", { method: "POST", body: JSON.stringify(data) }),
  createAdminOfficer: (data: { fullName: string; email: string; password: string; departments: string[] }) =>
    apiRequest<{ message: string; officerId: number; fullName: string; email: string; role: string }>("/api/admin/officers", { method: "POST", body: JSON.stringify(data) }),
  updateAdminOfficerDepartments: (id: number, departments: string[]) => apiRequest<{ message: string; officerId: number; departments: string[] }>(`/api/admin/officers/${id}/departments`, { method: "PUT", body: JSON.stringify({ departments }) }),
  setAdminOfficerStatus: (id: number, isActive: boolean) =>
    apiRequest<{ message: string; officerId: number; isActive: boolean }>(`/api/admin/officers/${id}/status?isActive=${isActive}`, { method: "PUT" }),

  getAdminProducts: () => apiRequest<BankingProduct[]>("/api/products/admin"),
  createAdminProduct: (data: Omit<BankingProduct, "id" | "isActive" | "createdAt">) =>
    apiRequest<BankingProduct>("/api/products", { method: "POST", body: JSON.stringify(data) }),
  updateAdminProduct: (id: number, data: Omit<BankingProduct, "id" | "isActive" | "createdAt">) =>
    apiRequest<{ message: string; product: BankingProduct }>(`/api/products/${id}`, { method: "PUT", body: JSON.stringify(data) }),
  setAdminProductStatus: (id: number, isActive: boolean) =>
    apiRequest<{ message: string; product: BankingProduct }>(`/api/products/${id}/status?isActive=${isActive}`, { method: "PUT" }),

  getAdminApplications: () => apiRequest<Application[]>("/api/applications/all"),
  getAdminSupportTickets: (filters: { search?: string; status?: string; priority?: string; fromDate?: string; toDate?: string } = {}) => {
    const params = new URLSearchParams();
    Object.entries(filters).forEach(([key, value]) => { if (value) params.set(key, value); });
    return apiRequest<AdminSupportTicket[]>(`/api/admin/support-tickets${params.size ? `?${params}` : ""}`);
  },
  getAdminSupportTicket: (id: number) =>
    apiRequest<{ ticket: AdminSupportTicket; messages: AdminTicketMessage[]; assignmentHistory: TicketAssignmentHistory[] }>(`/api/admin/support-tickets/${id}`),
  assignAdminSupportTicket: (id: number, officerId: number | null) =>
    apiRequest<{ message: string; ticketId: number; assignedOfficerId: number | null; assignedOfficerName: string | null }>(`/api/admin/support-tickets/${id}/assignment`, { method: "PUT", body: JSON.stringify({ officerId }) }),
  getAdminAuditLogs: (filters: { search?: string; action?: string; entityType?: string; category?: string; actorId?: number; entityId?: number; fromDate?: string; toDate?: string; page?: number; pageSize?: number } = {}) => {
    const params = new URLSearchParams();
    Object.entries(filters).forEach(([key, value]) => { if (value !== undefined && value !== "") params.set(key, String(value)); });
    return apiRequest<{ items: AdminAuditLog[]; totalCount: number }>(`/api/admin/audit-logs${params.size ? `?${params}` : ""}`);
  },

  getProfile: () =>
    apiRequest<CustomerProfile>("/api/customer/profile"),

  updateProfile: (data: UpdateProfileRequest) =>
    apiRequest<{ message: string; profile: CustomerProfile }>(
      "/api/customer/profile",
      {
        method: "PUT",
        body: JSON.stringify(data),
      }
    ),

  getProducts: () =>
    apiRequest<BankingProduct[]>("/api/products"),

  getProduct: (id: number) =>
    apiRequest<BankingProduct>(`/api/products/${id}`),

  getApplications: () =>
    apiRequest<Application[]>("/api/applications/my"),

  createApplication: (data: {
    bankingProductId: number;
    requestedAmount: number;
    remarks: string;
  }) =>
    apiRequest<{ message: string; application: Application }>(
      "/api/applications",
      {
        method: "POST",
        body: JSON.stringify(data),
      }
    ),

  getKycDocuments: () =>
    apiRequest<KycDocument[]>("/api/kyc/my"),

  uploadKyc: (file: File, documentType: string) => {
    const formData = new FormData();
    formData.append("file", file);
    formData.append("DocumentType", documentType);

    return apiRequest<{ message: string; document: KycDocument }>(
      "/api/kyc/upload",
      {
        method: "POST",
        body: formData,
      }
    );
  },

  getNotifications: () =>
    apiRequest<Notification[]>("/api/notifications"),

  getUnreadCount: () =>
    apiRequest<UnreadCount>("/api/notifications/unread-count"),

  markNotificationRead: (id: number) =>
    apiRequest<{ message: string }>(
      `/api/notifications/${id}/read`,
      { method: "PUT" }
    ),

  getMyTickets: () =>
    apiRequest<SupportTicket[]>("/api/support-tickets/my"),

  getTicket: (id: number) =>
    apiRequest<SupportTicket>(`/api/support-tickets/${id}`),

  createTicket: (data: CreateTicketRequest) =>
    apiRequest<{ message: string; ticket: SupportTicket }>(
      "/api/support-tickets",
      {
        method: "POST",
        body: JSON.stringify(data),
      }
    ),

    getOfficerTickets: () =>
        apiRequest<SupportTicket[]>("/api/officer/tickets"),
    getOfficerTicketHistory: (filters: { status?: string; priority?: string; fromDate?: string; toDate?: string } = {}) => {
        const params = new URLSearchParams(); Object.entries(filters).forEach(([key, value]) => { if (value) params.set(key, value); });
        return apiRequest<SupportTicket[]>(`/api/officer/tickets/history${params.size ? `?${params}` : ""}`);
    },

    getOfficerTicketReassignmentOptions: (id: number) =>
      apiRequest<Array<{ id: number; fullName: string; email: string; department: string }>>(`/api/officer/tickets/${id}/reassignment-options`),
    rejectOfficerTicket: (id: number, targetOfficerId: number, reason: string) =>
      apiRequest<{ message: string; ticketId: number; assignedOfficerId: number; assignedOfficerName: string }>(`/api/officer/tickets/${id}/reject`, { method: "POST", body: JSON.stringify({ targetOfficerId, reason }) }),
    getOfficerTicket: (id: number, signal?: AbortSignal) =>
        apiRequest<SupportTicket>(`/api/officer/tickets/${id}`, { signal }),

    getOfficerTicketAiResults: (id: number, signal?: AbortSignal) =>
        apiRequest<TicketAiWorkflowResponse>(`/api/tickets/${id}/ai-results`, { signal }),

    generateOfficerTicketSummary: (id: number, signal?: AbortSignal) =>
        apiRequest<{ result: string }>(`/api/officer/tickets/${id}/ai-summary`, { method: "POST", signal }),

    generateOfficerSuggestedResponse: (id: number, signal?: AbortSignal) =>
        apiRequest<{ result: string }>(`/api/officer/tickets/${id}/suggested-response`, { method: "POST", signal }),

  generateOfficerTicketNextBestAction: (id: number, signal?: AbortSignal) =>
    apiRequest<NextBestActionResponse>(`/api/officer/tickets/${id}/next-best-action`, { method: "POST", signal }),
    
    updateOfficerTicketStatus: (
        id: number,
        status: string
    ) =>
        apiRequest<{ message: string; ticketId: number; status: string }>(
            `/api/officer/tickets/${id}/status`,
            {
                method: "PUT",
                body: JSON.stringify({ status }),
            }
        ),
        
    getAllKycDocuments: () =>
        apiRequest<KycDocument[]>("/api/kyc/all"),
    getOfficerKycHistory: (filters: { status?: string; documentType?: string; customer?: string; fromDate?: string; toDate?: string } = {}) => {
        const params = new URLSearchParams(); Object.entries(filters).forEach(([key, value]) => { if (value) params.set(key, value); });
        return apiRequest<KycDocument[]>(`/api/kyc/review-history${params.size ? `?${params}` : ""}`);
    },
    
    getKycDocumentFile: (id: number, download = false) =>
        apiFileRequest(`/api/kyc/${id}/file${download ? "?download=true" : ""}`),

    reviewKycDocument: (id: number, status: "Verified" | "Rejected", reviewReason?: string) =>
        apiRequest<{ message: string }>(
            `/api/kyc/${id}/review`,
            {
                method: "PUT",
                body: JSON.stringify({ status, reviewReason }),
            }
        ),

    getOfficerApplications: () =>
        apiRequest<Application[]>("/api/applications/review-queue"),
    getOfficerApplicationHistory: (filters: { status?: string; customer?: string; product?: string; fromDate?: string; toDate?: string } = {}) => {
        const params = new URLSearchParams(); Object.entries(filters).forEach(([key, value]) => { if (value) params.set(key, value); });
        return apiRequest<Application[]>(`/api/applications/review-history${params.size ? `?${params}` : ""}`);
    },

    getOfficerApplication: (id: number) =>
        apiRequest<Application>(`/api/applications/review/${id}`),

    reviewApplication: (id: number, status: "Approved" | "Rejected", reviewReason?: string) =>
        apiRequest<{ message: string }>(
            `/api/applications/${id}/status`,
            {
                method: "PUT",
                body: JSON.stringify({ status, reviewReason }),
            }
        ),

    getCustomerTicketMessages: (ticketId: number) =>
        apiRequest<TicketMessage[]>(
            `/api/support-tickets/${ticketId}/messages`
        ),
    
    sendCustomerTicketMessage: (ticketId: number, message: string) =>
        apiRequest<{ message: string; data: TicketMessage }>(
            `/api/support-tickets/${ticketId}/messages`,
            {
                method: "POST",
                body: JSON.stringify({ message }),
            }
        ),
        
    getOfficerTicketMessages: (ticketId: number, signal?: AbortSignal) =>
        apiRequest<TicketMessage[]>(
            `/api/officer/tickets/${ticketId}/messages`,
            { signal }
        ),
        
    sendOfficerTicketMessage: (ticketId: number, message: string) =>
        apiRequest<{ message: string; data: TicketMessage }>(
            `/api/officer/tickets/${ticketId}/messages`,
            {
                method: "POST",
                body: JSON.stringify({ message }),
            }
        ),

    sendCustomerTicketMessageWithAttachments: (ticketId: number, message: string, files: File[]) => {
      const form = new FormData();
      form.append("message", message);
      files.forEach((file) => form.append("files", file));
      return apiRequest<{ message: string; data: TicketMessage }>(`/api/tickets/${ticketId}/messages/attachments`, { method: "POST", body: form });
    },
    sendOfficerTicketMessageWithAttachments: (ticketId: number, message: string, files: File[]) => {
      const form = new FormData();
      form.append("message", message);
      files.forEach((file) => form.append("files", file));
      return apiRequest<{ message: string; data: TicketMessage }>(`/api/tickets/${ticketId}/messages/attachments`, { method: "POST", body: form });
    },
    getTicketMessageAttachment: (ticketId: number, messageId: number, attachmentId: number) =>
      apiFileRequest(`/api/tickets/${ticketId}/messages/${messageId}/attachments/${attachmentId}`),
};
