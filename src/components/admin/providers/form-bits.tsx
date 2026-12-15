export const input = "w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm";
export const check = "flex items-center gap-2 text-sm text-slate-700";

export const Field = ({ label, children }: { label: string; children: React.ReactNode }) => <label className="block text-sm text-slate-600">{label}<div className="mt-1">{children}</div></label>;
export const Hidden = ({ uid }: { uid: string }) => <input type="hidden" name="providerId" value={uid} />;
