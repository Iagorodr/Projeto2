import { useMemo, useState } from "react";
import { Lock, Plus, X, AlertTriangle, Info } from "lucide-react";
import { COLORS } from "../../styles/colors.js";
import { RADIUS, FONT } from "../../styles/tokens.js";
import { LANG_NAMES, TODAY } from "../../models/data.js";
import { useBreakpoint } from "../../hooks/useBreakpoint.js";
import {
  clientById, entryClientName, pad2, fmtHoursScreen, fmtMinutes, dateStrInPeriod, dayIsCovered,
  startOfISOWeek, addDays, isoDateStr, recomputeSharedHours, entryRate, visitDateOf, isHorasFrozenOn, getOpenPeriod, getNextPeriod, getCutoffPeriod,
  weekBlocksOfPayPeriod, migrateLockedWeeksToBlocks,
  calPeriodDays, calPeriodLabel, dayScheduledClients, isStaffActive, postponeEligible, postponeStaffIds, postponesInPeriod, postponeFor, getCutoffPeriod as getCutoffPeriodPP, isPostponeCover, closedClientsOn, addDays as addDaysPP,
  parseHoursInput, staffTotalPay, fmtEuro, expensesOf,
  staffStartedOn, knownClientsOn, absenceOn, clientDurationOn, findByName, expectedShare, suggestSameVisit, linkSameVisit,
} from "../../models/utils.js";
import { T, DAY_ABBR_SUN0_BY_LANG, WEEKDAY_FULL_BY_LANG, DAY_LABELS_1_7_BY_LANG } from "../../models/i18n.js";
import { exportStaffHorasPdf } from "../../models/pdfExport.js";
import { Minus2 } from "../shared/Icons.jsx";
import { PeriodNav } from "../shared/ui/PeriodNav.jsx";
import ExpensesCard from "./ExpensesCard.jsx";
import { removeFile } from "../../models/fileStorage.js";
import { tagManagerChanges } from "../../models/managerTag.js";
import { POSTPONE_T } from "../../models/i18nPostpone.js";
import {
  MobileHeader, WeekStrip, DayPanel, ClientCheckCard, BottomActionBar, PeriodCalendar,
  Card, ConfirmDialog, Drawer, Button, Pill, SearchField, Toast, ProgressBar, SaveChip, OfflineBar,
} from "../shared/ui/index.js";

// "2026-09-20" -> Date local (meia-noite).
function parseISODate(str) {
  const [y, m, d] = String(str).slice(0, 10).split("-").map(Number);
  return new Date(y, m - 1, d);
}

function emptyHoras() {
  return { status: "pendente", paid: false, entries: [], lockedWeeks: {}, noClientDays: [] };
}

// Horas (registar) — documento de design, secção 5.2, "o ecrã mais
// importante". Partilhado entre funcionário e supervisor (a única
// diferença de papel é a sidebar/menu à volta, decidida em App.jsx; este
// componente é o mesmo dos dois lados, como o documento pede em 5 —
// "Regra de ouro: o funcionário e o supervisor usam os mesmos ecrãs").
//
// 5.2.10 (tablet/PC): em PC (≥1024, `useBreakpoint`) a vista editável do
// período aberto ganha duas colunas — à esquerda a navegação de semana,
// a tira e o painel do dia (igual ao resto), à direita os cartões novos
// "Resumo do dia" (substitui a BottomActionBar: total do dia, clientes
// marcados, Finalizar dia/semana) e "Fecho do período" (progresso do
// período inteiro, sempre visível, não só na última semana — diferente
// do cartão "Rever o período" de 5.2.7, que continua a aparecer só na
// última semana, agora dentro da coluna esquerda). Em tablet (640-1023)
// e telemóvel (<640) o ecrã continua de coluna única com a barra de ação
// fixa em baixo, tal como já estava. Os estados bloqueado/mês finalizado
// (5.2.8/5.2.9, fora do período ou já finalizado) continuam de coluna
// única em qualquer tamanho — o documento só descreve as duas colunas
// para a vista normal/editável.
// Aviso de dia em falta (redesign B1): faixa âmbar com a ação escura ao lado.
function MissingBanner({ title, subtitle, action, onAction }) {
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 12, background: "#FBF0D9", borderRadius: 18, padding: "12px 12px 12px 14px" }}>
      <AlertTriangle size={22} color="#C98A12" strokeWidth={2.2} style={{ flexShrink: 0 }} />
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ fontSize: 15, fontWeight: 800, color: "#8A5A0B", lineHeight: 1.25 }}>{title}</div>
        {subtitle && <div style={{ fontSize: 13, color: "#8A5A0B", marginTop: 2 }}>{subtitle}</div>}
      </div>
      <button type="button" onClick={onAction} style={{ height: 44, padding: "0 14px", borderRadius: 14, border: "none", background: "#151816", color: "#fff", fontSize: 14, fontWeight: 800, cursor: "pointer", flexShrink: 0, fontFamily: "inherit" }}>
        {action}
      </button>
    </div>
  );
}

function EmployeeHorasScreen({ topNotice = null, lang, setLang, onHome, staffId, company, clients, staff, assignments, horasData, setHorasData, cutoffDay, closedPeriods, setMissingItems, absences = [], covers = [], setAbsences = null, asManager = false, startDate = null, saveState = "saved", onRetrySave }) {
  const t = T[lang].employeeHoras;
  const pdfT = T[lang].pdf;
  const dayAbbr = DAY_ABBR_SUN0_BY_LANG[lang];
  const weekdayFull = WEEKDAY_FULL_BY_LANG[lang];
  const dayLabels17 = DAY_LABELS_1_7_BY_LANG[lang];
  const me = staff.find((s) => s.id === staffId);
  const [noticesOpen, setNoticesOpen] = useState(false);
  const staffName = me?.name || "";
  // Gerência a preencher por este funcionário (Monitoramento): tudo o que se grava fica marcado "pela gerência".
  const writeHoras = asManager ? (fn) => setHorasData((prev) => tagManagerChanges(fn(prev), prev, staffId)) : setHorasData;
  // Etapa 4j (4.9) — um dia já fora da validade de uma conta Replacement
  // mostra-se sem agenda ("sem clientes"), mesmo que a atribuição em si
  // continue guardada (só deixa de se aplicar nesses dias).
  function scheduledIfActive(d) {
    return (isStaffActive(me, d) && staffStartedOn(me, d)) ? dayScheduledClients(clients, assignments, staffId, d, covers) : [];
  }
  const tier = useBreakpoint();
  // Na gerência há a barra lateral: só usa as duas colunas em janelas bem largas.
  const isDesktop = tier === "desktop" && (!asManager || (typeof window !== "undefined" && window.innerWidth >= 1280));
  // No mobile "puro" (<640), a MobileBottomBar da casca (App.jsx) convive
  // com esta BottomActionBar (QA antiga, ver comentário em
  // MobileBottomBar.jsx) — passamos essa flag pra ela saber que precisa
  // flutuar ACIMA da barra de navegação, em vez de colar no fundo real da
  // janela, onde as duas (ambas `position:sticky,bottom:0`) disputavam o
  // mesmo lugar. No tablet (640-1023) a MobileBottomBar não existe (ver
  // App.jsx), então aqui continua colada no fundo normalmente.
  const isMobileTier = tier === "mobile";

  // Período aberto pelo histórico real de fechamentos (getOpenPeriod), em
  // blocos (opção B, 6.1) — igual ao que já estava antes do redesenho.
  const payPeriod = getOpenPeriod(closedPeriods, cutoffDay, TODAY);
  const payPeriodChunks = weekBlocksOfPayPeriod(payPeriod, cutoffDay);

  const [chunkIndex, setChunkIndex] = useState(null);
  // QA pós-auditoria (Lote 3, "período aberto em Horas do funcionário"):
  // antes a sequência navegável vinha de `buildWeekChunkSequence(TODAY,
  // cutoffDay, countBefore, 8)`, que re-deriva as semanas uma a uma (civil,
  // seg-dom) a partir de hoje, SEM a fusão de blocos de 1 dia da "opção B"
  // (6.1) — resultado: um bloco solto de 1 dia na borda do período aberto
  // (ex.: "20–20 Set") e a navegação entrando no período seguinte sem
  // terminar certo no fim do período aberto. Troca por uma sequência
  // montada a partir dos MESMOS blocos fundidos de `weekBlocksOfPayPeriod`
  // usados pelo Monitoramento: primeiro os do período aberto
  // (`payPeriodChunks`, já calculado acima), depois os dos períodos
  // seguintes (um `getCutoffPeriod` por mês), até ter pelo menos 8 blocos
  // de margem depois de hoje.
  // Navegável: o período aberto e, se ele já terminou no calendário mas a gerência ainda não o
  // fechou, também as semanas do período novo — o funcionário continua a registar sem esperar
  // pelo fecho (a gerência só vê o período aberto até fechar; quando fechar, o período novo já
  // aparece com o que foi registado). Cada bloco leva o seu período em `periodRef`.
  const chunks = useMemo(() => {
    const list = payPeriodChunks.map((b) => ({ ...b, periodRef: payPeriod }));
    let p = payPeriod;
    for (let i = 0; i < 6 && p.end < TODAY; i++) {
      p = getNextPeriod(p, cutoffDay);
      const ref = p;
      weekBlocksOfPayPeriod(p, cutoffDay).forEach((b) => list.push({ ...b, periodRef: ref }));
    }
    const todayIndex = list.findIndex((b) => TODAY >= b.start && TODAY <= b.end);
    return { list, anchorIndex: todayIndex >= 0 ? todayIndex : 0 };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [payPeriod.start.getTime(), payPeriod.end.getTime(), cutoffDay]);
  const anchorIndex = chunks.anchorIndex;
  const startIdx = startDate ? chunks.list.findIndex((b) => isoDateStr(b.start) <= startDate && startDate <= isoDateStr(b.end)) : -1;
  const idx = chunkIndex === null ? (startIdx >= 0 ? startIdx : anchorIndex) : chunkIndex;
  const chunk = chunks.list[idx];
  const days = calPeriodDays(chunk);
  const isBoundary = days.length < 7;

  const [selectedDateKey, setSelectedDateKey] = useState(() => startDate || isoDateStr(TODAY));
  const [addClientOpen, setAddClientOpen] = useState(false);
  const [addClientSearch, setAddClientSearch] = useState("");
  const [advanceOpen, setAdvanceOpen] = useState(false);
  const [postponeOpen, setPostponeOpen] = useState(false);
  const [moreClientId, setMoreClientId] = useState(null); // folha "⋯" do cartão: Não foi possível / Adiar
  const [naStep, setNaStep] = useState(false);
  const [naReason, setNaReason] = useState("strike");
  const [naNote, setNaNote] = useState("");
  const [postponeClientId, setPostponeClientId] = useState(null);
  const pp = POSTPONE_T[lang] || POSTPONE_T.pt;
  const [extraTarget, setExtraTarget] = useState(null);
  const [extraDraft, setExtraDraft] = useState(0);
  const [noClientConfirmOpen, setNoClientConfirmOpen] = useState(false);
  const [finalizeDaySheetOpen, setFinalizeDaySheetOpen] = useState(false);
  const [confirmWeekOpen, setConfirmWeekOpen] = useState(false);
  const [reopenWeekOpen, setReopenWeekOpen] = useState(false);
  const [customOpen, setCustomOpen] = useState(false);
  const [splitTarget, setSplitTarget] = useState(null);
  const [splitDraft, setSplitDraft] = useState(0);
  const [customName, setCustomName] = useState("");
  const [customCity, setCustomCity] = useState("");
  const [customHours, setCustomHours] = useState(1);
  const [finalizeMonthConfirmOpen, setFinalizeMonthConfirmOpen] = useState(false);
  // "Revisar": depois de tocar em Revisar nos avisos de Finalizar dia/semana/mês, a faixa de dias pinta
  // de vermelho (nada marcado) ou amarelo (falta algum cliente) até o funcionário mexer nas marcações.
  const [reviewHighlight, setReviewHighlight] = useState(false);
  const [expenseAskOpen, setExpenseAskOpen] = useState(false);
  const [expenseNonce, setExpenseNonce] = useState(0);
  const [correctionOpen, setCorrectionOpen] = useState(false);
  const [correctionText, setCorrectionText] = useState("");
  const [toastMsg, setToastMsg] = useState(null);
  // "É a mesma visita?": pergunta só quando um colega marcou este cliente noutro dia da mesma semana.
  const [sameAsk, setSameAsk] = useState(null);

  function showToast(msg) { setToastMsg(msg); setTimeout(() => setToastMsg(null), 5000); }

  const myHoras = horasData[staffId] || emptyHoras();
  const chunkKey = isoDateStr(chunk.start);
  const weekLockedRaw = !!(myHoras.lockedWeeks && myHoras.lockedWeeks[chunkKey]);
  const monthFinalized = myHoras.status === "finalizado";

  // Zonas de edição (6.2.4/5.2.9, por bloco visto, face ao período aberto):
  // antes do início → só leitura (histórico já fechado pela gerência);
  // dentro → editável se a semana não estiver trancada e o mês não tiver
  // sido finalizado; depois do fim → editável se a semana não estiver
  // trancada, sem depender do mês (que é doutro período).
  const chunkZone = chunk.end < payPeriod.start ? "before" : chunk.start > payPeriod.end ? "after" : "within";
  const weekLockedFlag =
    chunkZone === "before" ? true :
    chunkZone === "within" ? (weekLockedRaw || monthFinalized) :
    weekLockedRaw;

  // 5.2.10: duas colunas só na vista normal/editável (nem "antes do
  // período" nem "mês finalizado" — ver comentário no topo do ficheiro).
  // Só dentro do período ainda aberto: nunca em período já fechado pela
  // gerência (histórico `closedPeriods`) nem em semana de antes do período.
  const chunkInClosedPeriod = (closedPeriods || []).some((cp) => cp.periodEnd && isoDateStr(chunk.end) <= cp.periodEnd);
  // E nunca numa semana de um período que já passou no calendário (ex.: em
  // 6/out não se reabre uma semana de setembro anterior ao dia de corte),
  // mesmo que a gerência ainda não tenha fechado esse período.
  const calendarPeriod = getCutoffPeriod(TODAY, cutoffDay, 0);
  const chunkInPastPeriod = chunk.start < calendarPeriod.start;
  // O ecrã "mês finalizado" só vale para o período que foi finalizado; as semanas do período
  // novo (depois do fim, enquanto a gerência não fecha) continuam editáveis.
  const showFinalizedView = monthFinalized && chunkZone === "within";
  const canReopenWeek = weekLockedRaw && !chunkInClosedPeriod && !chunkInPastPeriod
    && ((chunkZone === "within" && !monthFinalized && !myHoras.paid) || chunkZone === "after");
  const showTwoColumn = isDesktop && chunkZone !== "before" && !showFinalizedView;

  const migratedLocked = migrateLockedWeeksToBlocks(myHoras.lockedWeeks, payPeriod, cutoffDay);
  const finalizedCount = payPeriodChunks.filter((c) => !!migratedLocked[isoDateStr(c.start)]).length;
  const isLastPeriodChunk = chunkZone === "within" && payPeriodChunks.length > 0 &&
    isoDateStr(chunk.start) === isoDateStr(payPeriodChunks[payPeriodChunks.length - 1].start);
  // Estado de cada bloco do período, pro cartão "Fecho do período" (5.2.10,
  // só desktop): finalizado (selo verde) · "em curso" (contém hoje) ·
  // "por finalizar" (já terminou e ainda não foi finalizado) · futuro
  // (ainda não chegou — "–").
  function periodBlockStatus(c) {
    if (migratedLocked[isoDateStr(c.start)]) return "done";
    if (TODAY >= c.start && TODAY <= c.end) return "current";
    if (c.end < TODAY) return "overdue";
    return "future";
  }

  const selectedDate = days.find((d) => isoDateStr(d) === selectedDateKey) || days[0];
  const selectedKey = isoDateStr(selectedDate);
  const entriesForDay = myHoras.entries.filter((e) => e.date === selectedKey && !e.voided);
  const scheduledToday = scheduledIfActive(selectedDate);
  const hasAgendaToday = scheduledToday.length > 0;
  const markedNoClient = (myHoras.noClientDays || []).includes(selectedKey);
  const dmOf = (d) => `${pad2(d.getDate())}/${pad2(d.getMonth() + 1)}`;

  function updateMyHoras(updater) {
    writeHoras((prev) => ({ ...prev, [staffId]: updater(prev[staffId] || emptyHoras()) }));
  }
  // Despesas a reembolsar (só quem tem o privilégio). Só se mexe nas que ainda
  // estão por aprovar; as decididas pela gerência ficam como estão.
  const canExpenses = !!(me && me.canExpenses);
  const te = T[lang].expenses;
  const periodExpenses = expensesOf(myHoras, payPeriod);
  function saveExpense(exp) {
    updateMyHoras((h) => {
      const list = h.expenses || [];
      const old = list.find((x) => x.id === exp.id);
      if (old && old.status !== "pending") return h;
      return { ...h, expenses: old ? list.map((x) => (x.id === exp.id ? { ...x, ...exp } : x)) : [...list, exp] };
    });
  }
  function deleteExpense(id) {
    const gone = ((myHoras.expenses || []).find((x) => x.id === id && x.status === "pending") || {}).receipt;
    if (gone) removeFile(gone);
    updateMyHoras((h) => ({ ...h, expenses: (h.expenses || []).filter((x) => !(x.id === id && x.status === "pending")) }));
  }
  function startFinalizeMonth() {
    // "Tem despesas a reembolsar?": só pergunta a quem pode lançar e ainda não lançou nenhuma.
    if (!asManager && canExpenses && periodExpenses.length === 0 && !myHoras.paid) setExpenseAskOpen(true);
    else setFinalizeMonthConfirmOpen(true);
  }
  const expensesCard = canExpenses ? (
    <ExpensesCard
      lang={lang} staffId={staffId} expenses={periodExpenses} period={payPeriod} locked={!!myHoras.paid}
      onSave={saveExpense} onDelete={deleteExpense} openNonce={expenseNonce}
    />
  ) : null;
  // Recálculo da divisão de horas feito por um funcionário: quem já tem a
  // semana/mês fechado fica como está (a gerência corrige depois, ver
  // `recomputeSharedHours`); o próprio nunca conta como fechado aqui — as
  // ações já saem cedo se a semana dele estiver trancada.
  // `ctx` = a agenda: a divisão conta também com quem a agenda diz que faz o
  // cliente nesse dia (a parte de cada um não depende de o colega marcar).
  const sharedCtx = { staff, assignments, covers, absences };
  function sharedOpts(dateKey) {
    // Fechado conta pelo dia em que CADA pessoa trabalhou (a sua linha), não pela data da visita.
    return { ctx: sharedCtx, isFrozen: (sid, h, line) => String(sid) !== String(staffId) && isHorasFrozenOn(h, (line && line.date) || dateKey, cutoffDay, closedPeriods, TODAY) };
  }
  // Outros que fizeram esta VISITA do cliente (a data agendada; linhas não anuladas).
  function otherMarkers(date, clientId) {
    return Object.keys(horasData).filter((sid) => String(sid) !== String(staffId)
      && (horasData[sid].entries || []).some((x) => visitDateOf(x) === date && x.clientId === clientId && !x.voided))
      .map((sid) => ({ sid, entry: horasData[sid].entries.find((x) => visitDateOf(x) === date && x.clientId === clientId && !x.voided) }));
  }
  function namesOf(list) {
    const names = list.map(({ sid }) => ((staff.find((m) => String(m.id) === String(sid)) || {}).name || "").split(" ")[0]).filter(Boolean);
    return names.length > 1 ? `${names.slice(0, -1).join(", ")} & ${names[names.length - 1]}` : (names[0] || "");
  }
  // "Trabalhei sozinho": vale logo quando mais ninguém marcou o cliente nesse
  // dia; se alguém marcou, fica em conflito e a gerência decide.
  function soloAllowedFor(entry) {
    if (!entry || weekLockedFlag || entry.soloCheck || !entry.clientId) return false;
    const client = clientById(clients, entry.clientId);
    if (!client || client.hoursMode === "individual") return false;
    return !!entry.solo || entry.sharedCount > 1 || expectedShare(sharedCtx, client, visitDateOf(entry), staffId).team > 1;
  }
  function toggleSolo(entry) {
    if (weekLockedFlag || !entry) return;
    const turningOn = !entry.solo;
    const others = turningOn ? otherMarkers(visitDateOf(entry), entry.clientId) : [];
    writeHoras((prev) => {
      const current = prev[staffId];
      const updated = { ...prev, [staffId]: { ...current, entries: current.entries.map((e) => {
        if (e !== entry) return e;
        const { solo, soloCheck, ...rest } = e;
        return turningOn ? { ...rest, solo: true } : rest;
      }) } };
      return recomputeSharedHours(updated, clients, visitDateOf(entry), entry.clientId, sharedOpts(entry.date));
    });
    if (others.length > 0) showToast(t.conflictToastSolo(namesOf(others), others.length));
  }
  function dayTotalHours(dateKey) { return myHoras.entries.filter((e) => e.date === dateKey && !e.voided).reduce((s, e) => s + e.hours, 0); }
  function goChunk(delta) {
    const next = idx + delta;
    if (next < 0 || next >= chunks.list.length) return;
    setChunkIndex(next);
    setSelectedDateKey(isoDateStr(calPeriodDays(chunks.list[next])[0]));
  }

  // Dupla: a gerência define o parceiro, mas as HORAS são sempre marcadas à
  // mão — marcar um cliente NUNCA cria a linha do parceiro (decisão do Iago:
  // automático dá erro, ex.: a Talia fez o Giacomini sozinha e o Iago ficava
  // com metade). A dupla só é automática na montagem da agenda. As linhas
  // "automáticas" de antes aparecem como as outras (sem etiqueta nem botão
  // "Fiz sem <nome>" — decisão de 16/10/2026).
  function addClientEntry(clientId, replacesDate, answer, hoursOverride) {
    if (weekLockedFlag) return;
    const client = clientById(clients, clientId);
    if (!client) return;
    // Um colega marcou este cliente noutro dia da mesma semana e as duas marcas
    // ainda não estão ligadas: pergunta se é a mesma visita (ver `suggestSameVisit`).
    if (!answer && !replacesDate) {
      const sug = suggestSameVisit(horasData, clients, sharedCtx, staffId, clientId, selectedKey, replacesDate);
      if (sug) { setSameAsk({ clientId, ...sug }); return; }
    }
    const soloOthers = otherMarkers(replacesDate || selectedKey, clientId).filter((o) => o.entry.solo && !o.entry.soloCheck);
    if (soloOthers.length > 0) showToast(t.conflictToastOther(namesOf(soloOthers), soloOthers.length));
    writeHoras((prev) => {
      const current = prev[staffId] || emptyHoras();
      const baseHours = (clientDurationOn(client, replacesDate || selectedKey) || 60) / 60;
      // Horas escritas acima da duração normal do cliente entram como horas extras por aprovar.
      const extraMin = hoursOverride > baseHours ? Math.round((hoursOverride - baseHours) * 60) : 0;
      const entry = { date: selectedKey, clientId, hours: baseHours + extraMin / 60, extra: extraMin > 0, extraMinutes: extraMin, approved: false, voided: false };
      if (replacesDate) entry.replacesDate = replacesDate;
      if (answer === "no") entry.sameAnswer = "no";
      const withNew = { ...prev, [staffId]: { ...current, entries: [...current.entries, entry] } };
      if (answer === "yes") {
        const linked = linkSameVisit(withNew, clients, sharedCtx, staffId, clientId, selectedKey, sharedOpts(selectedKey));
        if (linked !== withNew) return linked;
      }
      return recomputeSharedHours(withNew, clients, replacesDate || selectedKey, clientId, sharedOpts(selectedKey));
    });
    if (answer === "yes") showToast(t.sameVisitToast);
  }
  function answerSameVisit(answer) {
    const ask = sameAsk;
    setSameAsk(null);
    if (ask) addClientEntry(ask.clientId, undefined, answer);
  }
  // Cliente fora da lista: nome (e cidade) escritos à mão, sem clientId; as
  // horas entram como pendentes e a gerência confirma o cliente certo.
  function addCustomEntry() {
    if (weekLockedFlag || !customName.trim()) return;
    // O nome escrito já é um cliente da empresa (só não está na minha lista): se as horas escritas forem
    // iguais ou maiores que as habituais, entra como cliente normal (o excesso vira horas extras por
    // aprovar) e a gerência confere a visita; se forem menos, fica como pendente com as horas escritas
    // (as horas de um cliente normal vêm da duração dele) e a gerência ajusta.
    const match = findByName(clients, customName);
    const mins = parseHoursInput(customHours);
    if (match && mins && mins >= (clientDurationOn(match, selectedKey) || 60)) {
      addClientEntry(match.id, undefined, undefined, mins / 60);
      setCustomOpen(false); setAddClientOpen(false); setAddClientSearch("");
      setCustomName(""); setCustomCity(""); setCustomHours(1);
      return;
    }
    const entry = {
      date: selectedKey, clientId: null, custom: { name: customName.trim(), city: customCity.trim() },
      hours: (parseHoursInput(customHours) ?? 60) / 60 || 1, extra: false, extraMinutes: 0, approved: false, voided: false,
    };
    writeHoras((prev) => {
      const current = prev[staffId] || emptyHoras();
      return { ...prev, [staffId]: { ...current, entries: [...current.entries, entry] } };
    });
    setCustomOpen(false); setAddClientOpen(false);
    setCustomName(""); setCustomCity(""); setCustomHours(1);
  }
  // Dupla/equipa: cada um ajusta a própria parte (múltiplos de 30 min); o
  // restante do total do cliente vai automaticamente para os colegas.
  function splitLimits(entry) {
    const client = clientById(clients, entry.clientId);
    const total = client ? clientDurationOn(client, entry.replacesDate || entry.date) / 60 : 0;
    const othersAdjusted = Object.keys(horasData).reduce((sum, sid) => {
      if (String(sid) === String(staffId)) return sum;
      const o = (horasData[sid].entries || []).find((x) => visitDateOf(x) === visitDateOf(entry) && x.clientId === entry.clientId && !x.voided && x.splitAdjusted);
      return sum + (o ? o.splitHours || 0 : 0);
    }, 0);
    return { total, max: Math.max(0, total - othersAdjusted) };
  }
  function openSplit(entry) {
    if (weekLockedFlag) return;
    setSplitDraft(entry.hours - (entry.extraMinutes || 0) / 60);
    setSplitTarget(entry);
  }
  function saveSplit(reset) {
    const target = splitTarget;
    if (!target) return;
    writeHoras((prev) => {
      const current = prev[staffId];
      const { max } = splitLimits(target);
      const withIt = {
        ...prev,
        [staffId]: {
          ...current,
          entries: current.entries.map((e) => {
            if (e !== target) return e;
            if (reset) { const { splitAdjusted, splitHours, ...rest } = e; return rest; }
            return { ...e, splitAdjusted: true, splitHours: Math.min(Math.max(0, splitDraft), max) };
          }),
        },
      };
      return recomputeSharedHours(withIt, clients, visitDateOf(target), target.clientId, sharedOpts(target.date));
    });
    setSplitTarget(null);
  }
  function removeEntryObj(entry) {
    if (weekLockedFlag) return;
    writeHoras((prev) => {
      const current = prev[staffId];
      const withoutIt = { ...prev, [staffId]: { ...current, entries: current.entries.filter((e) => e !== entry) } };
      return recomputeSharedHours(withoutIt, clients, visitDateOf(entry), entry.clientId, sharedOpts(entry.date));
    });
  }
  function toggleScheduledClient(clientId) {
    if (weekLockedFlag) return;
    const existing = entriesForDay.find((e) => e.clientId === clientId);
    if (existing) removeEntryObj(existing);
    else addClientEntry(clientId);
  }
  function openExtra(entry) { if (weekLockedFlag) return; setExtraDraft(entry.extraMinutes || 0); setExtraTarget(entry); }
  function saveExtra() {
    writeHoras((prev) => {
      const current = prev[staffId];
      const updated = {
        ...prev,
        [staffId]: {
          ...current,
          entries: current.entries.map((e) => {
            if (e !== extraTarget) return e;
            // Mesma regra já usada do lado da gerência: qualquer gravação
            // de um lançamento que fica com extra > 0 desfaz a aprovação.
            return { ...e, extra: extraDraft > 0, extraMinutes: extraDraft, approved: extraDraft > 0 ? false : e.approved };  // extraDraft < 0 = tempo a menos (sem aprovação)
          }),
        },
      };
      return recomputeSharedHours(updated, clients, visitDateOf(extraTarget), extraTarget.clientId, sharedOpts(extraTarget.date));
    });
    setExtraTarget(null);
  }

  function confirmNoClientDay() {
    updateMyHoras((h) => ({ ...h, noClientDays: [...(h.noClientDays || []), selectedKey] }));
    setNoClientConfirmOpen(false);
  }
  function undoNoClientDay() {
    updateMyHoras((h) => ({ ...h, noClientDays: (h.noClientDays || []).filter((k) => k !== selectedKey) }));
  }

  function confirmFinalizeDay() {
    setFinalizeDaySheetOpen(false);
    showToast(t.finalizeDaySuccess);
    const next = days.find((d) => d > selectedDate && d <= TODAY &&
      scheduledIfActive(d).length > 0 && !dayIsCovered(myHoras, isoDateStr(d)));
    if (next) setSelectedDateKey(isoDateStr(next));
  }
  function finalizeWeek() {
    updateMyHoras((h) => { const { [chunkKey]: _gone, ...lb } = h.lockedBy || {}; return { ...h, lockedWeeks: { ...(h.lockedWeeks || {}), [chunkKey]: true }, lockedBy: lb }; });
    setConfirmWeekOpen(false);
  }
  // Reabrir a própria semana: só enquanto o mês não foi finalizado e a
  // gerência não marcou como pago (decisão do Iago, "opção 2").
  function reopenWeek() {
    updateMyHoras((h) => {
      const lw = { ...(h.lockedWeeks || {}) };
      delete lw[chunkKey];
      const { [chunkKey]: _gone, ...lb } = h.lockedBy || {};
      return { ...h, lockedWeeks: lw, lockedBy: lb };
    });
    setReopenWeekOpen(false);
  }
  function finalizeMonth() {
    updateMyHoras((h) => { const { finalizedBy: _fb, ...rest } = h; return { ...rest, status: "finalizado", reopened: false }; });
    setFinalizeMonthConfirmOpen(false);
  }

  // Clientes da agenda do dia `d` que ainda não têm marcação (nem foram adiantados/adiados): o aviso "Revisar".
  function unmarkedClientsOn(d) {
    const key = isoDateStr(d);
    return scheduledIfActive(d).filter((c) =>
      !myHoras.entries.some((e) => !e.voided && ((e.date === key && e.clientId === c.id) || (e.replacesDate === key && e.clientId === c.id)))
      && !postponeFor(covers, staffId, c.id, key));
  }
  const reviewDayKind = (d) => {
    if (d > TODAY) return null;
    if (weekLockedFlag) return null;
    const missing = unmarkedClientsOn(d);
    if (missing.length === 0) return null;
    return dayIsCovered(myHoras, isoDateStr(d)) ? "partial" : "empty";
  };

  // Dias (até hoje) com clientes por marcar, para o texto do aviso e para saltar ao primeiro dia a rever.
  function reviewGapsIn(dayList) {
    return dayList.filter((d) => d <= TODAY).map((d) => ({ d, key: isoDateStr(d), missing: unmarkedClientsOn(d), covered: dayIsCovered(myHoras, isoDateStr(d)) }))
      .filter((g) => g.missing.length > 0);
  }
  const reviewGapLine = (g) => `${dayAbbr[g.d.getDay()]} ${dmOf(g.d)} — ${g.covered ? pp.reviewGapSome(g.missing.map((c) => c.name).join(", ")) : pp.reviewGapNone}`;
  function ReviewBody({ intro, gaps }) {
    return (
      <div>
        {intro && <div style={{ marginBottom: 10 }}>{intro}</div>}
        <div style={{ marginBottom: gaps.length ? 10 : 0 }}>{pp.reviewReminder}</div>
        {gaps.length === 0 ? (
          <div style={{ color: COLORS.ink3 }}>{pp.reviewNoGaps}</div>
        ) : (
          <div style={{ background: "#FFF3BF", border: "1px solid #E0A800", borderRadius: 10, padding: "8px 12px", color: COLORS.ink }}>
            <div style={{ fontWeight: 700, marginBottom: 4 }}>{pp.reviewGapsTitle}</div>
            {gaps.slice(0, 8).map((g) => <div key={g.key} style={{ fontSize: 13 }}>{reviewGapLine(g)}</div>)}
            {gaps.length > 8 && <div style={{ fontSize: 13 }}>…</div>}
          </div>
        )}
      </div>
    );
  }
  // "Revisar": fecha o aviso, pinta os dias e salta para o primeiro dia com falta.
  function startReview(gaps) {
    setFinalizeDaySheetOpen(false); setConfirmWeekOpen(false); setFinalizeMonthConfirmOpen(false);
    setReviewHighlight(true);
    if (gaps.length === 0) return;
    const first = gaps[0];
    const ci = chunks.list.findIndex((b) => calPeriodDays(b).some((x) => isoDateStr(x) === first.key));
    if (ci >= 0) setChunkIndex(ci);
    setSelectedDateKey(first.key);
  }

  // WeekStrip (5.2.1/5.2.2): um mosaico por dia do bloco.
  const weekStripDays = days.map((d) => {
    const dateKey = isoDateStr(d);
    const hasAgenda = scheduledIfActive(d).length > 0;
    const covered = dayIsCovered(myHoras, dateKey);
    const hasEntries = myHoras.entries.some((e) => e.date === dateKey && !e.voided);
    const isFuture = d > TODAY;
    let state;
    if (weekLockedFlag) state = "weekLocked";
    else if (!hasAgenda && !hasEntries) state = "noClients";
    else if (covered || hasEntries) state = "registered";
    else if (isFuture) state = "future";
    else state = "missing";
    if (dateKey === selectedKey) state = "selected";
    const review = reviewHighlight ? reviewDayKind(d) : null;
    return { key: dateKey, dayLabel: dayAbbr[d.getDay()], dayNumber: d.getDate(), state, isToday: dateKey === isoDateStr(TODAY), review };
  });

  // Faixa "em falta" (5.2.3), só com dias do bloco atual.
  const missingDaysInChunk = weekLockedFlag ? [] : days.filter((d) =>
    d < TODAY && scheduledIfActive(d).length > 0 && !dayIsCovered(myHoras, isoDateStr(d)));

  // Cartões do painel do dia (5.2.4): um por cliente da agenda — a não ser
  // que essa visita já tenha sido "adiantada" para outro dia desta semana
  // (replacesDate), caso em que aparece esbatida e só de leitura — mais um
  // cartão por lançamento manual (adicionado à parte ou adiantado PARA
  // este dia) que não faz parte da agenda do dia.
  const scheduledIds = new Set(scheduledToday.map((c) => c.id));
  // Cartão ainda por marcar: a MINHA parte prevista (duração ÷ equipa da agenda).
  function expectedSubtitle(client) {
    const sh = expectedShare(sharedCtx, client, selectedKey, staffId);
    return fmtMinutes(sh.minutes) + (sh.team > 1 ? ` (${fmtMinutes(clientDurationOn(client, selectedKey))} ÷ ${sh.team})` : "");
  }
  // Adiar para a semana seguinte: ícone no cartão do cliente quinzenal/mensal ainda por marcar (hoje ou dias passados).
  const canPostpone = (client) => !!setAbsences && !weekLockedFlag && postponeEligible(assignments, client) && !entriesForDay.some((e) => e.clientId === client.id) && !postponeFor(covers, staffId, client.id, selectedKey);
  const scheduledCards = scheduledToday.map((client) => {
    const pendingPp = postponeFor(covers, staffId, client.id, selectedKey);
    if (pendingPp && pendingPp.status === "pending") {
      return { id: `sched-${client.id}`, clientId: client.id, name: client.name, subtitle: fmtMinutes(client.duration), checked: false, dimmed: true, dimmedNote: pp.cardPending, readOnly: true };
    }
    const advancedAway = myHoras.entries.find((e) => !e.voided && e.clientId === client.id && e.replacesDate === selectedKey);
    if (advancedAway) {
      // `new Date("YYYY-MM-DD")` interpreta a data como UTC e pode
      // mostrar o dia da semana errado consoante o fuso horário — por
      // isso construímos a data manualmente (ano, mês, dia em horário
      // local), tal como o resto do ecrã já faz (`isoDateStr` e afins).
      const originDate = days.find((d) => isoDateStr(d) === advancedAway.date) || (() => {
        const [oy, om, od] = advancedAway.date.split("-").map(Number);
        return new Date(oy, om - 1, od);
      })();
      const dow = originDate.getDay();
      return {
        id: `sched-${client.id}`, clientId: client.id, name: client.name,
        subtitle: fmtMinutes(client.duration), checked: true, dimmed: true,
        dimmedNote: t.advanceDoneNote(dow, weekdayFull[dow]), readOnly: true,
      };
    }
    const entry = entriesForDay.find((e) => e.clientId === client.id);
    return {
      id: `sched-${client.id}`, clientId: client.id, name: client.name,
      subtitle: entry ? subtitleFor(entry) : expectedSubtitle(client),
      checked: !!entry, entry,
      extraPill: entry ? extraPillOf(entry) : undefined, extraPillVariant: entry && entry.extraMinutes < 0 ? "neutral" : "pending", soloHint: entry ? soloHintOf(entry) : undefined,
      soloAllowed: soloAllowedFor(entry), soloActive: !!(entry && entry.solo), conflict: !!(entry && entry.conflict),
      canPostpone: canPostpone(client), canMore: !!setAbsences && !weekLockedFlag && !entry,
    };
  });
  const adHocCards = entriesForDay.filter((e) => !scheduledIds.has(e.clientId)).map((entry, ai) => {
    const isCustom = !entry.clientId && !!entry.custom;
    return {
      id: `adhoc-${entry.clientId}-${entry.date}-${ai}`, clientId: entry.clientId, name: entryClientName(clients, entry), isCustom,
      subtitle: isCustom ? `${subtitleFor(entry)} · ${t.customClientPending}` : subtitleFor(entry), checked: true, entry,
      extraPill: extraPillOf(entry), extraPillVariant: entry.extraMinutes < 0 ? "neutral" : "pending", soloHint: soloHintOf(entry),
      soloAllowed: soloAllowedFor(entry), soloActive: !!entry.solo, conflict: !!entry.conflict,
    };
  });
  const postponedCards = (covers || []).filter((cv) => isPostponeCover(cv) && (cv.status === "auto" || cv.status === "approved") && cv.from === selectedKey && String(cv.fromStaffId) === String(staffId)).map((cv) => {
    const cl = clients.find((c) => c.id === cv.clientId);
    return { id: `postponed-${cv.id}`, clientId: cv.clientId, name: cl ? cl.name : "—", subtitle: "", checked: false, dimmed: true, dimmedNote: pp.cardNote, readOnly: true };
  });
  // Cliente indisponível (greve, férias do cliente…): cartão esbatido com o motivo; não conta nem se marca.
  const closedCards = (isStaffActive(me, selectedDate) && staffStartedOn(me, selectedDate) ? closedClientsOn(assignments, covers, staffId, selectedKey, clients) : [])
    .filter((x) => !entriesForDay.some((e) => e.clientId === x.clientId))
    .map((x) => {
      const cl = clients.find((c) => c.id === x.clientId);
      const mine = x.closure.fromEmployee && String(x.closure.byStaffId) === String(staffId) && !weekLockedFlag;
      const noticeId = mine ? String(x.closure.id).replace(/^na:/, "") : null;
      const rowOf = noticeId ? (absences || []).find((a) => a.id === noticeId) : null;
      const undo = rowOf && !rowOf.decision ? { label: pp.naUndo, onClick: () => { setAbsences((prev) => (prev || []).filter((a) => a.id !== noticeId)); showToast(pp.naUndoToast); } } : undefined;
      return { id: `closed-${x.closure.id}-${x.clientId}`, clientId: x.clientId, name: cl ? cl.name : "—", subtitle: "", checked: false, dimmed: true, dimmedNote: t.closureCardNote(x.closure.reason, x.closure.note), readOnly: true, dimmedAction: undo };
    });
  const dayCards = [...scheduledCards, ...adHocCards];
  const shownCards = [...dayCards, ...postponedCards, ...closedCards]; // os adiados aparecem esbatidos mas não contam

  const ppPeriod = getCutoffPeriodPP(selectedDate, cutoffDay, 0);
  const ppClient = postponeClientId != null ? clients.find((c) => c.id === postponeClientId) : null;
  const ppSecond = ppClient ? postponesInPeriod(covers, ppClient.id, ppPeriod) >= 1 : false;
  const moreClient = moreClientId != null ? clients.find((c) => c.id === moreClientId) : null;
  function closeMore() { setMoreClientId(null); setNaStep(false); setNaReason("strike"); setNaNote(""); }
  // "Não foi possível fazer" (greve, cliente fechado…): vale logo para o dia; a gerência decide depois.
  function confirmUnavailable() {
    if (!moreClient || !setAbsences) return;
    const ids = postponeStaffIds(assignments, staff, moreClient.id, selectedKey);
    const owners = ids.includes(staffId) ? ids : [...ids, staffId];
    const row = {
      id: `na-${selectedKey}-${moreClient.id}-${staffId}`, staffId, date: selectedKey, kind: "unavailable", clientIds: [moreClient.id], owners,
      reason: naReason, note: naNote.trim(), status: "auto", seen: false, handled: false, createdAt: new Date().toISOString(), requestId: `na-${staffId}-${Date.now().toString(36)}`,
    };
    setAbsences((prev) => [...(prev || []).filter((a) => a.id !== row.id), row]);
    showToast(pp.naToast(moreClient.name));
    closeMore();
  }
  function confirmPostpone() {
    if (!ppClient || !setAbsences) return;
    const ids = postponeStaffIds(assignments, staff, ppClient.id, selectedKey);
    const owners = ids.includes(staffId) ? ids : [...ids, staffId];
    const cycle = ppClient.frequency === "biweekly" || ppClient.frequency === "monthly";
    const status = ppSecond ? "pending" : "auto";
    const row = {
      id: `pp-${selectedKey}-${ppClient.id}-${staffId}`, staffId, date: selectedKey, kind: "postpone", clientIds: [ppClient.id], owners,
      status, seen: false, note: "", createdAt: new Date().toISOString(), handled: false, requestId: `pp-${staffId}-${Date.now().toString(36)}`,
      ...(cycle ? { cycleShift: true, newAnchor: isoDateStr(addDaysPP(selectedDate, 7)) } : {}),
    };
    setAbsences((prev) => [...(prev || []).filter((a) => a.id !== row.id), row]);
    showToast(status === "auto" ? pp.toastAuto(ppClient.name) : pp.toastPending(ppClient.name));
    setPostponeOpen(false); setPostponeClientId(null);
  }

  // Ajuste de tempo: + = hora extra (por aprovar), − = tempo a menos (só marcado, sem aprovação).
  function extraPillOf(entry) {
    const m = entry.extraMinutes || 0;
    if (m > 0 && entry.extra) return t.extraPillLabel(m);
    if (m < 0) return t.lessPillLabel(Math.abs(m));
    return undefined;
  }
  // Cliente dividido: quanto contaria se, no fim, a visita ficar só comigo (o sistema só sabe no fim).
  function soloHintOf(entry) {
    if (!entry || !entry.clientId || !(entry.sharedCount > 1) || entry.solo) return undefined;
    const cl = clients.find((c) => c.id === entry.clientId);
    if (!cl) return undefined;
    const full = (clientDurationOn(cl, visitDateOf(entry)) || 0) / 60 + (entry.extraMinutes || 0) / 60;
    return fmtHoursScreen(Math.max(0, full));
  }

  function subtitleFor(entry) {
    const baseHours = entry.hours - (entry.extraMinutes || 0) / 60;
    let s = fmtHoursScreen(baseHours);
    if (entry.sharedCount > 1) {
      const cl = clientById(clients, entry.clientId);
      s += cl ? ` (${fmtMinutes(clientDurationOn(cl, visitDateOf(entry)))} ÷ ${entry.sharedCount})` : ` · ${t.sharedWith(entry.sharedCount - 1)}`;
    }
    if (entry.splitAdjusted) s += ` · ${t.adjustedTag}`;
    return s;
  }

  // Os meus clientes: os da minha agenda semanal e os que cubro (cobertura de férias de um colega).
  const myAgendaClients = clients.filter((c) => c.id && ((assignments && Object.entries(assignments).some(([k, ids]) => k.startsWith(`${staffId}-`) && ids.includes(c.id))) || (covers || []).some((cv) => cv.clientId === c.id && String(cv.toStaffId) === String(staffId))));
  // + os clientes ocasionais/conhecidos que a gerência deu a esta pessoa (válidos NESTA data: depois da data de remoção já não aparecem).
  const myClients = [...myAgendaClients, ...knownClientsOn(me, clients, selectedKey).filter((c) => !myAgendaClients.some((x) => x.id === c.id))];
  const addClientResults = addClientSearch.trim()
    ? myClients.filter((c) => c.name.toLowerCase().includes(addClientSearch.toLowerCase()) && !entriesForDay.some((e) => e.clientId === c.id))
    : myClients.filter((c) => !entriesForDay.some((e) => e.clientId === c.id));

  function upcomingClientsThisWeek() {
    const future = days.filter((d) => d > selectedDate);
    const results = [];
    future.forEach((d) => {
      const dKey = isoDateStr(d);
      scheduledIfActive(d).forEach((c) => {
        const alreadyDone = myHoras.entries.some((e) => !e.voided && e.clientId === c.id && (e.date === dKey || e.replacesDate === dKey));
        if (!alreadyDone) results.push({ client: c, date: d, dateKey: dKey });
      });
    });
    return results;
  }
  // Clientes de dias ANTERIORES (dentro do período aberto, em semanas ainda
  // não trancadas) que ficaram por fazer — o funcionário pode fazê-los hoje.
  // Só dias do período que se está a ver (no período novo não sugere dias do anterior).
  const viewPeriodStart = chunkZone === "after" && chunk.periodRef ? chunk.periodRef.start : payPeriod.start;
  function missedClientsEarlier() {
    const results = [];
    chunks.list.forEach((ch) => {
      if (myHoras.lockedWeeks && myHoras.lockedWeeks[isoDateStr(ch.start)]) return;
      calPeriodDays(ch).forEach((d) => {
        if (d >= selectedDate || d < viewPeriodStart) return;
        const dKey = isoDateStr(d);
        if (absenceOn(absences, staffId, dKey) || (myHoras.noClientDays || []).includes(dKey)) return;
        scheduledIfActive(d).forEach((c) => {
          const alreadyDone = myHoras.entries.some((e) => !e.voided && e.clientId === c.id && (e.date === dKey || e.replacesDate === dKey));
          if (!alreadyDone) results.push({ client: c, date: d, dateKey: dKey });
        });
      });
    });
    return results;
  }

  // Grelha do período (5.2.7): semanas civis (SEG-DOM) cobrindo o período
  // aberto inteiro, para "Rever o período".
  function buildPeriodWeeks() {
    const firstMonday = startOfISOWeek(payPeriod.start);
    const lastSunday = addDays(startOfISOWeek(payPeriod.end), 6);
    const weeks = [];
    let cursor = firstMonday;
    while (cursor <= lastSunday) {
      const week = [];
      for (let i = 0; i < 7; i++) week.push(buildCalDay(addDays(cursor, i)));
      weeks.push(week);
      cursor = addDays(cursor, 7);
    }
    return weeks;
  }
  function buildCalDay(d) {
    const key = isoDateStr(d);
    const isToday = key === isoDateStr(TODAY);
    if (d < payPeriod.start || d > payPeriod.end) return { key, dayNumber: d.getDate(), state: "outside", isToday: false };
    const hasDirectEntry = myHoras.entries.some((e) => e.date === key && !e.voided);
    // Um dia "adiantado" (o cliente foi feito mais cedo, noutro dia) não
    // tem lançamento com esta data — só um lançamento noutro dia com
    // `replacesDate === key` — mas conta como coberto na mesma (mesma
    // regra de `dayIsCovered`, em utils.js). Sem lançamento próprio não
    // há horas a somar aqui, por isso `hoursLabel` fica de fora nesse
    // caso (mostrar "0h" seria enganoso). Isto fica separado da marcação
    // "noClientDays" logo abaixo, que é um estado visual diferente
    // ("sem atendimento", cinzento) mesmo contando como coberto também.
    const coveredByAdvance = myHoras.entries.some((e) => e.replacesDate === key && !e.voided);
    if (hasDirectEntry || coveredByAdvance) {
      return { key, dayNumber: d.getDate(), state: "registered", hoursLabel: hasDirectEntry ? fmtHoursScreen(dayTotalHours(key)) : undefined, isToday };
    }
    if ((myHoras.noClientDays || []).includes(key)) return { key, dayNumber: d.getDate(), state: "noAttendance", isToday };
    if (d > TODAY) return { key, dayNumber: d.getDate(), state: "noSchedule", isToday };
    const hasAgenda = scheduledIfActive(d).length > 0;
    return { key, dayNumber: d.getDate(), state: hasAgenda ? "missing" : "noSchedule", isToday };
  }
  function jumpToDate(dateKey) {
    const target = chunks.list.findIndex((c) => dateKey >= isoDateStr(c.start) && dateKey <= isoDateStr(c.end));
    if (target >= 0) setChunkIndex(target);
    setSelectedDateKey(dateKey);
  }

  const periodEntries = myHoras.entries.filter((e) => !e.voided && dateStrInPeriod(e.date, payPeriod));
  const periodHours = periodEntries.reduce((s, e) => s + e.hours, 0);
  const periodEarned = staffTotalPay(myHoras, clients, payPeriod);
  const periodPendingExtraMinutes = periodEntries.filter((e) => e.extra && !e.approved).reduce((s, e) => s + (e.extraMinutes || 0), 0);
  const periodMissingCount = payPeriodChunks.reduce((sum, c) => sum + calPeriodDays(c).filter((d) =>
    d <= TODAY && scheduledIfActive(d).length > 0 && !dayIsCovered(myHoras, isoDateStr(d))).length, 0);

  // O mês já NÃO depende de finalizar cada semana: basta o período ter terminado e não faltar nenhum dia por registar.
  const canFinalizeMonth = !monthFinalized && payPeriod.end <= TODAY && periodMissingCount === 0;
  // Porque é que "Finalizar mês" está desativado — sempre com uma frase, nunca em silêncio.
  const finalizeBlockedReason = canFinalizeMonth ? undefined
    : periodMissingCount > 0 ? t.finalizeMonthDisabledReason(periodMissingCount)
    : payPeriod.end > TODAY ? t.finalizeMonthWaitEnd(`${pad2(payPeriod.end.getDate())}/${pad2(payPeriod.end.getMonth() + 1)}`)
    : undefined;

  function downloadPdf(provisional) {
    exportStaffHorasPdf({
      companyName: company?.name, companyInfo: company, staffName, periodLabel: calPeriodLabel(payPeriod, lang),
      entries: periodEntries, clients, totalHours: periodHours,
      totalValue: periodEntries.reduce((s, e) => s + e.hours * entryRate(e, clients), 0),
      expenses: periodExpenses.filter((x) => x.status !== "rejected"),
      lang, pdfT, provisional,
    });
  }

  function sendCorrectionRequest() {
    setMissingItems((prev) => [
      { id: Date.now(), staffId, clientId: null, kind: "correcao", text: `Correção nas horas de ${calPeriodLabel(payPeriod, lang)}: ${correctionText.trim()}`, date: isoDateStr(TODAY), resolved: false, response: "" },
      ...prev,
    ]);
    setCorrectionOpen(false);
    setCorrectionText("");
    showToast(t.correctionSent);
  }

  const weekEligible = !weekLockedFlag && days.every((d) =>
    scheduledIfActive(d).length === 0 || dayIsCovered(myHoras, isoDateStr(d)));
  // "Finalizar semana" só aparece quando dá; quando não dá, diz porquê (senão o funcionário não percebe).
  const weekUncovered = days.filter((d) => scheduledIfActive(d).length > 0 && !dayIsCovered(myHoras, isoDateStr(d)));
  const weekBlockedReason = chunkZone === "within" && !weekLockedFlag && !weekEligible && weekUncovered.length > 0
    ? (weekUncovered.some((d) => d > TODAY) ? t.weekWaitEnd(dmOf(days[days.length - 1])) : t.weekMissingDays(weekUncovered.length))
    : null;
  const dayMarkedCount = dayCards.filter((c) => c.checked).length;
  const containerMaxWidth = isDesktop ? 1040 : 560;

  // QA (achado do Iago, 3ª volta — "menu mobile pagina de horas ele
  // espande.. deixe todas as telas expandido igual com a mesma
  // dimensao"): este ecrã era o ÚNICO dos ecrãs do funcionário com
  // `minHeight:"100vh"` no próprio div raiz — todos os outros
  // (Início/Agenda/Clientes/Avisos/Histórico/Notas) deixam a altura só
  // para a casca em App.jsx (`minHeight:"100dvh"` na coluna flex, ver
  // App.jsx). Essa 2ª altura extra empilhada SOBRE a da casca é o que
  // fazia a área "esticar" de forma diferente nesta tela — a barra
  // inferior (MobileBottomBar) e a BottomActionBar deste ecrã, ambas
  // `position:sticky,bottom:0` sem coordenação entre si, resolviam a
  // posição de formas visivelmente diferentes consoante essa altura
  // extra. Removido: sem risco de "costura" de cor, porque
  // `COLORS.page` e `COLORS.bg` (fundo da casca) são o mesmo tom.
  return (
    <div style={{ background: COLORS.page, paddingBottom: (!isDesktop && chunkZone !== "before" && !showFinalizedView) ? (isMobileTier ? 170 : 132) : 32 }}>
      <div style={{ padding: "16px 16px 0", maxWidth: containerMaxWidth, margin: "0 auto" }}>
        {/* QA (achado do Iago, 3ª volta): título "Horas" removido daqui —
            o item ativo do menu de baixo já diz em que tela se está, e
            sem o título a fileira de troca de semana sobe, ficando mais
            perto do cabeçalho (voltar + idioma). Mesmo tratamento da
            Agenda, pro par de telas ficar igual. */}
        {!asManager && (
          <MobileHeader
            onBack={onHome} backLabel={t.backLabel}
            heading={{ title: t.title, subtitle: calPeriodLabel(payPeriod, lang) }}
            right={<SaveChip state={saveState} lang={lang} />}
          />
        )}
        {!asManager && <OfflineBar state={saveState} lang={lang} onRetry={onRetrySave} style={{ marginBottom: 12 }} />}
        {topNotice && (chunkZone === "before" || showFinalizedView) && <div style={{ marginBottom: 12 }}>{topNotice}</div>}

        {!showFinalizedView && chunkZone === "within" && myHoras.reopened && (
          <div style={{ marginBottom: 10 }}><Pill variant="reopened">{t.reopenedPill}</Pill></div>
        )}

        {weekLockedRaw && myHoras.lockedBy && myHoras.lockedBy[chunkKey] === "gerencia" && (
          <div style={{ display: "flex", justifyContent: "center", marginBottom: 8 }}><Pill variant="neutral">{t.byManagerWeek}</Pill></div>
        )}
        <div style={{ display: "flex", justifyContent: "center", marginBottom: 6, marginTop: -4 }}>
          <PeriodNav
            label={calPeriodLabel(chunk, lang)} size={40}
            onPrev={() => goChunk(-1)} onNext={() => goChunk(1)}
            prevLabel="anterior" nextLabel="seguinte"
            prevDisabled={idx <= 0} nextDisabled={idx >= chunks.list.length - 1}
          />
        </div>
        {chunkZone === "after" && (
          <div style={{ textAlign: "center", fontSize: 12.5, color: COLORS.ink2, marginBottom: 14 }}>
            {monthFinalized ? t.prevPeriodWaiting : t.prevPeriodPending}
            {!monthFinalized && (
              <div style={{ marginTop: 6 }}>
                <Button variant="secondary" onClick={() => { const li = chunks.list.reduce((a, c, i) => (c.periodRef.start.getTime() === payPeriod.start.getTime() ? i : a), 0); setChunkIndex(li); }}>{t.prevPeriodGo}</Button>
              </div>
            )}
          </div>
        )}
        {!showFinalizedView && chunkZone === "within" && (
          <div style={{ textAlign: "center", fontSize: 11.5, color: COLORS.ink3, marginBottom: 14 }}>
            {t.weeksProgress(finalizedCount, payPeriodChunks.length)}
            {weekBlockedReason && <div style={{ marginTop: 2 }}>{weekBlockedReason}</div>}
          </div>
        )}
      </div>

      <div style={{ padding: "0 16px", maxWidth: containerMaxWidth, margin: "0 auto", display: "flex", flexDirection: showTwoColumn ? "row" : "column", alignItems: showTwoColumn ? "flex-start" : "stretch", gap: showTwoColumn ? 24 : 16 }}>
        {chunkZone === "before" ? (
          <div style={{ width: "100%", maxWidth: 640, margin: "0 auto" }}>
            <Card variant="default">
              <div style={{ display: "flex", alignItems: "center", gap: 10, color: COLORS.ink2 }}>
                <Lock size={16} strokeWidth={1.8} />
                <span style={{ fontSize: 13.5 }}>{t.periodLockedNote}</span>
              </div>
            </Card>
          </div>
        ) : showFinalizedView ? (
          <div style={{ width: "100%", maxWidth: 640, margin: "0 auto", display: "flex", flexDirection: "column", gap: 16 }}>
            <Card variant="default" style={{ background: COLORS.lineSoft, border: `1px solid ${COLORS.line}` }}>
              <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 6 }}>
                <Lock size={18} strokeWidth={1.8} color={COLORS.ink2} />
                <div style={{ fontSize: 16, fontWeight: 700, color: COLORS.ink }}>{t.monthFinalizedBanner}{myHoras.finalizedBy === "gerencia" ? ` · ${t.byManagerShort}` : ""}</div>
              </div>
              <div style={{ fontSize: 13, color: COLORS.ink2 }}>{t.monthDoneNote}</div>
            </Card>
            {/* QA pós-auditoria (Lote 2, "mês finalizado cinza"): cartão
                esbatido (fundo lineSoft + contorno line, igual ao banner
                acima) em vez do branco puro do `Card variant="default"` —
                o "Como conferir" do briefing pede a tela toda em tons de
                cinza, não só o banner do topo. */}
            <Card variant="default" style={{ background: COLORS.lineSoft, border: `1px solid ${COLORS.line}` }}>
              <div style={{ display: "flex", gap: 8, marginBottom: 14 }}>
                <div style={{ flex: 1, background: COLORS.card, borderRadius: RADIUS.control, padding: "10px 12px" }}>
                  <div style={{ fontSize: 11, color: COLORS.ink3 }}>{t.periodTotal}</div>
                  <div style={{ fontSize: 16, fontWeight: 700, color: COLORS.ink }}>{fmtHoursScreen(periodHours)}</div>
                </div>
                <div style={{ flex: 1, background: COLORS.card, borderRadius: RADIUS.control, padding: "10px 12px" }}>
                  <div style={{ fontSize: 11, color: COLORS.ink3 }}>{t.earnedSoFar}</div>
                  <div style={{ fontSize: 16, fontWeight: 700, color: COLORS.ink }}>{fmtEuro(periodEarned)}</div>
                </div>
              </div>
              {/* `muted`: mesmas células do calendário normal, em tons de
                  cinza/ink em vez do verde `okTint` de "registado" — ver
                  comentário de `PeriodCalendar.jsx`. */}
              <PeriodCalendar weeks={buildPeriodWeeks()} dayHeaderLabels={[1, 2, 3, 4, 5, 6, 7].map((d) => dayLabels17[d])} muted />
              <div style={{ display: "flex", gap: 10, marginTop: 16, flexWrap: "wrap" }}>
                {/* Texto/contorno recolorido de verde (`forest700`/`#9FB8AE`,
                    estilo normal de `variantStyle("secondary")`) para tons de
                    cinza — mesma razão do cartão acima. Só estes dois botões
                    "ambiente" do bloco finalizado; o mini-formulário de
                    "Pedir correção" abaixo (quando aberto) fica com as cores
                    normais dos botões — é uma ação em curso, não parte do
                    pano de fundo cinza que o briefing descreve. */}
                <Button variant="secondary" onClick={() => downloadPdf(false)} style={{ color: COLORS.ink2, border: `1.5px solid ${COLORS.line}` }}>{t.downloadPdf}</Button>
                {!correctionOpen && <Button variant="ghost" onClick={() => setCorrectionOpen(true)} style={{ color: COLORS.ink2 }}>{t.requestCorrection}</Button>}
              </div>
              {correctionOpen && (
                <div style={{ marginTop: 12 }}>
                  <textarea
                    value={correctionText} onChange={(e) => setCorrectionText(e.target.value)} rows={3}
                    placeholder={t.correctionPlaceholder}
                    style={{ width: "100%", boxSizing: "border-box", borderRadius: RADIUS.control, border: `1px solid ${COLORS.lineInput}`, padding: 10, fontSize: 13.5, fontFamily: "inherit", resize: "vertical" }}
                  />
                  <div style={{ display: "flex", gap: 8, marginTop: 8 }}>
                    <Button variant="secondary" onClick={() => { setCorrectionOpen(false); setCorrectionText(""); }}>{t.cancel}</Button>
                    <Button
                      variant="primary" onClick={sendCorrectionRequest} disabled={!correctionText.trim()}
                      disabledReason={!correctionText.trim() ? T[lang].common.requiredField : undefined}
                    >
                      {t.sendCorrection}
                    </Button>
                  </div>
                </div>
              )}
            </Card>
            {chunkZone !== "after" && expensesCard}
          </div>
        ) : (
          <>
          <div style={{ flex: 1, minWidth: 0, width: "100%", maxWidth: showTwoColumn ? 620 : undefined, display: "flex", flexDirection: "column", gap: 16 }}>
            <WeekStrip days={weekStripDays} onSelectDay={setSelectedDateKey} legend={t.weekStripLegend} legendItems={t.weekLegend} />
            {reviewHighlight && (
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10, marginTop: -8, fontSize: 12, color: COLORS.ink2 }}>
                <span>{pp.reviewLegend}</span>
                <button type="button" onClick={() => setReviewHighlight(false)} style={{ border: "none", background: "none", color: COLORS.primary, fontWeight: 700, fontSize: 12, cursor: "pointer", fontFamily: "inherit", padding: 4 }}>{pp.reviewClear}</button>
              </div>
            )}

            {(() => {
              // Avisos do topo (B1): se houver vários ao mesmo tempo, mostra só o mais urgente + "+N avisos".
              const notices = [];
              if (topNotice) notices.push(<div key="deadline">{topNotice}</div>);
              if (missingDaysInChunk.length === 1) notices.push(
                <MissingBanner key="miss1"
                  title={t.missingOneTitle(weekdayFull[missingDaysInChunk[0].getDay()], dmOf(missingDaysInChunk[0]))}
                  subtitle={t.missingOneSubtitle(scheduledIfActive(missingDaysInChunk[0]).length)}
                  action={t.registerNowAction} onAction={() => setSelectedDateKey(isoDateStr(missingDaysInChunk[0]))}
                />);
              if (missingDaysInChunk.length > 1) notices.push(
                <MissingBanner key="missN"
                  title={t.missingManyTitle(missingDaysInChunk.length)}
                  action={t.missingManyAction} onAction={() => setSelectedDateKey(isoDateStr(missingDaysInChunk[0]))}
                />);
              if (notices.length === 0) return null;
              return (
                <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                  {notices[0]}
                  {notices.length > 1 && (noticesOpen ? notices.slice(1) : (
                    <button type="button" onClick={() => setNoticesOpen(true)}
                      style={{ alignSelf: "flex-start", border: "none", background: "#151816", color: "#fff", borderRadius: 999, padding: "6px 12px", fontSize: 12.5, fontWeight: 800, cursor: "pointer", fontFamily: "inherit" }}>
                      {t.moreNotices(notices.length - 1)}
                    </button>
                  ))}
                </div>
              );
            })()}

            {canReopenWeek && (
              <Button variant="secondary" style={{ width: "100%" }} onClick={() => setReopenWeekOpen(true)}>
                {t.reopenWeek}
              </Button>
            )}

            <DayPanel
              title={t.which(weekdayFull[selectedDate.getDay()], dmOf(selectedDate))}
              forecastLabel={hasAgendaToday && !weekLockedFlag ? t.forecast(fmtHoursScreen(scheduledToday.reduce((s, c) => s + expectedShare(sharedCtx, c, selectedKey, staffId).minutes / 60, 0))) : undefined}
              lockBadge={weekLockedFlag ? `🔒 ${t.weekDoneTag}` : undefined}
              emptyState={
                markedNoClient ? (
                  <div>
                    <div style={{ marginBottom: weekLockedFlag ? 0 : 8 }}>{t.noAttendanceTitle}</div>
                    {!weekLockedFlag && <Button variant="ghost" onClick={undoNoClientDay}>{t.noAttendanceUndo}</Button>}
                  </div>
                ) : !hasAgendaToday && shownCards.length === 0 ? (
                  // Só mostra "não tem clientes hoje" se NÃO houver nada
                  // registado nesse dia. Antes aparecia sempre que a agenda
                  // do dia estava vazia e escondia os lançamentos já feitos
                  // (ex.: semana reaberta, clientes marcados "mesmo assim"):
                  // o total do dia dizia 8h mas não se via de quê.
                  <div>
                    <div style={{ marginBottom: weekLockedFlag ? 0 : 8 }}>{t.noAgendaTitle}</div>
                    {!weekLockedFlag && <Button variant="ghost" onClick={() => setAddClientOpen(true)}>{t.noAgendaGhost}</Button>}
                  </div>
                ) : undefined
              }
              onAddClient={!weekLockedFlag && !markedNoClient && (hasAgendaToday || dayCards.length > 0 || closedCards.length > 0) ? () => setAddClientOpen(true) : undefined}
              addClientLabel={t.addClientButton}
            >
              {shownCards.map((card) => (
                <ClientCheckCard
                  key={card.id}
                  name={card.name}
                  subtitle={card.subtitle}
                  checked={card.checked}
                  dimmed={card.dimmed}
                  dimmedNote={card.dimmedNote}
                  readOnly={weekLockedFlag || card.readOnly}
                  extraPill={card.extraPill} extraPillVariant={card.extraPillVariant}
                  onToggle={() => (card.isCustom ? removeEntryObj(card.entry) : toggleScheduledClient(card.clientId))}
                  onExtraTime={card.checked && card.entry ? () => openExtra(card.entry) : undefined}
                  onSolo={card.checked && card.soloAllowed ? () => toggleSolo(card.entry) : undefined}
                  soloLabel={card.soloHint ? `${t.soloButton} (${card.soloHint})` : t.soloButton} soloUndoLabel={t.soloUndo} soloActive={card.soloActive} soloTag={t.soloTag}
                  conflictTag={card.conflict ? t.conflictTag : undefined}
                  managerTag={card.entry && card.entry.byManagement ? t.byManagerShort : undefined}
                  extraTimeLabel={t.extraTimeButton}
                  onMore={card.canMore ? () => setMoreClientId(card.clientId) : undefined} moreLabel={pp.moreLabel}
                  dimmedAction={card.dimmedAction}
                />
              ))}
            </DayPanel>

            {/* QA (achado do Iago): "passam despercebido" — eram
                `variant="ghost"` (sem fundo nem contorno, 2.5/4.4: pensado
                pra ações menores tipo "Redefinir"), mas estas duas são
                ações do dia tão importantes quanto o resto do painel, não
                um link secundário. `variant="secondary"` dá contorno +
                fundo, igual a qualquer outro botão de ação do app.
                QA (2ª rodada, achado do Iago com print): com
                `flexWrap:"wrap"` e texto `nowrap` (padrão do `Button`),
                num telemóvel estreito os dois não cabiam lado a lado e
                quebravam pra linhas separadas (um em cima do outro) em
                vez de ficarem lado a lado. Agora cada botão usa
                `flex:1` (dividem a largura em partes iguais, sempre na
                mesma linha) e o texto pode quebrar em 2 linhas dentro do
                próprio botão (`whiteSpace:"normal"`, altura automática)
                em vez de estourar a largura. */}
            {!weekLockedFlag && !markedNoClient && (hasAgendaToday || dayCards.length > 0 || closedCards.length > 0) && (
              <div style={{ display: "flex", flexWrap: "nowrap", gap: 10, marginTop: -6, alignItems: "stretch" }}>
                {entriesForDay.length === 0 && selectedDate <= TODAY && (
                  <Button
                    variant="secondary"
                    onClick={() => setNoClientConfirmOpen(true)}
                    style={{ flex: 1, minWidth: 0, height: "auto", minHeight: 48, whiteSpace: "normal", textAlign: "center", lineHeight: 1.2, padding: "10px 10px" }}
                  >
                    {t.noClientDayButton}
                  </Button>
                )}
                <Button
                  variant="secondary"
                  onClick={() => setAdvanceOpen(true)}
                  style={{ flex: 1, minWidth: 0, height: "auto", minHeight: 48, whiteSpace: "normal", textAlign: "center", lineHeight: 1.2, padding: "10px 10px" }}
                >
                  {t.advanceButton}
                </Button>
              </div>
            )}

            {chunkZone !== "after" && expensesCard}

            {isLastPeriodChunk && (
              <Card variant="default">
                <div style={{ fontSize: 16, fontWeight: 700, color: COLORS.ink, marginBottom: 12 }}>{t.weekReviewCardTitle}</div>
                <PeriodCalendar weeks={buildPeriodWeeks()} dayHeaderLabels={[1, 2, 3, 4, 5, 6, 7].map((d) => dayLabels17[d])} onSelectDay={jumpToDate} />
                <div style={{ display: "flex", gap: 8, margin: "14px 0" }}>
                  <div style={{ flex: 1, background: COLORS.bg, borderRadius: RADIUS.control, padding: "10px 12px" }}>
                    <div style={{ fontSize: 15, fontWeight: 700, color: COLORS.ink }}>{t.periodHoursLabel(fmtHoursScreen(periodHours))}</div>
                  </div>
                  <div style={{ flex: 1, background: COLORS.bg, borderRadius: RADIUS.control, padding: "10px 12px" }}>
                    <div style={{ fontSize: 11, color: COLORS.ink3 }}>{t.earnedSoFar}</div>
                    <div style={{ fontSize: 15, fontWeight: 700, color: COLORS.ink }}>{fmtEuro(periodEarned)}</div>
                  </div>
                  {periodPendingExtraMinutes > 0 && (
                    <div style={{ flexShrink: 0 }}><Pill variant="pending">{t.pendingExtraPill(fmtHoursScreen(periodPendingExtraMinutes / 60))}</Pill></div>
                  )}
                </div>
                <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
                  <Button
                    variant="primary" disabled={!canFinalizeMonth}
                    disabledReason={finalizeBlockedReason}
                    disabledReasonBelow
                    onClick={startFinalizeMonth}
                  >
                    {t.finalizeMonth}
                  </Button>
                  <Button variant="secondary" onClick={() => downloadPdf(true)}>{t.downloadPdfProvisional}</Button>
                </div>
              </Card>
            )}
          </div>

          {showTwoColumn && (
            <div style={{ width: 340, flexShrink: 0, display: "flex", flexDirection: "column", gap: 16, position: "sticky", top: 16 }}>
              {/* "Resumo do dia" (5.2.10) — a mesma informação/ações da
                  BottomActionBar (5.2.6), só que fixas na coluna direita em
                  vez de uma barra fixa em baixo (que só existe em
                  tablet/telemóvel). */}
              <Card variant="default">
                <div style={{ fontSize: 16, fontWeight: 700, color: COLORS.ink, marginBottom: 14 }}>{t.daySummaryTitle}</div>
                <div style={{ fontFamily: FONT.heading, fontWeight: 600, fontSize: 26, color: COLORS.ink, marginBottom: dayCards.length > 0 ? 12 : 16 }}>
                  {fmtHoursScreen(dayTotalHours(selectedKey))}
                </div>
                {dayCards.length > 0 && (
                  <ProgressBar value={dayMarkedCount} max={dayCards.length} label={t.clientsMarkedLabel(dayMarkedCount, dayCards.length)} style={{ marginBottom: 16 }} />
                )}
                <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                  {weekEligible && (
                    <Button variant="secondary" style={{ width: "100%" }} onClick={() => setConfirmWeekOpen(true)}>{t.finalizeWeek}</Button>
                  )}
                  <Button
                    variant="primary" style={{ width: "100%" }}
                    onClick={() => setFinalizeDaySheetOpen(true)}
                    disabled={weekLockedFlag || entriesForDay.length === 0}
                    disabledReason={!weekLockedFlag && entriesForDay.length === 0 ? t.noClientsDisabledReason : undefined}
                    disabledReasonBelow
                  >
                    {t.finalizeDay}
                  </Button>
                </div>
              </Card>

              {/* "Fecho do período" (5.2.10) — visão persistente do
                  progresso do período inteiro, independente de qual semana
                  se está a ver (diferente do cartão "Rever o período" acima,
                  que só aparece na última semana). */}
              <Card variant="default">
                <div style={{ fontSize: 16, fontWeight: 700, color: COLORS.ink, marginBottom: 14 }}>{t.periodClosureTitle}</div>
                <ProgressBar value={finalizedCount} max={payPeriodChunks.length} label={t.weeksFinalizedLabel(finalizedCount, payPeriodChunks.length)} style={{ marginBottom: 14 }} />
                <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                  {payPeriodChunks.map((c) => {
                    const status = periodBlockStatus(c);
                    return (
                      <div key={isoDateStr(c.start)} style={{ display: "flex", alignItems: "center", justifyContent: "space-between", fontSize: 13 }}>
                        <span style={{ color: COLORS.ink2 }}>{calPeriodLabel(c, lang)}</span>
                        {status === "done" ? (
                          <Pill variant="paid">{t.periodBlockDone}</Pill>
                        ) : status === "current" ? (
                          <Pill variant="pending">{t.periodBlockCurrent}</Pill>
                        ) : status === "overdue" ? (
                          <Pill variant="missing">{t.periodBlockOverdue}</Pill>
                        ) : (
                          <span style={{ color: COLORS.ink3 }}>{t.periodBlockFuture}</span>
                        )}
                      </div>
                    );
                  })}
                </div>
              </Card>
            </div>
          )}
          </>
        )}
      </div>

      {chunkZone !== "before" && !showFinalizedView && !isDesktop && (
        // QA (achado do Iago, 2ª rodada, com print): quando não havia
        // nenhuma marcação no dia, o botão principal mostrava "Marque um
        // cliente" só no TEXTO, mas continuava com
        // `primaryDisabled = entriesForDay.length === 0` — ou seja,
        // sempre desativado exatamente na única situação em que o texto
        // convida a tocar nele (o print mostrava o botão esverdeado
        // claro/"apagado", que é a aparência de `disabled`). Agora,
        // enquanto não há cliente marcado, o botão fica ATIVO e abre a
        // mesma folha de "adicionar cliente" do painel do dia; só volta a
        // chamar a confirmação de "Finalizar dia" depois de já existir
        // pelo menos uma marcação.
        <BottomActionBar
          totalLabel={`${t.dayTotalLabel} · ${fmtHoursScreen(dayTotalHours(selectedKey))}`}
          totalCaption={t.dayTotalLabel} totalValue={fmtHoursScreen(dayTotalHours(selectedKey))}
          totalSub={dayCards.length ? t.clientsMarkedLabel(dayCards.filter((c) => c.checked).length, dayCards.length) : undefined}
          primaryLabel={entriesForDay.length === 0 ? t.markClientButton : t.finalizeDay}
          onPrimary={() => (entriesForDay.length === 0 ? setAddClientOpen(true) : setFinalizeDaySheetOpen(true))}
          primaryDisabled={weekLockedFlag || (saveState === "offline" && entriesForDay.length > 0)}
          primaryDisabledReason={saveState === "offline" && !weekLockedFlag && entriesForDay.length > 0 ? T[lang].common.saveBlocked : undefined}
          secondaryLabel={weekEligible ? t.finalizeWeek : undefined}
          onSecondary={weekEligible ? () => setConfirmWeekOpen(true) : undefined}
          floatAboveMobileBar={isMobileTier}
        />
      )}

      {/* Folha: adicionar cliente fora da agenda do dia */}
      <Drawer open={addClientOpen} onClose={() => { setAddClientOpen(false); setAddClientSearch(""); }} title={t.addClientSheetTitle} width={420}>
        <SearchField value={addClientSearch} onChange={setAddClientSearch} placeholder={t.search} mobile />
        <Button variant="secondary" style={{ width: "100%", marginTop: 12 }} onClick={() => setCustomOpen(true)}>
          {t.customClientButton}
        </Button>
        <div style={{ marginTop: 12, display: "flex", flexDirection: "column", gap: 8 }}>
          {addClientResults.map((c) => (
            <button
              key={c.id} type="button"
              onClick={() => { addClientEntry(c.id); setAddClientOpen(false); setAddClientSearch(""); }}
              style={{ display: "flex", alignItems: "center", justifyContent: "space-between", width: "100%", padding: "12px 14px", borderRadius: RADIUS.control, border: `1px solid ${COLORS.line}`, background: COLORS.card, cursor: "pointer", fontFamily: "inherit", textAlign: "left" }}
            >
              <span style={{ fontSize: 14, fontWeight: 600, color: COLORS.ink }}>{c.name}</span>
              <span style={{ display: "flex", alignItems: "center", gap: 8 }}>
                <span style={{ fontSize: 12.5, color: COLORS.ink2 }}>{fmtMinutes(clientDurationOn(c, selectedDate))}</span>
                <Plus size={16} color={COLORS.forest600} />
              </span>
            </button>
          ))}
        </div>
      </Drawer>

      {/* Folha: ajustar a minha parte numa dupla */}
      {splitTarget && (() => {
        const { total, max } = splitLimits(splitTarget);
        const draft = Math.min(Math.max(0, splitDraft), max);
        return (
          <Drawer
            open onClose={() => setSplitTarget(null)} title={t.adjustSplitTitle} width={380}
            footer={<><Button variant="secondary" onClick={() => saveSplit(true)}>{t.adjustSplitReset}</Button><Button variant="primary" onClick={() => saveSplit(false)}>{t.adjustSplitSave}</Button></>}
          >
            <div style={{ fontSize: 13.5, color: COLORS.ink2, marginBottom: 18 }}>
              {t.adjustSplitHint(fmtHoursScreen(total), fmtHoursScreen(Math.max(0, total - draft)))}
            </div>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: 18 }}>
              <button type="button" aria-label="-" onClick={() => setSplitDraft(Math.max(0, draft - 0.5))} style={{ width: 56, height: 56, borderRadius: "50%", border: `1.5px solid ${COLORS.iconBorder}`, background: COLORS.card, color: COLORS.vivo, fontWeight: 700, fontSize: 28, cursor: "pointer" }}>−</button>
              <div style={{ fontFamily: FONT.heading, fontWeight: 600, fontSize: 32, minWidth: 90, textAlign: "center" }}>{fmtHoursScreen(draft)}</div>
              <button type="button" aria-label="+" onClick={() => setSplitDraft(Math.min(max, draft + 0.5))} style={{ width: 56, height: 56, borderRadius: "50%", border: `1.5px solid ${COLORS.iconBorder}`, background: COLORS.card, color: COLORS.vivo, fontWeight: 700, fontSize: 28, cursor: "pointer" }}>+</button>
            </div>
          </Drawer>
        );
      })()}

      {/* Folha: cliente fora da lista (nome escrito à mão) */}
      <Drawer
        open={customOpen} onClose={() => setCustomOpen(false)} title={t.customClientTitle} width={420}
        footer={<><Button variant="secondary" onClick={() => setCustomOpen(false)}>{t.confirmNo}</Button><Button variant="primary" onClick={addCustomEntry} disabled={!customName.trim()}>{t.customClientAdd}</Button></>}
      >
        <div style={{ fontSize: 13.5, color: COLORS.ink2, marginBottom: 14 }}>{t.customClientHint}</div>
        {[["customClientName", customName, setCustomName, "text"], ["customClientCity", customCity, setCustomCity, "text"], ["customClientHours", customHours, setCustomHours, "text"]].map(([k, v, set, type]) => (
          <label key={k} style={{ display: "block", marginBottom: 12 }}>
            <div style={{ fontSize: 12.5, fontWeight: 600, color: COLORS.ink2, marginBottom: 4 }}>{t[k]}</div>
            <input
              type="text" inputMode={k === "customClientHours" ? "text" : undefined} placeholder={k === "customClientHours" ? "1:30" : undefined}
              value={v} onChange={(ev) => set(ev.target.value)}
              style={{ width: "100%", boxSizing: "border-box", height: 48, borderRadius: RADIUS.control, border: `1px solid ${COLORS.line}`, padding: "0 12px", fontSize: 16, fontFamily: "inherit" }}
            />
            {k === "customClientName" && findByName(clients, customName) && (
              <div style={{ fontSize: 12.5, color: COLORS.okInk, marginTop: 4 }}>{T[lang].common.customClientExists}</div>
            )}
          </label>
        ))}
      </Drawer>

      {/* Folha: "Fiz o cliente de outro dia" (adiantar) */}
      {/* Folha "⋯": Não foi possível fazer / Adiar */}
      <Drawer open={!!moreClient} onClose={closeMore} title={moreClient ? moreClient.name : pp.moreTitle} width={420}
        footer={naStep ? <Button size="mobile" style={{ width: "100%" }} onClick={confirmUnavailable}>{pp.naConfirm}</Button> : undefined}>
        {!naStep ? (
          <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            <button type="button" onClick={() => setNaStep(true)} style={{ textAlign: "left", padding: "14px 16px", borderRadius: 16, border: `1.5px solid ${COLORS.line}`, background: COLORS.card, cursor: "pointer", fontFamily: "inherit" }}>
              <div style={{ fontSize: 16, fontWeight: 700, color: COLORS.ink }}>{pp.optUnavailable}</div>
              <div style={{ fontSize: 13, color: COLORS.ink2, marginTop: 2 }}>{pp.optUnavailableHint}</div>
            </button>
            {moreClient && canPostpone(moreClient) && (
              <button type="button" onClick={() => { const id = moreClient.id; closeMore(); setPostponeClientId(id); setPostponeOpen(true); }} style={{ textAlign: "left", padding: "14px 16px", borderRadius: 16, border: `1.5px solid ${COLORS.line}`, background: COLORS.card, cursor: "pointer", fontFamily: "inherit" }}>
                <div style={{ fontSize: 16, fontWeight: 700, color: COLORS.ink }}>{pp.optPostpone}</div>
                <div style={{ fontSize: 13, color: COLORS.ink2, marginTop: 2 }}>{pp.optPostponeHint}</div>
              </button>
            )}
          </div>
        ) : (
          <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
            <div style={{ fontSize: 13.5, color: COLORS.ink2 }}>{pp.naIntro}</div>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
              {Object.entries(pp.reasons).map(([k, label]) => (
                <button key={k} type="button" onClick={() => setNaReason(k)} aria-pressed={naReason === k} style={{ minHeight: 44, padding: "0 16px", borderRadius: 22, border: `1.5px solid ${naReason === k ? "var(--p1)" : COLORS.line}`, background: naReason === k ? "var(--p1-8)" : COLORS.card, color: COLORS.ink, fontSize: 14.5, fontWeight: 700, cursor: "pointer", fontFamily: "inherit" }}>{label}</button>
              ))}
            </div>
            <input value={naNote} onChange={(e) => setNaNote(e.target.value)} placeholder={pp.naNote} maxLength={140} style={{ minHeight: 48, borderRadius: 14, border: `1.5px solid ${COLORS.line}`, padding: "0 14px", fontSize: 15, fontFamily: "inherit" }} />
            <div role="note" style={{ border: `1.5px solid ${COLORS.clay || COLORS.line}`, background: COLORS.clayTint || COLORS.card, color: COLORS.clayInk || COLORS.ink, borderRadius: 12, padding: "10px 12px", fontSize: 13 }}>{pp.naWarn}</div>
          </div>
        )}
      </Drawer>
      <Drawer open={postponeOpen} onClose={() => { setPostponeOpen(false); setPostponeClientId(null); }} title={pp.title} width={420}
        footer={<Button size="mobile" style={{ width: "100%" }} onClick={confirmPostpone} disabled={!ppClient}>{ppSecond ? pp.confirmSecond : pp.confirm}</Button>}>
        <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
          <div style={{ fontSize: 15, fontWeight: 700, color: COLORS.ink }}>{ppClient ? ppClient.name : ""}</div>
          <div style={{ fontSize: 13, color: COLORS.ink2 }}>{pp.intro}</div>
          {ppClient && (
            <div role="note" style={{ border: `1.5px solid ${COLORS.clay || COLORS.line}`, background: COLORS.clayTint || COLORS.card, color: COLORS.clayInk || COLORS.ink, borderRadius: 12, padding: "10px 12px", fontSize: 13 }}>
              <b>{pp.warnTitle}.</b> {ppSecond ? pp.warnSecond : pp.warn}
            </div>
          )}
        </div>
      </Drawer>
      <Drawer open={advanceOpen} onClose={() => setAdvanceOpen(false)} title={t.advanceSheetTitle} width={420}>
        {(() => {
          const earlier = missedClientsEarlier();
          const later = upcomingClientsThisWeek();
          if (earlier.length === 0 && later.length === 0) return <div style={{ fontSize: 13.5, color: COLORS.ink2, padding: "12px 0" }}>{t.advanceSheetEmpty}</div>;
          const renderList = (list) => list.map(({ client, date, dateKey }) => (
            <button
              key={`${client.id}-${dateKey}`} type="button"
              onClick={() => { addClientEntry(client.id, dateKey); setAdvanceOpen(false); }}
              style={{ display: "flex", alignItems: "center", justifyContent: "space-between", width: "100%", padding: "12px 14px", borderRadius: RADIUS.control, border: `1px solid ${COLORS.line}`, background: COLORS.card, cursor: "pointer", fontFamily: "inherit", textAlign: "left" }}
            >
              <span style={{ fontSize: 14, fontWeight: 600, color: COLORS.ink }}>{client.name}</span>
              <span style={{ fontSize: 12.5, color: COLORS.ink2 }}>{weekdayFull[date.getDay()]} {String(date.getDate()).padStart(2, "0")}/{String(date.getMonth() + 1).padStart(2, "0")} · {fmtMinutes(clientDurationOn(client, date))}</span>
            </button>
          ));
          const heading = (txt) => <div style={{ fontSize: 12, fontWeight: 700, letterSpacing: 0.4, textTransform: "uppercase", color: COLORS.ink3, margin: "6px 0 -2px" }}>{txt}</div>;
          return (
            <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
              {earlier.length > 0 && heading(t.advanceSectionEarlier)}
              {renderList(earlier)}
              {later.length > 0 && heading(t.advanceSectionLater)}
              {renderList(later)}
            </div>
          );
        })()}
      </Drawer>

      {/* Folha: horas extra ("Fiz mais tempo") */}
      <Drawer
        open={!!extraTarget} onClose={() => setExtraTarget(null)} title={t.extraTitle} width={380}
        footer={<><Button variant="secondary" onClick={() => setExtraTarget(null)}>{t.cancel}</Button><Button variant="primary" onClick={saveExtra}>{t.save}</Button></>}
      >
        {(() => {
          const baseMin = extraTarget ? Math.round((extraTarget.hours - (extraTarget.extraMinutes || 0) / 60) * 60) : 0;
          const minDraft = -Math.max(0, Math.floor((baseMin - 15) / 15) * 15);
          const draftLabel = extraDraft > 0 ? `+${extraDraft} ${t.minutesUnit}` : extraDraft < 0 ? `−${Math.abs(extraDraft)} ${t.minutesUnit}` : `0 ${t.minutesUnit}`;
          const tone = extraDraft > 0 ? "#8A5A0B" : extraDraft < 0 ? "var(--p2)" : COLORS.ink;
          const step = (d) => setExtraDraft((v) => Math.min(240, Math.max(minDraft, v + d)));
          const bigBtn = { width: 72, height: 72, borderRadius: 20, border: "none", background: COLORS.card, boxShadow: "0 2px 8px rgba(21,24,22,.1)", color: COLORS.ink, display: "flex", alignItems: "center", justifyContent: "center", cursor: "pointer", flexShrink: 0 };
          return (
            <>
              {extraTarget && <div style={{ fontSize: 14, color: COLORS.ink2, marginTop: -6, marginBottom: 10 }}>{entryClientName(clients, extraTarget)} · {weekdayFull[parseISODate(extraTarget.date).getDay()]}, {dmOf(parseISODate(extraTarget.date))}</div>}
              <div style={{ fontSize: 15, color: COLORS.ink, marginBottom: 12 }}>{t.extraQuestion}</div>
              <div style={{ display: "flex", alignItems: "center", gap: 10, background: "#F3F4F1", borderRadius: 24, padding: 10 }}>
                <button type="button" aria-label="−15" onClick={() => step(-15)} style={bigBtn}><Minus2 /></button>
                <div style={{ flex: 1, textAlign: "center", minWidth: 0 }}>
                  <div style={{ fontFamily: FONT.heading, fontSize: 32, lineHeight: 1.05, color: tone }}>{draftLabel}</div>
                  <div style={{ fontSize: 14, color: COLORS.ink2, marginTop: 4 }}>
                    {fmtHoursScreen(baseMin / 60)} → <b style={{ color: COLORS.ink }}>{fmtHoursScreen((baseMin + extraDraft) / 60)}</b>
                  </div>
                </div>
                <button type="button" aria-label="+15" onClick={() => step(15)} style={bigBtn}><Plus size={26} strokeWidth={2.4} /></button>
              </div>
              <div style={{ display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: 8, marginTop: 12 }}>
                {[-30, -15, 30, 60].map((d) => {
                  const on = extraDraft === d;
                  return (
                    <button key={d} type="button" onClick={() => setExtraDraft(Math.min(240, Math.max(minDraft, d)))} style={{ height: 48, borderRadius: 14, border: "none", background: on ? "#151816" : "#F3F4F1", color: on ? "#fff" : COLORS.ink, fontSize: 16, fontWeight: 800, cursor: "pointer", fontFamily: "inherit" }}>
                      {d === 60 ? "+1h" : d > 0 ? `+${d}` : `−${-d}`}
                    </button>
                  );
                })}
              </div>
            </>
          );
        })()}
        <div style={{ display: "flex", gap: 8, fontSize: 13.5, color: COLORS.ink2, background: "#F3F4F1", borderRadius: 16, padding: "12px 14px", marginTop: 14, lineHeight: 1.45 }}>
          <Info size={17} style={{ flexShrink: 0, marginTop: 1 }} /><span>{t.extraHint}</span>
        </div>
      </Drawer>

      {/* Folha: confirmação de "Finalizar dia" com resumo */}
      <Drawer
        open={finalizeDaySheetOpen} onClose={() => setFinalizeDaySheetOpen(false)}
        title={t.finalizeDaySheetTitle(weekdayFull[selectedDate.getDay()], dmOf(selectedDate))} width={380}
        footer={<><Button variant="secondary" onClick={() => startReview(reviewGapsIn([selectedDate]))}>{pp.reviewBtn}</Button><Button variant="primary" onClick={confirmFinalizeDay}>{pp.reviewOk}</Button></>}
      >
        <div style={{ fontSize: 13.5, color: COLORS.ink2, lineHeight: 1.5, marginBottom: 14 }}>
          <ReviewBody gaps={reviewGapsIn([selectedDate])} />
        </div>
        <div style={{ display: "flex", flexDirection: "column", gap: 8, marginBottom: 16 }}>
          {entriesForDay.map((e, i) => {
            return (
              <div key={i} style={{ display: "flex", justifyContent: "space-between", fontSize: 13.5 }}>
                <span style={{ color: COLORS.ink }}>{entryClientName(clients, e)}</span>
                <span style={{ color: COLORS.ink2, fontVariantNumeric: "tabular-nums" }}>{fmtHoursScreen(e.hours)}</span>
              </div>
            );
          })}
        </div>
        <div style={{ display: "flex", justifyContent: "space-between", fontWeight: 700, fontSize: 15, borderTop: `1px solid ${COLORS.line}`, paddingTop: 10 }}>
          <span>{t.dayTotalLabel}</span>
          <span>{fmtHoursScreen(entriesForDay.reduce((s, e) => s + e.hours, 0))}</span>
        </div>
      </Drawer>

      <ConfirmDialog
        open={noClientConfirmOpen} title={t.noClientConfirmTitle}
        body={t.noClientConfirmBody(weekdayFull[selectedDate.getDay()], dmOf(selectedDate))}
        cancelLabel={t.sureNo} confirmLabel={t.sureYes}
        onCancel={() => setNoClientConfirmOpen(false)} onConfirm={confirmNoClientDay}
      />
      <ConfirmDialog
        open={confirmWeekOpen} title={t.confirmWeekTitle} body={<ReviewBody intro={t.confirmWeekBody} gaps={reviewGapsIn(days)} />}
        cancelLabel={pp.reviewBtn} confirmLabel={pp.reviewOk} destructive
        onCancel={() => startReview(reviewGapsIn(days))} onConfirm={finalizeWeek}
      />
      <ConfirmDialog
        open={reopenWeekOpen} title={t.reopenWeekTitle} body={t.reopenWeekBody}
        cancelLabel={t.confirmNo} confirmLabel={t.reopenWeekConfirm}
        onCancel={() => setReopenWeekOpen(false)} onConfirm={reopenWeek}
      />
      <ConfirmDialog
        open={finalizeMonthConfirmOpen} title={t.finalizeMonthConfirmTitle}
        body={<ReviewBody
          intro={canExpenses && periodExpenses.length > 0 ? `${pp.reviewMonthBody} ${te.finalizeNote(periodExpenses.length, fmtEuro(periodExpenses.reduce((s2, x) => s2 + x.amount, 0)))}` : pp.reviewMonthBody}
          gaps={reviewGapsIn(payPeriodChunks.flatMap((c) => calPeriodDays(c)))} />}
        cancelLabel={pp.reviewBtn} confirmLabel={pp.reviewOk} destructive
        onCancel={() => startReview(reviewGapsIn(payPeriodChunks.flatMap((c) => calPeriodDays(c))))} onConfirm={finalizeMonth}
      />

      {expenseAskOpen && (
        <div
          role="dialog" aria-modal="true" aria-label={te.askTitle}
          onClick={() => setExpenseAskOpen(false)}
          style={{ position: "fixed", inset: 0, background: "rgba(15,49,41,.45)", zIndex: 90, display: "flex", alignItems: tier === "mobile" ? "flex-end" : "center", justifyContent: "center", padding: tier === "mobile" ? 0 : 20 }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={{ background: COLORS.card, width: tier === "mobile" ? "100%" : 420, borderRadius: tier === "mobile" ? `${RADIUS.sheetMobile}px ${RADIUS.sheetMobile}px 0 0` : RADIUS.card, padding: 24, boxSizing: "border-box" }}
          >
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", marginBottom: 12 }}>
              <div style={{ fontSize: 17, fontWeight: 700, color: COLORS.ink }}>{te.askTitle}</div>
              <button type="button" onClick={() => setExpenseAskOpen(false)} aria-label={te.askClose} style={{ width: 28, height: 28, borderRadius: "50%", border: "none", background: COLORS.bg, display: "flex", alignItems: "center", justifyContent: "center", cursor: "pointer", color: COLORS.ink3, flexShrink: 0 }}>
                <X size={16} />
              </button>
            </div>
            <div style={{ fontSize: 13.5, color: COLORS.ink2, lineHeight: 1.5, marginBottom: 18 }}>{te.askBody}</div>
            <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
              <Button variant="primary" onClick={() => { setExpenseAskOpen(false); setExpenseNonce((n) => n + 1); }}>{te.askAdd}</Button>
              <Button variant="secondary" onClick={() => { setExpenseAskOpen(false); setFinalizeMonthConfirmOpen(true); }}>{te.askNone}</Button>
            </div>
          </div>
        </div>
      )}

      {sameAsk && (
        <div
          role="dialog" aria-modal="true" aria-label={t.sameVisitTitle}
          onClick={() => setSameAsk(null)}
          style={{ position: "fixed", inset: 0, background: "rgba(15,49,41,.45)", zIndex: 90, display: "flex", alignItems: tier === "mobile" ? "flex-end" : "center", justifyContent: "center", padding: tier === "mobile" ? 0 : 20 }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={{ background: COLORS.card, width: tier === "mobile" ? "100%" : 420, borderRadius: tier === "mobile" ? `${RADIUS.sheetMobile}px ${RADIUS.sheetMobile}px 0 0` : RADIUS.card, padding: 24, boxSizing: "border-box" }}
          >
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", marginBottom: 12 }}>
              <div style={{ fontSize: 17, fontWeight: 700, color: COLORS.ink }}>{t.sameVisitTitle}</div>
              <button type="button" onClick={() => setSameAsk(null)} aria-label={t.close} style={{ width: 28, height: 28, borderRadius: "50%", border: "none", background: COLORS.bg, display: "flex", alignItems: "center", justifyContent: "center", cursor: "pointer", color: COLORS.ink3, flexShrink: 0 }}>
                <X size={16} />
              </button>
            </div>
            <div style={{ fontSize: 13.5, color: COLORS.ink2, lineHeight: 1.5, marginBottom: 8 }}>
              <b style={{ color: COLORS.ink }}>{clientById(clients, sameAsk.clientId)?.name}</b>
              {" · "}
              {t.sameVisitBody(
                namesOf(sameAsk.colleagueIds.map((sid) => ({ sid }))), sameAsk.colleagueIds.length,
                sameAsk.dates.map((d) => { const dt = new Date(`${d}T12:00:00`); return `${dayAbbr[dt.getDay()]} ${d.slice(8, 10)}/${d.slice(5, 7)}`; }).join(", "),
              )}
            </div>
            <div style={{ fontSize: 12.5, color: COLORS.ink3, lineHeight: 1.45, marginBottom: 18 }}>{t.sameVisitHint}</div>
            <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
              <Button variant="primary" onClick={() => answerSameVisit("yes")}>{t.sameVisitYes}</Button>
              <Button variant="secondary" onClick={() => answerSameVisit("no")}>{t.sameVisitNo}</Button>
            </div>
          </div>
        </div>
      )}

      {toastMsg && <Toast message={toastMsg} onDismiss={() => setToastMsg(null)} closeLabel={t.close} />}
    </div>
  );
}

export default EmployeeHorasScreen;
