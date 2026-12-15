import "server-only";
import { cached, TAGS, TTL, type Stamped } from "../cache";
import { listCategories, listSubcategories } from "./store";
import type { CategoryRow, SubcategoryRow } from "./types";

// Cached read side of the services pages (24 h, invalidated by every services mutation).
// The server actions keep using the live `store.listCategories` (e.g. computeMove must see the real order).
const policy = { ttl: TTL.services, tags: [TAGS.services] };

export const loadCategories = (): Promise<Stamped<CategoryRow[]>> => cached(listCategories, ["services-categories"], policy);
export const loadSubcategories = (): Promise<Stamped<SubcategoryRow[]>> => cached(listSubcategories, ["services-subcategories"], policy);
