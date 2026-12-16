/* Google 로그인 · Drive 읽기 · Sheets 기록 · 사진 불러오기 (window.G) */
(() => {
  const CFG = window.APP_CFG || {};
  const FOLDER = 'application/vnd.google-apps.folder';
  const SHEET = 'application/vnd.google-apps.spreadsheet';
  const DRV = 'https://www.googleapis.com/drive/v3/files';
  const SHT = 'https://sheets.googleapis.com/v4/spreadsheets';
  const get = k => { try { return localStorage.getItem(k) } catch (e) { return null } };
  const set = (k, v) => { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, v) } catch (e) {} };

  /* ---------- 로그인(토큰) ---------- */
  let tok = null, exp = 0, client = null, ready = false;
  const waiters = [];
  try { const s = JSON.parse(get('hk-tok') || 'null'); if (s && s.exp > Date.now() + 60000) { tok = s.t; exp = s.exp } } catch (e) {}
  function init() {
    if (!CFG.clientId) { ready = true; waiters.splice(0).forEach(f => f()); return }
    if (!(window.google && google.accounts && google.accounts.oauth2)) return setTimeout(init, 300);
    client = google.accounts.oauth2.initTokenClient({ client_id: CFG.clientId, scope: CFG.scopes.join(' '), callback: () => {} });
    ready = true; waiters.splice(0).forEach(f => f());
  }
  init();
  const onReady = f => ready ? f() : waiters.push(f);
  const signedIn = () => !!(tok && Date.now() < exp - 60000);
  function token(interactive) {
    if (signedIn()) return Promise.resolve(tok);
    if (!CFG.clientId) return Promise.reject({ code: 'no_client', message: 'config.js에 클라이언트 ID가 없습니다' });
    if (!client) return Promise.reject({ code: 'not_ready', message: '구글 로그인 준비 중' });
    if (!interactive) return Promise.reject({ code: 'auth_needed', message: '구글 로그인이 필요합니다' });
    return new Promise((res, rej) => {
      client.callback = r => {
        if (r.error) return rej({ code: 'auth', message: r.error });
        tok = r.access_token; exp = Date.now() + (+r.expires_in || 3600) * 1000;
        set('hk-tok', JSON.stringify({ t: tok, exp })); set('hk-signed', '1'); res(tok);
      };
      client.error_callback = e => rej({ code: 'auth', message: (e && e.type) || '로그인 창이 닫혔습니다' });
      client.requestAccessToken({ prompt: get('hk-signed') ? '' : 'consent' });
    });
  }
  function signOut() { tok = null; exp = 0; set('hk-tok', null) }

  async function api(url, opt = {}) {
    const t = await token(false);
    const r = await fetch(url, { ...opt, headers: { ...(opt.headers || {}), Authorization: 'Bearer ' + t } });
    if (r.status === 401) { signOut(); throw { code: 'auth_needed', message: '로그인이 만료됐습니다' } }
    if (!r.ok) { let m = ''; try { m = (await r.json()).error.message } catch (e) {} throw { code: 'http', status: r.status, message: m || ('HTTP ' + r.status) } }
    return r;
  }
  const q = s => encodeURIComponent(s);
  const esc = s => String(s).replace(/\\/g, '\\\\').replace(/'/g, "\\'");
  const FL = '&supportsAllDrives=true&includeItemsFromAllDrives=true';
  async function list(query, fields = 'files(id,name,parents,modifiedTime,mimeType)', extra = '') {
    let out = [], page = '';
    do {
      const r = await (await api(`${DRV}?q=${q(query)}&fields=nextPageToken,${fields}&pageSize=1000${FL}${extra}${page ? '&pageToken=' + page : ''}`)).json();
      out = out.concat(r.files || []); page = r.nextPageToken || '';
    } while (page);
    return out;
  }
  async function folderIds() {
    let root = get('hk-id-root'), cur = get('hk-id-cur');
    if (root && cur) return { root, cur };
    const R = await list(`name='${esc(CFG.rootFolder)}' and mimeType='${FOLDER}' and trashed=false`, undefined, '&orderBy=modifiedTime desc');
    if (!R.length) throw { code: 'not_found', message: `Drive에서 '${CFG.rootFolder}' 폴더를 찾지 못했습니다(공유받았는지 확인)` };
    root = R[0].id;
    const C = await list(`name='${esc(CFG.curFolder)}' and '${root}' in parents and mimeType='${FOLDER}' and trashed=false`);
    if (!C.length) throw { code: 'not_found', message: `'${CFG.curFolder}' 폴더를 찾지 못했습니다` };
    cur = C[0].id; set('hk-id-root', root); set('hk-id-cur', cur);
    return { root, cur };
  }
  async function fileId(name, parentKey = 'cur', mime) {
    const key = 'hk-id-f-' + name; let id = get(key); if (id) return id;
    const ids = await folderIds();
    const F = await list(`name='${esc(name)}' and '${ids[parentKey]}' in parents and trashed=false` + (mime ? ` and mimeType='${mime}'` : ''), undefined, '&orderBy=modifiedTime desc');
    if (!F.length) throw { code: 'not_found', message: `'${name}' 파일을 찾지 못했습니다` };
    set(key, F[0].id); return F[0].id;
  }
  async function readJson(name) {
    let id = await fileId(name);
    try { return await (await api(`${DRV}/${id}?alt=media${FL}`, { cache: 'no-store' })).json() }
    catch (e) { if (e.status === 404) { set('hk-id-f-' + name, null); id = await fileId(name); return await (await api(`${DRV}/${id}?alt=media${FL}`, { cache: 'no-store' })).json() } throw e }
  }
  /* 변경 파일(patch_*.json): 듀엣 등 trip-data.json을 직접 못 고치는 쪽이 00_현행에 새로 만드는 파일. 이름순으로 돌려준다 */
  async function readPatches() {
    const ids = await folderIds();
    const F = (await list(`name contains 'patch_' and '${ids.cur}' in parents and trashed=false`, 'files(id,name,mimeType,modifiedTime)'))
      .filter(f => /^patch_.*\.json$/i.test(f.name) || (/^patch_/i.test(f.name) && f.mimeType === 'application/vnd.google-apps.document'))
      .sort((a, b) => a.name < b.name ? -1 : a.name > b.name ? 1 : 0);
    const out = [];
    for (const f of F) {
      try {
        const url = f.mimeType === 'application/vnd.google-apps.document' ? `${DRV}/${f.id}/export?mimeType=text/plain` : `${DRV}/${f.id}?alt=media${FL}`;
        const txt = (await (await api(url, { cache: 'no-store' })).text()).replace(/^\uFEFF/, '');
        out.push({ name: f.name, data: JSON.parse(txt) });
      } catch (e) { out.push({ name: f.name, error: (e && e.message) || String(e) }) }
    }
    return out;
  }
  function resetIds() { Object.keys(localStorage).filter(k => k.startsWith('hk-id-')).forEach(k => set(k, null)); set('hk-photomap', null) }

  /* ---------- 사진: 경로 → Drive 파일 ---------- */
  let PM = null; try { PM = JSON.parse(get('hk-photomap') || 'null') } catch (e) {}
  async function photoMap(force) {
    if (PM && !force) return PM;
    const ids = await folderIds();
    const P = await list(`name='${esc(CFG.photosFolder)}' and '${ids.cur}' in parents and mimeType='${FOLDER}' and trashed=false`);
    if (!P.length) { PM = {}; return PM }
    const subs = await list(`'${P[0].id}' in parents and mimeType='${FOLDER}' and trashed=false`, 'files(id,name)');
    const nameOf = Object.fromEntries(subs.map(s => [s.id, s.name])); const map = {};
    for (let i = 0; i < subs.length; i += 25) {
      const part = subs.slice(i, i + 25).map(s => `'${s.id}' in parents`).join(' or ');
      const F = await list(`(${part}) and trashed=false and mimeType contains 'image/'`, 'files(id,name,parents)');
      F.forEach(f => { const pa = (f.parents || []).find(x => nameOf[x]); if (pa) map[`${CFG.photosFolder}/${nameOf[pa]}/${f.name}`] = f.id });
    }
    PM = map; set('hk-photomap', JSON.stringify(map)); return PM;
  }
  const memo = {};
  async function photoURL(p) {
    if (memo[p]) return memo[p];
    let blob = null;
    try { const c = await caches.open('hk-photos'); const m = await c.match('/ph/' + p); if (m) blob = await m.blob() } catch (e) {}
    if (!blob) {
      const map = PM || await photoMap(); const id = map[p]; if (!id) throw { code: 'no_photo' };
      blob = await (await api(`${DRV}/${id}?alt=media${FL}`)).blob();
      try { const c = await caches.open('hk-photos'); await c.put('/ph/' + p, new Response(blob, { headers: { 'Content-Type': blob.type || 'image/jpeg' } })) } catch (e) {}
    }
    return memo[p] = URL.createObjectURL(blob);
  }
  async function loadImg(img) {
    const p = img.dataset.ph; if (!p || img.dataset.done) return;
    try { img.src = await photoURL(p); img.dataset.done = '1' }
    catch (e) { img.dataset.wait = '1' }   // 로그인 후 retryPics()로 다시
  }
  const io = 'IntersectionObserver' in window ? new IntersectionObserver(es => es.forEach(e => { if (e.isIntersecting) { io.unobserve(e.target); loadImg(e.target) } }), { rootMargin: '300px' }) : null;
  const watch = () => document.querySelectorAll('img[data-ph]:not([data-obs])').forEach(i => { i.dataset.obs = '1'; if (!io || i.closest('dialog')) loadImg(i); else io.observe(i) });
  new MutationObserver(watch).observe(document.documentElement, { childList: true, subtree: true });
  function retryPics() { document.querySelectorAll('img[data-ph][data-wait]').forEach(i => { delete i.dataset.wait; loadImg(i) }) }

  /* ---------- 구글 시트: 지출·체크 ---------- */
  const TABS = { spend: ['id', 'date', 'who', 'place', 'yen', 'method', 'memo', 'ts', 'by', 'deleted'], checks: ['id', 'done', 'ts', 'by'] };
  const sheetId = () => fileId(CFG.sheetName, 'root', SHEET).catch(() => fileId(CFG.sheetName, 'cur', SHEET));
  async function ensure() {
    const id = await sheetId(); if (get('hk-tabs-ok') === id) return id;
    const meta = await (await api(`${SHT}/${id}?fields=sheets.properties.title`)).json();
    const have = new Set((meta.sheets || []).map(s => s.properties.title));
    const add = Object.keys(TABS).filter(t => !have.has(t));
    if (add.length) await api(`${SHT}/${id}:batchUpdate`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ requests: add.map(t => ({ addSheet: { properties: { title: t } } })) }) });
    for (const t of Object.keys(TABS)) {
      const v = await (await api(`${SHT}/${id}/values/${q(t + '!A1:A1')}`)).json();
      if (!(v.values && v.values.length)) await api(`${SHT}/${id}/values/${q(t + '!A1')}?valueInputOption=RAW`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ values: [TABS[t]] }) });
    }
    set('hk-tabs-ok', id); return id;
  }
  async function read(tab) { const id = await ensure(); const v = await (await api(`${SHT}/${id}/values/${q(tab + '!A:J')}`)).json(); return (v.values || []).slice(1) }
  async function append(tab, row) { const id = await ensure(); await api(`${SHT}/${id}/values/${q(tab + '!A1')}:append?valueInputOption=RAW&insertDataOption=INSERT_ROWS`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ values: [row] }) }) }

  window.G = { onReady, token, signedIn, signOut, readJson, readPatches, resetIds, photoMap, retryPics, sheet: { ensure, read, append, TABS } };
})();
