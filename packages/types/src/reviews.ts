// Reviews and rating distribution.

// ─── Review ───────────────────────────────────────────────────────────────────

export interface Review {
  id: string;
  rating: number;
  comment?: string | null;
  workerId: string;
  authorId: string;
  createdAt: string;
  author: {
    id: string;
    firstName: string;
    lastName: string;
    avatar?: string | null;
  };
}

export interface CreateReviewDTO {
  rating: number;
  comment?: string;
}

export interface RatingDistributionEntry {
  rating: number;
  count: number;
  percentage: number;
}
