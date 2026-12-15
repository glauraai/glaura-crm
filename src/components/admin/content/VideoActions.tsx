import { AdminActionForm } from "@/components/admin/AdminActionForm";
import { deleteVideoAction, setVideoBoost, setVideoSuspended } from "@/lib/admin/content/actions";
import type { VideoRow } from "@/lib/admin/content/videos-logic";

const link = "text-xs font-medium";

/** Boost / suspend / delete controls for one video row. Delete needs its confirm checkbox. */
export function VideoActions({ video }: { video: VideoRow }) {
  if (video.status === "deleted") return <span className="text-xs text-slate-400">Supprimée</span>;
  const ids = (
    <>
      <input type="hidden" name="collection" value={video.collection} />
      <input type="hidden" name="videoId" value={video.id} />
    </>
  );
  const suspended = video.status === "suspended";
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-x-4 gap-y-2">
        <AdminActionForm action={setVideoBoost} submitLabel={video.isBoosted ? "Retirer le boost" : "Booster"} className={link}>
          {ids}<input type="hidden" name="boost" value={String(!video.isBoosted)} />
        </AdminActionForm>
        <AdminActionForm action={setVideoSuspended} submitLabel={suspended ? "Réactiver" : "Suspendre"} className={link}>
          {ids}<input type="hidden" name="suspend" value={String(!suspended)} />
        </AdminActionForm>
      </div>
      <details>
        <summary className="cursor-pointer text-xs text-rose-700">Supprimer…</summary>
        <AdminActionForm action={deleteVideoAction} submitLabel="Supprimer" pendingLabel="Suppression…" danger className="mt-2">
          {ids}
          <label className="flex items-start gap-2 text-xs text-slate-700"><input type="checkbox" name="confirm" className="mt-0.5" />Je confirme : la vidéo sera retirée des flux (suppression logique).</label>
        </AdminActionForm>
      </details>
    </div>
  );
}
