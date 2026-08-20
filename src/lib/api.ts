// Central API client for the ZYNOVEXA Node.js backend.
// Replaces @supabase/supabase-js calls (supabase.from/.auth/.storage/.functions) across the app.

const API_BASE = import.meta.env.VITE_API_URL || "http://localhost:4000";

const ACCESS_KEY = "zynovexa_access_token";
const REFRESH_KEY = "zynovexa_refresh_token";

export function getAccessToken() {
  return localStorage.getItem(ACCESS_KEY);
}
export function getRefreshToken() {
  return localStorage.getItem(REFRESH_KEY);
}
export function setTokens(accessToken: string, refreshToken: string) {
  localStorage.setItem(ACCESS_KEY, accessToken);
  localStorage.setItem(REFRESH_KEY, refreshToken);
}
export function clearTokens() {
  localStorage.removeItem(ACCESS_KEY);
  localStorage.removeItem(REFRESH_KEY);
}

export class ApiError extends Error {
  status: number;
  body: any;
  constructor(message: string, status: number, body?: any) {
    super(message);
    this.status = status;
    this.body = body;
  }
}

let refreshPromise: Promise<boolean> | null = null;

async function tryRefresh(): Promise<boolean> {
  const refreshToken = getRefreshToken();
  if (!refreshToken) return false;
  if (!refreshPromise) {
    refreshPromise = fetch(`${API_BASE}/auth/refresh`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ refreshToken }),
    })
      .then(async (res) => {
        if (!res.ok) return false;
        const data = await res.json();
        setTokens(data.accessToken, data.refreshToken);
        return true;
      })
      .catch(() => false)
      .finally(() => {
        refreshPromise = null;
      });
  }
  return refreshPromise;
}

interface RequestOptions {
  method?: string;
  body?: unknown;
  isForm?: boolean;
  skipAuth?: boolean;
  _retried?: boolean;
}

async function request<T = any>(path: string, opts: RequestOptions = {}): Promise<T> {
  const { method = "GET", body, isForm = false, skipAuth = false, _retried = false } = opts;
  const headers: Record<string, string> = {};
  if (!isForm) headers["Content-Type"] = "application/json";
  if (!skipAuth) {
    const token = getAccessToken();
    if (token) headers["Authorization"] = `Bearer ${token}`;
  }

  const res = await fetch(`${API_BASE}${path}`, {
    method,
    headers,
    body: body ? (isForm ? (body as FormData) : JSON.stringify(body)) : undefined,
  });

  if (res.status === 401 && !skipAuth && !_retried) {
    const refreshed = await tryRefresh();
    if (refreshed) return request<T>(path, { ...opts, _retried: true });
    clearTokens();
  }

  if (res.status === 204) return undefined as T;

  const text = await res.text();
  let data: any = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = text;
  }

  if (!res.ok) {
    throw new ApiError(data?.error || `Request failed with status ${res.status}`, res.status, data);
  }
  return data as T;
}

// ============ AUTH ============
const auth = {
  register: (email: string, password: string, full_name: string, role: string) =>
    request<{ user: { id: string; email: string }; needsVerification: boolean }>("/auth/register", {
      method: "POST",
      body: { email, password, full_name, role },
      skipAuth: true,
    }),
  verifyOtp: (email: string, code: string) =>
    request<{ user: { id: string; email: string }; accessToken: string; refreshToken: string }>("/auth/verify-otp", {
      method: "POST",
      body: { email, code },
      skipAuth: true,
    }),
  resendOtp: (email: string) => request("/auth/resend-otp", { method: "POST", body: { email }, skipAuth: true }),
  login: (email: string, password: string) =>
    request<{ user: { id: string; email: string }; accessToken: string; refreshToken: string }>("/auth/login", {
      method: "POST",
      body: { email, password },
      skipAuth: true,
    }),
  logout: () => request("/auth/logout", { method: "POST" }),
  me: () => request<{
    id: string; email: string; email_verified: boolean; full_name: string | null;
    avatar_url: string | null; organization_name: string | null; organization_type: string | null;
    bio: string | null; website: string | null; roles: string[];
  }>("/auth/me"),
  forgotPassword: (email: string) => request("/auth/forgot-password", { method: "POST", body: { email }, skipAuth: true }),
  verifyResetOtp: (email: string, code: string) =>
    request<{ resetToken: string }>("/auth/verify-reset-otp", { method: "POST", body: { email, code }, skipAuth: true }),
  resetPassword: (token: string, password: string) =>
    request("/auth/reset-password", { method: "POST", body: { token, password }, skipAuth: true }),
};

// ============ PROBLEMS ============
const problems = {
  list: (params: Record<string, string | number> = {}) =>
    request(`/problems?${new URLSearchParams(params as any)}`),
  mine: () => request("/problems/mine"),
  get: (id: string) => request(`/problems/${id}`),
  create: (data: any) => request("/problems", { method: "POST", body: data }),
  update: (id: string, data: any) => request(`/problems/${id}`, { method: "PATCH", body: data }),
  remove: (id: string) => request(`/problems/${id}`, { method: "DELETE" }),
  interestStatus: (id: string, sessionId: string) =>
    request<{ interested: boolean }>(`/problems/${id}/interest-status?${new URLSearchParams({ session_id: sessionId })}`),
  interest: (id: string, sessionId: string) => request(`/problems/${id}/interest`, { method: "POST", body: { session_id: sessionId } }),
  uninterest: (id: string, sessionId: string) => request(`/problems/${id}/interest`, { method: "DELETE", body: { session_id: sessionId } }),
  interestedUsers: (id: string) => request(`/problems/${id}/interested-users`),
  generateMatches: (id: string) => request(`/problems/${id}/generate-matches`, { method: "POST" }),
};

// ============ SOLUTIONS ============
const solutions = {
  listByProblem: (problemId: string) => request(`/solutions?problem_id=${problemId}`),
  mine: () => request("/solutions/mine"),
  forMyProblems: () => request("/solutions/for-my-problems"),
  publicAccepted: () => request("/solutions/public-accepted"),
  byInnovator: (userId: string) => request(`/solutions/by-innovator/${userId}`),
  get: (id: string) => request(`/solutions/${id}`),
  create: (data: any) => request("/solutions", { method: "POST", body: data }),
  update: (id: string, data: any) => request(`/solutions/${id}`, { method: "PATCH", body: data }),
  remove: (id: string) => request(`/solutions/${id}`, { method: "DELETE" }),
  approve: (id: string) => request(`/solutions/${id}/approve`, { method: "POST" }),
  replies: {
    list: (solutionId: string) => request(`/solutions/${solutionId}/replies`),
    create: (solutionId: string, content: string) =>
      request(`/solutions/${solutionId}/replies`, { method: "POST", body: { content } }),
  },
};

// ============ INNOVATIONS ============
const innovations = {
  list: (params: Record<string, string | number> = {}) =>
    request(`/innovations?${new URLSearchParams(params as any)}`),
  mine: () => request("/innovations/mine"),
  get: (id: string) => request(`/innovations/${id}`),
  create: (data: any) => request("/innovations", { method: "POST", body: data }),
  update: (id: string, data: any) => request(`/innovations/${id}`, { method: "PATCH", body: data }),
  remove: (id: string) => request(`/innovations/${id}`, { method: "DELETE" }),
  like: (id: string, sessionId: string) => request(`/innovations/${id}/like`, { method: "POST", body: { session_id: sessionId } }),
  unlike: (id: string, sessionId: string) => request(`/innovations/${id}/like`, { method: "DELETE", body: { session_id: sessionId } }),
  likeStatus: (id: string, sessionId: string) =>
    request<{ liked: boolean }>(`/innovations/${id}/like-status?${new URLSearchParams({ session_id: sessionId })}`),
  trackView: (id: string) => request(`/innovations/${id}/track-view`, { method: "POST" }),
  trackMessageClick: (id: string, sessionId: string) =>
    request(`/innovations/${id}/message-click`, { method: "POST", body: { session_id: sessionId } }),
  enterpriseViews: {
    mine: () => request("/innovations/enterprise-views/mine"),
    track: (id: string) => request(`/innovations/${id}/track-enterprise-view`, { method: "POST" }),
  },
  comments: {
    list: (innovationId: string) => request(`/innovations/${innovationId}/comments`),
    create: (innovationId: string, content: string) =>
      request(`/innovations/${innovationId}/comments`, { method: "POST", body: { content } }),
    remove: (innovationId: string, commentId: string) =>
      request(`/innovations/${innovationId}/comments/${commentId}`, { method: "DELETE" }),
  },
};

// ============ PROFILES ============
const profiles = {
  get: (id: string) => request(`/profiles/${id}`),
  getCard: (id: string) => request(`/profiles/${id}/card`),
  updateMe: (data: any) => request("/profiles/me", { method: "PATCH", body: data }),
};

// ============ BOOKMARKS / CONNECTIONS / SOCIAL ============
const bookmarks = {
  list: () => request("/bookmarks"),
  create: (data: { problem_id?: string; solution_id?: string; innovation_id?: string }) =>
    request("/bookmarks", { method: "POST", body: data }),
  remove: (id: string) => request(`/bookmarks/${id}`, { method: "DELETE" }),
};

const connections = {
  list: () => request("/connections"),
  getWith: (otherUserId: string) => request(`/connections/with/${otherUserId}`),
  create: (recipient_id: string) => request("/connections", { method: "POST", body: { recipient_id } }),
  respond: (id: string, status: "accepted" | "rejected") => request(`/connections/${id}`, { method: "PATCH", body: { status } }),
  remove: (id: string) => request(`/connections/${id}`, { method: "DELETE" }),
  removeWith: (otherUserId: string) => request(`/connections/with/${otherUserId}`, { method: "DELETE" }),
};

const restrictions = {
  list: () => request("/restrictions"),
  create: (restricted_user_id: string) => request("/restrictions", { method: "POST", body: { restricted_user_id } }),
  remove: (restrictedUserId: string) => request(`/restrictions/${restrictedUserId}`, { method: "DELETE" }),
};

const privacySettings = {
  get: () => request("/privacy-settings"),
  update: (data: any) => request("/privacy-settings", { method: "PUT", body: data }),
};

// ============ FORM DRAFTS (autosave) ============
const formDrafts = {
  get: (form_type: string, entity_id?: string) =>
    request(`/form-drafts?${new URLSearchParams({ form_type, ...(entity_id ? { entity_id } : {}) })}`),
  save: (form_type: string, form_data: any, entity_id?: string) =>
    request("/form-drafts", { method: "PUT", body: { form_type, form_data, entity_id } }),
  clear: (form_type: string, entity_id?: string) =>
    request(`/form-drafts?${new URLSearchParams({ form_type, ...(entity_id ? { entity_id } : {}) })}`, { method: "DELETE" }),
};

const blocks = {
  list: () => request("/blocks"),
  create: (blocked_user_id: string) => request("/blocks", { method: "POST", body: { blocked_user_id } }),
  remove: (blockedUserId: string) => request(`/blocks/${blockedUserId}`, { method: "DELETE" }),
  status: (otherUserId: string) =>
    request<{ i_blocked_them: boolean; they_blocked_me: boolean }>(`/blocks/status/${otherUserId}`),
};

const reports = {
  user: (reported_user_id: string, reason: string, description?: string) =>
    request("/reports/user", { method: "POST", body: { reported_user_id, reason, description } }),
  content: (content_type: string, content_id: string, reason: string, description?: string) =>
    request("/reports/content", { method: "POST", body: { content_type, content_id, reason, description } }),
};

// ============ MESSAGING ============
const messaging = {
  conversations: {
    list: () => request("/messaging/conversations"),
    create: (other_user_id: string) => request("/messaging/conversations", { method: "POST", body: { other_user_id } }),
  },
  messages: {
    list: (conversationId: string, params: { limit?: number; before?: string } = {}) =>
      request(`/messaging/conversations/${conversationId}/messages?${new URLSearchParams(params as any)}`),
    send: (conversationId: string, text: string, opts: { type?: string; reply_to_message_id?: string; attachments?: any[] } = {}) =>
      request(`/messaging/conversations/${conversationId}/messages`, { method: "POST", body: { text, ...opts } }),
    update: (messageId: string, text: string) => request(`/messaging/messages/${messageId}`, { method: "PATCH", body: { text } }),
    remove: (messageId: string) => request(`/messaging/messages/${messageId}`, { method: "DELETE" }),
    removeForEveryone: (messageId: string) => request(`/messaging/messages/${messageId}/for-everyone`, { method: "DELETE" }),
  },
  attachments: {
    remove: (attachmentId: string) => request(`/messaging/attachments/${attachmentId}`, { method: "DELETE" }),
  },
  markRead: (conversationId: string) => request(`/messaging/conversations/${conversationId}/read`, { method: "POST" }),
  unreadCount: () => request<{ count: number }>("/messaging/unread-count"),
  preferences: {
    get: () => request("/messaging/preferences"),
    update: (data: any) => request("/messaging/preferences", { method: "PATCH", body: data }),
  },
};

// ============ NOTIFICATIONS ============
const notifications = {
  list: (params: { limit?: number; offset?: number; unread_only?: boolean } = {}) =>
    request(`/notifications?${new URLSearchParams(params as any)}`),
  markRead: (id: string) => request(`/notifications/${id}/read`, { method: "PATCH" }),
  markAllRead: () => request("/notifications/mark-all-read", { method: "POST" }),
  remove: (id: string) => request(`/notifications/${id}`, { method: "DELETE" }),
  preferences: {
    get: () => request("/notifications/preferences"),
    update: (data: any) => request("/notifications/preferences", { method: "PATCH", body: data }),
  },
};

// ============ INVESTMENTS ============
const investments = {
  mine: () => request("/investments/mine"),
  listByProblem: (problemId: string) => request(`/investments?problem_id=${problemId}`),
  create: (data: any) => request("/investments", { method: "POST", body: data }),
  update: (id: string, data: any) => request(`/investments/${id}`, { method: "PATCH", body: data }),
  interests: {
    list: (params: { problem_id?: string; innovation_id?: string }) =>
      request(`/investments/interests?${new URLSearchParams(params as any)}`),
    mine: () => request("/investments/interests/mine"),
    create: (data: any) => request("/investments/interests", { method: "POST", body: data }),
    updateStatus: (id: string, status: string) => request(`/investments/interests/${id}`, { method: "PATCH", body: { status } }),
  },
};

// ============ ADMIN ============
const admin = {
  stats: () => request("/admin/stats"),
  users: {
    list: (params: { search?: string; limit?: number; offset?: number } = {}) =>
      request(`/admin/users?${new URLSearchParams(params as any)}`),
    addRole: (userId: string, role: string) => request(`/admin/users/${userId}/roles`, { method: "POST", body: { role } }),
    removeRole: (userId: string, role: string) => request(`/admin/users/${userId}/roles/${role}`, { method: "DELETE" }),
    suspend: (userId: string, data: { reason: string; is_permanent?: boolean; expires_at?: string }) =>
      request(`/admin/users/${userId}/suspend`, { method: "POST", body: data }),
    unsuspend: (userId: string) => request(`/admin/users/${userId}/unsuspend`, { method: "POST" }),
  },
  reports: {
    content: {
      list: (status = "pending", limit = 50) => request(`/admin/reports/content?status=${status}&limit=${limit}`),
      update: (id: string, data: { status: string; admin_notes?: string }) =>
        request(`/admin/reports/content/${id}`, { method: "PATCH", body: data }),
    },
    users: {
      list: (status = "pending", limit = 50) => request(`/admin/reports/users?status=${status}&limit=${limit}`),
      update: (id: string, status: string) => request(`/admin/reports/users/${id}`, { method: "PATCH", body: { status } }),
    },
  },
  approveSolution: (id: string) => request(`/admin/solutions/${id}/approve`, { method: "POST" }),
  auditLogs: (params: { limit?: number; offset?: number; user_id?: string; action?: string } = {}) =>
    request(`/admin/audit-logs?${new URLSearchParams(params as any)}`),
};

// ============ AI ============
const ai = {
  chatAssistant: (messages: { role: string; content: string }[], ctx: { language?: string; page?: string; userRole?: string; userName?: string } = {}) =>
    request<{ reply: string }>("/ai/chat-assistant", { method: "POST", body: { messages, ...ctx } }),
  generateTaglines: (title: string, count = 5) =>
    request<{ taglines: string[] }>("/ai/generate-taglines", { method: "POST", body: { title, count } }),
  rewriteDescription: (text: string, tone: "professional" | "friendly" | "concise" = "professional", maxWords = 150) =>
    request<{ rewritten: string }>("/ai/rewrite-description", { method: "POST", body: { text, tone, maxWords } }),
  generateOverview: (data: { title: string; tagline: string; category: string; description: string; transcript?: string; videoUrl?: string }) =>
    request<{ script: string; key_points: string[]; emotion: string; robot_theme: string; transcript_used: boolean }>(
      "/ai/generate-innovation-overview", { method: "POST", body: data }
    ),
  checkRedundancy: (data: { title: string; tagline: string; category: string; description: string; without_product: string; with_product: string; exclude_id?: string }) =>
    request<{ block: boolean; warning?: boolean; reason?: string; matches: any[] }>("/ai/check-innovation-redundancy", { method: "POST", body: data }),
  moderateImage: (image_url: string) =>
    request<{ decision: "approve" | "reject"; reasons: string[] }>("/ai/moderate-image", { method: "POST", body: { image_url } }),
};

// ============ ACCOUNT ============
const account = {
  changePassword: (newPassword: string) => request("/account/password", { method: "PATCH", body: { newPassword } }),
  delete: () => request("/account", { method: "DELETE" }),
};

// ============ UPLOADS (replaces supabase.storage) ============
const uploads = {
  upload: async (file: File, bucket: string): Promise<{ url: string; key: string }> => {
    const formData = new FormData();
    formData.append("file", file);
    formData.append("bucket", bucket);
    return request("/uploads", { method: "POST", body: formData, isForm: true });
  },
};

// ============ SEARCH ============
const search = {
  global: (q: string) => request<{ problems: any[]; innovations: any[]; solutions: any[]; profiles: any[] }>(
    `/search?${new URLSearchParams({ q })}`
  ),
};

export const api = {
  auth, profiles, problems, solutions, innovations, bookmarks, connections, restrictions, blocks, reports,
  messaging, notifications, investments, admin, ai, account, uploads, formDrafts, privacySettings, search,
};

export { API_BASE };
