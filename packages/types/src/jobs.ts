// Jobs, job applications and job request/query shapes.

import type { ApplicationStatus, JobStatus, JobUrgency } from './status.js';
import type { Category } from './workers.js';

// ─── Jobs ─────────────────────────────────────────────────────────────────────

export interface Job {
  id: string;
  title: string;
  description: string;
  budget?: number | null;
  skills: string[];
  urgency: JobUrgency;
  escrowAmount?: number | null;
  escrowTxId?: string | null;
  status: JobStatus;
  expiresAt?: string | null;
  renewedAt?: string | null;
  createdAt: string;
  updatedAt: string;
  category: Category;
  location?: { id: string; city: string; state?: string | null; country: string } | null;
  postedBy: { id: string; firstName: string; lastName: string; avatar?: string | null };
  _count?: { applications: number; messages: number };
}

export interface JobApplication {
  id: string;
  jobId: string;
  workerId: string;
  coverLetter?: string | null;
  proposedRate?: number | null;
  status: ApplicationStatus;
  createdAt: string;
  updatedAt: string;
  job?: { id: string; title: string; postedById: string };
  worker?: {
    id: string;
    name: string;
    avatar?: string | null;
    email?: string | null;
    category?: Category;
  };
}

export interface CreateJobBody {
  title: string;
  description: string;
  budget?: number;
  skills: string[];
  urgency?: JobUrgency;
  categoryId: string;
  locationId?: string;
  expiresAt?: string;
}

export type UpdateJobBody = Partial<CreateJobBody>;

export interface JobQuery {
  page?: number;
  limit?: number;
  status?: JobStatus;
  urgency?: JobUrgency;
  categoryId?: string;
  locationId?: string;
  search?: string;
}

export interface CreateJobApplicationBody {
  coverLetter?: string;
  proposedRate?: number;
}

export interface UpdateJobApplicationBody {
  status: ApplicationStatus;
}

// ─── Service-layer request aliases ───────────────────────────────────────────
// These names are used by the API service layer; they alias the wire-level
// body types above so controllers and services share one definition.

export type CreateJobRequest = CreateJobBody;
export type UpdateJobRequest = UpdateJobBody;
export type UpdateApplicationStatusRequest = UpdateJobApplicationBody;

export interface ListJobsQuery {
  categoryId?: string;
  status?: JobStatus | 'all';
  search?: string;
  skills?: string;
  urgency?: JobUrgency;
  minBudget?: number;
  maxBudget?: number;
  page?: number;
  limit?: number;
}
