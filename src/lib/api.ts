import {
  getTodayDateString,
  type AssignedPatient,
  type PaginatedReadings,
  type Reading,
  type ReadingValidationErrors,
  type ReportsPayload,
  type UserProfile,
  type UserRole,
} from '../shared/glucose';

// In-memory auth token only (never persisted in localStorage or sessionStorage).
// Session persistence across refreshes is handled by the server's HttpOnly cookie.
let memoryToken: string | null = null;

export function setAuthToken(token: string | null): void {
  memoryToken = token;
}

export function getAuthToken(): string | null {
  return memoryToken;
}

export class ApiError extends Error {
  status: number;
  errors?: ReadingValidationErrors;

  constructor(message: string, status: number, errors?: ReadingValidationErrors) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.errors = errors;
  }
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  headers.set('X-Requested-With', 'Sweety');
  if (init.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  if (memoryToken) {
    headers.set('Authorization', `Bearer ${memoryToken}`);
  }

  const res = await fetch(path, {
    ...init,
    headers,
    credentials: 'same-origin',
  });

  const isJson = res.headers.get('content-type')?.includes('application/json');
  const body = isJson ? await res.json() : null;

  if (!res.ok) {
    const message =
      (body && typeof body.error === 'string' && body.error) ||
      'Something went wrong. Please try again.';
    throw new ApiError(message, res.status, body?.errors);
  }

  return body as T;
}

export const api = {
  async register(input: {
    name: string;
    email: string;
    password: string;
    role: UserRole;
  }): Promise<{ user: UserProfile; token: string }> {
    const data = await request<{ user: UserProfile; token: string }>(
      '/api/auth/register',
      {
        method: 'POST',
        body: JSON.stringify(input),
      }
    );
    setAuthToken(data.token);
    return data;
  },

  async login(input: {
    email: string;
    password: string;
  }): Promise<{ user: UserProfile; token: string }> {
    const data = await request<{ user: UserProfile; token: string }>(
      '/api/auth/login',
      {
        method: 'POST',
        body: JSON.stringify(input),
      }
    );
    setAuthToken(data.token);
    return data;
  },

  async logout(): Promise<void> {
    try {
      await request('/api/auth/logout', { method: 'POST' });
    } finally {
      setAuthToken(null);
    }
  },

  async getMe(): Promise<{ user: UserProfile }> {
    return request<{ user: UserProfile }>('/api/auth/me');
  },

  async getReadings(params: {
    page?: number;
    limit?: number;
    date?: string;
    slot?: string;
    from?: string;
    to?: string;
  }): Promise<PaginatedReadings> {
    const qs = new URLSearchParams();
    if (params.page) qs.set('page', String(params.page));
    if (params.limit) qs.set('limit', String(params.limit));
    if (params.date) qs.set('date', params.date);
    if (params.slot) qs.set('slot', params.slot);
    if (params.from) qs.set('from', params.from);
    if (params.to) qs.set('to', params.to);
    return request<PaginatedReadings>(`/api/readings?${qs.toString()}`);
  },

  async createReading(input: {
    readingDate: string;
    slot: string;
    value: string | number;
    notes?: string;
  }): Promise<{ reading: Reading }> {
    return request<{ reading: Reading }>('/api/readings', {
      method: 'POST',
      body: JSON.stringify({
        ...input,
        clientToday: getTodayDateString(),
      }),
    });
  },

  async updateReading(
    id: number,
    input: {
      readingDate: string;
      slot: string;
      value: string | number;
      notes?: string;
    }
  ): Promise<{ reading: Reading }> {
    return request<{ reading: Reading }>(`/api/readings/${id}`, {
      method: 'PUT',
      body: JSON.stringify({
        ...input,
        clientToday: getTodayDateString(),
      }),
    });
  },

  async deleteReading(id: number): Promise<void> {
    await request(`/api/readings/${id}`, { method: 'DELETE' });
  },

  async getReports(date: string): Promise<ReportsPayload> {
    const qs = new URLSearchParams({ date });
    return request<ReportsPayload>(`/api/reports?${qs.toString()}`);
  },

  // Doctor role endpoints
  async getAssignedPatients(): Promise<{ patients: AssignedPatient[] }> {
    return request<{ patients: AssignedPatient[] }>('/api/doctor/patients');
  },

  async assignPatient(
    email: string
  ): Promise<{ patient: { id: number; name: string; email: string } }> {
    return request('/api/doctor/patients', {
      method: 'POST',
      body: JSON.stringify({ email }),
    });
  },

  async unassignPatient(patientId: number): Promise<void> {
    await request(`/api/doctor/patients/${patientId}`, { method: 'DELETE' });
  },

  async getPatientReports(patientId: number, date: string): Promise<ReportsPayload> {
    const qs = new URLSearchParams({ date });
    return request<ReportsPayload>(
      `/api/doctor/patients/${patientId}/reports?${qs.toString()}`
    );
  },
};
