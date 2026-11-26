import type {
  ApplicationPacket,
  CandidateProfile,
  GenerateApplicationRequest,
  HealthResponse,
  IngestProfileRequest,
  IngestProfileResponse,
  JobIntakeRequest,
  ParsedJobPost,
  UpdateApplicationRequest,
} from '@jobcraft/shared';

const API_BASE =
  process.env.NEXT_PUBLIC_API_URL?.replace(/\/$/, '') || 'http://localhost:4000';

async function requestJson<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`${API_BASE}${path}`, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      ...(init?.headers ?? {}),
    },
    cache: 'no-store',
  });

  if (!response.ok) {
    let message = `Request failed (${response.status})`;
    try {
      const errBody = (await response.json()) as { message?: string | string[] };
      if (Array.isArray(errBody.message)) {
        message = errBody.message.join(', ');
      } else if (typeof errBody.message === 'string') {
        message = errBody.message;
      }
    } catch {
      // keep fallback message
    }
    throw new Error(message);
  }

  return (await response.json()) as T;
}

export async function fetchHealth(): Promise<HealthResponse> {
  return requestJson<HealthResponse>('/api/health');
}

export async function fetchProfile(): Promise<CandidateProfile | null> {
  const data = await requestJson<{ profile: CandidateProfile | null }>('/api/profile');
  return data.profile;
}

export async function ingestProfile(
  payload: IngestProfileRequest
): Promise<IngestProfileResponse> {
  return requestJson<IngestProfileResponse>('/api/profile/ingest', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function intakeJobPost(
  payload: JobIntakeRequest
): Promise<ParsedJobPost> {
  return requestJson<ParsedJobPost>('/api/jobs/intake', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function fetchJobs(): Promise<ParsedJobPost[]> {
  const data = await requestJson<{ jobs: ParsedJobPost[] }>('/api/jobs');
  return data.jobs;
}

export async function deleteJob(id: string): Promise<void> {
  await requestJson<{ deleted: boolean; id: string }>(
    `/api/jobs/${encodeURIComponent(id)}`,
    { method: 'DELETE' }
  );
}

export async function generateApplication(
  payload: GenerateApplicationRequest
): Promise<ApplicationPacket> {
  return requestJson<ApplicationPacket>('/api/applications/generate', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function fetchApplications(): Promise<ApplicationPacket[]> {
  const data = await requestJson<{ applications: ApplicationPacket[] }>(
    '/api/applications'
  );
  return data.applications;
}

export async function updateApplication(
  id: string,
  payload: UpdateApplicationRequest
): Promise<ApplicationPacket> {
  return requestJson<ApplicationPacket>(
    `/api/applications/${encodeURIComponent(id)}`,
    {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }
  );
}

export async function deleteApplication(id: string): Promise<void> {
  await requestJson<{ deleted: boolean; id: string }>(
    `/api/applications/${encodeURIComponent(id)}`,
    { method: 'DELETE' }
  );
}

const ACTIVE_PACKET_KEY = 'jobcraft.active_packet_id';

export function saveActivePacketId(id: string): void {
  if (typeof window === 'undefined') return;
  window.sessionStorage.setItem(ACTIVE_PACKET_KEY, id);
}

export function readActivePacketId(): string | null {
  if (typeof window === 'undefined') return null;
  return window.sessionStorage.getItem(ACTIVE_PACKET_KEY);
}

export function downloadTextFile(filename: string, content: string): void {
  const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
}
