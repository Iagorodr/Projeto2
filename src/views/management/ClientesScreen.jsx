import CopyClientsDialog from "../shared/CopyClientsDialog.jsx";
import { MapTrigger } from "../shared/MapPicker.jsx";
import { useMemo, useState } from "react";
import { useFileUrl } from "../../hooks/useFileUrl.js";
import { findContractor, normName, normalizeContractorColor } from "../../models/contractors.js";
import { FIN } from "../../models/i18nFin.js";
import { Plus, Pencil, MapPin, Phone, Calendar, Euro, ChevronDown, Users, Megaphone, Camera, RefreshCw, X, Image as ImageIcon } from "lucide-react";
import { styles } from "../../styles/styles.js";
import { COLORS } from "../../styles/colors.js";
import { RADIUS, SHADOW } from "../../styles/tokens.js";
import { TYPE_ICONS, AGENDA_DAYS, TODAY, LANG_NAMES, EMPTY_CLIENT } from "../../models/data.js";
import {
  startOfISOWeek, addDays, isoDateStr, clientAppliesThisWeek, weekLabelPT,
  parseDMY, parseClientDate, clientValidityRange, fmtHoursScreen, fmtMinutes, getOpenPeriod, clientTotalHours, clientExpectedHours, clientTeamStaffIds, agendaHoursSuggestion, staffById, activeClientsCount,
  findByName, planHoursRecalc, fmtEuro, pinClientHours, unpinHours, snapshotClientRate, dateStrInPeriod, entryClientName,
} from "../../models/utils.js";
import { T, DAY_LABELS_1_7_BY_LANG } from "../../models/i18n.js";
import { Field, ViewField } from "../shared/Layout.jsx";
import { DateField, DurationField } from "../shared/FormInputs.jsx";
import ClosureSection from "./ClosureSection.jsx";
import CityField from "../shared/CityField.jsx";
import { resolveCity } from "../../models/cities.js";
import {
  PageHeader, SearchField, FilterChip, DataTable, Avatar, Pill, Drawer, Button, ConfirmDialog, ProgressBar, Card, StoredFile, InfoTip,
  ProfileSection, MiniPlaceMap, DocSlot, Fab, ContractorBadge, HeroChip,
} from "../shared/ui/index.js";
import { useIsMobile } from "../../hooks/useIsMobile.js";
import { uploadFile, removeFile, KINDS, uploadErrorKey } from "../../models/fileStorage.js";

// Documento gera "41 clientes ativos" (4.2) a partir dos 41 clientes do seed
// em data.js. QA pós-auditoria (Lote 3, item 4 do briefing — "'Ativo' com
// uma definição só"): esta conta usa `activeClientsCount` (utils.js),
// partilhada com o KPI "Clientes" do Dashboard, pra nunca divergirem.
// Reconfirmado pelo Iago em 04/10: "ativo" = todo cliente cadastrado (41),
// contrato vencido ou não — vira pendência à parte, não some da contagem.
const EMPTY_CLIENT_FORM = { ...EMPTY_CLIENT, documents: [null, null, null, null] };

function splitClientName(name) {
  const idx = (name || "").indexOf(" - ");
  if (idx === -1) return [name, null];
  return [name.slice(0, idx), name.slice(idx + 3)];
}

function contractStatus(client, contractAlertDays) {
  if (!client.contractEnd) return null;
  const end = parseDMY(client.contractEnd);
  const diffDays = Math.ceil((end - TODAY) / (24 * 60 * 60 * 1000));
  if (diffDays < 0) return { kind: "expired", diffDays: Math.abs(diffDays) };
  if (diffDays <= contractAlertDays) return { kind: "ending", diffDays };
  return { kind: "ok", diffDays };
}

// Foto do planning (folha de serviço do cliente) — topo da ficha, ao lado do mapa.
// Tocar abre a foto inteira; "Trocar" envia outra; o × remove (com confirmação).
function PlanningPhoto({ photo, t, busy, onPick, onRemove, height }) {
  const { url } = useFileUrl(photo);
  const inputId = useMemo(() => `planning-${Math.random().toString(36).slice(2)}`, []);
  const input = (
    <input type="file" id={inputId} accept="image/*" style={{ display: "none" }} disabled={busy}
      onChange={(e) => { onPick(e.target.files[0]); e.target.value = ""; }} />
  );
  if (!photo) {
    return (
      <label htmlFor={inputId} style={{ height, borderRadius: 14, border: `1.5px dashed ${COLORS.lineInput}`, background: "#fff", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 6, cursor: busy ? "wait" : "pointer", color: COLORS.ink2, textAlign: "center", padding: 8 }}>
        {input}
        <Camera size={22} color={COLORS.primary} />
        <span style={{ fontSize: 12, fontWeight: 700, lineHeight: 1.25 }}>{busy ? "…" : t.b1PlanningAdd}</span>
      </label>
    );
  }
  return (
    <div style={{ position: "relative", height, borderRadius: 14, overflow: "hidden", background: COLORS.lineSoft }}>
      {input}
      {url ? (
        <a href={url} target="_blank" rel="noopener noreferrer" aria-label={t.b1PlanningOpen} style={{ display: "block", height: "100%" }}>
          <img src={url} alt={t.b1Planning} style={{ width: "100%", height: "100%", objectFit: "cover", display: "block" }} />
        </a>
      ) : (
        <div style={{ height: "100%", display: "flex", alignItems: "center", justifyContent: "center" }}><ImageIcon size={22} color={COLORS.ink3} /></div>
      )}
      <span style={{ position: "absolute", left: 8, bottom: 8, fontSize: 11, fontWeight: 700, color: COLORS.ink, background: "rgba(255,255,255,.9)", padding: "2px 8px", borderRadius: 999, pointerEvents: "none" }}>{t.b1Planning}</span>
      <div style={{ position: "absolute", right: 6, top: 6, display: "flex", gap: 4 }}>
        <label htmlFor={inputId} title={t.b1PlanningChange} aria-label={t.b1PlanningChange} style={{ width: 30, height: 30, borderRadius: 10, background: "rgba(255,255,255,.92)", display: "flex", alignItems: "center", justifyContent: "center", cursor: busy ? "wait" : "pointer", color: COLORS.ink }}><RefreshCw size={14} /></label>
        <button type="button" onClick={onRemove} title={t.b1PlanningRemove} aria-label={t.b1PlanningRemove} style={{ width: 30, height: 30, borderRadius: 10, border: "none", background: "rgba(255,255,255,.92)", display: "flex", alignItems: "center", justifyContent: "center", cursor: "pointer", color: COLORS.dangerInk }}><X size={15} /></button>
      </div>
    </div>
  );
}

// Pilha de avatares da equipa (documento, 4.2: coluna "Equipa") — até 3
// avatares sobrepostos + "+n" quando há mais. `ids` vem de
// `clientTeamStaffIds` (utils.js): staff distintos em QUALQUER célula da
// semana-tipo de Agendas para este cliente, sem distinguir dia.
function TeamAvatars({ ids, staff, moreLabel }) {
  if (ids.length === 0) return <span style={{ fontSize: 12, color: COLORS.ink3 }}>—</span>;
  const shown = ids.slice(0, 3);
  const extra = ids.length - shown.length;
  return (
    <div style={{ display: "flex", alignItems: "center" }}>
      {shown.map((id, i) => {
        const s = staffById(staff, id);
        return (
          <div key={id} style={{ marginLeft: i === 0 ? 0 : -8, borderRadius: "50%", border: `2px solid ${COLORS.card}` }}>
            <Avatar name={s ? s.name : "?"} size={28} />
          </div>
        );
      })}
      {extra > 0 && (
        <div style={{ marginLeft: -8, width: 28, height: 28, borderRadius: "50%", background: COLORS.lineSoft, color: COLORS.ink2, fontSize: 11, fontWeight: 700, display: "flex", alignItems: "center", justifyContent: "center", border: `2px solid ${COLORS.card}` }}>
          {moreLabel(extra)}
        </div>
      )}
    </div>
  );
}

// Histórico anual de reclamações e elogios do cliente, agrupado por ano a
// partir dos avisos enviados (`sentItems`, guardados sem limite). Itens
// antigos de demonstração têm data "dd/mm" sem ano: contam no ano de hoje.
function itemYear(i) {
  const m = /^(\d{4})-\d{2}-\d{2}/.exec(i.date || "");
  return m ? Number(m[1]) : TODAY.getFullYear();
}
function itemDateLabel(i) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(i.date || "");
  return m ? `${m[3]}/${m[2]}` : (i.date || "");
}
function FeedbackHistory({ t, items }) {
  const years = Array.from(new Set([TODAY.getFullYear(), ...items.map(itemYear)])).sort((a, b) => b - a);
  const [year, setYear] = useState(TODAY.getFullYear());
  const inYear = items.filter((i) => itemYear(i) === year);
  const complaints = inYear.filter((i) => i.type === "reclamacao");
  const praises = inYear.filter((i) => i.type === "elogio");
  return (
    <div>
      <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginBottom: 10, alignItems: "center" }}>
        <span style={{ fontSize: 12, color: COLORS.ink3, marginRight: 4 }}>{t.historyYear}</span>
        {years.map((y) => (
          <FilterChip key={y} active={y === year} onClick={() => setYear(y)}>{y}</FilterChip>
        ))}
      </div>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 8 }}>
        <Pill variant={complaints.length ? "missing" : "neutral"}>{t.historyComplaints(complaints.length)}</Pill>
        <Pill variant={praises.length ? "paid" : "neutral"}>{t.historyPraises(praises.length)}</Pill>
      </div>
      {inYear.length === 0 ? (
        <div style={{ fontSize: 13, color: COLORS.ink3 }}>{t.historyNone}</div>
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
          {inYear.map((i) => (
            <div key={i.id} style={{ fontSize: 13, color: COLORS.ink, display: "flex", gap: 8 }}>
              <span style={{ color: COLORS.ink3, flexShrink: 0 }}>{itemDateLabel(i)}</span>
              <span>{i.type === "reclamacao" ? "⚠ " : "★ "}{i.text}</span>
            </div>
          ))}
        </div>
      )}
      <div style={{ fontSize: 11.5, color: COLORS.ink3, marginTop: 8 }}>{t.historyNote}</div>
    </div>
  );
}

// Clientes (documento de design, secção 4.2) — gerência. `staff`,
// `assignments`, `horasData`, `cutoffDay`, `closedPeriods` e
// `contractAlertDays` são novos nesta leva (Etapa 4f): o ecrã antigo não
// precisava deles porque não tinha colunas de Equipa/Horas no
// período/Contrato a acabar. `onNavigate` é opcional — quando presente,
// liga o "Ver na agenda" da gaveta à tela de Agendas (mesmo padrão já usado
// pela Dashboard, DashboardScreen.jsx).
function ClientesScreen({
  lang, setLang, clients, setClients, onDeleteClient, contractors = [],
  staff = [], assignments = {}, horasData = {}, setHorasData, cutoffDay = 25, closedPeriods = [], contractAlertDays = 30,
  onNavigate, sentItems = [], navIntent = null, covers = [], absences = [], setCovers,
}) {
  const t = T[lang].clientes;
  const c0 = T[lang].common;
  const dayLabels = DAY_LABELS_1_7_BY_LANG[lang];
  const CLIENT_TYPES = { store: t.typeStore, office: t.typeOffice, house: t.typeHouse, factory: t.typeFactory };
  const FREQS = { weekly: t.freqWeekly, biweekly: t.freqBiweekly, monthly: t.freqMonthly, alternate: t.freqAlternate };
  const isMobile = useIsMobile();

  const [search, setSearch] = useState("");
  const [cityFilter, setCityFilter] = useState(() => navIntent?.city || null);
  const [typeFilter, setTypeFilter] = useState(null);
  const [typeMenuOpen, setTypeMenuOpen] = useState(false);
  const [contractFilterOn, setContractFilterOn] = useState(false);
  // QA (achado do Iago): só existia filtro pra "contrato a acabar"
  // (`st.kind === "ending"`) — faltava o espelho pra quem já venceu
  // (`st.kind === "expired"`), que a própria `contractStatus` já
  // distingue (ver função acima) mas não tinha chip nenhum pra filtrar.
  const [expiredFilterOn, setExpiredFilterOn] = useState(false);
  const [replacementFilterOn, setReplacementFilterOn] = useState(() => navIntent?.filter === "replacement");
  const [noCityFilterOn, setNoCityFilterOn] = useState(() => navIntent?.filter === "nocity"); // clientes cuja cidade não é reconhecida

  const [openClientId, setOpenClientId] = useState(() => (navIntent?.clientId != null ? navIntent.clientId : null)); // id | "new" | null
  const [mode, setMode] = useState("view"); // "view" | "edit"
  const [copyOpen, setCopyOpen] = useState(false);
  const [draft, setDraft] = useState(EMPTY_CLIENT_FORM);
  const [formErrors, setFormErrors] = useState({});
  const [docRemoveIdx, setDocRemoveIdx] = useState(null);
  const [docBusyIdx, setDocBusyIdx] = useState(null);
  const [docError, setDocError] = useState("");
  const [planningBusy, setPlanningBusy] = useState(false);
  const [planningRemoveOpen, setPlanningRemoveOpen] = useState(false);
  const [deleteConfirmOpen, setDeleteConfirmOpen] = useState(false);
  const [selectedIds, setSelectedIds] = useState(() => new Set());
  const [bulkDeleteConfirmOpen, setBulkDeleteConfirmOpen] = useState(false);
  // Depois de mudar a duração de um cliente: pergunta se aplica às marcações
  // já feitas no período aberto (id do cliente; null = sem pergunta).
  const [recalcClientId, setRecalcClientId] = useState(null);

  const period = getOpenPeriod(closedPeriods, cutoffDay, TODAY);
  // A divisão das horas conta também com quem a agenda diz que faz o cliente (ver `expectedTeamIds`).
  const hoursCtx = { staff, assignments, covers, absences };
  const paidStaffIds = Object.keys(horasData).filter((sid) => horasData[sid] && horasData[sid].paid);
  // Proteção das horas já feitas (caso ACTE 3, 4/11): mudar a duração ou a forma de
  // contar um cliente NUNCA reescreve sozinho o que já foi registado. Ao gravar, as
  // linhas do período ficam FIXAS (`pinnedKeys`); "Recalcular" é uma escolha
  // explícita, com a lista de cada mudança à vista.
  const [pinnedKeys, setPinnedKeys] = useState([]);
  const recalcClient = recalcClientId ? clients.find((c) => c.id === recalcClientId) : null;
  const recalcPlan = recalcClient && setHorasData
    ? planHoursRecalc(unpinHours(horasData, pinnedKeys), clients, period, { skipStaffIds: paidStaffIds, clientIds: [recalcClient.id], ctx: hoursCtx })
    : null;
  // Valor/hora mudou e há horas feitas neste período: escolher a quem se aplica.
  const [rateAsk, setRateAsk] = useState(null); // { clientId, name, oldRate, newRate, lines, deltaE }
  const recalcLines = recalcPlan ? recalcPlan.changes.length : 0;
  const recalcDeltaH = recalcPlan ? recalcPlan.changes.reduce((s, c) => s + (c.newHours - c.oldHours), 0) : 0;
  const recalcDeltaE = recalcClient ? recalcDeltaH * (Number(recalcClient.valueHour) || 0) : 0;
  const signedH = (h) => `${h > 0 ? "+" : h < 0 ? "−" : ""}${fmtHoursScreen(Math.abs(h))}`;
  const signedE = (e) => `${e > 0 ? "+" : e < 0 ? "−" : ""}${fmtEuro(Math.abs(e))}`;
  const activeCount = activeClientsCount(clients, TODAY);
  // Nome canónico da cidade ("nivelles" e "Nivelles" contam como uma só).
  const cityOf = (c) => resolveCity(c.city)?.name || c.city;
  const noCityCount = clients.filter((c) => !resolveCity(c.city)).length;
  const cities = Array.from(new Set(clients.map(cityOf).filter(Boolean))).sort((a, b) => a.localeCompare(b));

  const filtered = clients.filter((c) => {
    if (search.trim() && !c.name.toLowerCase().includes(search.toLowerCase())) return false;
    if (cityFilter && cityOf(c) !== cityFilter) return false;
    if (noCityFilterOn && resolveCity(c.city)) return false;
    if (typeFilter && c.type !== typeFilter) return false;
    if (contractFilterOn) {
      const st = contractStatus(c, contractAlertDays);
      if (!st || st.kind !== "ending") return false;
    }
    if (replacementFilterOn && c.clientType !== "replacement") return false;
    if (expiredFilterOn) {
      const st = contractStatus(c, contractAlertDays);
      if (!st || st.kind !== "expired") return false;
    }
    return true;
  });

  const openClient = openClientId && openClientId !== "new" ? clients.find((c) => c.id === openClientId) : null;
  const isNew = openClientId === "new";
  const drawerOpen = openClientId !== null;

  function openView(c) { setOpenClientId(c.id); setMode("view"); }
  function openNew() { setDraft(EMPTY_CLIENT_FORM); setFormErrors({}); setOpenClientId("new"); setMode("edit"); }
  function startEdit() {
    // Replacement antigo só com "Válido até": o fim do período passa a ser o
    // fim do contrato (é nele que a agenda se baseia agora).
    let contractEnd = openClient.contractEnd;
    if (openClient.clientType === "replacement" && !parseClientDate(contractEnd) && /^\d{4}-\d{2}-\d{2}$/.test(openClient.clientValidUntil || "")) {
      const [y, m, d] = openClient.clientValidUntil.split("-");
      contractEnd = `${d}/${m}/${y}`;
    }
    setDraft({ ...openClient, contractEnd, documents: openClient.documents || [null, null, null, null] });
    setFormErrors({}); setMode("edit");
  }
  function cancelEdit() { if (isNew) { setOpenClientId(null); } else { setMode("view"); } }
  function closeDrawer() { setOpenClientId(null); }
  function updateDraft(field, value) { setDraft((d) => ({ ...d, [field]: value })); }
  // Escolher o contratante: num cliente NOVO, o valor/hora do funcionário vem do
  // padrão do contratante (só se ainda estiver vazio ou for o padrão do contratante
  // anterior); continua editável. Num cliente que já existe, nunca muda sozinho.
  const [prefillNote, setPrefillNote] = useState(null);
  function chooseContractor(name) {
    const next = findContractor(contractors, name);
    const prev = findContractor(contractors, draft.origin);
    let valueHour = draft.valueHour;
    let note = null;
    if (isNew && next && Number(next.staffRate) > 0) {
      const empty = !String(draft.valueHour).trim();
      const wasDefault = prev && Number(draft.valueHour) === Number(prev.staffRate);
      if (empty || wasDefault) { valueHour = next.staffRate; note = String(next.staffRate).replace(".", ","); }
    }
    setPrefillNote(note);
    setDraft((d) => ({ ...d, origin: name, valueHour }));
  }

  function validateDraft() {
    const errs = {};
    // Obrigatórios: nome, cidade, endereço, valor e duração da visita.
    if (!draft.name.trim()) errs.name = true;
    else if (findByName(clients, draft.name, isNew ? null : openClient?.id)) errs.name = c0.nameTakenClient; // nome repetido
    if (!(draft.city || "").trim()) errs.city = true;
    else if (!resolveCity(draft.city)) errs.city = t.cityInvalid;
    if (!draft.address.trim()) errs.address = true;
    if (!String(draft.valueHour).trim()) errs.valueHour = true;
    if (!(Number(draft.duration) > 0)) errs.duration = true;
    if (draft.clientType === "replacement") {
      const start = parseClientDate(draft.contractStart);
      const end = parseClientDate(draft.contractEnd);
      if (!start) errs.contractStart = t.replacementDatesNeeded;
      if (!end) errs.contractEnd = t.replacementDatesNeeded;
      else if (start && end < start) errs.contractEnd = t.replacementEndBeforeStart;
    }
    return errs;
  }
  function saveDraft() {
    const errs = validateDraft();
    setFormErrors(errs);
    if (Object.keys(errs).length > 0) return;
    // Replacement: o antigo "Válido até" acompanha o fim do contrato (o
    // Dashboard e outros ecrãs ainda leem esse campo).
    const canonCity = resolveCity(draft.city)?.name || draft.city;
    const toSave = draft.clientType === "replacement"
      ? { ...draft, city: canonCity, clientValidUntil: (() => { const end = parseClientDate(draft.contractEnd); return end ? isoDateStr(end) : ""; })() }
      : { ...draft, city: canonCity };
    if (isNew) {
      const created = { ...toSave, id: Date.now(), days: draft.days.length ? draft.days : [1] };
      setClients((prev) => [...prev, created]);
      setOpenClientId(created.id);
      setMode("view");
    } else {
      const updated = { ...toSave, id: openClient.id };
      setClients((prev) => prev.map((c) => (c.id === openClient.id ? updated : c)));
      setMode("view");
      // Mudou a duração ou a forma de contar? Primeiro FIXA as horas já registadas
      // neste período (ficam exatamente como estavam); depois, se a regra nova daria
      // horas diferentes, mostra a lista e deixa a gerência decidir se recalcula.
      const durationChanged = Number(updated.duration) !== Number(openClient.duration)
        || JSON.stringify(updated.durationByDay || {}) !== JSON.stringify(openClient.durationByDay || {})
        || (updated.hoursMode || "dividida") !== (openClient.hoursMode || "dividida");
      if (durationChanged && setHorasData) {
        const { next: pinned, keys } = pinClientHours(horasData, openClient.id, period);
        if (keys.length > 0) setHorasData(pinned);
        const nextClients = clients.map((c) => (c.id === openClient.id ? updated : c));
        const plan = planHoursRecalc(unpinHours(pinned, keys), nextClients, period, { skipStaffIds: paidStaffIds, clientIds: [openClient.id], ctx: hoursCtx });
        if (plan.changes.length > 0) { setPinnedKeys(keys); setRecalcClientId(openClient.id); }
      }
      // Mudou o valor/hora? O pagamento é calculado com o valor do cliente: sem
      // perguntar, todas as horas já feitas neste período mudavam de valor.
      const oldRate = Number(openClient.valueHour) || 0;
      const newRate = Number(updated.valueHour) || 0;
      if (setHorasData && Math.abs(oldRate - newRate) > 1e-9) {
        let lines = 0, hrs = 0;
        Object.keys(horasData).forEach((sid) => {
          const h = horasData[sid];
          if (!h || h.paid) return;
          (h.entries || []).forEach((e) => {
            if (!e.voided && e.clientId === openClient.id && dateStrInPeriod(e.date, period) && typeof e.rate !== "number") { lines += 1; hrs += e.hours || 0; }
          });
        });
        if (lines > 0) {
          // Por defeito o que já foi feito fica com o valor antigo (guardado na linha).
          setHorasData((prev) => snapshotClientRate(prev, openClient.id, oldRate, { period }));
          setRateAsk({ clientId: openClient.id, name: updated.name, oldRate, newRate, lines, deltaE: hrs * (newRate - oldRate) });
        }
      }
    }
  }
  function confirmDelete() {
    onDeleteClient(openClient.id);
    setDeleteConfirmOpen(false);
    closeDrawer();
  }

  function toggleSelect(id) {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  }
  function toggleSelectAll() {
    setSelectedIds((prev) => (prev.size === filtered.length ? new Set() : new Set(filtered.map((c) => c.id))));
  }
  function confirmBulkDelete() {
    selectedIds.forEach((id) => onDeleteClient(id));
    setSelectedIds(new Set());
    setBulkDeleteConfirmOpen(false);
  }

  // Só é chamada a partir da secção "Documentos" do modo "view" (a aba de
  // edição não tem upload de documentos) — por isso só mexe em `clients`;
  // `openClient` já é lido direto de `clients` a cada render, então o
  // anexo aparece de imediato sem precisar de tocar em `draft` também.
  function attachDocument(clientId, slotIndex, doc) {
    setClients((prev) => prev.map((c) => {
      if (c.id !== clientId) return c;
      const docs = [...(c.documents || [null, null, null, null])];
      docs[slotIndex] = doc;
      return { ...c, documents: docs };
    }));
  }
  // Envia o ficheiro para o cofre e só depois o liga ao cliente.
  async function uploadDocument(clientId, slotIndex, file) {
    if (!file || docBusyIdx != null) return;
    setDocBusyIdx(slotIndex); setDocError("");
    try {
      const ref = await uploadFile(file, { kind: KINDS.docsClients, ownerId: clientId });
      attachDocument(clientId, slotIndex, ref);
    } catch (err) {
      setDocError(T[lang].files[uploadErrorKey(err)]);
    }
    setDocBusyIdx(null);
  }

  // Foto do planning: envia para o cofre (só imagens), troca a anterior e apaga-a.
  async function uploadPlanning(clientId, file) {
    if (!file || planningBusy) return;
    setPlanningBusy(true); setDocError("");
    try {
      const ref = await uploadFile(file, { kind: KINDS.docsClients, ownerId: clientId, imagesOnly: true });
      const old = (clients.find((c) => c.id === clientId) || {}).planningPhoto;
      setClients((prev) => prev.map((c) => (c.id === clientId ? { ...c, planningPhoto: ref } : c)));
      if (old) removeFile(old);
    } catch (err) {
      setDocError(T[lang].files[uploadErrorKey(err)]);
    }
    setPlanningBusy(false);
  }
  function removePlanning(clientId) {
    const old = (clients.find((c) => c.id === clientId) || {}).planningPhoto;
    setClients((prev) => prev.map((c) => (c.id === clientId ? { ...c, planningPhoto: null } : c)));
    if (old) removeFile(old);
    setPlanningRemoveOpen(false);
  }

  const columns = [
    {
      key: "client", label: t.colClient, width: 2,
      render: (c) => {
        const [line1, line2] = splitClientName(c.name);
        return (
          <div style={{ minWidth: 0 }}>
            <div style={{ fontWeight: 600, fontSize: 13.5, color: COLORS.ink, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{line1}</div>
            {line2 && <div style={{ fontSize: 11.5, color: COLORS.ink2, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{line2}</div>}
          </div>
        );
      },
    },
    { key: "city", label: t.colCity, render: (c) => c.city || "—" },
    {
      key: "kind", label: <span style={{ display: "inline-flex", alignItems: "center", gap: 2 }}>{t.b1ColType}<InfoTip text={t.b1TypeInfo} label={c0.moreInfoLabel} /></span>, width: 1.1, mobileHidden: true,
      render: (c) => (c.clientType === "replacement"
        ? <Pill variant="neutral">{t.b1Replacement}</Pill>
        : <span style={{ fontSize: 12.5, color: COLORS.ink2 }}>{t.clientTypeFixed}</span>),
    },
    { key: "contact", label: t.colContact, mobileHidden: true, render: (c) => c.contact || "—" },
    {
      key: "team", label: t.colTeam, width: 1.3,
      render: (c) => <TeamAvatars ids={clientTeamStaffIds(assignments, c.id)} staff={staff} moreLabel={t.teamMore} />,
    },
    {
      // QA (achado do Iago): o texto do rótulo ("0h de 32h30") estava
      // sendo cortado sem reticências — a célula só tinha `width: 1.6`
      // (proporção de flex), sem nenhum `minWidth` próprio, então em
      // janelas mais estreitas ela encolhia abaixo do que o rótulo
      // precisa e o conteúdo simplesmente estourava escondido pelo
      // `overflow: hidden` da célula (herdado de DataTable.jsx). O
      // `minWidth: 150` que já existia era só no `style` do ProgressBar
      // (um filho), não na coluna em si — não segurava a célula.
      key: "hours", label: <span style={{ display: "inline-flex", alignItems: "center", gap: 2 }}>{t.colHoursToDate}<InfoTip text={t.b1HoursInfo} label={c0.moreInfoLabel} /></span>, width: 1.6, minWidth: 190,
      // Feito vs PREVISTO pela agenda até hoje (conta dia a dia: dias da semana, frequência,
      // contrato, equipa nos "individual") — antes comparava com "horas/mês" (4,33 semanas),
      // que não bate com o período (21→20) nem com a equipa, e a meio do período parecia sempre baixo.
      render: (c) => {
        const logged = clientTotalHours(horasData, c.id, period);
        const exp = clientExpectedHours(c, period, hoursCtx, TODAY);
        if (exp.whole <= 0 && logged <= 0) return <span style={{ fontSize: 12, color: COLORS.ink3 }}>{t.hoursNoPlan}</span>;
        // Só a barra: horas feitas / horas previstas para o período todo.
        return (
          <div title={t.hoursToDateHint}>
            <ProgressBar
              value={logged} max={Math.max(exp.whole, logged)}
              label={t.hoursToDateLabel(fmtHoursScreen(logged), fmtHoursScreen(exp.whole))}
              style={{ minWidth: 150 }}
            />
          </div>
        );
      },
    },
    {
      key: "contract", label: t.colContract, width: 1.3,
      render: (c) => {
        const st = contractStatus(c, contractAlertDays);
        return (
          <div style={{ display: "flex", flexDirection: "column", gap: 3 }}>
            <span style={{ fontSize: 12, color: COLORS.ink2 }}>{c.contractEnd || "—"}</span>
            {st && st.kind === "expired" && <Pill variant="missing">{t.contractExpired}</Pill>}
            {st && st.kind === "ending" && <Pill variant="pending">{t.contractEndsIn(st.diffDays)}</Pill>}
          </div>
        );
      },
    },
  ];

  const anyFilterActive = !!(search.trim() || cityFilter || typeFilter || contractFilterOn || expiredFilterOn || replacementFilterOn || noCityFilterOn);

  const drawerClient = isNew ? draft : openClient;
  const drawerStatus = drawerClient && mode === "view" ? contractStatus(drawerClient, contractAlertDays) : null;
  const TypeIcon = drawerClient ? (TYPE_ICONS[drawerClient.type] || Users) : Users;
  const [drawerLine1, drawerLine2] = drawerClient ? splitClientName(drawerClient.name) : ["", null];

  const suggestion = mode === "edit" ? agendaHoursSuggestion(draft) : 0;
  const suggestionLabel = fmtHoursScreen(suggestion);
  const durationLabel = fmtMinutes(Number(draft.duration) || 0);
  const daysCount = (draft.days || []).length;
  const typedHours = parseFloat(String(draft.hoursMonth).replace(",", ".")) || 0;
  const suggestionDiffsALot = suggestion > 0 && Math.abs(typedHours - suggestion) / suggestion > 0.15;

  return (
    <div style={styles.content}>
      <PageHeader
        title={t.title}
        subtitle={t.subtitle(activeCount)}
        lang={lang} setLang={setLang} langNames={LANG_NAMES}
        actions={isMobile ? null : <Button icon={Plus} onClick={openNew}>{t.newClient}</Button>}
      />

      <div style={{ marginBottom: 14, maxWidth: 420 }}>
        <SearchField value={search} onChange={setSearch} placeholder={t.searchPlaceholder} clearLabel={c0.close} mobile={isMobile} />
      </div>

      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 18, alignItems: "center" }}>
        <div className="chip-row chip-row-inline" style={{ display: "contents" }}>
        <FilterChip active={!cityFilter} onClick={() => setCityFilter(null)}>{t.allCities}</FilterChip>
        {cities.map((city) => (
          <FilterChip key={city} active={cityFilter === city} onClick={() => setCityFilter((cur) => (cur === city ? null : city))}>
            {city}
          </FilterChip>
        ))}
        <FilterChip active={contractFilterOn} onClick={() => setContractFilterOn((v) => !v)}>
          {t.contractAlertChip}
        </FilterChip>
        <FilterChip active={replacementFilterOn} onClick={() => setReplacementFilterOn((v) => !v)}>
          {t.clientTypeReplacement}
        </FilterChip>
        <FilterChip active={expiredFilterOn} onClick={() => setExpiredFilterOn((v) => !v)}>
          {t.contractExpired}
        </FilterChip>
        {noCityCount > 0 && (
          <FilterChip active={noCityFilterOn} onClick={() => setNoCityFilterOn((v) => !v)} count={noCityCount}>
            {t.noCityChip}
          </FilterChip>
        )}
        </div>
        <div style={{ position: "relative" }}>
          <FilterChip active={!!typeFilter} onClick={() => setTypeMenuOpen((o) => !o)}>
            <span style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
              {typeFilter ? CLIENT_TYPES[typeFilter] : t.typeFilterLabel}
              <ChevronDown size={13} />
            </span>
          </FilterChip>
          {typeMenuOpen && (
            <>
              <div style={{ position: "fixed", inset: 0, zIndex: 19 }} onClick={() => setTypeMenuOpen(false)} />
              <div style={{ position: "absolute", top: 42, right: 0, background: COLORS.card, border: `1px solid ${COLORS.line}`, borderRadius: RADIUS.control, boxShadow: SHADOW.sh2, zIndex: 20, minWidth: 170, overflow: "hidden" }}>
                <button
                  type="button"
                  onClick={() => { setTypeFilter(null); setTypeMenuOpen(false); }}
                  style={{ display: "block", width: "100%", textAlign: "left", padding: "10px 14px", border: "none", background: "transparent", fontSize: 13, fontWeight: !typeFilter ? 700 : 400, color: COLORS.ink, cursor: "pointer", fontFamily: "inherit" }}
                >
                  {t.typeFilterAll}
                </button>
                {Object.keys(CLIENT_TYPES).map((k) => (
                  <button
                    key={k}
                    type="button"
                    onClick={() => { setTypeFilter(k); setTypeMenuOpen(false); }}
                    style={{ display: "block", width: "100%", textAlign: "left", padding: "10px 14px", border: "none", background: "transparent", fontSize: 13, fontWeight: typeFilter === k ? 700 : 400, color: COLORS.ink, cursor: "pointer", fontFamily: "inherit" }}
                  >
                    {CLIENT_TYPES[k]}
                  </button>
                ))}
              </div>
            </>
          )}
        </div>
      </div>

      <DataTable
        columns={columns}
        rows={filtered}
        onRowClick={openView}
        activeId={drawerOpen && !isNew ? openClientId : null}
        rowAccent={(c) => { const ct = findContractor(contractors, c.origin); return ct ? normalizeContractorColor(ct.color) : null; }}
        selectedIds={selectedIds}
        onToggleSelect={toggleSelect}
        onToggleSelectAll={toggleSelectAll}
        batchActions={<Button variant="dangerSolid" onClick={() => setBulkDeleteConfirmOpen(true)}>{t.deleteSelected}</Button>}
        batchLabel={(n) => t.selectedCount(n)}
        emptyMessage={anyFilterActive ? t.noResults : t.emptyNoClients}
        emptyIcon={Users}
      />

      {isMobile && !drawerOpen && <Fab icon={Plus} label={t.newClient} onClick={openNew} />}

      <Drawer
        open={drawerOpen}
        onClose={closeDrawer}
        closeLabel={c0.close}
        icon={mode === "view" ? TypeIcon : undefined}
        title={
          mode === "view" ? (
            <div style={{ display: "flex", flexDirection: "column", whiteSpace: "normal", lineHeight: 1.25 }}>
              <span>{drawerLine1}</span>
              {drawerLine2 && <span style={{ fontSize: 12, fontWeight: 500, color: COLORS.ink2 }}>{drawerLine2}</span>}
            </div>
          ) : (isNew ? t.modalNewTitle : t.modalEditTitle)
        }
        pill={drawerStatus && drawerStatus.kind !== "ok" && (
          <Pill variant={drawerStatus.kind === "expired" ? "missing" : "pending"}>
            {drawerStatus.kind === "expired" ? t.contractExpired : t.contractEndsIn(drawerStatus.diffDays)}
          </Pill>
        )}
        footer={
          mode === "view" && openClient ? (
            <>
              <Button variant="secondary" onClick={() => setCopyOpen(true)}>{T[lang].absences.shareBtn}</Button>
              <Button variant="secondary" icon={Pencil} onClick={startEdit}>{c0.edit}</Button>
              <Button variant="dangerSoft" onClick={() => setDeleteConfirmOpen(true)}>{c0.delete}</Button>
            </>
          ) : (
            <>
              <Button variant="secondary" onClick={cancelEdit}>{c0.cancel}</Button>
              <Button variant="primary" onClick={saveDraft}>{c0.save}</Button>
            </>
          )
        }
      >
        {mode === "view" && openClient && (() => {
          // Ficha B1 (documento p. 28 + resposta 3): no topo o mapa da localidade com
          // a morada e "Ver no mapa"; depois preferência de horário e "o que fazer";
          // dupla/equipa; contrato; documentos com estado; histórico. Nada saiu da ficha antiga.
          const ct = findContractor(contractors, openClient.origin);
          const ctColor = ct ? normalizeContractorColor(ct.color) : null;
          const teamIds = clientTeamStaffIds(assignments, openClient.id);
          const docs = openClient.documents || [];
          const docsFilled = t.docSlots.filter((_, i) => !!docs[i]).length;
          const nextWeek = (openClient.frequency === "biweekly" || openClient.frequency === "monthly")
            ? [0, 1, 2, 3].map((i) => addDays(startOfISOWeek(TODAY), 7 * i)).find((ws) => clientAppliesThisWeek(openClient, ws))
            : null;
          const st = contractStatus(openClient, contractAlertDays);
          return (
            <div className="b1-cascade">
              <MapTrigger client={openClient} lang={lang} render={({ onOpen }) => (
                <div style={{ borderRadius: RADIUS.card, background: COLORS.bg, padding: 10 }}>
                  <div style={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr) minmax(0, 1.35fr)", gap: 8 }}>
                    <PlanningPhoto photo={openClient.planningPhoto} t={t} busy={planningBusy} height={132}
                      onPick={(f) => uploadPlanning(openClient.id, f)} onRemove={() => setPlanningRemoveOpen(true)} />
                    <MiniPlaceMap city={openClient.city} ariaLabel={t.b1MapAria(openClient.city || "")} />
                  </div>
                  <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "12px 4px 4px" }}>
                    <div style={{ width: 34, height: 34, borderRadius: 10, background: "#fff", display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
                      <MapPin size={17} color={COLORS.primary} />
                    </div>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ fontSize: 13.5, fontWeight: 600, color: COLORS.ink, overflowWrap: "anywhere" }}>{openClient.address || t.b1NoAddress}</div>
                      <div style={{ fontSize: 12, color: COLORS.ink2 }}>
                        {openClient.city || "—"}
                        {openClient.contact && <> · <a href={`tel:${openClient.contact}`} style={{ color: COLORS.primary, fontWeight: 600 }}><Phone size={11} style={{ verticalAlign: "-1px", marginRight: 3 }} />{openClient.contact}</a></>}
                      </div>
                    </div>
                    {onOpen && <Button variant="secondary" onClick={onOpen}>{t.openMap}</Button>}
                  </div>
                  <div style={{ display: "flex", gap: 6, flexWrap: "wrap", padding: "8px 4px 2px" }}>
                    <ContractorBadge name={openClient.origin} color={ctColor} />
                    <HeroChip>{openClient.clientType === "replacement" ? t.clientTypeReplacement : t.clientTypeFixed}</HeroChip>
                    <HeroChip>{CLIENT_TYPES[openClient.type]}</HeroChip>
                  </div>
                </div>
              )} />

              <ProfileSection title={t.b1Preference}>
                {openClient.days && openClient.days.length > 0 && (
                  <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginBottom: 12 }}>
                    {AGENDA_DAYS.map((d) => {
                      const on = openClient.days.includes(d);
                      const ov = (openClient.durationByDay || {})[String(d)];
                      return (
                        <div key={d} style={{ minWidth: 46, padding: "6px 8px", borderRadius: 10, textAlign: "center", background: on ? "var(--p1-12)" : COLORS.lineSoft, color: on ? COLORS.primaryDark : COLORS.ink3, border: on ? "1px solid var(--p1-35)" : "1px solid transparent" }}>
                          <div style={{ fontSize: 12, fontWeight: 700 }}>{dayLabels[d]}</div>
                          {on && <div style={{ fontSize: 11, fontVariantNumeric: "tabular-nums" }}>{fmtMinutes(ov || openClient.duration || 0)}</div>}
                        </div>
                      );
                    })}
                  </div>
                )}
                <div style={styles.viewGrid}>
                  <ViewField label={t.fAvailability} full>{openClient.availability || "—"}</ViewField>
                  <ViewField label={t.fFrequency}>{FREQS[openClient.frequency] || "—"}</ViewField>
                  {nextWeek && <ViewField label={t.fNextVisitWeek}>{weekLabelPT(nextWeek, lang)}</ViewField>}
                  <ViewField label={t.fHoursPerDay}>{openClient.duration ? fmtMinutes(openClient.duration) : "—"}</ViewField>
                  {Object.keys(openClient.durationByDay || {}).length > 0 && (
                    <ViewField label={t.durationByDayLabel}>
                      {Object.entries(openClient.durationByDay).sort(([a], [b]) => a - b).map(([d, m]) => `${dayLabels[d]} ${fmtMinutes(m)}`).join(" · ")}
                    </ViewField>
                  )}
                  <ViewField label={t.fDaysPerWeek} full>
                    {openClient.days && openClient.days.length > 0
                      ? `${openClient.days.map((d) => dayLabels[d]).join(" ")} (${openClient.days.length})`
                      : "—"}
                  </ViewField>
                </div>
              </ProfileSection>

              <ProfileSection title={t.b1Todo}>
                <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
                  {openClient.priorities && (
                    <Card variant="warm" style={{ padding: "12px 14px" }}>
                      <div style={{ display: "flex", alignItems: "flex-start", gap: 8 }}>
                        <Megaphone size={15} color={COLORS.clayInk} style={{ flexShrink: 0, marginTop: 1 }} />
                        <div>
                          <div style={{ fontSize: 11.5, fontWeight: 700, color: COLORS.clayInk, textTransform: "uppercase", letterSpacing: "0.04em", marginBottom: 2 }}>{t.fPriorities}</div>
                          <div style={{ fontSize: 13, color: COLORS.ink, whiteSpace: "pre-wrap" }}>{openClient.priorities}</div>
                        </div>
                      </div>
                    </Card>
                  )}
                  <ViewField label={t.fDescription}>{openClient.description || "—"}</ViewField>
                  <ViewField label={t.fNote}>{openClient.note || "—"}</ViewField>
                </div>
              </ProfileSection>

              <ProfileSection title={t.sectionTeam} aside={onNavigate && teamIds.length > 0 ? <Button variant="ghost" onClick={() => onNavigate("agendas")}>{t.viewAgenda}</Button> : null}>
                {teamIds.length === 0 ? (
                  <div style={{ fontSize: 13, color: COLORS.ink3 }}>{t.noTeamAssigned}</div>
                ) : (
                  <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                    {teamIds.map((id) => {
                      const s = staffById(staff, id);
                      if (!s) return null;
                      return (
                        <div key={id} style={{ display: "inline-flex", alignItems: "center", gap: 8, padding: "5px 12px 5px 5px", borderRadius: 999, background: COLORS.bg }}>
                          <Avatar name={s.name} size={28} />
                          <span style={{ fontSize: 13, fontWeight: 600, color: COLORS.ink }}>{s.name}</span>
                        </div>
                      );
                    })}
                  </div>
                )}
              </ProfileSection>

              <ProfileSection title={t.sectionContract}>
                <div style={styles.viewGrid}>
                  <ViewField icon={Calendar} label={t.fContract}>{openClient.contractStart || "—"} – {openClient.contractEnd || "—"}</ViewField>
                  <ViewField icon={Calendar} label={t.fRemaining}>
                    {!st ? "—" : st.kind === "expired" ? t.contractEndedDaysAgo(st.diffDays) : t.contractRemainingDays(st.diffDays)}
                  </ViewField>
                  <ViewField icon={Euro} label={t.fValueHour}>{openClient.valueHour ? `€ ${openClient.valueHour}` : "—"}</ViewField>
                  {ct && ct.isDirect && (
                    <ViewField icon={Euro} label={FIN[lang].sellPriceField}>{openClient.sellPrice ? `€ ${openClient.sellPrice}` : "—"}</ViewField>
                  )}
                  <ViewField label={t.fHoursMonth}>{openClient.hoursMonth ? fmtHoursScreen(openClient.hoursMonth) : "—"}</ViewField>
                  <ViewField label={t.fHoursMode}>{openClient.hoursMode === "individual" ? t.hoursModeIndividual : t.hoursModeSplit}</ViewField>
                </div>
              </ProfileSection>

              <ProfileSection title={t.closureTitle}>
                <ClosureSection client={openClient} covers={covers} setCovers={setCovers} t={t} />
              </ProfileSection>

              <ProfileSection title={t.documentsTitle} aside={<span style={{ fontSize: 12, fontWeight: 600, color: COLORS.ink3 }}>{t.b1DocsCount(docsFilled, t.docSlots.length)}</span>}>
                <div style={{ display: "grid", gridTemplateColumns: isMobile ? "1fr" : "1fr 1fr", gap: 10 }}>
                  {t.docSlots.map((label, idx) => {
                    const doc = docs[idx];
                    const inputId = `doc-client-${openClient.id}-${idx}`;
                    const busy = docBusyIdx === idx;
                    return (
                      <DocSlot key={idx} label={label} state={doc ? "ok" : "missing"} statusLabel={doc ? t.b1DocSent : t.b1DocMissing}>
                        {doc ? (
                          <StoredFile file={doc} labels={T[lang].files} size={40} onRemove={() => setDocRemoveIdx(idx)} removeLabel={t.removeDoc} />
                        ) : (
                          <>
                            <input type="file" id={inputId} accept="image/*,application/pdf,.doc,.docx,.xls,.xlsx" style={{ display: "none" }} disabled={docBusyIdx != null} onChange={(e) => { uploadDocument(openClient.id, idx, e.target.files[0]); e.target.value = ""; }} />
                            <label htmlFor={inputId} style={{ display: "inline-flex", alignItems: "center", gap: 6, minHeight: 32, padding: "0 12px", borderRadius: 8, background: COLORS.bg, fontSize: 12.5, fontWeight: 600, color: COLORS.ink2, cursor: busy ? "wait" : "pointer" }}>
                              <Plus size={14} />{busy ? T[lang].files.uploading : t.attach}
                            </label>
                          </>
                        )}
                      </DocSlot>
                    );
                  })}
                </div>
                {docError && <div style={{ fontSize: 12.5, color: COLORS.dangerInk, marginTop: 8 }}>{docError}</div>}
                <div style={{ fontSize: 11.5, color: COLORS.ink3, marginTop: 8 }}>{t.docsNote}</div>
              </ProfileSection>

              <ProfileSection title={t.historyTitle}>
                <FeedbackHistory t={t} items={sentItems.filter((i) => i.clientId === openClient.id && (i.type === "reclamacao" || i.type === "elogio"))} />
              </ProfileSection>
            </div>
          );
        })()}

        {mode === "edit" && (
          <div style={isMobile ? { ...styles.formGrid, gridTemplateColumns: "1fr" } : styles.formGrid}>
            <Field label={t.formName} full required error={formErrors.name ? (formErrors.name === true ? c0.requiredField : formErrors.name) : undefined}>
              <input style={styles.input} value={draft.name} onChange={(e) => updateDraft("name", e.target.value)} />
            </Field>
            <Field label={t.formType}>
              <select style={styles.input} value={draft.type} onChange={(e) => updateDraft("type", e.target.value)}>
                {Object.keys(CLIENT_TYPES).map((k) => <option key={k} value={k}>{CLIENT_TYPES[k]}</option>)}
              </select>
            </Field>
            <Field label={t.formCity} required error={formErrors.city === true ? c0.requiredField : formErrors.city || undefined}><CityField value={draft.city} onChange={(v) => updateDraft("city", v)} placeholder={t.cityPlaceholder} noMatchLabel={t.cityNotFound} /></Field>
            <Field label={t.formAddress} full required error={formErrors.address ? c0.requiredField : undefined}>
              <input style={styles.input} value={draft.address} onChange={(e) => updateDraft("address", e.target.value)} />
            </Field>
            <Field label={t.formContact}>
              <input style={styles.input} value={draft.contact} onChange={(e) => updateDraft("contact", e.target.value)} />
            </Field>
            <Field label={t.formFrequency}>
              <select style={styles.input} value={draft.frequency} onChange={(e) => { const v = e.target.value; setDraft((d) => ({ ...d, frequency: v, frequencyAnchor: v === "alternate" && !d.frequencyAnchor ? isoDateStr(TODAY) : d.frequencyAnchor })); }}>
                {Object.keys(FREQS).map((k) => <option key={k} value={k}>{FREQS[k]}</option>)}
              </select>
            </Field>
            {(draft.frequency === "biweekly" || draft.frequency === "monthly") && (
              <Field label={t.formVisitWeek}>
                <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
                  {Array.from({ length: draft.frequency === "monthly" ? 4 : 2 }, (_, i) => {
                    const ws = addDays(startOfISOWeek(TODAY), 7 * i);
                    const selected = clientAppliesThisWeek(draft, ws);
                    const prefix = i === 0 ? `${t.weekThis} · ` : i === 1 ? `${t.weekNext} · ` : "";
                    return (
                      <button
                        key={i} type="button" onClick={() => updateDraft("frequencyAnchor", isoDateStr(ws))}
                        style={{
                          padding: "10px 14px", borderRadius: RADIUS.control, cursor: "pointer", fontFamily: "inherit", fontSize: 13.5, fontWeight: 600,
                          border: `2px solid ${selected ? COLORS.vivo : COLORS.iconBorder}`,
                          background: selected ? COLORS.mintBg : COLORS.card, color: selected ? COLORS.vivoInk : COLORS.ink,
                        }}
                      >
                        {prefix}{weekLabelPT(ws, lang)}
                      </button>
                    );
                  })}
                </div>
                <div style={{ fontSize: 11.5, color: COLORS.ink3, marginTop: 4 }}>{t.visitWeekHint}</div>
              </Field>
            )}
            {draft.frequency === "alternate" && (
              <Field label={t.formAlternateStart}>
                <input type="date" style={styles.input} value={draft.frequencyAnchor || ""} onChange={(e) => updateDraft("frequencyAnchor", e.target.value)} />
                <div style={{ fontSize: 11.5, color: COLORS.ink3, marginTop: 4 }}>{t.alternateHint}</div>
              </Field>
            )}
            <Field label={t.fClientType}>
              <select style={styles.input} value={draft.clientType} onChange={(e) => updateDraft("clientType", e.target.value)}>
                <option value="fixo">{t.clientTypeFixed}</option>
                <option value="replacement">{t.clientTypeReplacement}</option>
              </select>
            </Field>
            <Field label={t.formContractStart} required={draft.clientType === "replacement"} error={formErrors.contractStart}>
              <DateField value={draft.contractStart} onChange={(v) => updateDraft("contractStart", v)} openLabel={t.calendarOpen} />
            </Field>
            <Field label={t.formContractEnd} required={draft.clientType === "replacement"} error={formErrors.contractEnd}>
              <DateField value={draft.contractEnd} onChange={(v) => updateDraft("contractEnd", v)} openLabel={t.calendarOpen} />
            </Field>
            <Field label={t.fHoursMode}>
              <select style={styles.input} value={draft.hoursMode || "dividida"} onChange={(e) => updateDraft("hoursMode", e.target.value)}>
                <option value="dividida">{t.hoursModeSplit}</option>
                <option value="individual">{t.hoursModeIndividual}</option>
              </select>
              <div style={{ fontSize: 12, color: COLORS.ink3, marginTop: 4 }}>{draft.hoursMode === "individual" ? t.hoursModeIndividualHint : t.hoursModeSplitHint}</div>
            </Field>
            <Field label={t.formOrigin}>
              {contractors.length === 0 && !draft.origin ? (
                <div style={{ fontSize: 12.5, color: COLORS.ink3, padding: "9px 0" }}>{t.formOriginMissing}</div>
              ) : (
                <select style={styles.input} value={draft.origin || ""} onChange={(e) => chooseContractor(e.target.value)}>
                  <option value="">{t.formOriginNone}</option>
                  {contractors.map((c) => <option key={c.id} value={c.name}>{c.name}</option>)}
                  {draft.origin && !findContractor(contractors, draft.origin) && <option value={draft.origin}>{draft.origin}</option>}
                </select>
              )}
              <div style={{ fontSize: 11.5, color: COLORS.ink3, marginTop: 4 }}>{t.formOriginHint}</div>
            </Field>
            <Field label={t.formHoursMonth} full>
              <input
                type="number" style={{ ...styles.input, ...(suggestionDiffsALot ? { borderColor: COLORS.amberInk, background: COLORS.amberBg } : {}) }}
                value={draft.hoursMonth} onChange={(e) => updateDraft("hoursMonth", e.target.value)}
              />
              {suggestion > 0 && (
                <div style={{ display: "flex", alignItems: "center", gap: 8, marginTop: 6, flexWrap: "wrap" }}>
                  <span style={{ fontSize: 12, color: suggestionDiffsALot ? COLORS.amberInk : COLORS.ink3 }}>
                    {(() => {
                      const r = draft.clientType === "replacement" ? clientValidityRange(draft) : null;
                      return r && r.start && r.end
                        ? t.agendaSuggestionPeriod(suggestionLabel, draft.contractStart, draft.contractEnd)
                        : t.agendaSuggestion(suggestionLabel, durationLabel, daysCount);
                    })()}
                  </span>
                  <Button variant="ghost" onClick={() => updateDraft("hoursMonth", suggestion.toFixed(1))}>{t.useSuggestion}</Button>
                </div>
              )}
            </Field>
            <Field label={t.formValueHour} required error={formErrors.valueHour ? c0.requiredField : undefined}>
              <input type="number" style={styles.input} value={draft.valueHour} onChange={(e) => { setPrefillNote(null); updateDraft("valueHour", e.target.value); }} />
              {prefillNote && <div style={{ fontSize: 11.5, color: COLORS.ink3, marginTop: 4 }}>{t.formOriginPrefilled(prefillNote)}</div>}
            </Field>
            {(() => { const ct = findContractor(contractors, draft.origin); return ct && ct.isDirect; })() && (
              <Field label={FIN[lang].sellPriceField}>
                <input type="number" step="0.5" style={styles.input} value={draft.sellPrice == null ? "" : draft.sellPrice} onChange={(e) => updateDraft("sellPrice", e.target.value === "" ? "" : Number(e.target.value))} />
                <div style={{ fontSize: 11.5, color: COLORS.ink3, marginTop: 4 }}>{FIN[lang].sellPriceHint}</div>
              </Field>
            )}
            <Field label={t.formAvailability}><input style={styles.input} value={draft.availability} onChange={(e) => updateDraft("availability", e.target.value)} /></Field>
            <Field label={t.formDuration} required error={formErrors.duration ? c0.requiredField : undefined}>
              <DurationField value={draft.duration} onChange={(v) => updateDraft("duration", v)} />
              <div style={{ fontSize: 11.5, color: COLORS.ink3, marginTop: 4 }}>{t.durationHint}</div>
            </Field>
            <Field label={t.formDays} full>
              <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                {AGENDA_DAYS.map((d) => {
                  const active = (draft.days || []).includes(d);
                  return (
                    <button
                      key={d} type="button"
                      style={{
                        padding: "7px 12px", borderRadius: 8,
                        border: `2px solid ${active ? COLORS.vivo : COLORS.iconBorder}`,
                        background: active ? COLORS.mintBg : COLORS.card,
                        color: active ? COLORS.vivoInk : COLORS.ink2,
                        fontSize: 12, fontWeight: active ? 700 : 600, cursor: "pointer",
                      }}
                      onClick={() => updateDraft("days", active ? (draft.days || []).filter((x) => x !== d) : [...(draft.days || []), d])}
                    >
                      {dayLabels[d]}
                    </button>
                  );
                })}
              </div>
            </Field>
            {(draft.days || []).length > 0 && (
              <Field label={t.durationByDayLabel} full>
                <div style={{ fontSize: 11.5, color: COLORS.ink3, marginBottom: 6 }}>{t.durationByDayHint}</div>
                <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                  {[...(draft.days || [])].sort((a, b) => a - b).map((d) => {
                    const ov = (draft.durationByDay || {})[String(d)];
                    return (
                      <div key={d} style={{ display: "flex", alignItems: "center", gap: 10 }}>
                        <div style={{ width: 44, fontSize: 12.5, fontWeight: 600, color: COLORS.ink2 }}>{dayLabels[d]}</div>
                        <div style={{ flex: 1 }}>
                          <DurationField
                            value={ov || draft.duration}
                            onChange={(v) => {
                              const next = { ...(draft.durationByDay || {}) };
                              if (!v || Number(v) === Number(draft.duration)) delete next[String(d)]; else next[String(d)] = Number(v);
                              updateDraft("durationByDay", next);
                            }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              </Field>
            )}
            <Field label={t.formDescription} full><textarea style={styles.textarea} rows={2} value={draft.description} onChange={(e) => updateDraft("description", e.target.value)} /></Field>
            <Field label={t.formPriorities} full><textarea style={styles.textarea} rows={2} value={draft.priorities} onChange={(e) => updateDraft("priorities", e.target.value)} /></Field>
            <Field label={t.formNote} full><textarea style={styles.textarea} rows={2} value={draft.note} onChange={(e) => updateDraft("note", e.target.value)} /></Field>
          </div>
        )}
      </Drawer>
      {copyOpen && openClient && (
        <CopyClientsDialog lang={lang} title={T[lang].absences.shareTitleOne(openClient.name)} clients={[openClient]} onClose={() => setCopyOpen(false)} />
      )}

      <ConfirmDialog
        open={planningRemoveOpen && !!openClient}
        title={t.b1PlanningRemove}
        body={t.b1PlanningRemoveBody}
        cancelLabel={c0.cancel}
        confirmLabel={t.b1PlanningRemove}
        destructive
        onCancel={() => setPlanningRemoveOpen(false)}
        onConfirm={() => openClient && removePlanning(openClient.id)}
      />

      <ConfirmDialog
        open={docRemoveIdx != null && !!openClient}
        title={t.docRemoveTitle}
        body={docRemoveIdx != null && openClient ? t.docRemoveBody(String(((openClient.documents || [])[docRemoveIdx] || {}).name || "")) : ""}
        cancelLabel={t.docRemoveKeep}
        confirmLabel={t.docRemoveYes}
        destructive
        onCancel={() => setDocRemoveIdx(null)}
        onConfirm={() => { if (openClient) { removeFile((openClient.documents || [])[docRemoveIdx]); attachDocument(openClient.id, docRemoveIdx, null); } setDocRemoveIdx(null); }}
      />

      <ConfirmDialog
        open={deleteConfirmOpen && !!openClient}
        title={c0.deleteConfirmTitle}
        body={openClient ? t.confirmDeleteBody(openClient.name) : ""}
        cancelLabel={c0.cancel}
        confirmLabel={c0.confirmDelete}
        destructive
        onCancel={() => setDeleteConfirmOpen(false)}
        onConfirm={confirmDelete}
      />

      <ConfirmDialog
        open={!!recalcClient && recalcLines > 0}
        title={t.b1KeptTitle}
        body={recalcClient && recalcPlan ? (
          <>
            <div>{t.b1KeptBody(recalcClient.name, recalcLines)}</div>
            <div style={{ marginTop: 10, maxHeight: 180, overflowY: "auto", border: `1px solid ${COLORS.line}`, borderRadius: 10 }}>
              {recalcPlan.changes.slice(0, 40).map((c, i) => {
                const who = staffById(staff, Number(c.staffId)) || staff.find((x) => String(x.id) === String(c.staffId));
                return (
                  <div key={i} style={{ display: "flex", gap: 8, padding: "6px 10px", fontSize: 12.5, borderTop: i ? `1px solid ${COLORS.lineSoft}` : "none" }}>
                    <span style={{ flex: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{who ? who.name : c.staffId} · {c.date.split("-").reverse().slice(0, 2).join("/")}</span>
                    <span style={{ fontVariantNumeric: "tabular-nums", whiteSpace: "nowrap" }}>{fmtHoursScreen(c.oldHours)} → <b>{fmtHoursScreen(c.newHours)}</b></span>
                  </div>
                );
              })}
            </div>
            <div style={{ marginTop: 8, fontSize: 12.5, color: COLORS.ink2 }}>{t.b1KeptTotal(signedH(recalcDeltaH), signedE(recalcDeltaE))}</div>
          </>
        ) : ""}
        cancelLabel={t.b1KeepBtn}
        confirmLabel={t.b1RecalcBtn(recalcLines)}
        destructive
        onCancel={() => { setRecalcClientId(null); setPinnedKeys([]); }}
        onConfirm={() => { if (recalcPlan) setHorasData(recalcPlan.next); setRecalcClientId(null); setPinnedKeys([]); }}
      />

      <ConfirmDialog
        open={!!rateAsk && !recalcClient}
        title={t.b1RateTitle}
        body={rateAsk ? t.b1RateBody(rateAsk.name, fmtEuro(rateAsk.oldRate), fmtEuro(rateAsk.newRate), rateAsk.lines, signedE(rateAsk.deltaE)) : ""}
        cancelLabel={t.b1RateKeep}
        confirmLabel={t.b1RateApply(rateAsk ? rateAsk.lines : 0)}
        onCancel={() => setRateAsk(null)}
        onConfirm={() => {
          // Aplicar a todo o período: tira o valor guardado nas linhas deste período (passam a usar o do cliente).
          if (rateAsk) setHorasData((prev) => {
            let next = prev;
            Object.keys(prev).forEach((sid) => {
              const h = prev[sid];
              if (!h || h.paid || !Array.isArray(h.entries)) return;
              const entries = h.entries.map((e) => {
                if (e.clientId !== rateAsk.clientId || !dateStrInPeriod(e.date, period) || typeof e.rate !== "number" || Math.abs(e.rate - rateAsk.oldRate) > 1e-9) return e;
                // eslint-disable-next-line no-unused-vars
                const { rate, ...rest } = e;
                return rest;
              });
              next = { ...next, [sid]: { ...h, entries } };
            });
            return next;
          });
          setRateAsk(null);
        }}
      />

      <ConfirmDialog
        open={bulkDeleteConfirmOpen}
        title={c0.deleteConfirmTitle}
        body={t.confirmDeleteBulkBody(selectedIds.size)}
        cancelLabel={c0.cancel}
        confirmLabel={c0.confirmDelete}
        destructive
        onCancel={() => setBulkDeleteConfirmOpen(false)}
        onConfirm={confirmBulkDelete}
      />
    </div>
  );
}

export default ClientesScreen;
