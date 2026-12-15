export type CategoryRow = {
  id: string;
  name: string;
  imageUrl: string;
  isActive: boolean;
  sortOrder: number;
  createdAtMs: number;
  serviceCount: number;
};

export type SubcategoryRow = {
  id: string;
  name: string;
  categoryId: string;
  categoryName: string;
  isActive: boolean;
  /** "requested" | "approved" | "rejected" (missing = approved, like Flutter). */
  status: string;
  rejectionReason: string | null;
  isFromAdmin: boolean;
  createdAtMs: number;
  requestedAtMs: number | null;
  requestedUserName: string | null;
};

export type ServiceHit = { id: string; name: string; categoryId: string; subcategoryId: string };
