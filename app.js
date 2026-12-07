(() => {
"use strict";

const CFG = window.APP_CONFIG || {};
const $ = (s) => document.querySelector(s);
const store = {
  get(k, d) { try { const v = localStorage.getItem(k); return v === null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* приватный режим */ } }
};

/* ---------- статусы: названия и порядок как в таблице ---------- */
const STATUSES = [
  "Не отправлено", "Отправлено", "Нет ответа: написать повторно", "Нет вакансий",
  "Приглашён на пробную", "Пробная проведена: ждём решения", "Принят", "Отказ после пробной"
];
const statusIdx = (s) => { const i = STATUSES.indexOf((s || "").trim()); return i < 0 ? 0 : i; };
const CLOSED = new Set([3, 6, 7]); // нет вакансий, принят, отказ — дальше не ведём

/* ---------- примерные центры районов для оценки дороги ---------- */
const DIST = {
  "кентрон": [40.1792, 44.5126], "арабкир": [40.2020, 44.5050], "давташен": [40.2210, 44.4930],
  "ачапняк": [40.2100, 44.4600], "шенгавит": [40.1500, 44.4850], "нор норк": [40.1900, 44.5700],
  "канакер-зейтун": [40.2150, 44.5200], "аван": [40.2250, 44.5700], "эребуни": [40.1380, 44.5300],
  "малатия-себастия": [40.1700, 44.4400], "норк-мараш": [40.1950, 44.5800]
};
function travelMin(a, b) {
  const p = DIST[(a || "").toLowerCase()], q = DIST[(b || "").toLowerCase()];
  if (!p || !q) return null;
  const R = 6371, rad = Math.PI / 180;
  const dLat = (q[0] - p[0]) * rad, dLon = (q[1] - p[1]) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(p[0] * rad) * Math.cos(q[0] * rad) * Math.sin(dLon / 2) ** 2;
  const km = 2 * R * Math.asin(Math.sqrt(h)) * 1.4; // коэффициент извилистости улиц
  return Math.round(10 + km / 22 * 60); // 10 мин на выход, парковку, поиск входа
}

/* ---------- CSV и даты ---------- */
function parseCSV(text) {
  const rows = []; let row = [], cur = "", q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"') { if (text[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += c;
    } else if (c === '"') q = true;
    else if (c === ",") { row.push(cur); cur = ""; }
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      row.push(cur); cur = ""; rows.push(row); row = [];
    } else cur += c;
  }
  if (cur !== "" || row.length) { row.push(cur); rows.push(row); }
  return rows;
}
function parseDate(s) {
  if (!s) return null;
  s = String(s).trim();
  let m = s.match(/^(\d{1,2})[./](\d{1,2})[./](\d{4})(?:[ T,]+(\d{1,2}):(\d{2}))?/);
  if (m) return new Date(+m[3], +m[2] - 1, +m[1], +(m[4] || 0), +(m[5] || 0));
  m = s.match(/^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{2}):(\d{2}))?/);
  if (m) return new Date(+m[1], +m[2] - 1, +m[3], +(m[4] || 0), +(m[5] || 0));
  return null;
}
const COLS = {
  "Название": "name", "Сеть": "chain", "Адрес": "addr", "Район": "district", "Телефон": "phone",
  "Сайт": "site", "Instagram": "insta", "Примечание": "note", "Статус отправки": "status",
  "Приоритет": "prio", "Дата отправки": "sent", "Куда писали": "via", "Написать повторно после": "again",
  "Контактное лицо": "contact", "Пробная: дата и время": "trial", "Итог пробной / условия": "result",
  "Комментарий": "comment"
};
function toRows(csv) {
  const t = parseCSV(csv).filter((r) => r.some((x) => x && x.trim()));
  if (!t.length) return [];
  const head = t[0].map((h) => (h || "").trim());
  return t.slice(1).map((r, n) => {
    const o = { id: n };
    head.forEach((h, i) => { if (COLS[h]) o[COLS[h]] = (r[i] || "").trim(); });
    o.si = statusIdx(o.status);
    o.trialDate = parseDate(o.trial);
    o.againDate = parseDate(o.again);
    o.sentDate = parseDate(o.sent);
    return o;
  }).filter((o) => o.name);
}

/* ---------- состояние ---------- */
let rows = [];
let tab = store.get("tab", "today");
let flt = { q: "", status: "", district: "", prio: "" };
let routeDay = "";
const DEMO = new URLSearchParams(location.search).has("demo");

/* ---------- загрузка данных ---------- */
const csvUrl = () => store.get("csvUrl", "") || CFG.SHEET_CSV_URL || "";

function demoCSV() {
  const d = (off, h, m) => { const x = new Date(); x.setDate(x.getDate() + off); x.setHours(h, m, 0, 0);
    const p = (n) => String(n).padStart(2, "0"); return `${p(x.getDate())}.${p(x.getMonth() + 1)}.${x.getFullYear()} ${p(h)}:${p(m)}`; };
  const day = (off) => d(off, 0, 0).slice(0, 10);
  const head = Object.keys(COLS).join(",");
  const line = (a) => a.map((x) => `"${String(x).replace(/"/g, '""')}"`).join(",");
  return [head,
    line(["Balance sport complex", "", "Улица Дзорапа, 40/2", "Кентрон", "+374 41 910 911", "", "https://instagram.com/balancesportcomplex", "TRX; Vacancy в Instagram", "Приглашён на пробную", "Высокий", day(-3), "Instagram", day(4), "Анна", d(0, 18, 0), "", ""]),
    line(["Reebok", "", "Улица Пирумяннер, 5", "Давташен", "+374 10 363 636", "https://reeboksportsclub.com", "https://instagram.com/reeboksportsclubarmenia", "TRX; бассейн", "Приглашён на пробную", "Высокий", day(-2), "Телефон", day(5), "", d(0, 19, 0), "", ""]),
    line(["Flex", "", "Улица Туманяна, 11", "Кентрон", "+374 10 520 120", "", "https://instagram.com/flexfitness.club", "TRX", "Приглашён на пробную", "Высокий", day(-2), "Instagram", day(5), "", d(1, 11, 0), "", ""]),
    line(["Action", "", "Проспект Маршал Баграмян, 19/1", "Кентрон", "+374 10 528 856", "", "", "", "Нет ответа: написать повторно", "Средний", day(-9), "Instagram", day(-2), "", "", "", ""]),
    line(["Titan", "", "Улица Мамиконянц, 45/1", "Арабкир", "+374 93 842 284", "", "", "TRX; Instagram недоступен", "Пробная проведена: ждём решения", "Высокий", day(-12), "Телефон", day(-5), "Арман", d(-1, 12, 0), "", ""]),
    line(["Fitness station", "", "Улица Арам Хачатурян, 3", "Арабкир", "+374 98 205 454", "", "https://instagram.com/_fitness_station_", "TRX", "Не отправлено", "Высокий", "", "", "", "", "", "", ""]),
    line(["Zentrix", "", "Улица Грибоедова, 23/4", "Арабкир", "+374 44 201 100", "https://zentrixgym.am", "https://instagram.com/zentrixgym", "", "Не отправлено", "Средний", "", "", "", "", "", "", ""]),
    line(["Motion", "", "Улица Грибоедова, 17", "Арабкир", "+374 33 308 880", "", "https://instagram.com/motion.yvn", "", "Не отправлено", "Средний", "", "", "", "", "", "", ""]),
    line(["Gold's", "Сеть (3 адреса)", "Проспект Комитаса, 40/1", "Арабкир", "+374 10 322 010; +374 10 505 060", "https://goldsgym.am", "https://instagram.com/goldsgymarmenia", "", "Нет вакансий", "Средний", day(-6), "Телефон", "", "", "", "", ""])
  ].join("\n");
}

async function load(manual) {
  const url = csvUrl();
  if (DEMO) { rows = toRows(demoCSV()); setUpd("демо"); render(); return; }
  if (!url) { rows = toRows(store.get("cache", "")); render(); return; }
  try {
    const r = await fetch(url + (url.includes("?") ? "&" : "?") + "t=" + Date.now(), { cache: "no-store" });
    if (!r.ok) throw new Error("HTTP " + r.status);
    const text = await r.text();
    if (/<html/i.test(text.slice(0, 300))) throw new Error("вместо CSV пришла веб-страница");
    store.set("cache", text); store.set("cacheAt", Date.now());
    rows = toRows(text); setUpd();
  } catch (e) {
    rows = toRows(store.get("cache", ""));
    setUpd("нет связи, данные от " + fmtAgo(store.get("cacheAt", 0)));
    if (manual) alert("Не удалось обновить: " + e.message);
  }
  render();
}
function setUpd(msg) {
  $("#upd").textContent = msg || ("обновлено " + new Date().toLocaleTimeString("ru-RU", { hour: "2-digit", minute: "2-digit" }));
}
function fmtAgo(ts) { return ts ? new Date(ts).toLocaleString("ru-RU", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }) : "—"; }

/* ---------- утилиты вывода ---------- */
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const p2 = (n) => String(n).padStart(2, "0");
const hhmm = (d) => p2(d.getHours()) + ":" + p2(d.getMinutes());
const dmy = (d) => p2(d.getDate()) + "." + p2(d.getMonth() + 1) + "." + d.getFullYear();
const dayKey = (d) => d.getFullYear() + "-" + p2(d.getMonth() + 1) + "-" + p2(d.getDate());
const startOfDay = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
function dayLabel(d) {
  const t = startOfDay(new Date()), diff = Math.round((startOfDay(d) - t) / 864e5);
  const wd = d.toLocaleDateString("ru-RU", { weekday: "short" });
  if (diff === 0) return "Сегодня";
  if (diff === 1) return "Завтра";
  return wd + ", " + dmy(d).slice(0, 5);
}
const fullAddr = (r) => `${r.addr}, Ереван, Армения`;
const mapsLink = (r) => "https://www.google.com/maps/search/?api=1&query=" + encodeURIComponent(fullAddr(r));
const gisLink = (r) => "https://2gis.am/yerevan/search/" + encodeURIComponent(r.name);
const phones = (r) => (r.phone || "").split(/[;,]/).map((x) => x.trim()).filter(Boolean);
const telHref = (p) => "tel:" + p.replace(/[^\d+]/g, "");
const href = (u) => (/^https?:\/\//i.test(u) ? u : "https://" + u);

function card(r, opt = {}) {
  const s = r.si;
  const acts = [];
  phones(r).slice(0, 2).forEach((p) => acts.push(`<a class="btn solid" href="${esc(telHref(p))}">☎ ${esc(p)}</a>`));
  acts.push(`<a class="btn" target="_blank" rel="noopener" href="${esc(mapsLink(r))}">Карта</a>`);
  if (r.insta) acts.push(`<a class="btn" target="_blank" rel="noopener" href="${esc(href(r.insta))}">Instagram</a>`);
  if (r.trialDate && !CLOSED.has(s)) acts.push(`<button class="btn" data-ics="${r.id}">В календарь</button>`);
  const more = [
    r.addr && `<div><b>Адрес:</b> ${esc(r.addr)}</div>`,
    r.note && `<div><b>Заметка:</b> ${esc(r.note)}</div>`,
    r.site && `<div><b>Сайт:</b> <a href="${esc(href(r.site))}" target="_blank" rel="noopener">${esc(r.site)}</a></div>`,
    r.sentDate && `<div><b>Отправлено:</b> ${esc(dmy(r.sentDate))}${r.via ? " · " + esc(r.via) : ""}</div>`,
    r.againDate && `<div><b>Написать повторно:</b> ${esc(dmy(r.againDate))}</div>`,
    r.contact && `<div><b>Контакт:</b> ${esc(r.contact)}</div>`,
    r.trialDate && `<div><b>Пробная:</b> ${esc(dmy(r.trialDate))} ${esc(hhmm(r.trialDate))}</div>`,
    r.result && `<div><b>Итог:</b> ${esc(r.result)}</div>`,
    r.comment && `<div><b>Комментарий:</b> ${esc(r.comment)}</div>`,
    `<div><a href="${esc(gisLink(r))}" target="_blank" rel="noopener">Найти в 2ГИС</a></div>`
  ].filter(Boolean).join("");
  return `<article class="card s${s}" data-id="${r.id}">
    <div class="top"><div>
      <div class="name">${opt.when ? `<span class="when">${esc(opt.when)}</span> · ` : ""}${esc(r.name)}</div>
      <div class="sub">${esc(r.district)}${r.addr ? " · " + esc(r.addr) : ""}${r.chain ? " · " + esc(r.chain) : ""}</div>
    </div><div style="text-align:right"><span class="pill s${s}">${esc(STATUSES[s])}</span>
      ${r.prio === "Высокий" ? '<div class="prio-high">★ высокий</div>' : ""}</div></div>
    ${opt.extra ? `<div class="sub">${opt.extra}</div>` : ""}
    <div class="acts">${acts.join("")}</div>
    <div class="more">${more}</div>
  </article>`;
}

/* ---------- экраны ---------- */
function setupCard() {
  return `<div class="setup"><b>Подключи таблицу</b>
    <ol>
      <li>В Google Таблице: Файл → Поделиться → Опубликовать в интернете.</li>
      <li>Выбери лист «Клубы Еревана» и формат «CSV», нажми «Опубликовать».</li>
      <li>Скопируй ссылку и вставь в ⚙ Настройки.</li>
    </ol>
    <div class="sub">Дальше правки в таблице сами появятся здесь (до пяти минут задержки у Google).</div>
    <div class="acts"><button class="btn solid" id="openCfg">Вставить ссылку</button>
    <a class="btn" href="?demo=1">Посмотреть пример</a></div></div>`;
}

function todayView() {
  if (!rows.length) return `<div class="empty">${csvUrl() || DEMO ? "Таблица пуста" : ""}</div>` + (csvUrl() || DEMO ? "" : setupCard());
  const now = new Date(), t0 = startOfDay(now), t7 = new Date(t0.getTime() + 7 * 864e5);
  const upcoming = rows.filter((r) => r.trialDate && r.trialDate >= t0 && r.trialDate < t7 && !CLOSED.has(r.si))
    .sort((a, b) => a.trialDate - b.trialDate);
  const needResult = rows.filter((r) => r.trialDate && r.trialDate < now && !r.result && !CLOSED.has(r.si))
    .sort((a, b) => a.trialDate - b.trialDate);
  const retry = rows.filter((r) => r.si === 2 || (r.si === 1 && r.againDate && r.againDate.getTime() <= t0.getTime() + 864e5 - 1));
  const unsent = rows.filter((r) => r.si === 0 && r.prio !== "Низкий")
    .sort((a, b) => (b.prio === "Высокий") - (a.prio === "Высокий") || (a.district || "").localeCompare(b.district || ""));

  let h = `<div class="counts">${STATUSES.map((s, i) => {
    const n = rows.filter((r) => r.si === i).length; return n ? `<span class="pill s${i}">${esc(s)}: ${n}</span>` : "";
  }).join("")}</div>`;

  h += "<h2>Ближайшие пробные</h2>";
  if (upcoming.length) {
    let last = "";
    upcoming.forEach((r) => {
      const k = dayKey(r.trialDate);
      if (k !== last) { last = k; h += `<div class="sub" style="margin:6px 2px"><b>${esc(dayLabel(r.trialDate))}</b></div>`; }
      h += card(r, { when: hhmm(r.trialDate) });
    });
  } else h += '<div class="empty">На ближайшую неделю пробных нет</div>';

  if (needResult.length) { h += "<h2>Внеси результат пробной</h2>"; needResult.forEach((r) => h += card(r, { when: dmy(r.trialDate).slice(0, 5), extra: "Пробная прошла — запиши итог и поменяй статус в таблице" })); }
  if (retry.length) { h += "<h2>Пора написать повторно</h2>"; retry.forEach((r) => h += card(r, { extra: r.againDate ? "Повторно с " + esc(dmy(r.againDate)) : "" })); }

  h += `<h2>Ещё не писали (${unsent.length})</h2>`;
  unsent.slice(0, 5).forEach((r) => h += card(r));
  if (unsent.length > 5) h += `<button class="btn" id="allUnsent">Показать всех ${unsent.length}</button>`;
  return h;
}

function filteredRows() {
  const q = flt.q.toLowerCase();
  return rows.filter((r) =>
    (!flt.status || String(r.si) === flt.status) &&
    (!flt.district || r.district === flt.district) &&
    (!flt.prio || r.prio === flt.prio) &&
    (!q || (r.name + " " + r.addr + " " + r.district + " " + r.note).toLowerCase().includes(q))
  ).sort((a, b) => ({ "Высокий": 0, "Средний": 1, "Низкий": 2 }[a.prio] ?? 1) - ({ "Высокий": 0, "Средний": 1, "Низкий": 2 }[b.prio] ?? 1)
    || a.si - b.si || a.name.localeCompare(b.name));
}
function clubsView() {
  if (!rows.length) return csvUrl() || DEMO ? '<div class="empty">Таблица пуста</div>' : setupCard();
  const districts = [...new Set(rows.map((r) => r.district).filter(Boolean))].sort();
  const list = filteredRows();
  return `<div class="filters">
    <input id="fq" type="search" placeholder="Поиск: название, адрес, TRX…" value="${esc(flt.q)}">
    <select id="fs"><option value="">Все статусы</option>${STATUSES.map((s, i) => `<option value="${i}" ${flt.status === String(i) ? "selected" : ""}>${esc(s)}</option>`).join("")}</select>
    <select id="fd"><option value="">Все районы</option>${districts.map((d) => `<option ${flt.district === d ? "selected" : ""}>${esc(d)}</option>`).join("")}</select>
    <select id="fp" style="grid-column:1/3"><option value="">Любой приоритет</option>${["Высокий", "Средний", "Низкий"].map((p) => `<option ${flt.prio === p ? "selected" : ""}>${p}</option>`).join("")}</select>
  </div><div class="sub" style="margin:0 2px 8px">Найдено: ${list.length}</div>` +
    (list.map((r) => card(r)).join("") || '<div class="empty">Ничего не найдено</div>');
}

function routeView() {
  if (!rows.length) return csvUrl() || DEMO ? '<div class="empty">Таблица пуста</div>' : setupCard();
  const days = [...new Set(rows.filter((r) => r.trialDate && !CLOSED.has(r.si)).map((r) => dayKey(r.trialDate)))].sort();
  if (!routeDay) routeDay = days.find((d) => d >= dayKey(new Date())) || dayKey(new Date());
  const list = rows.filter((r) => r.trialDate && dayKey(r.trialDate) === routeDay && !CLOSED.has(r.si))
    .sort((a, b) => a.trialDate - b.trialDate);

  let h = `<label class="sub">День<input id="rd" type="date" value="${routeDay}"></label>`;
  if (!list.length) h += '<div class="empty">На этот день пробных нет. Выбери другую дату.</div>';
  else {
    h += "<h2>План дня</h2>";
    list.forEach((r, i) => {
      if (i) {
        const prev = list[i - 1];
        const gap = Math.round((r.trialDate - prev.trialDate) / 60000) - 60; // пробная ~ 1 час
        const est = travelMin(prev.district, r.district);
        let msg;
        if (est == null) msg = `Между пробными свободно ${gap} мин`;
        else if (gap < est) msg = `<span class="warn">Не успеть: дорога ~${est} мин (${esc(prev.district)} → ${esc(r.district)}), а между пробными свободно ${gap} мин</span>`;
        else msg = `<span class="ok">Успеваете: дорога ~${est} мин, запас ${gap - est} мин</span>`;
        h += `<div class="hop">${msg}</div>`;
      }
      h += card(r, { when: hhmm(r.trialDate) });
    });
    const dest = encodeURIComponent(fullAddr(list[list.length - 1]));
    const wp = list.slice(0, -1).map((r) => encodeURIComponent(fullAddr(r))).join("%7C");
    h += `<div class="acts"><a class="btn solid" target="_blank" rel="noopener" href="https://www.google.com/maps/dir/?api=1&destination=${dest}${wp ? "&waypoints=" + wp : ""}">Весь маршрут в Google Maps</a>
      <button class="btn" data-ics-day="1">День в календарь</button></div>`;
  }

  const groups = {};
  rows.filter((r) => r.si === 0 && r.prio !== "Низкий").forEach((r) => (groups[r.district || "—"] ||= []).push(r));
  const keys = Object.keys(groups).sort((a, b) => groups[b].length - groups[a].length);
  h += "<h2>Куда выгодно ехать: ещё не писали</h2>";
  h += keys.length ? keys.map((k) => {
    const hi = groups[k].filter((r) => r.prio === "Высокий").length;
    return `<div class="cluster"><div><b>${esc(k)}</b><br><span>${groups[k].length} клубов${hi ? `, из них ★ ${hi}` : ""}</span></div>
      <button class="btn" data-district="${esc(k)}">Показать</button></div>`;
  }).join("") : '<div class="empty">Всем клубам уже написано</div>';
  h += '<div class="sub">Время в пути считается по центрам районов — это прикидка, не навигатор.</div>';
  return h;
}

/* ---------- календарь (.ics с напоминаниями) ---------- */
function icsFor(list) {
  const stamp = (d) => d.getFullYear() + p2(d.getMonth() + 1) + p2(d.getDate()) + "T" + p2(d.getHours()) + p2(d.getMinutes()) + "00";
  const ev = list.map((r) => {
    const end = new Date(r.trialDate.getTime() + 3600000);
    return ["BEGIN:VEVENT", `UID:rabora-${r.id}-${stamp(r.trialDate)}@rabora`, `DTSTAMP:${stamp(new Date())}`,
      `DTSTART:${stamp(r.trialDate)}`, `DTEND:${stamp(end)}`,
      `SUMMARY:Пробная тренировка: ${r.name}`, `LOCATION:${r.addr}\\, Ереван`,
      `DESCRIPTION:${(r.phone || "").replace(/\n/g, " ")}${r.contact ? " · контакт: " + r.contact : ""}`,
      "BEGIN:VALARM", "TRIGGER:-P1D", "ACTION:DISPLAY", "DESCRIPTION:Завтра пробная", "END:VALARM",
      "BEGIN:VALARM", "TRIGGER:-PT2H", "ACTION:DISPLAY", "DESCRIPTION:Через 2 часа пробная", "END:VALARM",
      "END:VEVENT"].join("\r\n");
  });
  return ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//rabora//RU", "CALSCALE:GREGORIAN", ...ev, "END:VCALENDAR"].join("\r\n");
}
function downloadICS(list, name) {
  const blob = new Blob([icsFor(list)], { type: "text/calendar;charset=utf-8" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
}

/* ---------- отрисовка и события ---------- */
const TITLES = { today: "Сегодня", clubs: "Клубы", route: "Маршрут" };
function render() {
  $("#title").textContent = TITLES[tab];
  document.querySelectorAll("nav button").forEach((b) => b.classList.toggle("on", b.dataset.tab === tab));
  const keep = tab === "clubs" && document.activeElement && document.activeElement.id === "fq";
  const caret = keep ? document.activeElement.selectionStart : 0;
  $("#view").innerHTML = tab === "today" ? todayView() : tab === "clubs" ? clubsView() : routeView();
  if (keep) { const el = $("#fq"); el.focus(); el.setSelectionRange(caret, caret); }
  // значок: пробные сегодня + что требует действия
  const now = new Date(), t0 = startOfDay(now);
  const n = rows.filter((r) => r.trialDate && !CLOSED.has(r.si) && ((r.trialDate >= t0 && r.trialDate < new Date(t0.getTime() + 864e5)) || (r.trialDate < now && !r.result))).length
    + rows.filter((r) => r.si === 2).length;
  const b = $("#badge"); b.hidden = !n; b.textContent = n;
}
function go(t) { tab = t; store.set("tab", t); render(); window.scrollTo(0, 0); }

document.addEventListener("click", (e) => {
  const t = e.target;
  const navBtn = t.closest("nav button");
  if (navBtn) return go(navBtn.dataset.tab);
  if (t.closest("#refresh")) return load(true);
  if (t.closest("#gear") || t.closest("#openCfg")) { $("#csvUrl").value = store.get("csvUrl", "") || CFG.SHEET_CSV_URL || ""; $("#lastInfo").textContent = "Последнее обновление данных: " + fmtAgo(store.get("cacheAt", 0)); return $("#settings").showModal(); }
  const ics = t.closest("[data-ics]");
  if (ics) { const r = rows.find((x) => x.id === +ics.dataset.ics); if (r) downloadICS([r], "proba.ics"); return; }
  if (t.closest("[data-ics-day]")) {
    const list = rows.filter((r) => r.trialDate && dayKey(r.trialDate) === routeDay && !CLOSED.has(r.si));
    if (list.length) downloadICS(list, "probnye-" + routeDay + ".ics"); return;
  }
  const dist = t.closest("[data-district]");
  if (dist) { flt = { q: "", status: "0", district: dist.dataset.district, prio: "" }; return go("clubs"); }
  if (t.closest("#allUnsent")) { flt = { q: "", status: "0", district: "", prio: "" }; return go("clubs"); }
  const c = t.closest(".card");
  if (c && !t.closest("a,button")) c.classList.toggle("open");
});
document.addEventListener("input", (e) => {
  if (e.target.id === "fq") { flt.q = e.target.value; render(); }
});
document.addEventListener("change", (e) => {
  const id = e.target.id;
  if (id === "fs") { flt.status = e.target.value; render(); }
  if (id === "fd") { flt.district = e.target.value; render(); }
  if (id === "fp") { flt.prio = e.target.value; render(); }
  if (id === "rd") { routeDay = e.target.value; render(); }
});
$("#settings").addEventListener("close", () => {
  if ($("#settings").returnValue === "save") { store.set("csvUrl", $("#csvUrl").value.trim()); load(true); }
});
document.addEventListener("visibilitychange", () => { if (!document.hidden) load(); });
setInterval(() => { if (!document.hidden) load(); }, Math.max(30, CFG.REFRESH_SEC || 120) * 1000);

if ("serviceWorker" in navigator && location.protocol.startsWith("http") && !DEMO) navigator.serviceWorker.register("sw.js").catch(() => {});
rows = toRows(store.get("cache", ""));
render();
load();
})();
