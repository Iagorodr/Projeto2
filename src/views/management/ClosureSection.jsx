import { useState } from "react";
import { Plus, X } from "lucide-react";
import { COLORS } from "../../styles/colors.js";
import { styles } from "../../styles/styles.js";
import { isClosureCover, isoDateStr } from "../../models/utils.js";

// Cliente indisponível de X a Y (greve, férias do cliente…). Ver `isClosureCover` em utils.js.
// Guarda um registo `kind:"closure"` em `covers`; nesses dias o cliente sai da agenda e das Revisões.
export default function ClosureSection({ client, covers = [], setCovers, t }) {
  const today = isoDateStr(new Date());
  const [open, setOpen] = useState(false);
  const [from, setFrom] = useState(today);
  const [to, setTo] = useState(today);
  const [reason, setReason] = useState("strike");
  const [note, setNote] = useState("");
  const list = (covers || []).filter((cv) => isClosureCover(cv) && cv.clientId === client.id)
    .sort((a, b) => String(b.from).localeCompare(String(a.from)));
  const fmt = (iso) => { const [y, m, d] = String(iso).split("-"); return `${d}/${m}/${y}`; };
  const valid = from && to && from <= to;
  function save() {
    if (!valid || !setCovers) return;
    const cv = { id: `cl-${client.id}-${from}-${Date.now().toString(36)}`, kind: "closure", clientId: client.id, from, to, reason, note: note.trim() };
    setCovers((prev) => [...(prev || []), cv]);
    setOpen(false); setNote(""); setReason("strike");
  }
  const remove = (id) => setCovers((prev) => (prev || []).filter((cv) => cv.id !== id));
  const reasons = [["strike", t.closureStrike], ["vacation", t.closureVacation], ["other", t.closureOther]];
  const field = { ...styles.input, minHeight: 44 };
  return (
    <div>
      {list.length === 0 && !open && <div style={{ fontSize: 13, color: COLORS.ink3, marginBottom: 10 }}>{t.closureNone}</div>}
      {list.map((cv) => (
        <div key={cv.id} style={{ display: "flex", alignItems: "center", gap: 10, padding: "10px 0", borderBottom: `1px solid ${COLORS.line || "#0001"}` }}>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontSize: 14, fontWeight: 700, color: COLORS.ink }}>{cv.from === cv.to ? fmt(cv.from) : `${fmt(cv.from)} – ${fmt(cv.to)}`}</div>
            <div style={{ fontSize: 12.5, color: COLORS.ink2 }}>{(reasons.find((r) => r[0] === cv.reason) || reasons[2])[1]}{cv.note ? ` · ${cv.note}` : ""}</div>
          </div>
          <button type="button" aria-label={t.closureRemove} onClick={() => remove(cv.id)} style={{ width: 40, height: 40, borderRadius: 20, border: "none", background: COLORS.bg, cursor: "pointer", display: "grid", placeItems: "center", color: COLORS.ink2 }}><X size={16} /></button>
        </div>
      ))}
      {open ? (
        <div style={{ display: "grid", gap: 10, marginTop: 10 }}>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
            <label style={{ fontSize: 12, fontWeight: 600, color: COLORS.ink2 }}>{t.closureFrom}
              <input type="date" style={field} value={from} onChange={(e) => { setFrom(e.target.value); if (to < e.target.value) setTo(e.target.value); }} /></label>
            <label style={{ fontSize: 12, fontWeight: 600, color: COLORS.ink2 }}>{t.closureTo}
              <input type="date" style={field} value={to} min={from} onChange={(e) => setTo(e.target.value)} /></label>
          </div>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            {reasons.map(([k, label]) => (
              <button key={k} type="button" onClick={() => setReason(k)} style={{ minHeight: 40, padding: "0 14px", borderRadius: 20, border: "none", cursor: "pointer", fontSize: 13, fontWeight: 600, background: reason === k ? COLORS.primary : COLORS.bg, color: reason === k ? "#fff" : COLORS.ink2 }}>{label}</button>
            ))}
          </div>
          <input style={field} value={note} placeholder={t.closureNote} onChange={(e) => setNote(e.target.value)} />
          <div style={{ fontSize: 12, color: COLORS.ink3 }}>{t.closureHint}</div>
          <div style={{ display: "flex", gap: 8 }}>
            <button type="button" disabled={!valid} onClick={save} style={{ minHeight: 44, padding: "0 18px", borderRadius: 22, border: "none", cursor: valid ? "pointer" : "default", opacity: valid ? 1 : 0.5, fontWeight: 700, background: COLORS.primary, color: "#fff" }}>{t.closureSave}</button>
            <button type="button" onClick={() => setOpen(false)} style={{ minHeight: 44, padding: "0 16px", borderRadius: 22, border: "none", cursor: "pointer", fontWeight: 600, background: COLORS.bg, color: COLORS.ink2 }}>{t.closureCancel}</button>
          </div>
        </div>
      ) : (
        <button type="button" onClick={() => setOpen(true)} style={{ display: "inline-flex", alignItems: "center", gap: 6, minHeight: 40, padding: "0 14px", borderRadius: 20, border: "none", cursor: "pointer", fontSize: 13, fontWeight: 600, background: COLORS.bg, color: COLORS.ink2, marginTop: 6 }}><Plus size={14} />{t.closureAdd}</button>
      )}
    </div>
  );
}
