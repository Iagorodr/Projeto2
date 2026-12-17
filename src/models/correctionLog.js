// Histórico de correções de horas feitas pela gerência em "Revisões de horas".
// Cada vez que a gerência aplica algo, comparamos o antes e o depois dos lançamentos de cada
// funcionário e guardamos o que mudou em `horasData[staffId].correctionLog` (sem mexer nas horas).
// "Desfazer" repõe o lançamento tal como estava — só se ele ainda estiver como a correção o deixou
// e o funcionário ainda não tiver sido marcado como pago.
const MAX_LOG = 200;

// Texto estável (chaves ordenadas): o jsonb do Supabase não guarda a ordem das chaves.
function stable(v) {
  if (v === null || typeof v !== "object") return JSON.stringify(v);
  if (Array.isArray(v)) return `[${v.map(stable).join(",")}]`;
  return `{${Object.keys(v).sort().filter((k) => v[k] !== undefined).map((k) => `${JSON.stringify(k)}:${stable(v[k])}`).join(",")}}`;
}

// Diferenças entre duas listas de lançamentos, sem depender da posição:
// [{ kind: "changed"|"added"|"removed", before, after }]
function diffEntries(prevEntries, nextEntries) {
  const pool = new Map();
  (nextEntries || []).forEach((e) => { const k = stable(e); pool.set(k, (pool.get(k) || 0) + 1); });
  const removed = [];
  (prevEntries || []).forEach((e) => {
    const k = stable(e);
    if ((pool.get(k) || 0) > 0) pool.set(k, pool.get(k) - 1); else removed.push(e);
  });
  const added = [];
  (nextEntries || []).forEach((e) => {
    const k = stable(e);
    // sobra em `pool` => entrada nova
    if ((pool.get(k) || 0) > 0) { pool.set(k, pool.get(k) - 1); added.push(e); }
  });
  const out = [];
  const freeAdded = [...added];
  removed.forEach((b) => {
    const i = freeAdded.findIndex((a) => a.date === b.date && String(a.clientId) === String(b.clientId));
    if (i >= 0) { out.push({ kind: "changed", before: b, after: freeAdded[i] }); freeAdded.splice(i, 1); }
    else out.push({ kind: "removed", before: b, after: null });
  });
  freeAdded.forEach((a) => out.push({ kind: "added", before: null, after: a }));
  return out;
}

// Devolve `next` com o registo de correções acrescentado aos funcionários cujos lançamentos mudaram.
function withCorrectionLog(prev, next, { label = "", at = new Date().toISOString(), by = "" } = {}) {
  const batch = `cl-${Date.parse(at) || Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  let out = next;
  let n = 0;
  Object.keys(next).forEach((sid) => {
    const p = prev[sid]; const c = next[sid];
    if (!p || !c || p === c || !Array.isArray(p.entries) || !Array.isArray(c.entries)) return;
    const diffs = diffEntries(p.entries, c.entries);
    if (diffs.length === 0) return;
    const items = diffs.map((d, i) => {
      const ref = d.after || d.before;
      return { id: `${batch}-${sid}-${i}`, batch, at, by, label, kind: d.kind, staffId: sid, date: ref.date, clientId: ref.clientId == null ? null : ref.clientId, before: d.before, after: d.after, undone: false };
    });
    n += items.length;
    const log = [...(c.correctionLog || []), ...items].slice(-MAX_LOG);
    out = { ...out, [sid]: { ...c, correctionLog: log } };
  });
  return n === 0 ? next : out;
}

// Desfaz um item. Devolve { data, ok, reason }.
function undoOne(horasData, staffId, itemId) {
  const cur = horasData[staffId];
  if (!cur) return { data: horasData, ok: false, reason: "missing" };
  const item = (cur.correctionLog || []).find((x) => x.id === itemId);
  if (!item || item.undone) return { data: horasData, ok: false, reason: "done" };
  if (cur.paid) return { data: horasData, ok: false, reason: "paid" };
  let entries = cur.entries;
  const findAfter = () => entries.findIndex((e) => stable(e) === stable(item.after));
  if (item.kind === "added") {
    const i = findAfter(); if (i < 0) return { data: horasData, ok: false, reason: "changed" };
    entries = entries.filter((_, j) => j !== i);
  } else if (item.kind === "removed") {
    entries = [...entries, item.before];
  } else {
    const i = findAfter(); if (i < 0) return { data: horasData, ok: false, reason: "changed" };
    entries = entries.map((e, j) => (j === i ? item.before : e));
  }
  const log = cur.correctionLog.map((x) => (x.id === itemId ? { ...x, undone: true, undoneAt: new Date().toISOString() } : x));
  return { data: { ...horasData, [staffId]: { ...cur, entries, correctionLog: log } }, ok: true };
}

// Desfaz vários (por ordem inversa). Devolve { data, done, failed:[{id,reason}] }.
function undoMany(horasData, refs) {
  let data = horasData; let done = 0; const failed = [];
  [...refs].reverse().forEach((r) => {
    const res = undoOne(data, r.staffId, r.id);
    if (res.ok) { data = res.data; done++; } else failed.push({ id: r.id, reason: res.reason });
  });
  return { data, done, failed };
}

// Todos os itens (de todos os funcionários) do registo, mais recentes primeiro.
function listCorrections(horasData) {
  const all = [];
  Object.keys(horasData || {}).forEach((sid) => ((horasData[sid] && horasData[sid].correctionLog) || []).forEach((x) => all.push(x)));
  return all.sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : 0));
}

export { withCorrectionLog, undoOne, undoMany, listCorrections, diffEntries };
