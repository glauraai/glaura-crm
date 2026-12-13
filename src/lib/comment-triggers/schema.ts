import { z } from "zod";
import { MATCH_MODES } from "./config";

/** Comma/newline separated keywords → trimmed, de-duplicated list. */
export const splitKeywords = (raw: string) => [...new Set(raw.split(/[,\n]/).map(k => k.trim()).filter(Boolean))];

export const triggerSchema = z.object({
  name: z.string().trim().min(1, "Donnez un nom au déclencheur.").max(80),
  keywords: z.array(z.string().max(40, "Un mot-clé fait 40 caractères au maximum.")).min(1, "Ajoutez au moins un mot-clé.").max(20, "20 mots-clés au maximum."),
  matchMode: z.enum(MATCH_MODES),
  mediaId: z.string().trim().regex(/^\d{5,30}$/, "L’identifiant du post doit être numérique.").nullable(),
  dmText: z.string().trim().min(1, "Le message privé est obligatoire.").max(1000, "Le message privé fait 1000 caractères au maximum."),
  publicReplyText: z.string().trim().max(300, "La réponse publique fait 300 caractères au maximum.").nullable(),
  enrolOnReply: z.boolean(),
});
export type TriggerInput = z.infer<typeof triggerSchema>;

const str = (fd: FormData, key: string) => (typeof fd.get(key) === "string" ? String(fd.get(key)) : "");
export function parseTriggerForm(fd: FormData) {
  return triggerSchema.safeParse({
    name: str(fd, "name"), keywords: splitKeywords(str(fd, "keywords")), matchMode: str(fd, "matchMode") || "WORD",
    mediaId: str(fd, "mediaId").trim() || null, dmText: str(fd, "dmText"),
    publicReplyText: str(fd, "publicReplyText").trim() || null, enrolOnReply: fd.get("enrolOnReply") === "on",
  });
}
