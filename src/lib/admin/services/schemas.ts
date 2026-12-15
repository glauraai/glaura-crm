import { z } from "zod";

const id = z.string().trim().min(1, "Identifiant manquant.").max(200);
const name = (label: string) => z.string().trim().min(1, `${label} requis.`).max(80, `${label} trop long (80 caractères max).`);
const bool = z.enum(["true", "false"]).transform((v) => v === "true");

export const createCategorySchema = z.object({ name: name("Nom") });
export const updateCategorySchema = z.object({ categoryId: id, name: name("Nom") });
export const setCategoryActiveSchema = z.object({ categoryId: id, active: bool });
export const moveCategorySchema = z.object({ categoryId: id, direction: z.enum(["up", "down"]) });

export const addSubcategorySchema = z.object({ categoryId: id, name: name("Nom") });
export const renameSubcategorySchema = z.object({ subcategoryId: id, name: name("Nom") });
export const approveSubcategorySchema = z.object({ subcategoryId: id });
export const rejectSubcategorySchema = z.object({
  subcategoryId: id,
  reason: z.string().trim().min(3, "Motif requis (3 caractères min).").max(500, "Motif trop long (500 caractères max)."),
});
export const deleteSubcategorySchema = z.object({ subcategoryId: id, confirmName: z.string().trim().min(1, "Saisissez le nom pour confirmer.") });
