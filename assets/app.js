/* 칸켄 2급 — 카드는 data/cards.bin에 암호화되어 있고, 비밀번호로 이 기기에서만 푼다.
   단계: 0 익히기 → 1 힌트 → 2 시험. 2단계를 맞혀야 복습(간격 반복)으로 넘어간다.
   쓰기 유형은 새 카드가 0부터, 읽기·고르기 유형은 바로 2부터 시작하고 틀린 것만 1로 내려간다. */
(function () {
"use strict";

const TYPES = {
  kaki: { n: "쓰기", jp: "書き取り", w: 1 },
  yojiw: { n: "사자숙어 쓰기", jp: "四字熟語", w: 1 },
  tairui: { n: "반대어·유의어", jp: "対義語・類義語", w: 1 },
  doon: { n: "동음·동훈", jp: "同音・同訓異字", w: 1 },
  goji: { n: "오자 정정", jp: "誤字訂正", w: 1 },
  okuri: { n: "오쿠리가나", jp: "漢字と送りがな", w: 1 },
  yomi: { n: "읽기", jp: "読み" },
  onkun: { n: "음훈 읽기", jp: "音訓読み" },
  kousei: { n: "숙어 구성", jp: "熟語の構成" },
  yojim: { n: "사자숙어 뜻", jp: "四字熟語" }
};
const KOUSEI = { "ア": "비슷한 뜻", "イ": "반대되는 뜻", "ウ": "앞이 뒤를 꾸밈", "エ": "뒤가 앞의 목적어", "オ": "앞이 뒤를 부정" };
const KEEP = 183 * 86400000;   // 마지막으로 연 지 6개월이 지나면 다시 잠근다
const KIND = { w: "쓰기", r: "읽기와 고르기" };
const STORE = "kk2:v1", SESS = "kk2:sess", LOGIN = "kk2:login", SYNC = "kk2:sync";

const $ = (s, r) => (r || document).querySelector(s);
const $$ = (s, r) => [...(r || document).querySelectorAll(s)];
const esc = s => String(s == null ? "" : s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const isKanji = c => /[一-龯]/.test(c);
const isWide = () => matchMedia("(min-width: 760px) and (orientation: landscape)").matches;
const shuffle = a => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const read = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) || d; } catch (e) { return d; } };
const write = (k, v) => { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} };
const app = $("#app"), pop = $("#pop");

let DB = null, CARD = {}, S = null, L = null, penSeen = false;

/* ── 기록 ── r: 카드, k: 약한 한자, o: 설정 */
const store = Object.assign({ r: {}, k: {}, o: { w: 20, r: 30, t: 0 } }, read(STORE, {}));
function save() { write(STORE, store); Sync.changed(); }
const dayOf = ts => Math.floor((ts - new Date(ts).getTimezoneOffset() * 60000) / 86400000);
const today = () => dayOf(Date.now());

function record(id, ok) {
  const r = Object.assign({ c: 0, x: 0, iv: 0, ef: 2.5, f: today() }, store.r[id]);
  if (ok) {
    r.c++;
    r.iv = r.iv < 1 ? 1 : r.iv < 3 ? 3 : Math.round(r.iv * r.ef);
  } else {
    r.x++; r.iv = 0; r.ef = Math.max(1.3, r.ef - 0.2);
  }
  r.d = today() + r.iv; r.t = Date.now();
  store.r[id] = r;
}
function weaken(chars, n) {
  new Set(chars.filter(isKanji)).forEach(ch => {
    const was = store.k[ch] ? store.k[ch].n : 0, now = Math.max(0, Math.min(5, was + n));
    if (now !== was) store.k[ch] = { n: now, t: Date.now() };
  });
}
const weakList = () => Object.keys(store.k).filter(c => store.k[c].n > 0 && DB.kanji[c]).sort((a, b) => store.k[b].n - store.k[a].n);
const kindOf = c => (TYPES[c.t].w ? "w" : "r");
const due = f => DB.cards.filter(c => { const r = store.r[c.id]; return r && r.d <= today() && (!f || f(c)); });

function fresh(kind) {
  const started = DB.cards.filter(c => kindOf(c) === kind && store.r[c.id] && store.r[c.id].f === today()).length;
  const lists = {};
  DB.cards.filter(c => kindOf(c) === kind && !store.r[c.id]).sort((a, b) => a.rank.localeCompare(b.rank))
    .forEach(c => (lists[c.t] = lists[c.t] || []).push(c));
  const out = [], qs = Object.values(lists);
  while (qs.some(q => q.length)) qs.forEach(q => q.length && out.push(q.shift()));
  return out.slice(0, Math.max(0, store.o[kind] - started));
}

/* ── 기기 간 동기화 (내 GitHub 비밀 gist) ── */
const Sync = (() => {
  const FILE = "kanken2-progress.json";
  let conf = read(SYNC, null), timer = null, busy = false, dirty = false, err = "";
  const api = (path, method, body) => fetch("https://api.github.com" + path, {
    method: method || "GET", cache: "no-store", body: body ? JSON.stringify(body) : undefined,
    headers: { Authorization: "Bearer " + conf.token, Accept: "application/vnd.github+json" }
  }).then(r => { if (!r.ok) throw new Error(r.status === 401 ? "토큰이 맞지 않아요" : "GitHub 응답 " + r.status); return r.json(); });
  const dump = () => JSON.stringify(store);
  function merge(o) {
    ["r", "k"].forEach(m => Object.entries(o[m] || {}).forEach(([k, v]) => { if (!store[m][k] || v.t > store[m][k].t) store[m][k] = v; }));
    if (o.o && o.o.t > store.o.t) store.o = o.o;
  }
  async function now() {
    if (!conf || busy || !navigator.onLine) return;
    busy = true; dirty = false;
    try {
      const f = (await api("/gists/" + conf.gist)).files[FILE];
      const remote = f ? f.content : "", before = dump();
      if (remote) merge(JSON.parse(remote));
      write(STORE, store);
      if (dump() !== remote) await api("/gists/" + conf.gist, "PATCH", { files: { [FILE]: { content: dump() } } });
      err = "";
      if (dump() !== before && $(".home")) home();
    } catch (e) { err = e.message; dirty = true; }
    busy = false;
  }
  async function connect(token) {
    conf = { token: token.trim() };
    try {
      const hit = (await api("/gists?per_page=100")).find(g => g.files[FILE]);
      conf.gist = hit ? hit.id : (await api("/gists", "POST", { description: "칸켄 2급 기록", public: false, files: { [FILE]: { content: dump() } } })).id;
      write(SYNC, conf);
    } catch (e) { conf = null; throw e; }
    await now();
  }
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible" || dirty) now(); });
  return {
    now, connect, on: () => !!conf, err: () => err,
    changed() { if (conf) { dirty = true; clearTimeout(timer); timer = setTimeout(now, 2500); } },
    off() { conf = null; write(SYNC, null); }
  };
})();

/* ── 잠금 해제 ── */
const b64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
// 비밀번호(pass)나 이 기기에 저장해 둔 열쇠(kept)로 연다. 열 때마다 6개월이 새로 시작된다
async function unlock(pass, kept) {
  const meta = await (await fetch("data/meta.json", { cache: "no-cache" })).json();
  const buf = new Uint8Array(await (await fetch("data/cards.bin?v=" + meta.v)).arrayBuffer());
  let raw = kept && b64(kept);
  if (!raw) {
    const base = await crypto.subtle.importKey("raw", new TextEncoder().encode(pass), "PBKDF2", false, ["deriveBits"]);
    raw = new Uint8Array(await crypto.subtle.deriveBits({ name: "PBKDF2", salt: b64(meta.salt), iterations: meta.iter, hash: "SHA-256" }, base, 256));
  }
  const key = await crypto.subtle.importKey("raw", raw, "AES-GCM", false, ["decrypt"]);
  let plain;
  try { plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv: buf.slice(0, 12) }, key, buf.slice(12)); }
  catch (e) { if (kept) write(LOGIN, null); throw new Error(kept ? "비밀번호가 바뀌었어요" : "비밀번호가 맞지 않아요"); }
  write(LOGIN, { k: btoa(String.fromCharCode(...raw)), t: Date.now() });
  DB = JSON.parse(await new Response(new Blob([plain]).stream().pipeThrough(new DecompressionStream("deflate"))).text());
  DB.cards.forEach(c => { CARD[c.id] = c; });
}
function lock(msg) {
  app.innerHTML = `<div class="lock"><form><div class="brand"><b>漢検</b><b>2級</b></div>
    <input type="password" placeholder="비밀번호" aria-label="비밀번호" autocomplete="current-password" autocapitalize="off">
    <button class="b k">열기</button><p class="red" role="alert">${esc(msg)}</p></form></div>`;
  $("form").onsubmit = async e => {
    e.preventDefault();
    const p = $("input").value.trim(), b = $("button");
    b.disabled = true;
    try { await unlock(p); home(); Sync.now(); }
    catch (x) { $(".red").textContent = x.message; b.disabled = false; }
  };
}

/* ── 홈 ── */
const brand = right => `<div class="brand"><b>漢検</b><b>2級</b>${right || ""}</div>`;
function home() {
  S = null; L = null;
  const dw = due(c => TYPES[c.t].w), dr = due(c => !TYPES[c.t].w), nw = fresh("w"), nr = fresh("r");
  const sess = read(SESS, null), weak = weakList();
  const line = (label, n, id, cls) => `<div><div>${label}<div class="${cls || "mid"}">${n}</div></div><button class="b k" id="${id}"${n ? "" : " disabled"}>시작</button></div>`;
  const rows = Object.entries(TYPES).map(([t, T]) => {
    const all = DB.cards.filter(c => c.t === t), left = all.filter(c => !store.r[c.id]).length, d = due(c => c.t === t).length;
    return `<button data-t="${t}"><span>${T.n}</span><span>${left}</span><span class="red">${d || ""}</span></button>`;
  }).join("");
  app.innerHTML = `<div class="page">${brand('<button id="guide">사용법 · 공부법</button><button id="set">설정</button>')}
    <div class="home"><div class="now">
      ${Object.keys(store.r).length ? "" : '<button class="b" id="first" style="width:100%">처음이라면 여기부터 읽기</button>'}
      ${sess ? '<button class="b" id="resume" style="width:100%">풀던 것 이어 하기</button>' : ""}
      ${(isWide() ? ["w", "r"] : ["r", "w"]).map((k, i) => line("복습 · " + KIND[k], { w: dw, r: dr }[k].length, "d" + k, !i && { w: dw, r: dr }[k].length ? "huge" : "")).join("")}
      ${(isWide() ? ["w", "r"] : ["r", "w"]).map(k => line("새 카드 · " + KIND[k], { w: nw, r: nr }[k].length, "n" + k)).join("")}
    </div><div style="display:grid;gap:16px;align-content:start">
      <div class="table"><div class="head"><span>유형별로 풀기</span><span>새</span><span>복습</span></div>${rows}</div>
      ${weak.length ? `<div class="weak">약한 한자<div>${weak.slice(0, 16).map(c => `<button class="jp" data-k="${c}">${c}</button>`).join("")}</div></div>` : ""}
    </div></div></div>`;
  $("#set").onclick = settings;
  $("#guide").onclick = () => guide("use");
  if ($("#first")) $("#first").onclick = () => guide("exam");
  if (sess) $("#resume").onclick = () => { S = sess; step(); };
  const go = (id, list) => { $("#" + id).onclick = () => start(list); };
  go("dw", shuffle(dw)); go("dr", shuffle(dr)); go("nw", nw); go("nr", nr);
  $$("[data-t]").forEach(b => { b.onclick = () => {
    const all = DB.cards.filter(c => c.t === b.dataset.t), d = due(c => c.t === b.dataset.t), n = all.filter(c => !store.r[c.id]);
    start(d.concat(n).length ? d.concat(n).slice(0, 20) : shuffle(all).slice(0, 20));
  }; });
  bindKanji();
}
function guide(tab, at) {
  app.innerHTML = `<div class="page">${brand('<button id="back">닫기</button>')}
    <div class="tabs" role="tablist">${GUIDE.tabs.map(([k, n]) => `<button role="tab" data-tab="${k}" aria-selected="${k === tab}">${n}</button>`).join("")}</div>
    <div class="guide">${GUIDE.tabs.find(x => x[0] === tab)[2]()}</div></div>`;
  $("#back").onclick = home;
  $$("[data-tab]").forEach(b => { b.onclick = () => guide(b.dataset.tab); });
  $$("[data-g]").forEach(b => { b.onclick = () => guide("types", b.dataset.g); });
  const el = at && $("#g-" + at);
  el ? el.scrollIntoView() : scrollTo(0, 0);
}
function howTo(t) {
  pop.innerHTML = `<div><div class="guide">${GUIDE.type(t)}</div><button class="b k" data-a="close">닫기</button></div>`;
  pop.classList.add("wide");
  pop.showModal();
  pop.scrollTop = 0;
  $("[data-a=close]", pop).onclick = () => pop.close();
}
pop.addEventListener("close", () => pop.classList.remove("wide"));
function settings() {
  app.innerHTML = `<div class="page">${brand('<button id="back">닫기</button>')}<div class="form">
    <h2>하루 새 카드</h2>
    <label>쓰기<input type="number" id="ow" min="0" max="200" value="${store.o.w}"></label>
    <label>읽기와 고르기<input type="number" id="or" min="0" max="200" value="${store.o.r}"></label>
    <h2>기기 간 동기화</h2>
    ${Sync.on() ? `<p>${Sync.err() ? '<span class="red">' + esc(Sync.err()) + "</span>" : "켜져 있어요"}</p><button class="b" id="soff">이 기기에서 끄기</button>`
      : `<input type="password" id="tok" placeholder="GitHub 토큰 (gist 권한)" aria-label="GitHub 토큰"><button class="b k" id="son">켜기</button><p class="red" id="serr" role="alert"></p>`}
    <h2>잠금</h2><button class="b" id="relock">이 기기에서 잠그기</button>
    <p class="mute" style="font-size:15px;margin-top:20px">획순: KanjiVG (CC BY-SA 3.0)</p></div></div>`;
  $("#back").onclick = home;
  ["ow", "or"].forEach(id => { $("#" + id).onchange = e => {
    store.o[id[1]] = Math.max(0, Math.min(200, Math.round(+e.target.value) || 0)); store.o.t = Date.now(); save();
  }; });
  $("#relock").onclick = () => { write(LOGIN, null); DB = null; lock(""); };
  if (Sync.on()) $("#soff").onclick = () => { Sync.off(); settings(); };
  else {
    const shared = read("mox:sync", null);   // 같은 주소의 OX퀴즈에서 이미 켠 토큰
    if (shared && shared.token) $("#tok").value = shared.token;
    $("#son").onclick = () => Sync.connect($("#tok").value).then(settings, e => { $("#serr").textContent = e.message; });
  }
}

/* ── 풀이 순서 ── */
function start(cards) {
  if (!cards.length) return;
  S = { ids: cards.map(c => c.id), i: 0, log: {}, miss: {} };
  S.q = cards.map(c => [c.id, !store.r[c.id] && TYPES[c.t].w ? 0 : 2]);
  step();
}
function step() {
  if (S.i >= S.q.length) return result();
  write(SESS, S);
  const [id, st] = S.q[S.i], c = CARD[id];
  if (!c) { S.i++; return step(); }
  L = { c, st, ink: {}, hist: [], cur: null, bad: new Set(), inp: ["", ""], foc: 0, rom: "", pick: null, sel: null, shown: false, ok: null, why: false, x: {} };
  draw();
}
function requeue(st, gap) { S.q.splice(Math.min(S.i + 1 + gap, S.q.length), 0, [L.c.id, st]); }
function done(ok, blank) {
  const { c, st } = L, w = TYPES[c.t].w;
  if (st === 0) requeue(1, 2);
  else if (st === 1) ok ? requeue(2, 3) : requeue(w ? 0 : 1, 2);
  else {
    record(c.id, ok);
    if (w) weaken(ok ? groups(c).flatMap(g => g.a) : badChars(), ok ? -1 : 1);
    if (ok) S.log[c.id] = S.miss[c.id] ? "x" : "d";
    else { S.miss[c.id] = 1; requeue(w && blank ? 0 : 1, 2); }
    save();
  }
  S.i++;
  step();
}
function badChars() {
  const all = groups(L.c).flatMap((g, i) => g.a.map((ch, j) => [i + "-" + j, ch]));
  const hit = all.filter(([k]) => L.bad.has(k));
  return (hit.length ? hit : all).map(x => x[1]);
}
function result() {
  write(SESS, null);
  const n = S.ids.length, miss = S.ids.filter(id => S.miss[id]);
  app.innerHTML = `<div class="page">${brand()}<div style="margin-top:30px"><span class="huge">${n - miss.length}</span><span class="mid"> / ${n}</span></div>
    ${miss.length ? `<div class="missed">${miss.map(id => { const c = CARD[id]; return `<div><span class="jp red">${esc(title(c))}</span><span>${esc(c.m || (c.on && c.kun[2]) || c.p.map(p => p[2]).join(" / "))}</span></div>`; }).join("")}</div>` : '<div style="height:24px"></div>'}
    <button class="b k" id="ok" style="width:100%">끝</button></div>`;
  $("#ok").onclick = home;
  S = null;
}
const title = c => c.t === "doon" ? c.p.map(p => p[1]).join(" ") : c.t === "tairui" || c.t === "okuri" ? c.a : c.w;

/* ── 화면 조각 ── */
const rich = (s, fill) => esc(s).replace(/\[\[(.*?)\]\]/g, (_, x) => `<u>${fill || x}</u>`);
function groups(c) {
  if (c.t === "doon") return c.p.map(p => ({ a: [...p[1]] }));
  return TYPES[c.t].w ? [{ a: [...c.a] }] : [];
}
function cell(g, j, ch, mode) {
  const k = g + "-" + j;
  if (mode === "ans" || mode === "given") return `<div class="cell"><span class="jp${mode === "ans" ? " red" : ""}">${ch}</span></div>`;
  return `<div class="cell${L.bad.has(k) ? " bad" : ""}" data-c="${k}" data-ch="${ch}">${mode === "trace" ? ghost(ch) : ""}<canvas class="${mode === "mine" ? "" : "live"}"></canvas></div>`;
}
const column = (g, a, mode, cls) => `<div class="col ${cls || ""}">${a.map((ch, j) => cell(g, j, ch, typeof mode === "function" ? mode(j) : mode)).join("")}</div>`;
function kanjiRows(chars) {
  return [...new Set(chars)].filter(k => DB.kanji[k]).map(k => {
    const d = DB.kanji[k];
    return `<button class="kan" data-k="${k}"><span class="jp">${k}</span><span>${esc(d.h)}${d.p.length ? `<br><span class="mute">${esc(d.p.map(p => p.replace(/\(.*/, "")).join(" + "))}</span>` : ""}</span></button>`;
  }).join("");
}
function sameWords(c, chars) {
  const seen = new Set([c.w, c.a]), out = [];
  chars.filter(k => DB.kanji[k]).forEach(k => {
    const w = DB.kanji[k].w.find(x => !seen.has(x[0]));
    if (w) { seen.add(w[0]); out.push(w); }
  });
  return out.length ? `<div class="same">${out.slice(0, 3).map(w => `<div><span class="jp">${esc(w[0])}</span>${esc(w[1])} <span class="mute">${esc(w[2])}</span></div>`).join("")}</div>` : "";
}
const tail = (...x) => { const h = x.filter(Boolean).join(""); return h ? `<div class="tail">${h}</div>` : ""; };
const p = s => s ? `<p>${esc(s)}</p>` : "";
const kana = s => s ? `<p class="jp sent">${esc(s)}</p>` : "";

function info(c) {
  const ks = s => [...s].filter(isKanji);
  if (c.t === "kaki") return `<div class="r">${c.r}</div><div class="m">${esc(c.m)}</div>${kanjiRows(ks(c.w))}${kanjiRows(c.sim || [])}${tail(p(c.note), kana(c.sr), p(c.ko), sameWords(c, ks(c.w)))}`;
  if (c.t === "yojiw" || c.t === "yojim") return `<div class="jp w">${c.w}</div><div class="r">${c.full}</div><div class="m">${esc(c.kr)}</div>${tail(p(c.m), c.split ? p(c.split.join(" + ")) : "", c.t === "yojim" ? "" : kana(c.mj), p(c.note))}${kanjiRows(c.t === "yojiw" ? ks(c.a).concat(c.sim || []) : ks(c.w))}`;
  if (c.t === "tairui") return `<div class="r">${c.r}</div><div class="kan"><span class="jp">${c.w}</span><span>${c.wr ? c.wr + "<br>" : ""}${esc(c.wm)}</span></div><div class="kan red"><span class="jp">${c.a}</span><span>${esc(c.m)}</span></div>${tail(p(c.note), `<p class="jp sent">${rich(c.ex)}</p>`, p(c.exko))}${kanjiRows(ks(c.a).concat(c.sim || []))}`;
  if (c.t === "doon") return c.p.map(x => `<div style="margin-bottom:12px"><span class="jp w red">${x[1]}</span><div class="m">${esc(x[2])}</div><p class="mute">${esc(x[3])}</p></div>`).join("") + tail(p(c.note)) + kanjiRows(c.p.flatMap(x => ks(x[1])));
  if (c.t === "goji") return `<div class="jp w">${c.w.replace(c.a, `<span class="red">${c.a}</span>`)}</div><div class="r">${c.r}</div><div class="m">${esc(c.m)}</div>${kanjiRows([c.a, c.x])}${tail(p(c.note), kana(c.sr), p(c.ko))}`;
  if (c.t === "okuri") return `<div class="jp w">${[...c.a].map(x => isKanji(x) ? x : `<span class="red">${x}</span>`).join("")}</div><div class="r">${c.r}</div><div class="m">${esc(c.m)}</div>${tail(p(c.note), kana(c.sr), p(c.ko))}${kanjiRows(ks(c.a))}`;
  if (c.t === "yomi") return `<div class="jp w">${c.w}</div><div class="r red">${[c.a, ...(c.also || [])].join(" / ")}</div><div class="m">${esc(c.m)}</div>${tail(p(c.note), kana(c.sr), p(c.ko))}${kanjiRows(ks(c.w))}`;
  if (c.t === "onkun") return [c.on, c.kun].map(x => `<div style="margin-bottom:10px"><span class="jp w">${x[0].replace(/\[\[|\]\]/g, "")}</span><div class="r red">${x[1]}</div><div class="m">${esc(x[2])}</div></div>`).join("") + tail(p(c.note)) + kanjiRows([c.w]);
  return `<div class="jp w">${c.w}</div><div class="r">${c.r}</div><div class="m">${esc(c.m)}</div>${tail(p(c.note))}${kanjiRows(ks(c.w))}`;
}

/* 앞면: 문제가 놓이는 칸 */
function pane(c, fill) {
  const q = (h, cls) => `<div class="pane${cls === "xl" ? " solo" : ""}"><div class="q jp ${cls || ""}">${h}</div></div>`;
  if (c.t === "yojiw") return q(fill ? c.w : c.p ? c.w.slice(0, 2) + "（　　）" : "（　　）" + c.w.slice(2), "xl");
  if (c.t === "tairui") return `<div class="pane"><span class="rel${c.rel === "반대어" ? " n" : ""}">${c.rel}</span><div class="q jp xl">${c.w}</div></div>`;
  if (c.t === "onkun") return q(c.w, "xl");
  if (c.t === "kousei") return q(c.w, "xl");
  if (c.t === "yojim") return q(esc(c.mj), "long");
  if (c.t === "goji") return q(gojiHTML(c), "long");
  return q(rich(c.s, fill && c.t === "kaki" ? c.a : fill && c.t === "okuri" ? c.a : ""), fill ? "fill" : "");
}
function gojiHTML(c) {
  if (L.shown || L.st === 0) return esc(c.s.slice(0, c.i)) + `<span class="pick sel">${L.st === 0 ? c.a : c.x}</span>` + esc(c.s.slice(c.i + 1));
  const spots = L.st === 1 ? c.c.flatMap(w => [...w].map((_, i) => c.s.indexOf(w) + i)) : null;
  return [...c.s].map((ch, i) => {
    const can = isKanji(ch) && (!spots || spots.includes(i));
    return can ? `<span class="pick${spots ? " c" : ""}${L.sel === i ? " sel" : ""}" data-i="${i}">${ch}</span>` : ch;
  }).join("");
}

/* 보기: 한 번 정한 순서를 카드가 끝날 때까지 유지 */
const once = (k, f) => (L.x[k] = L.x[k] || f());
// 반대어·유의어의 오답 후보: 이 문제의 답도 될 수 있는 말은 뺀다
const rivals = c => DB.cards.filter(x => x.t === "tairui" && x.w !== c.w && x.a !== c.a && x.a !== c.w && !(c.alt || []).includes(x.a));
function bank(c) {
  const others = c.t === "yojiw"
    ? DB.cards.filter(x => x.t === "yojiw" && x.id !== c.id).map(x => x.r).concat(DB.poolYoji.map(x => x[1]))
    : rivals(c).map(x => x.r);
  return once("bank", () => shuffle([c.r, ...shuffle([...new Set(others)].filter(r => r !== c.r)).slice(0, 5)]));
}
function options(c) {
  return once("opts", () => {
    if (c.t === "yomi") return shuffle([c.a, ...c.d]);
    if (c.t === "okuri") return shuffle([c.a, ...c.d]);
    if (c.t === "tairui") return shuffle([c.a, ...shuffle(rivals(c).map(x => x.a)).slice(0, 3)]);
    if (c.t === "yojim") return shuffle([c.a, ...shuffle(DB.cards.filter(x => x.t === "yojim" && x.id !== c.id).map(x => x.w).concat(DB.poolYoji.map(x => x[0]))).slice(0, L.st === 1 ? 2 : 9)]);
    if (c.t === "kousei") return L.st === 1 ? [c.a, c.d].sort() : Object.keys(KOUSEI);
    if (c.t === "doon") return shuffle(c.p.map(x => x[1]));
  });
}
const optHTML = (c, cls) => `<div class="opts ${cls || ""}">${options(c).map(o => {
  const s = L.shown ? (o === c.a ? " ok" : o === L.pick ? " ng" : "") : "";
  return `<button class="${c.t === "kousei" ? "lab" : "jp"}${s}" data-o="${o}"${L.shown ? " disabled" : ""}>${c.t === "kousei" ? `<b class="jp">${o}</b>${KOUSEI[o]}` : o}</button>`;
}).join("")}</div>`;

/* ── 풀이 화면 ── */
const picks = c => ["yojim", "kousei"].includes(c.t) || (L.st === 1 && ["yomi", "tairui", "okuri", "doon"].includes(c.t));
function draw() {
  const { c, st } = L, T = TYPES[c.t], gs = groups(c);
  const writing = T.w && !picks(c);
  let main = "", inf = "", ctrl = "", big = "";
  const nextBtn = '<button class="b k" id="next">다음</button>';

  if (st === 0) {
    main = c.t === "doon" ? gs.map((g, i) => column(i, g.a, "trace", "gap")).join("") : pane(c, true) + column(0, gs[0].a, "trace");
    inf = info(c);
    ctrl = `<div class="two"><button class="b" id="play">획순</button><button class="b" id="clear">지우기</button></div>${nextBtn}`;
  } else if (writing && !L.shown) {
    const given = j => st === 1 && gs[0].a.length > 1 && c.t !== "goji" && j === 0 ? "given" : "write";
    main = c.t === "doon"
      ? c.p.map((x, i) => `<div class="pane slim"><div class="q jp">${rich(x[0])}</div></div>${column(i, gs[i].a, "write", "gap")}`).join("")
      : pane(c) + column(0, gs[0].a, given);
    if (["yojiw", "tairui"].includes(c.t) && st === 2) inf = `<div class="bank jp">${bank(c).map(r => `<button data-r="${r}"${L.pick === r ? ' class="sel"' : ""}>${r}</button>`).join("")}</div>`;
    else if (st === 1) inf = `<div class="m">${hint(c)}</div>`;
    ctrl = `<div class="two"><button class="b" id="undo">되돌리기</button><button class="b" id="clear">지우기</button></div><button class="b" id="idk">모르겠다</button><button class="b k" id="show">정답 보기</button>`;
  } else if (writing) {
    main = gs.map((g, i) => column(i, g.a, "ans", "gap") + column(i, g.a, "mine")).join("");
    inf = (c.t === "goji" && L.sel !== null && L.sel !== c.i ? `<p class="red">고른 글자 ${c.s[L.sel]} → 틀린 글자는 ${c.x}</p>` : "") + info(c);
    ctrl = L.ok === false ? nextBtn
      : L.why ? '<div class="judge why"><button data-w="blank">생각이<br>안 남</button><button data-w="mix">다른 글자와<br>헷갈림</button><button data-w="shape">획이<br>틀림</button></div>'
      : `<div class="judge"><button data-j="x"><i>✕</i>틀림</button><button data-j="t"><i>△</i>모양 애매</button><button class="red" data-j="o"${gojiMiss() ? " disabled" : ""}><i>◯</i>맞음</button></div>`;
  } else {
    big = " big";
    main = c.t === "doon" ? `<div class="pane"><div class="q jp">${c.p.map(x => rich(x[0], L.shown ? x[1] : "")).join("<br><br>")}</div></div>` : pane(c);
    if (picks(c)) {
      ctrl = c.t === "doon" && !L.shown ? `<p>첫째 문장에 들어갈 말</p>${optHTML({ ...c, a: c.p[0][1] })}` : L.shown && c.t !== "kousei" ? "" : optHTML(c, c.t === "kousei" ? "" : "g2");
    } else if (!L.shown) {
      ctrl = kanaInputs(c) + kbHTML();
    }
    if (L.shown) {
      big = c.t === "kousei" ? " big" : "";
      const mine = picks(c) ? L.pick : c.t === "onkun" ? "" : L.inp[0];
      inf = `<div class="mark red">${L.ok ? "◯" : "✕"}</div>${!L.ok && mine ? `<s class="jp m">${esc(mine)}</s>` : ""}${info(c)}`;
      ctrl += nextBtn;
    } else ctrl += picks(c) ? '<button class="b" id="idk">모르겠다</button>' : '<div class="two"><button class="b" id="idk">모르겠다</button><button class="b k" id="check">확인</button></div>';
  }

  app.innerHTML = `<div class="quiz"><div class="sheet">${numsHTML()}<div class="body${writing ? " wr" : ""}${L.shown ? " shown" : ""}"><div class="sec">${T.jp}</div>${main}
    <div class="side${big}">${inf ? `<div class="info">${inf}</div>` : '<div></div>'}<div class="ctrl">${ctrl}</div></div></div></div></div>`;
  size();
  bind();
}
const gojiMiss = () => L.c.t === "goji" && L.sel !== L.c.i;
function hint(c) {
  if (c.t === "yojiw") return `${esc(c.kr)}<br><span class="mute">${esc(c.m)}</span>`;
  if (c.t === "goji") return "밑줄 친 세 단어 중 하나가 틀렸어요";
  return `${esc(c.m)}<br><span class="mute">${[...c.a].filter(k => DB.kanji[k]).map(k => DB.kanji[k].h).join(" + ")}</span>`;
}
function numsHTML() {
  const per = isWide() ? 20 : 10, at = S.ids.indexOf(L.c.id), from = Math.floor(at / per) * per;
  let h = '<button id="quit" aria-label="그만하기">✕</button><button id="how" aria-label="이 유형 공부법">?</button>';
  S.ids.slice(from, from + per).forEach((id, i) => {
    const s = S.log[id];
    h += `<i class="${id === L.c.id ? "at" : s || ""}">${s === "x" ? "✕" : from + i + 1}</i>`;
  });
  return `<div class="nums">${h}</div>`;
}

/* 답 칸 크기: 화면에 맞춰 가장 크게 */
function size() {
  const body = $(".body"), cols = $$(".col");
  if (!body || !cols.length) return;
  const most = Math.max(...cols.map(c => c.children.length));
  let c;
  if (isWide()) c = Math.min(240, body.clientHeight / most, body.clientWidth * (cols.length > 2 ? .15 : .24));
  else {
    // 문장·버튼·보기를 놓고 남는 높이를 답 칸에 준다. 해설은 넘치면 그 안에서 스크롤
    const info = $(".info"), h = els => els.reduce((n, e) => n + e.offsetHeight + 12, 0);
    const keep = !info ? 0 : L.shown || L.st === 0 ? body.clientHeight * .36 : info.scrollHeight + 12;
    c = Math.min(230, (body.clientWidth - 32) / most, (body.clientHeight - 40 - 18 * cols.length - h($$(".pane, .ctrl")) - keep) / cols.length);
  }
  body.style.setProperty("--c", Math.floor(c) + "px");
  $$("[data-c]").forEach(paintCell);
}
addEventListener("resize", () => { if (S && L) draw(); });

/* ── 손글씨 ── 좌표는 0~1로 저장해 칸 크기가 바뀌어도 그대로 */
function paint(cv, strokes) {
  const w = cv.clientWidth, dpr = window.devicePixelRatio || 1;
  if (!w) return;
  if (cv.width !== Math.round(w * dpr)) cv.width = cv.height = Math.round(w * dpr);
  const g = cv.getContext("2d");
  g.setTransform(cv.width, 0, 0, cv.width, 0, 0);
  g.clearRect(0, 0, 1, 1);
  g.lineWidth = .048; g.lineCap = g.lineJoin = "round"; g.strokeStyle = "#141414";
  (strokes || []).forEach(s => {
    g.beginPath(); g.moveTo(s[0][0], s[0][1]);
    for (let i = 1; i < s.length - 1; i++) g.quadraticCurveTo(s[i][0], s[i][1], (s[i][0] + s[i + 1][0]) / 2, (s[i][1] + s[i + 1][1]) / 2);
    const e = s[s.length - 1]; g.lineTo(e[0] + (s.length === 1 ? .001 : 0), e[1]); g.stroke();
  });
}
const paintCell = el => paint($("canvas", el), L.ink[el.dataset.c]);
function pen(cv, strokes, onStart) {
  let cur = null;
  const at = e => { const r = cv.getBoundingClientRect(); return [(e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height]; };
  ["touchstart", "touchmove"].forEach(n => cv.addEventListener(n, e => e.preventDefault(), { passive: false }));
  cv.onpointerdown = e => {
    if (e.pointerType === "pen") penSeen = true;
    else if (e.pointerType === "touch" && penSeen) return;   // 펜을 쓰는 중이면 손바닥은 무시
    if (e.button) return;
    onStart();
    cv.setPointerCapture(e.pointerId);
    cur = [at(e)]; strokes().push(cur); paint(cv, strokes());
  };
  cv.onpointermove = e => {
    if (!cur) return;
    const more = e.getCoalescedEvents ? e.getCoalescedEvents() : [];
    (more.length ? more : [e]).forEach(x => cur.push(at(x)));
    paint(cv, strokes());
  };
  cv.onpointerup = cv.onpointercancel = () => { cur = null; };
}
const strokesOf = ch => (DB.kanji[ch] && DB.kanji[ch].s) || [];
// 따라 쓸 밑그림: 획순과 딱 겹치도록 같은 획으로 그린다 (가나는 글꼴로)
const ghost = ch => strokesOf(ch).length ? `<svg class="base" viewBox="0 0 109 109">${strokesOf(ch).map(d => `<path d="${d}"/>`).join("")}</svg>` : `<span class="jp ghost">${ch}</span>`;
const strokesSVG = ch => `<svg class="play" viewBox="0 0 109 109">${strokesOf(ch).map((d, i) => `<path pathLength="1" d="${d}" style="animation-delay:${i * .45}s"/>`).join("")}</svg>`;
function play(el, ch) { $$(".play", el).forEach(x => x.remove()); el.insertAdjacentHTML("beforeend", strokesSVG(ch)); }

/* ── 가나 입력 ── */
const KEYS = ["あいうえお", "かきくけこ", "さしすせそ", "たちつてと", "なにぬねの", "はひふへほ", "まみむめも", "や ゆ よ", "らりるれろ", "わをんー", "゛゜", "小", "ん", "ー", "⌫"];
const VOICE = {}, SMALL = {};
["かが", "きぎ", "くぐ", "けげ", "こご", "さざ", "しじ", "すず", "せぜ", "そぞ", "ただ", "ちぢ", "つづ", "てで", "とど", "はばぱ", "ひびぴ", "ふぶぷ", "へべぺ", "ほぼぽ"].forEach(s => [...s].forEach((c, i) => { VOICE[c] = s[(i + 1) % s.length]; }));
VOICE["っ"] = "づ";
["つっ", "やゃ", "ゆゅ", "よょ", "あぁ", "いぃ", "うぅ", "えぇ", "おぉ"].forEach(s => { SMALL[s[0]] = s[1]; SMALL[s[1]] = s[0]; });
const ROMA = {};
Object.entries({ "": "あいうえお", k: "かきくけこ", s: "さしすせそ", t: "たちつてと", n: "なにぬねの", h: "はひふへほ", m: "まみむめも", r: "らりるれろ", g: "がぎぐげご", z: "ざじずぜぞ", d: "だぢづでど", b: "ばびぶべぼ", p: "ぱぴぷぺぽ" })
  .forEach(([c, row]) => {
    [..."aiueo"].forEach((v, i) => { ROMA[c + v] = row[i]; });
    if (c) [["a", "ゃ"], ["u", "ゅ"], ["o", "ょ"]].forEach(([v, y]) => { ROMA[c + "y" + v] = row[1] + y; });
  });
Object.assign(ROMA, { ya: "や", yu: "ゆ", yo: "よ", wa: "わ", wo: "を", fu: "ふ", shi: "し", chi: "ち", tsu: "つ", ji: "じ", nn: "ん", sha: "しゃ", shu: "しゅ", sho: "しょ", cha: "ちゃ", chu: "ちゅ", cho: "ちょ", ja: "じゃ", ju: "じゅ", jo: "じょ" });
let tap = { k: "", n: 0, t: 0 };

const kbHTML = () => `<div class="kb jp">${KEYS.map((k, i) => `<button data-key="${i}">${i < 10 ? k[0] : k}</button>`).join("")}</div>`;
function boxes(i) {
  const s = [...L.inp[i], ...(i === L.foc ? L.rom : "")], n = Math.max(6, s.length + 1);
  return Array.from({ length: n }, (_, j) => `<span class="${i === L.foc && j === s.length ? "cur" : ""}">${s[j] || ""}</span>`).join("");
}
function kanaInputs(c) {
  if (c.t === "yomi") return `<button class="kana jp" data-f="0" aria-label="읽기 입력">${boxes(0)}</button>`;
  return `<div class="pairin">${[c.on, c.kun].map((x, i) => {
    const locked = L.st === 1 && i === once("side", () => 1 + Math.floor(Math.random() * 2)) - 1;
    if (locked) L.inp[i] = x[1];
    if (locked && L.foc === i) L.foc = 1 - i;
    return `<span class="jp">${rich(x[0])}</span>${locked ? `<span class="jp red">${x[1]}</span>` : `<button class="kana jp" data-f="${i}" aria-label="읽기 입력">${boxes(i)}</button>`}`;
  }).join("")}</div>`;
}
function type(fn) {
  L.inp[L.foc] = fn(L.inp[L.foc]);
  $$("[data-f]").forEach(b => { b.innerHTML = boxes(+b.dataset.f); });
}
const swap = map => type(s => { const c = s.slice(-1); return map[c] ? s.slice(0, -1) + map[c] : s; });
function press(i, dir) {
  const k = KEYS[i];
  if (i === 14) { if (L.rom) { L.rom = L.rom.slice(0, -1); return type(s => s); } return type(s => s.slice(0, -1)); }
  if (i === 10) return swap(VOICE);
  if (i === 11) return swap(SMALL);
  if (i > 11) return type(s => s + k);
  const list = [...k];
  if (dir) { if (list[dir] && list[dir] !== " ") type(s => s + list[dir]); tap.t = 0; return; }
  const cyc = list.filter(c => c !== " "), again = tap.k === i && Date.now() - tap.t < 650;
  tap = { k: i, n: again ? (tap.n + 1) % cyc.length : 0, t: Date.now() };
  type(s => (again ? s.slice(0, -1) : s) + cyc[tap.n]);
}
function bindKeys() {
  $$("[data-key]").forEach(b => {
    const i = +b.dataset.key;
    let from = null, dir = 0;
    b.onpointerdown = e => {
      from = [e.clientX, e.clientY]; dir = 0; b.setPointerCapture(e.pointerId);
      if (i < 10) b.insertAdjacentHTML("beforeend", `<span class="flick">${[[0, 0], [-1, 0], [0, -1], [1, 0], [0, 1]].map(([x, y], n) => {
        const ch = [...KEYS[i]][n]; return ch && ch !== " " ? `<i class="${n ? "" : "on"}" style="left:${x * 52}px;top:${y * 52}px">${ch}</i>` : "<i hidden></i>";
      }).join("")}</span>`);
    };
    b.onpointermove = e => {
      if (!from || i > 9) return;
      const x = e.clientX - from[0], y = e.clientY - from[1];
      dir = Math.hypot(x, y) < 18 ? 0 : Math.abs(x) > Math.abs(y) ? (x < 0 ? 1 : 3) : (y < 0 ? 2 : 4);
      $$(".flick i", b).forEach((el, n) => el.classList.toggle("on", n === dir));
    };
    b.onpointerup = () => { if (from) press(i, dir); from = null; $$(".flick", b).forEach(x => x.remove()); };
    b.onpointercancel = () => { from = null; $$(".flick", b).forEach(x => x.remove()); };
  });
}
function roman(ch) {
  L.rom += ch;
  const r = L.rom;
  if (ROMA[r]) { L.rom = ""; return type(s => s + ROMA[r]); }
  if (r.length > 1 && r[0] === "n" && !"aiueoyn".includes(r[1])) { L.rom = r.slice(1); return type(s => s + "ん"); }
  if (r.length === 2 && r[0] === r[1]) { L.rom = r[1]; return type(s => s + "っ"); }
  if (r.length > 3) L.rom = ch;
  type(s => s);
}
addEventListener("keydown", e => {
  if (!S || !L || pop.open || e.metaKey || e.ctrlKey || e.altKey) return;
  if (e.key === "Enter") {
    if (document.activeElement && document.activeElement !== document.body && document.activeElement.tagName === "BUTTON" && !document.activeElement.dataset.f) return;
    const b = $("#next") || $("#check") || $("#show");
    if (b) { e.preventDefault(); b.click(); }
    return;
  }
  if (!$(".kb")) return;
  if (e.code === "Backspace") { e.preventDefault(); return press(14); }
  if (e.code === "Tab" && $$("[data-f]").length > 1) { e.preventDefault(); L.foc = 1 - L.foc; return type(s => s); }
  if (e.code === "Minus") return type(s => s + "ー");
  if (/^Key[A-Z]$/.test(e.code)) { e.preventDefault(); roman(e.code[3].toLowerCase()); }   // 한/영·IME 상태와 상관없이
});

/* ── 버튼 연결 ── */
function bind() {
  const c = L.c, on = (id, f) => { const b = $("#" + id); if (b) b.onclick = f; };
  const reveal = ok => { L.shown = true; L.ok = ok; draw(); };
  on("quit", home);
  on("how", () => howTo(c.t));
  on("next", () => done(L.st === 0 || L.ok, true));
  on("idk", () => { L.pick = null; L.inp = ["", ""]; reveal(false); });
  on("show", () => reveal(null));
  on("undo", () => { const k = L.hist.pop(); if (k) { L.ink[k].pop(); paintCell($(`[data-c="${k}"]`)); } });
  on("clear", () => { L.ink = {}; L.hist = []; $$(".play").forEach(x => x.remove()); $$("[data-c]").forEach(paintCell); });
  on("play", () => { const el = $(`[data-c="${L.cur}"]`) || $("[data-c]"); play(el, el.dataset.ch); });
  on("check", () => {
    if (L.rom === "n") { L.rom = ""; L.inp[L.foc] += "ん"; }
    const want = c.t === "yomi" ? [[c.a, ...(c.also || [])]] : [[c.on[1]], [c.kun[1]]];
    if (want.some((_, i) => !L.inp[i])) { L.foc = L.inp[0] ? 1 : 0; return type(s => s); }
    reveal(want.every((w, i) => w.includes(L.inp[i])));
  });
  $$("[data-f]").forEach(b => { b.onclick = () => { L.foc = +b.dataset.f; L.rom = ""; type(s => s); }; });
  $$("[data-o]").forEach(b => { b.onclick = () => { L.pick = b.dataset.o; reveal(L.pick === (c.t === "doon" ? c.p[0][1] : c.a)); }; });
  $$("[data-r]").forEach(b => { b.onclick = () => { L.pick = b.dataset.r; $$("[data-r]").forEach(x => x.classList.toggle("sel", x === b)); }; });
  $$("[data-i]").forEach(b => { b.onclick = () => { L.sel = +b.dataset.i; $$("[data-i]").forEach(x => x.classList.toggle("sel", x === b)); }; });
  $$("[data-j]").forEach(b => { b.onclick = () => {
    if (b.dataset.j === "o") return done(true);
    if (b.dataset.j === "t") return done(false);
    L.why = true; draw();
  }; });
  $$("[data-w]").forEach(b => { b.onclick = () => done(false, b.dataset.w === "blank"); });

  $$("[data-c]").forEach(el => {
    const k = el.dataset.c, cv = $("canvas", el);
    if (!cv.classList.contains("live")) {
      el.onclick = () => { L.bad.has(k) ? L.bad.delete(k) : L.bad.add(k); el.classList.toggle("bad"); };
      return;
    }
    pen(cv, () => (L.ink[k] = L.ink[k] || []), () => { L.hist.push(k); focus(k); $$(".play", el).forEach(x => x.remove()); });
  });
  function focus(k) { L.cur = k; $$("[data-c]").forEach(x => x.classList.toggle("on", x.dataset.c === k)); }
  if ($("canvas.live")) focus($("canvas.live").parentNode.dataset.c);
  if ($(".kb")) bindKeys();
  bindKanji();
}

/* 한자 하나 자세히: 획순, 훈음, 같은 한자를 쓰는 단어 */
function bindKanji() { $$("[data-k]").forEach(b => { b.onclick = () => kanji(b.dataset.k); }); }
function kanji(ch) {
  const d = DB.kanji[ch], ink = [];
  pop.innerHTML = `<div><div class="cell">${ghost(ch)}<canvas class="live"></canvas></div>
    <div class="m" style="font-size:22px;text-align:center">${esc(d.h)}${d.p.length ? `<br><span class="mute">${esc(d.p.join(" + "))}</span>` : ""}</div>
    ${d.w.length ? `<div class="same tail">${d.w.slice(0, 4).map(w => `<div><span class="jp">${esc(w[0])}</span>${esc(w[1])} <span class="mute">${esc(w[2])}</span></div>`).join("")}</div>` : ""}
    <div class="two"><button class="b" data-a="play">획순</button><button class="b" data-a="clear">지우기</button></div><button class="b k" data-a="close">닫기</button></div>`;
  pop.showModal();
  const el = $(".cell", pop), cv = $("canvas", pop);
  pen(cv, () => ink, () => $$(".play", el).forEach(x => x.remove()));
  $("[data-a=play]", pop).onclick = () => play(el, ch);
  $("[data-a=clear]", pop).onclick = () => { ink.length = 0; paint(cv, ink); $$(".play", el).forEach(x => x.remove()); };
  $("[data-a=close]", pop).onclick = () => pop.close();
  play(el, ch);
}
pop.addEventListener("click", e => { if (e.target === pop) pop.close(); });

/* ── 시작 ── */
if (navigator.storage && navigator.storage.persist) navigator.storage.persist();
const saved = read(LOGIN, null);
if (!window.crypto || !crypto.subtle || !window.DecompressionStream) lock("이 브라우저에서는 열 수 없어요. 최신 Safari나 Chrome을 써 주세요.");
else if (!saved || Date.now() - saved.t > KEEP) { write(LOGIN, null); lock(""); }
else unlock("", saved.k).then(() => { home(); Sync.now(); }, e => lock(e.message));
})();
