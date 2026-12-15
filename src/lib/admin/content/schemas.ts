import { z } from "zod";
import { VIDEO_COLLECTIONS } from "./videos-logic";

const videoId = z.string().trim().min(1, "Identifiant vidéo manquant.").max(200)
  .refine((v) => !/[/\\]/.test(v) && v !== "." && v !== "..", "Identifiant vidéo invalide.");
const base = { collection: z.enum(VIDEO_COLLECTIONS, { error: "Collection invalide." }), videoId };
const boolString = z.enum(["true", "false"]).transform((v) => v === "true");

export const boostSchema = z.object({ ...base, boost: boolString });
export const suspendSchema = z.object({ ...base, suspend: boolString });
export const deleteVideoSchema = z.object({ ...base, confirm: z.literal("on", { error: "Cochez la case de confirmation." }) });
