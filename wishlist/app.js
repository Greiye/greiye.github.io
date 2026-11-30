/* Personal Wishlist
 * Static app: storage + scan are pluggable so the same UI can talk to a
 * finances-app backend. See README.md for the REST contract and schema.
 */
(() => {
  'use strict';

  const HOLD_MS = 500;
  const LS_ITEMS = 'wishlist.items.v1';
  const LS_SETTINGS = 'wishlist.settings.v1';

  // ---------- helpers ----------
  const $ = (s, el = document) => el.querySelector(s);
  const uid = () => (crypto.randomUUID ? crypto.randomUUID() : 'id-' + Date.now().toString(36) + Math.random().toString(36).slice(2));
  const nowISO = () => new Date().toISOString();
  const lsGet = (k, d) => { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch { return d; } };
  const lsSet = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} };
  const num = v => { if (v === null || v === undefined || v === '') return null; const n = parseFloat(String(v).replace(/[^0-9.\-]/g, '')); return Number.isFinite(n) ? Math.round(n * 100) / 100 : null; };
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const DAY = 864e5;

  const settings = Object.assign({
    storage: 'local', apiBase: '', apiToken: '',
    scanner: 'claude', claudeKey: '', region: 'US', currency: 'USD'
  }, lsGet(LS_SETTINGS, {}));

  let money;
  const setMoney = () => {
    try { money = new Intl.NumberFormat(undefined, { style: 'currency', currency: settings.currency || 'USD' }); }
    catch { money = new Intl.NumberFormat(undefined, { style: 'currency', currency: 'USD' }); }
  };
  setMoney();
  const fmt = n => money.format(n || 0);
  const fmtDT = iso => iso ? new Date(iso).toLocaleString(undefined, { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' }) : '—';
  const fmtD = iso => iso ? new Date(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' }) : '—';
  // ISO <-> <input type=datetime-local>
  const toLocalInput = iso => { if (!iso) return ''; const d = new Date(iso); return new Date(d - d.getTimezoneOffset() * 6e4).toISOString().slice(0, 16); };
  const fromLocalInput = v => v ? new Date(v).toISOString() : null;

  // ---------- item model ----------
  /** @returns {WishItem} */
  const makeItem = (p = {}) => ({
    id: p.id || uid(),
    name: (p.name || '').trim(),
    image: p.image || '',
    retailPrice: num(p.retailPrice),
    pricePaid: num(p.pricePaid),
    addedAt: p.addedAt || nowISO(),
    purchased: !!p.purchased,
    purchasedAt: p.purchased ? (p.purchasedAt || nowISO()) : null,
    url: p.url || '',
    scannedAt: p.scannedAt || null,
    updatedAt: p.updatedAt || nowISO()
  });

  // ---------- storage adapters ----------
  const localStore = {
    label: 'Local storage',
    async load() { return lsGet(LS_ITEMS, []).map(makeItem); },
    async upsert() { lsSet(LS_ITEMS, items); },
    async remove() { lsSet(LS_ITEMS, items); },
    async replaceAll() { lsSet(LS_ITEMS, items); }
  };

  const restStore = {
    label: 'Finances backend',
    base() { return settings.apiBase.replace(/\/+$/, ''); },
    headers() {
      const h = { 'Content-Type': 'application/json' };
      if (settings.apiToken) h.Authorization = 'Bearer ' + settings.apiToken;
      return h;
    },
    async req(path, opts = {}) {
      const r = await fetch(this.base() + path, { ...opts, headers: this.headers() });
      if (!r.ok) throw new Error(`${r.status} ${r.statusText}`);
      return r.status === 204 ? null : r.json().catch(() => null);
    },
    async load() {
      const data = await this.req('/items');
      const list = Array.isArray(data) ? data : (data && data.items) || [];
      return list.map(makeItem);
    },
    async upsert(item) { await this.req('/items/' + encodeURIComponent(item.id), { method: 'PUT', body: JSON.stringify(item) }); },
    async remove(id) { await this.req('/items/' + encodeURIComponent(id), { method: 'DELETE' }); },
    async replaceAll() { await this.req('/items', { method: 'PUT', body: JSON.stringify(items) }); }
  };

  const store = () => (settings.storage === 'rest' && settings.apiBase ? restStore : localStore);

  // Always keep a local cache so the app works offline / if the backend is down.
  async function persist(op, arg) {
    lsSet(LS_ITEMS, items);
    const s = store();
    if (s === localStore) return;
    try { await s[op](arg); setSync(s.label + ' · synced'); }
    catch (e) { setSync(s.label + ' · sync failed (' + e.message + ')', true); }
  }

  const syncEl = $('#syncStatus');
  function setSync(text, err = false) { syncEl.textContent = text; syncEl.classList.toggle('err', err); }

  // ---------- state ----------
  let items = [];
  const scanning = new Set();

  async function init() {
    const s = store();
    try {
      items = await s.load();
      if (s !== localStore) lsSet(LS_ITEMS, items);
      setSync(s.label + (s === localStore ? '' : ' · synced'));
    } catch (e) {
      items = await localStore.load();
      setSync(s.label + ' unreachable · using local cache', true);
    }
    render();
  }

  // ---------- markdown / text parsing ----------
  const COLS = {
    name: /^(item\s*)?name$|^item$|^product$|^title$/i,
    image: /image|img|photo|picture/i,
    retailPrice: /retail|msrp|list|^price$|cost/i,
    pricePaid: /paid/i,
    addedAt: /added|created|date\s*(and\s*time\s*)?added|^date$/i,
    purchasedAt: /purchased\s*(on|at|date)|bought\s*(on|at|date)|purchase\s*date/i,
    purchased: /^(item\s*)?purchased\??$|^bought\??$|^done$/i,
    url: /url|link/i
  };
  const splitRow = line => line.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map(c => c.trim());
  const isSep = line => /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/.test(line);
  const mdImage = c => { const m = c.match(/!\[[^\]]*\]\(([^)\s]+)/) || c.match(/<img[^>]*src=["']([^"']+)/i); return m ? m[1] : (/^https?:\/\//.test(c) ? c : ''); };
  const mdLink = c => { const m = c.match(/^\[([^\]]+)\]\(([^)\s]+)\)$/); return m ? { text: m[1], url: m[2] } : { text: c, url: '' }; };
  const truthy = c => /^(\[x\]|x|✓|✔|✅|yes|y|true|1|done)$/i.test(c.trim());
  const parseDate = c => { if (!c || c === '—' || c === '-') return null; const d = new Date(c); return isNaN(d) ? null : d.toISOString(); };

  function parseInput(text) {
    const lines = text.split(/\r?\n/).filter(l => l.trim());
    if (!lines.length) return [];
    const tableLines = lines.filter(l => l.includes('|'));
    if (tableLines.length >= 2 && tableLines.some(isSep)) {
      const rows = tableLines.filter(l => !isSep(l)).map(splitRow);
      const header = rows.shift();
      const map = header.map(h => {
        const clean = h.replace(/[*_`]/g, '');
        // order matters: purchasedAt before purchased, paid before retail
        for (const key of ['purchasedAt', 'pricePaid', 'image', 'url', 'purchased', 'addedAt', 'name', 'retailPrice']) if (COLS[key].test(clean)) return key;
        return null;
      });
      if (!map.includes('name')) map[0] = 'name';
      return rows.map(cells => {
        const p = {};
        map.forEach((k, i) => {
          const c = cells[i] ?? '';
          if (!k || !c) return;
          if (k === 'name') { const l = mdLink(c); p.name = l.text; if (l.url) p.url = l.url; }
          else if (k === 'image') p.image = mdImage(c);
          else if (k === 'url') p.url = mdLink(c).url || c;
          else if (k === 'retailPrice' || k === 'pricePaid') p[k] = num(c);
          else if (k === 'addedAt') p.addedAt = parseDate(c);
          else if (k === 'purchasedAt') { p.purchasedAt = parseDate(c); if (p.purchasedAt) p.purchased = true; }
          else if (k === 'purchased') p.purchased = truthy(c);
        });
        if (p.addedAt === null) delete p.addedAt;
        return p;
      }).filter(p => p.name).map(makeItem);
    }
    return lines
      .map(l => l.replace(/^\s*(?:[-*+]\s+(?:\[[ xX]\]\s+)?|\d+[.)]\s+)/, '').trim())
      .filter(Boolean)
      .map(l => { const link = mdLink(l); return makeItem({ name: link.text, url: link.url }); });
  }

  function addItems(newItems) {
    if (!newItems.length) return;
    items.unshift(...newItems);
    render();
    newItems.forEach(it => persist('upsert', it));
    toast(newItems.length === 1 ? `Added “${newItems[0].name}”` : `Added ${newItems.length} items`);
  }

  // ---------- export ----------
  const COLUMNS = ['Item name', 'Item image', 'Item retail price', 'Item price paid', 'Date added', 'Purchased', 'Purchased date'];
  const mdCell = s => String(s ?? '').replace(/\|/g, '\\|').replace(/\n/g, ' ');
  function toMarkdown() {
    const rows = items.map(i => [
      i.url ? `[${mdCell(i.name)}](${i.url})` : mdCell(i.name),
      i.image ? `![](${i.image})` : '',
      i.retailPrice != null ? i.retailPrice.toFixed(2) : '',
      i.pricePaid != null ? i.pricePaid.toFixed(2) : '',
      i.addedAt ? new Date(i.addedAt).toLocaleString() : '',
      i.purchased ? '[x]' : '[ ]',
      i.purchasedAt ? new Date(i.purchasedAt).toLocaleString() : ''
    ]);
    return [`| ${COLUMNS.join(' | ')} |`, `|${COLUMNS.map(() => '---').join('|')}|`, ...rows.map(r => `| ${r.join(' | ')} |`)].join('\n');
  }
  function toCSV() {
    const q = v => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const head = ['id', 'name', 'image', 'retailPrice', 'pricePaid', 'addedAt', 'purchased', 'purchasedAt', 'url'];
    return [head.join(','), ...items.map(i => head.map(k => q(i[k])).join(','))].join('\n');
  }
  function download(name, text, type) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([text], { type }));
    a.download = name; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }

  // ---------- rendering ----------
  const wishBody = $('#wishBody'), boughtBody = $('#boughtBody');
  const hidePurchased = $('#hidePurchased');
  hidePurchased.checked = lsGet('wishlist.hidePurchased', false);

  const CHECK_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m5 12 5 5 9-10"/></svg>';
  const RING_SVG = '<svg class="ring" viewBox="0 0 36 36" aria-hidden="true"><circle cx="18" cy="18" r="15.9" pathLength="100"/></svg>';
  const SCAN_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 11a8 8 0 1 0-2.3 5.7M20 4v7h-7"/></svg>';
  const DEL_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/></svg>';

  function rowHTML(i) {
    return `<tr data-id="${i.id}" class="${i.purchased ? 'is-bought' : ''} ${scanning.has(i.id) ? 'scanning' : ''}">
      <td class="c-name" data-label="Item">
        <input class="cell name" data-f="name" value="${esc(i.name)}" aria-label="Item name">
        ${i.url ? `<span class="src"><a href="${esc(i.url)}" target="_blank" rel="noopener noreferrer">${esc(hostOf(i.url))}</a>${i.scannedAt ? ' · scanned ' + fmtD(i.scannedAt) : ''}</span>` : ''}
      </td>
      <td class="c-img"><button type="button" class="thumb" data-act="image" aria-label="Set image for ${esc(i.name)}">${i.image ? `<img src="${esc(i.image)}" alt="" loading="lazy" referrerpolicy="no-referrer">` : '<span>Image</span>'}</button></td>
      <td class="c-retail num" data-label="Retail"><input class="cell money" data-f="retailPrice" inputmode="decimal" value="${i.retailPrice ?? ''}" placeholder="—" aria-label="Retail price"></td>
      <td class="c-paid num" data-label="Paid"><input class="cell money" data-f="pricePaid" inputmode="decimal" value="${i.pricePaid ?? ''}" placeholder="—" aria-label="Price paid"></td>
      <td class="c-added when" data-label="Added"><input class="cell dt" type="datetime-local" data-f="addedAt" value="${toLocalInput(i.addedAt)}" aria-label="Date added"></td>
      <td class="c-chk check-cell center">
        <button type="button" class="hold" role="checkbox" aria-checked="${i.purchased}" aria-label="Purchased: press and hold to ${i.purchased ? 'unmark' : 'record purchase'}">
          ${RING_SVG}<span class="box">${CHECK_SVG}</span>
        </button>
      </td>
      <td class="c-bought when" data-label="Purchased">${i.purchased ? `<input class="cell dt" type="datetime-local" data-f="purchasedAt" value="${toLocalInput(i.purchasedAt)}" aria-label="Purchased date">` : '<span class="muted">—</span>'}</td>
      <td class="actions">
        <button type="button" class="icon-btn" data-act="scan" title="Scan this item online" aria-label="Scan ${esc(i.name)} online">${SCAN_SVG}</button>
        <button type="button" class="icon-btn danger" data-act="delete" title="Delete" aria-label="Delete ${esc(i.name)}">${DEL_SVG}</button>
      </td>
    </tr>`;
  }
  const hostOf = u => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return u; } };

  function render() {
    const visible = hidePurchased.checked ? items.filter(i => !i.purchased) : items;
    wishBody.innerHTML = visible.map(rowHTML).join('');
    $('#wishEmpty').classList.toggle('show', !visible.length);
    renderTotals();
    renderBought();
    renderPatterns();
  }

  function renderTotals() {
    const all = items.reduce((s, i) => s + (i.retailPrice || 0), 0);
    const bought = items.filter(i => i.purchased);
    const paid = bought.reduce((s, i) => s + (i.pricePaid ?? i.retailPrice ?? 0), 0);
    const open = items.length - bought.length;
    const missing = items.filter(i => i.retailPrice == null).length;
    $('#totalWishlist').textContent = fmt(all);
    $('#totalWishlistSub').textContent = `${items.length} item${items.length === 1 ? '' : 's'} · ${open} still wanted${missing ? ` · ${missing} unpriced` : ''}`;
    $('#totalPaid').textContent = fmt(paid);
    $('#totalPaidSub').textContent = `${bought.length} purchased`;
  }

  function renderBought() {
    const bought = items.filter(i => i.purchased).sort((a, b) => new Date(b.purchasedAt) - new Date(a.purchasedAt));
    let tr = 0, tp = 0;
    boughtBody.innerHTML = bought.map(i => {
      const paid = i.pricePaid ?? i.retailPrice ?? 0;
      const retail = i.retailPrice ?? paid;
      const saved = retail - paid;
      tr += retail; tp += paid;
      const waited = (new Date(i.purchasedAt) - new Date(i.addedAt)) / DAY;
      return `<tr>
        <td class="nm">${esc(i.name)}</td>
        <td class="num" data-label="Retail">${fmt(retail)}</td>
        <td class="num" data-label="Paid">${fmt(paid)}</td>
        <td class="num saved ${saved > 0 ? 'pos' : saved < 0 ? 'neg' : ''}" data-label="Saved">${fmt(saved)}</td>
        <td data-label="Bought">${fmtD(i.purchasedAt)}</td>
        <td class="num" data-label="Waited">${fmtWait(waited)}</td>
      </tr>`;
    }).join('');
    $('#boughtEmpty').classList.toggle('show', !bought.length);
    $('#boughtTable tfoot').hidden = !bought.length;
    $('#ftRetail').textContent = fmt(tr);
    $('#ftPaid').textContent = fmt(tp);
    const saved = tr - tp;
    const ft = $('#ftSaved');
    ft.textContent = fmt(saved);
    ft.className = 'num saved ' + (saved > 0 ? 'pos' : saved < 0 ? 'neg' : '');
    $('#savingsLine').innerHTML = bought.length
      ? (saved >= 0
        ? `You saved <strong>${fmt(saved)}</strong> (${tr ? Math.round(saved / tr * 100) : 0}% off retail) across ${bought.length} purchase${bought.length === 1 ? '' : 's'}.`
        : `You paid <strong style="color:var(--bad)">${fmt(-saved)}</strong> over retail across ${bought.length} purchase${bought.length === 1 ? '' : 's'}.`)
      : '';
  }
  const fmtWait = d => !isFinite(d) ? '—' : d < 1 ? Math.max(0, Math.round(d * 24)) + 'h' : Math.round(d) + 'd';

  // ---------- patterns ----------
  function bars(rows, valueFmt) {
    const max = Math.max(...rows.map(r => r[1]), 0) || 1;
    return `<div class="bars">${rows.map(([k, v]) =>
      `<div class="bar-row"><span>${esc(k)}</span><span class="track"><span class="fill" style="width:${(v / max * 100).toFixed(1)}%"></span></span><span class="v">${valueFmt(v)}</span></div>`).join('')}</div>`;
  }

  function renderPatterns() {
    const el = $('#patterns');
    const b = items.filter(i => i.purchased && i.purchasedAt);
    if (!b.length) { el.innerHTML = '<p class="empty show">Patterns appear after your first recorded purchase.</p>'; return; }
    const paidOf = i => i.pricePaid ?? i.retailPrice ?? 0;
    const waits = b.map(i => (new Date(i.purchasedAt) - new Date(i.addedAt)) / DAY).filter(isFinite).sort((x, y) => x - y);
    const median = waits.length ? waits[Math.floor(waits.length / 2)] : 0;
    const avg = waits.reduce((s, w) => s + w, 0) / (waits.length || 1);
    const impulse = waits.filter(w => w < 1).length;
    const discounted = b.filter(i => i.retailPrice && i.pricePaid != null && i.pricePaid < i.retailPrice);
    const avgDisc = discounted.length ? discounted.reduce((s, i) => s + (1 - i.pricePaid / i.retailPrice), 0) / discounted.length : 0;
    const spent = b.reduce((s, i) => s + paidOf(i), 0);
    const open = items.filter(i => !i.purchased);
    const conversion = items.length ? b.length / items.length : 0;

    // weekday
    const wd = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
    const byDay = wd.map(d => [d, 0]);
    b.forEach(i => byDay[new Date(i.purchasedAt).getDay()][1]++);
    const dayRows = [...byDay.slice(1), byDay[0]];
    // time of day
    const slots = [['Night', 0, 5], ['Morning', 5, 12], ['Afternoon', 12, 17], ['Evening', 17, 21], ['Late', 21, 24]];
    const bySlot = slots.map(([n]) => [n, 0]);
    b.forEach(i => { const h = new Date(i.purchasedAt).getHours(); bySlot[slots.findIndex(([, a, z]) => h >= a && h < z)][1]++; });
    // month spend, last 12 months
    const months = [];
    const d0 = new Date(); d0.setDate(1); d0.setHours(0, 0, 0, 0);
    for (let k = 11; k >= 0; k--) { const d = new Date(d0); d.setMonth(d.getMonth() - k); months.push([d, 0]); }
    b.forEach(i => { const d = new Date(i.purchasedAt); const m = months.find(([md]) => md.getFullYear() === d.getFullYear() && md.getMonth() === d.getMonth()); if (m) m[1] += paidOf(i); });
    const monthRows = months.map(([d, v]) => [d.toLocaleDateString(undefined, { month: 'short', year: '2-digit' }), v]);
    // price bands
    const bands = [['< $25', 0, 25], ['$25–100', 25, 100], ['$100–500', 100, 500], ['$500+', 500, Infinity]];
    const byBand = bands.map(([n]) => [n, 0]);
    b.forEach(i => { const p = paidOf(i); byBand[bands.findIndex(([, a, z]) => p >= a && p < z)][1]++; });
    // wait buckets
    const waitB = [['< 1 day', 0, 1], ['1–7 days', 1, 7], ['1–4 weeks', 7, 30], ['1–3 months', 30, 90], ['3+ months', 90, Infinity]];
    const byWait = waitB.map(([n]) => [n, 0]);
    waits.forEach(w => byWait[waitB.findIndex(([, a, z]) => w >= a && w < z)][1]++);

    const topDay = [...byDay].sort((x, y) => y[1] - x[1])[0];
    const topSlot = [...bySlot].sort((x, y) => y[1] - x[1])[0];
    const stale = open.filter(i => (Date.now() - new Date(i.addedAt)) / DAY > Math.max(30, median * 2));
    const insights = [
      `You usually buy on <b>${topDay[0]}</b>, most often in the <b>${topSlot[0].toLowerCase()}</b>.`,
      `Median wait from wanting to buying: <b>${fmtWait(median)}</b>${impulse ? ` · <b>${impulse}</b> impulse buy${impulse === 1 ? '' : 's'} (&lt; 24h)` : ''}.`,
      discounted.length ? `<b>${discounted.length}</b> of ${b.length} purchases were below retail, averaging <b>${Math.round(avgDisc * 100)}%</b> off.` : `None of your purchases were below retail yet — waiting for sales could help.`,
      stale.length ? `<b>${stale.length}</b> wanted item${stale.length === 1 ? ' has' : 's have'} sat longer than you normally wait — maybe you don't need ${stale.length === 1 ? 'it' : 'them'}.` : ''
    ].filter(Boolean);

    el.innerHTML = `
      <div class="stats">
        <div class="stat"><b>${fmt(spent)}</b><span>Spent on wants</span></div>
        <div class="stat"><b>${fmtWait(avg)}</b><span>Avg wait to buy</span></div>
        <div class="stat"><b>${Math.round(conversion * 100)}%</b><span>Wishes bought</span></div>
        <div class="stat"><b>${fmt(spent / b.length)}</b><span>Avg purchase</span></div>
      </div>
      <div class="charts">
        <div class="chart"><h3>Spend by month</h3>${bars(monthRows, v => fmt(v))}</div>
        <div class="chart"><h3>Purchases by weekday</h3>${bars(dayRows, v => v)}</div>
        <div class="chart"><h3>Time of day</h3>${bars(bySlot, v => v)}</div>
        <div class="chart"><h3>Time from wish to purchase</h3>${bars(byWait, v => v)}</div>
        <div class="chart"><h3>Price range</h3>${bars(byBand, v => v)}</div>
      </div>
      <ul class="insight">${insights.map(s => `<li>${s}</li>`).join('')}</ul>`;
  }

  // ---------- row interactions ----------
  const findItem = el => items.find(i => i.id === el.closest('tr')?.dataset.id);

  wishBody.addEventListener('change', e => {
    const input = e.target.closest('input[data-f]');
    if (!input) return;
    const it = findItem(input); if (!it) return;
    const f = input.dataset.f;
    if (f === 'retailPrice' || f === 'pricePaid') it[f] = num(input.value);
    else if (f === 'addedAt' || f === 'purchasedAt') it[f] = fromLocalInput(input.value) || it[f];
    else if (f === 'name') { const v = input.value.trim(); if (!v) { input.value = it.name; return; } it.name = v; }
    it.updatedAt = nowISO();
    persist('upsert', it);
    renderTotals(); renderBought(); renderPatterns();
  });
  wishBody.addEventListener('keydown', e => {
    if (e.key === 'Enter' && e.target.matches('input.cell')) e.target.blur();
  });

  wishBody.addEventListener('click', e => {
    const btn = e.target.closest('[data-act]');
    if (!btn) return;
    const it = findItem(btn); if (!it) return;
    const act = btn.dataset.act;
    if (act === 'image') {
      const v = prompt('Image URL for “' + it.name + '”', it.image || '');
      if (v === null) return;
      it.image = v.trim(); it.updatedAt = nowISO(); persist('upsert', it); render();
    } else if (act === 'scan') {
      scanItems([it]);
    } else if (act === 'delete') {
      const idx = items.indexOf(it);
      items.splice(idx, 1); render(); persist('remove', it.id);
      toast(`Deleted “${it.name}”`, 'Undo', () => { items.splice(idx, 0, it); render(); persist('upsert', it); });
    }
  });

  // Press-and-hold (0.5 s) checkbox
  let hold = null;
  function startHold(btn) {
    cancelHold();
    btn.classList.add('holding');
    hold = { btn, t: setTimeout(() => completeHold(btn), HOLD_MS) };
  }
  function cancelHold() {
    if (!hold) return;
    clearTimeout(hold.t);
    hold.btn.classList.remove('holding');
    hold = null;
  }
  function completeHold(btn) {
    btn.classList.remove('holding');
    hold = null;
    const it = findItem(btn); if (!it) return;
    if (navigator.vibrate) navigator.vibrate(30);
    if (!it.purchased) {
      it.purchased = true;
      it.purchasedAt = nowISO();
      if (it.pricePaid == null) it.pricePaid = it.retailPrice;
      toast(`Purchased “${it.name}” · ${fmtDT(it.purchasedAt)}`);
    } else {
      const prev = { at: it.purchasedAt, paid: it.pricePaid };
      it.purchased = false; it.purchasedAt = null;
      toast(`Unmarked “${it.name}”`, 'Undo', () => { it.purchased = true; it.purchasedAt = prev.at; it.pricePaid = prev.paid; persist('upsert', it); render(); });
    }
    it.updatedAt = nowISO();
    persist('upsert', it);
    render();
    const row = wishBody.querySelector(`tr[data-id="${it.id}"]`);
    if (row) {
      row.querySelector('.hold').classList.add('done');
      if (it.purchased) row.querySelector('input[data-f="pricePaid"]').focus({ preventScroll: true });
    }
  }
  wishBody.addEventListener('pointerdown', e => {
    const btn = e.target.closest('.hold'); if (!btn || e.button > 0) return;
    e.preventDefault();
    try { btn.setPointerCapture(e.pointerId); } catch {}
    startHold(btn);
  });
  ['pointerup', 'pointercancel', 'lostpointercapture'].forEach(t => wishBody.addEventListener(t, e => { if (hold && e.target.closest('.hold') === hold.btn) cancelHold(); }));
  wishBody.addEventListener('contextmenu', e => { if (e.target.closest('.hold')) e.preventDefault(); });
  wishBody.addEventListener('keydown', e => {
    const btn = e.target.closest('.hold');
    if (!btn || (e.key !== ' ' && e.key !== 'Enter')) return;
    e.preventDefault();
    if (!e.repeat && !hold) startHold(btn);
  });
  wishBody.addEventListener('keyup', e => { if (e.target.closest('.hold') && (e.key === ' ' || e.key === 'Enter')) cancelHold(); });

  hidePurchased.addEventListener('change', () => { lsSet('wishlist.hidePurchased', hidePurchased.checked); render(); });

  // ---------- add / paste ----------
  const addInput = $('#addInput');
  $('#addForm').addEventListener('submit', e => {
    e.preventDefault();
    const parsed = parseInput(addInput.value);
    addItems(parsed);
    addInput.value = '';
  });
  addInput.addEventListener('paste', e => {
    const text = (e.clipboardData || window.clipboardData).getData('text');
    if (/\n/.test(text.trim()) || /^\s*\|/.test(text)) {
      e.preventDefault();
      addItems(parseInput(text));
    }
  });

  const pasteDialog = $('#pasteDialog');
  $('#pasteBtn').addEventListener('click', async () => {
    $('#pasteArea').value = '';
    pasteDialog.showModal();
    try { const t = await navigator.clipboard.readText(); if (t) $('#pasteArea').value = t; } catch {}
  });
  pasteDialog.addEventListener('close', () => {
    if (pasteDialog.returnValue === 'ok') addItems(parseInput($('#pasteArea').value));
  });

  $('#copyMdBtn').addEventListener('click', async () => {
    const md = toMarkdown();
    try { await navigator.clipboard.writeText(md); toast('Markdown table copied'); }
    catch { download('wishlist.md', md, 'text/markdown'); }
  });

  const exportDialog = $('#exportDialog');
  $('#exportBtn').addEventListener('click', () => exportDialog.showModal());
  exportDialog.addEventListener('click', e => {
    const b = e.target.closest('[data-export]'); if (!b) return;
    const stamp = new Date().toISOString().slice(0, 10);
    if (b.dataset.export === 'json') download(`wishlist-${stamp}.json`, JSON.stringify({ version: 1, exportedAt: nowISO(), items }, null, 2), 'application/json');
    if (b.dataset.export === 'csv') download(`wishlist-${stamp}.csv`, toCSV(), 'text/csv');
    if (b.dataset.export === 'md') download(`wishlist-${stamp}.md`, toMarkdown(), 'text/markdown');
  });
  $('#importFile').addEventListener('change', async e => {
    const f = e.target.files[0]; if (!f) return;
    try {
      const data = JSON.parse(await f.text());
      const list = (Array.isArray(data) ? data : data.items || []).map(makeItem);
      const known = new Set(items.map(i => i.id));
      const fresh = list.filter(i => !known.has(i.id));
      items = [...fresh, ...items.map(i => list.find(l => l.id === i.id) || i)];
      render(); persist('replaceAll');
      toast(`Imported ${list.length} items`);
      exportDialog.close();
    } catch (err) { toast('Import failed: ' + err.message); }
    e.target.value = '';
  });

  // ---------- settings ----------
  const sDialog = $('#settingsDialog'), sForm = $('#settingsForm');
  function syncSettingsVisibility() {
    const st = sForm.storage.value, sc = sForm.scanner.value;
    sForm.querySelectorAll('.rest-only').forEach(el => el.hidden = st !== 'rest' && sc !== 'rest');
    sForm.querySelectorAll('.claude-only').forEach(el => el.hidden = sc !== 'claude');
  }
  $('#settingsBtn').addEventListener('click', () => {
    sForm.storage.value = settings.storage;
    sForm.scanner.value = settings.scanner;
    $('#apiBase').value = settings.apiBase;
    $('#apiToken').value = settings.apiToken;
    $('#claudeKey').value = settings.claudeKey;
    $('#region').value = settings.region;
    $('#currency').value = settings.currency;
    syncSettingsVisibility();
    sDialog.showModal();
  });
  sForm.addEventListener('change', syncSettingsVisibility);
  sDialog.addEventListener('close', async () => {
    if (sDialog.returnValue !== 'ok') return;
    const prevStore = store();
    Object.assign(settings, {
      storage: sForm.storage.value, scanner: sForm.scanner.value,
      apiBase: $('#apiBase').value.trim(), apiToken: $('#apiToken').value.trim(),
      claudeKey: $('#claudeKey').value.trim(), region: $('#region').value.trim() || 'US',
      currency: ($('#currency').value.trim() || 'USD').toUpperCase()
    });
    lsSet(LS_SETTINGS, settings);
    setMoney();
    if (store() !== prevStore) {
      // switching to backend: push local items if backend is empty, else load from backend
      const s = store();
      try {
        const remote = await s.load();
        if (!remote.length && items.length && s !== localStore) { await s.replaceAll(); setSync(s.label + ' · uploaded ' + items.length + ' items'); }
        else { items = remote; lsSet(LS_ITEMS, items); setSync(s.label + (s === localStore ? '' : ' · synced')); }
      } catch (e) { setSync(s.label + ' unreachable · using local cache', true); }
    }
    render();
    toast('Settings saved');
  });

  // ---------- scan online ----------
  const scanBtn = $('#scanBtn');
  scanBtn.addEventListener('click', () => {
    const targets = items.filter(i => !i.purchased);
    if (!targets.length) return toast('No wanted items to scan');
    scanItems(targets);
  });

  async function scanItems(list) {
    if (settings.scanner === 'claude' && !settings.claudeKey) { toast('Add an API key or backend in Settings to scan'); $('#settingsBtn').click(); return; }
    if (settings.scanner === 'rest' && !settings.apiBase) { toast('Set the backend URL in Settings to scan'); $('#settingsBtn').click(); return; }
    list = list.filter(i => !scanning.has(i.id));
    if (!list.length) return;
    list.forEach(i => scanning.add(i.id));
    scanBtn.disabled = true;
    render();
    let ok = 0, fail = 0, done = 0;
    const label = scanBtn.querySelector('span');
    const queue = [...list];
    const worker = async () => {
      while (queue.length) {
        const it = queue.shift();
        try {
          const r = await lookup(it);
          await applyLookup(it, r);
          ok++;
        } catch (e) { fail++; console.warn('scan failed', it.name, e); }
        scanning.delete(it.id);
        done++;
        label.textContent = `Scanning ${done}/${list.length}`;
        render();
      }
    };
    label.textContent = `Scanning 0/${list.length}`;
    await Promise.all(Array.from({ length: Math.min(3, list.length) }, worker));
    label.textContent = 'Scan online';
    scanBtn.disabled = false;
    toast(fail ? `Updated ${ok}, ${fail} failed` : `Updated ${ok} item${ok === 1 ? '' : 's'}`);
  }

  async function applyLookup(it, r) {
    if (!r) throw new Error('no result');
    if (r.name && String(r.name).trim()) it.name = String(r.name).trim();
    const price = num(r.retailPrice);
    if (price != null && price > 0) it.retailPrice = price;
    if (r.productUrl && /^https?:\/\//.test(r.productUrl)) it.url = r.productUrl;
    if (r.imageUrl && /^https?:\/\//.test(r.imageUrl) && await imageLoads(r.imageUrl)) it.image = r.imageUrl;
    it.scannedAt = nowISO();
    it.updatedAt = nowISO();
    await persist('upsert', it);
  }
  const imageLoads = src => new Promise(res => {
    const img = new Image(); img.referrerPolicy = 'no-referrer';
    const t = setTimeout(() => res(false), 8000);
    img.onload = () => { clearTimeout(t); res(img.naturalWidth > 1); };
    img.onerror = () => { clearTimeout(t); res(false); };
    img.src = src;
  });

  function lookup(it) {
    const current = { name: it.name, retailPrice: it.retailPrice, imageUrl: it.image || null, productUrl: it.url || null };
    if (settings.scanner === 'rest') {
      return restStore.req('/lookup', { method: 'POST', body: JSON.stringify({ ...current, region: settings.region, currency: settings.currency }) });
    }
    return claudeLookup(current);
  }

  // Claude Messages API with server-side web search (raw fetch: this is a no-build static site).
  async function claudeLookup(current) {
    const prompt = `You are filling in a shopping wishlist row. Use web search to identify the exact product and its CURRENT retail price.

Current row (may be incomplete or approximate):
${JSON.stringify(current, null, 2)}

Shopping region: ${settings.region}. Currency: ${settings.currency}.

Rules:
- "name": the full, accurate product name (brand + model + key variant), concise.
- "retailPrice": the manufacturer's / major retailer's standard (non-sale) price as a number, in ${settings.currency}. null if not found.
- "productUrl": the official product page or a major retailer listing.
- "imageUrl": a DIRECT image file URL (ending in .jpg/.png/.webp or served from an image CDN) that you actually saw in search results. null if you are not sure — never invent one.
Reply with ONLY a JSON object: {"name": string, "retailPrice": number|null, "currency": string, "productUrl": string|null, "imageUrl": string|null}`;

    const messages = [{ role: 'user', content: prompt }];
    for (let turn = 0; turn < 4; turn++) {
      const r = await fetch('https://api.anthropic.com/v1/messages', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-api-key': settings.claudeKey,
          'anthropic-version': '2026-10-21',
          'anthropic-beta': 'server-side-fallback-2026-07-01',
          'anthropic-dangerous-direct-browser-access': 'true'
        },
        body: JSON.stringify({
          model: 'claude-opus-5-5',
          max_tokens: 16000,
          output_config: { effort: 'low' },
          fallbacks: 'default',
          tools: [{ type: 'web_search_20260209', name: 'web_search', max_uses: 5 }],
          messages
        })
      });
      const data = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(data?.error?.message || `HTTP ${r.status}`);
      if (data.stop_reason === 'refusal') throw new Error('request declined');
      if (data.stop_reason === 'pause_turn') { messages.push({ role: 'assistant', content: data.content }); continue; }
      const text = (data.content || []).filter(b => b.type === 'text').map(b => b.text).join('');
      return extractJSON(text);
    }
    throw new Error('lookup did not finish');
  }
  function extractJSON(text) {
    const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/);
    const src = fenced ? fenced[1] : text;
    const start = src.indexOf('{'), end = src.lastIndexOf('}');
    if (start < 0 || end <= start) throw new Error('no JSON in response');
    return JSON.parse(src.slice(start, end + 1));
  }

  // ---------- toast ----------
  const toastEl = $('#toast');
  let toastT;
  function toast(msg, actionLabel, action) {
    toastEl.innerHTML = `<span>${esc(msg)}</span>${actionLabel ? `<button type="button">${esc(actionLabel)}</button>` : ''}`;
    if (actionLabel) toastEl.querySelector('button').onclick = () => { action(); toastEl.classList.remove('show'); };
    toastEl.classList.add('show');
    clearTimeout(toastT);
    toastT = setTimeout(() => toastEl.classList.remove('show'), actionLabel ? 6000 : 3200);
  }

  // ---------- theme toggle (shared with home page) ----------
  const root = document.documentElement, themeBtn = $('.theme-toggle');
  const isDark = () => root.dataset.theme ? root.dataset.theme === 'dark' : matchMedia('(prefers-color-scheme: dark)').matches;
  themeBtn.setAttribute('aria-pressed', String(isDark()));
  themeBtn.addEventListener('click', () => {
    const next = isDark() ? 'light' : 'dark';
    root.dataset.theme = next;
    try { localStorage.setItem('theme', next); } catch {}
    themeBtn.setAttribute('aria-pressed', String(isDark()));
  });

  // ---------- public hook for a host finances app ----------
  window.Wishlist = {
    get items() { return JSON.parse(JSON.stringify(items)); },
    totals() {
      const bought = items.filter(i => i.purchased);
      const paid = bought.reduce((s, i) => s + (i.pricePaid ?? i.retailPrice ?? 0), 0);
      const retailBought = bought.reduce((s, i) => s + (i.retailPrice ?? i.pricePaid ?? 0), 0);
      return { wishlistTotal: items.reduce((s, i) => s + (i.retailPrice || 0), 0), paid, saved: retailBought - paid, count: items.length, purchased: bought.length };
    },
    reload: init
  };

  init();
})();
