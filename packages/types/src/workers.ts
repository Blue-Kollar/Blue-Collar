// Workers, categories, portfolio images and worker request shapes.

// ─── Category ─────────────────────────────────────────────────────────────────

export interface Category {
  id: string;
  name: string;
  icon?: string | null;
  description?: string | null;
}

// ─── Worker DTOs ──────────────────────────────────────────────────────────────

export interface PortfolioImage {
  id: string;
  url: string;
  caption?: string | null;
  order?: number;
}

export interface Worker {
  id: string;
  name: string;
  bio?: string | null;
  avatar?: string | null;
  phone?: string | null;
  email?: string | null;
  location?: string | null;
  latitude?: number | null;
  longitude?: number | null;
  isVerified: boolean;
  isActive: boolean;
  locationId?: string | null;
  walletAddress?: string | null;
  categoryId?: string;
  category: Category;
  averageRating?: number | null;
  reviewCount?: number;
  portfolioImages?: PortfolioImage[];
  createdAt?: string | Date;
  updatedAt?: string | Date;
}

export interface CreateWorkerDTO {
  name: string;
  categoryId: string;
  phone?: string;
  email?: string;
  bio?: string;
  walletAddress?: string;
  locationId?: string;
}

export type UpdateWorkerDTO = Partial<CreateWorkerDTO>;

export interface WorkerForm {
  name: string;
  bio?: string;
  phone?: string;
  email?: string;
  location?: string;
  categoryId: string;
  walletAddress?: string;
}

export interface CreateWorkerBody {
  name: string;
  categoryId: string;
  phone?: string;
  email?: string;
  bio?: string;
  walletAddress?: string;
  locationId?: string;
}

export type UpdateWorkerBody = Partial<CreateWorkerBody>;

export interface WorkerQuery {
  page?: number;
  limit?: number;
  categoryId?: string;
  locationId?: string;
  search?: string;
  isVerified?: boolean;
  isActive?: boolean;
}
