import { useState } from "react";
import { COLORS } from "../../styles/colors.js";
import { POSTPONE_T } from "../../models/i18nPostpone.js";
import { unavailableInbox, staffById, clientById, clientDurationOn, clientPartMinutes, dowOfIso } from "../../models/utils.js";
import { Card, Button } from "./ui/index.js";

// Gerência (Notas): visitas que o funcionário avisou que "não foi possível fazer" (greve, cliente fechado…).
// O aviso já tirou o cliente desse dia; aqui a gerência decide caso a caso: refazer, pagar ao funcionário ou perder o dia.
function UnavailableInbox({ lang, absences, setAbsences, setHorasData, staff, clients, onToast }) {
  const t = POSTPONE_T[lang] || POSTPONE_T.pt;
  const items = unavailableInbox(absences);
  const [payFor, setPayFor] = useState(null); // { id, hours }
  if (items.length === 0) return null;
  const dm = (iso) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;
  function decide(id, decision, extra = {}) {
    setAbsences((prev) => (prev || []).map((a) => (a.id === id ? { ...a, decision, seen: true, decidedAt: new Date().toISOString(), ...extra } : a)));
    onToast?.(t.decidedToast);
  }
  function pay(it) {
    const hours = Number(String(payFor.hours).replace(",", "."));
    if (!(hours > 0) || !setHorasData) return;
    const entry = { date: it.date, clientId: it.clientId, hours, extra: false, extraMinutes: 0, approved: false, voided: false, byManagement: true, unavailablePay: true };
    setHorasData((prev) => {
      const cur = (prev && prev[it.byStaffId]) || { status: "pendente", paid: false, entries: [], lockedWeeks: {}, noClientDays: [] };
      return { ...prev, [it.byStaffId]: { ...cur, entries: [...(cur.entries || []), entry] } };
    });
    decide(it.id, "pay", { payHours: hours });
    setPayFor(null);
    onToast?.(t.payToast);
  }
  return (
    <div style={{ marginBottom: 20 }}>
      <div style={{ fontSize: 14, fontWeight: 700, color: COLORS.ink }}>{t.naInboxTitle}</div>
      <div style={{ fontSize: 12, color: COLORS.ink3, margin: "2px 0 10px" }}>{t.naInboxHint}</div>
      <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
        {items.map((it) => {
          const who = (staffById(staff, it.byStaffId)?.name || "").split(" ")[0] || "—";
          const cl = clientById(clients, it.clientId);
          const row = (absences || []).find((a) => a.id === it.id);
          const owners = (row && row.owners && row.owners.length) || 1;
          const defHours = cl ? Math.round((clientPartMinutes(cl, dowOfIso(it.date), owners) / 60) * 100) / 100 : 0;
          return (
            <Card key={it.id} style={{ padding: 12, display: "flex", flexDirection: "column", gap: 8 }}>
              <div style={{ fontSize: 13.5, color: COLORS.ink }}>{t.naLine(who, cl?.name || "—", dm(it.date), t.reasons[it.reason] || t.reasons.other)}</div>
              {it.note && <div style={{ fontSize: 12.5, color: COLORS.ink2 }}>“{it.note}”</div>}
              {payFor && payFor.id === it.id ? (
                <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
                  <label style={{ fontSize: 12.5, color: COLORS.ink2 }}>{t.payHoursLabel}
                    <input inputMode="decimal" value={payFor.hours} onChange={(e) => setPayFor({ id: it.id, hours: e.target.value })} style={{ marginLeft: 8, width: 70, minHeight: 40, borderRadius: 10, border: `1.5px solid ${COLORS.line}`, padding: "0 10px", fontSize: 15 }} /></label>
                  <Button variant="primary" onClick={() => pay(it)}>{t.payConfirm}</Button>
                  <Button variant="secondary" onClick={() => setPayFor(null)}>×</Button>
                </div>
              ) : (
                <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                  <Button variant="secondary" onClick={() => decide(it.id, "redo")}>{t.decRedo}</Button>
                  <Button variant="secondary" onClick={() => setPayFor({ id: it.id, hours: String(defHours) })}>{t.decPay}</Button>
                  <Button variant="secondary" onClick={() => decide(it.id, "lost")}>{t.decLost}</Button>
                </div>
              )}
              {cl && !payFor && <div style={{ fontSize: 11.5, color: COLORS.ink3 }}>{t.decRedoHint}</div>}
            </Card>
          );
        })}
      </div>
    </div>
  );
}

export default UnavailableInbox;
