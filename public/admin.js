'use strict';

const $ = (id) => document.getElementById(id);
const g = (id) => ($(id) ? $(id).value.trim() : '');

let themeMode = 'system';
let setupSecret = '';
let pendingToken = '';

/* ---------- 通用 ---------- */

function toast(msg, err) {
  const el = $('a-toast');
  if (!el) return;
  el.textContent = msg;
  el.classList.toggle('err', Boolean(err));
  el.classList.add('show');
  clearTimeout(toast._t);
  toast._t = setTimeout(() => el.classList.remove('show'), 2600);
}

async function api(path, opts = {}) {
  const res = await fetch(path, {
    method: opts.method || 'GET',
    headers: { 'Content-Type': 'application/json', 'x-touxiang-admin': '1' },
    credentials: 'same-origin',
    body: opts.body ? JSON.stringify(opts.body) : undefined
  });
  let data = null;
  try { data = await res.json(); } catch (err) { /* 空响应 */ }
  if (!res.ok) throw new Error((data && data.error) || `请求失败 (${res.status})`);
  return data;
}

function showView(id) {
  document.querySelectorAll('.a-view').forEach((v) => { v.hidden = v.id !== id; });
  window.scrollTo(0, 0);
}

function setSteps(viewId, n) {
  const v = $(viewId);
  if (!v) return;
  v.querySelectorAll('.a-step').forEach((s) => { s.hidden = s.dataset.step !== String(n); });
}

function renderRecovery(containerId, codes) {
  const box = $(containerId);
  if (!box) return;
  box.textContent = '';
  (codes || []).forEach((c) => {
    const el = document.createElement('code');
    el.textContent = c;
    box.appendChild(el);
  });
}

function copyText(text) {
  if (navigator.clipboard && navigator.clipboard.writeText) {
    return navigator.clipboard.writeText(text).then(() => true).catch(() => fallback());
  }
  return Promise.resolve(fallback());
  function fallback() {
    try {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      const ok = document.execCommand('copy');
      document.body.removeChild(ta);
      return ok;
    } catch (err) { return false; }
  }
}

function readAsDataUrl(file) {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(r.result);
    r.onerror = () => reject(new Error('读取文件失败'));
    r.readAsDataURL(file);
  });
}

function onEnter(id, handler) {
  const el = $(id);
  if (el) el.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); handler(); } });
}

/* ---------- 主题 ---------- */

function applyTheme(mode) {
  themeMode = mode;
  try { localStorage.setItem('touxiang-theme', mode); } catch (err) {}
  const prefersDark = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches;
  const dark = mode === 'dark' || (mode === 'system' && prefersDark);
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  const mc = document.querySelector('meta[name="theme-color"]');
  if (mc) mc.setAttribute('content', dark ? '#000000' : '#f5f5f7');
  document.querySelectorAll('#a-theme button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.themeMode === mode)));
}

function initTheme() {
  let m = 'system';
  try { m = localStorage.getItem('touxiang-theme') || 'system'; } catch (err) {}
  applyTheme(['system', 'light', 'dark'].includes(m) ? m : 'system');
  if (window.matchMedia) {
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const f = () => { if (themeMode === 'system') applyTheme('system'); };
    if (mq.addEventListener) mq.addEventListener('change', f);
    else if (mq.addListener) mq.addListener(f);
  }
  const seg = $('a-theme');
  if (seg) seg.addEventListener('click', (e) => {
    const b = e.target.closest('button[data-theme-mode]');
    if (b) applyTheme(b.dataset.themeMode);
  });
}

/* ---------- 初始化向导 ---------- */

function bindSetup() {
  const next = async () => {
    const u = g('su-name');
    const p = $('su-pw').value;
    const p2 = $('su-pw2').value;
    if (p !== p2) { toast('两次输入的密码不一致', true); return; }
    const btn = $('su-next');
    btn.disabled = true;
    try {
      const r = await api('/api/admin/setup', { method: 'POST', body: { username: u, password: p } });
      setupSecret = r.secret;
      $('setup-secret').value = r.secret;
      $('setup-qr').innerHTML = r.qr;
      $('setup-code').value = '';
      setSteps('view-setup', 2);
    } catch (e) { toast(e.message, true); }
    finally { btn.disabled = false; }
  };

  $('su-next').addEventListener('click', next);
  onEnter('su-pw2', next);
  $('setup-back').addEventListener('click', () => setSteps('view-setup', 1));

  const verify = async () => {
    const code = g('setup-code');
    const btn = $('setup-verify');
    btn.disabled = true;
    try {
      const r = await api('/api/admin/setup/verify', { method: 'POST', body: { code } });
      renderRecovery('recovery-list', r.recoveryCodes);
      setSteps('view-setup', 3);
    } catch (e) { toast(e.message, true); }
    finally { btn.disabled = false; }
  };
  $('setup-verify').addEventListener('click', verify);
  onEnter('setup-code', verify);

  $('setup-skip').addEventListener('click', async () => {
    const btn = $('setup-skip');
    btn.disabled = true;
    try {
      await api('/api/admin/setup/skip', { method: 'POST', body: {} });
      toast('已跳过 2FA，可稍后在后台开启');
      loadDashboard();
    } catch (e) { toast(e.message, true); }
    finally { btn.disabled = false; }
  });

  $('recovery-copy').addEventListener('click', async () => {
    const codes = [...document.querySelectorAll('#recovery-list code')].map((c) => c.textContent);
    toast((await copyText(codes.join('\n'))) ? '恢复码已复制' : '复制失败，请手动抄录');
  });
  $('setup-done').addEventListener('click', () => loadDashboard());
}

/* ---------- 登录 ---------- */

function bindLogin() {
  const next = async () => {
    const u = g('li-name');
    const p = $('li-pw').value;
    const btn = $('li-next');
    btn.disabled = true;
    try {
      const r = await api('/api/admin/login', { method: 'POST', body: { username: u, password: p } });
      if (r.stage === 'done') { loadDashboard(); return; }
      pendingToken = r.pendingToken;
      $('li-code').value = '';
      setSteps('view-login', 2);
      $('li-code').focus();
    } catch (e) { toast(e.message, true); }
    finally { btn.disabled = false; }
  };
  const verify = async () => {
    const code = g('li-code');
    const btn = $('li-verify');
    btn.disabled = true;
    try {
      await api('/api/admin/verify', { method: 'POST', body: { pendingToken, code } });
      loadDashboard();
    } catch (e) { toast(e.message, true); }
    finally { btn.disabled = false; }
  };

  $('li-next').addEventListener('click', next);
  onEnter('li-name', next);
  onEnter('li-pw', next);
  $('li-back').addEventListener('click', () => setSteps('view-login', 1));
  $('li-verify').addEventListener('click', verify);
  onEnter('li-code', verify);
}

/* ---------- 控制面板 ---------- */

function setPreview(kind, url) {
  const box = $('prev-' + kind);
  if (!box) return;
  box.textContent = '';
  if (url) {
    const img = document.createElement('img');
    img.src = url;
    img.alt = PREVIEW_ALT[kind] || kind;
    box.appendChild(img);
  } else {
    const s = document.createElement('span');
    s.className = 'a-empty';
    s.textContent = '未上传';
    box.appendChild(s);
  }
}

const PREVIEW_ALT = { wechat: '公众号二维码', reward: '赞赏码', logo: '站点 Logo', favicon: 'Favicon' };

/* 资讯输入框前缀 → info 字段 */
const INFO_FIELDS = {
  'in-name': 'siteName', 'in-brandsub': 'brandSub', 'in-kicker': 'kicker',
  'in-hero1': 'hero1', 'in-hero2': 'hero2', 'in-lede': 'lede',
  'in-gallery': 'galleryTitle', 'in-gallerysub': 'gallerySub',
  'in-footer': 'footerText', 'in-seotitle': 'seoTitle', 'in-seodesc': 'seoDesc',
  'in-footerprefix': 'footerPrefix', 'in-hint': 'hint'
};
const PALETTE_SLOTS = ['hair', 'skin', 'clothes', 'bottom', 'stroke'];

function fillInfoInputs(info) {
  const src = info || {};
  Object.keys(INFO_FIELDS).forEach((prefix) => {
    const obj = src[INFO_FIELDS[prefix]] || {};
    const zh = $(prefix + '-zh'); const en = $(prefix + '-en');
    if (zh) zh.value = obj.zh || '';
    if (en) en.value = obj.en || '';
  });
  const url = $('in-footerurl');
  if (url) url.value = src.footerUrl || '';
  const gc = $('in-gallerycount');
  if (gc) gc.value = (src.galleryCount != null ? src.galleryCount : '');
  const sizes = $('in-sizes');
  if (sizes) sizes.value = src.exportSizes || '';
  const defbg = $('in-defbg');
  if (defbg) defbg.value = src.defaultBg || '';
  const th = $('in-theme');
  if (th && src.defaultTheme) th.value = src.defaultTheme;
  const lg = $('in-lang');
  if (lg && src.defaultLang) lg.value = src.defaultLang;
  const pal = src.palettes || {};
  PALETTE_SLOTS.forEach((slot) => {
    const el = $('in-pal-' + slot);
    if (el) el.value = Array.isArray(pal[slot]) ? pal[slot].join(',') : (pal[slot] || '');
  });
}

function collectInfo() {
  const info = {};
  Object.keys(INFO_FIELDS).forEach((prefix) => {
    info[INFO_FIELDS[prefix]] = { zh: g(prefix + '-zh'), en: g(prefix + '-en') };
  });
  info.footerUrl = g('in-footerurl');
  info.galleryCount = g('in-gallerycount');
  info.exportSizes = g('in-sizes');
  info.defaultBg = g('in-defbg');
  info.defaultTheme = g('in-theme');
  info.defaultLang = g('in-lang');
  const palettes = {};
  PALETTE_SLOTS.forEach((slot) => {
    palettes[slot] = g('in-pal-' + slot).split(/[,\s]+/).filter(Boolean);
  });
  info.palettes = palettes;
  return info;
}

async function loadDashboard() {
  try {
    const c = await api('/api/admin/content');
    $('d-user').textContent = c.account.username;
    const totpOn = c.account.totpEnabled !== false;
    $('d-2fa-toggle').checked = totpOn;
    const st = $('d-2fa-state');
    st.textContent = totpOn ? '已启用' : '未启用';
    st.className = totpOn ? 'a-ok' : 'a-dim';
    $('d-2fa-off-row').hidden = true;
    $('d-reset2fa').hidden = !totpOn;
    $('d-enabled').checked = Boolean(c.site.enabled);
    setPreview('wechat', c.site.wechat.url);
    setPreview('reward', c.site.reward.url);
    setPreview('logo', c.site.logo && c.site.logo.url);
    setPreview('favicon', c.site.favicon && c.site.favicon.url);
    const tx = c.site.text || {};
    const put = (id, obj) => { const el = $(id); if (el && obj) el.value = (obj[ id.endsWith('-en') ? 'en' : 'zh'] || ''); };
    put('tx-title-zh', tx.title); put('tx-title-en', tx.title);
    put('tx-sub-zh', tx.sub); put('tx-sub-en', tx.sub);
    put('tx-wechat-zh', tx.wechatLabel); put('tx-wechat-en', tx.wechatLabel);
    put('tx-reward-zh', tx.rewardLabel); put('tx-reward-en', tx.rewardLabel);
    fillInfoInputs(c.site.info);
    const siteName = (c.site.info && c.site.info.siteName && c.site.info.siteName.zh) || '知夏IT头像社';
    document.title = siteName + ' · 管理后台';
    const brand = document.querySelector('.a-brand-text strong');
    if (brand) brand.textContent = siteName;
    showView('view-dash');
  } catch (e) {
    showView('view-login');
    toast(e.message, true);
  }
}

async function onFile(kind, input) {
  const f = input.files && input.files[0];
  if (!f) return;
  if (f.size > 5 * 1024 * 1024) { toast('图片超过 5MB', true); input.value = ''; return; }
  try {
    const dataUrl = await readAsDataUrl(f);
    const r = await api('/api/admin/upload', { method: 'POST', body: { kind, dataUrl } });
    setPreview(kind, r.url);
    toast('已上传并生效');
  } catch (e) { toast(e.message, true); }
  finally { input.value = ''; }
}

function bindDash() {
  $('d-enabled').addEventListener('change', async (e) => {
    try {
      await api('/api/admin/text', { method: 'POST', body: { enabled: e.target.checked } });
      toast(e.target.checked ? '已开启前台显示' : '已关闭前台显示');
    } catch (err) { toast(err.message, true); e.target.checked = !e.target.checked; }
  });

  $('d-save-text').addEventListener('click', async () => {
    const text = {
      title: { zh: g('tx-title-zh'), en: g('tx-title-en') },
      sub: { zh: g('tx-sub-zh'), en: g('tx-sub-en') },
      wechatLabel: { zh: g('tx-wechat-zh'), en: g('tx-wechat-en') },
      rewardLabel: { zh: g('tx-reward-zh'), en: g('tx-reward-en') }
    };
    try { await api('/api/admin/text', { method: 'POST', body: { text } }); toast('文案已保存'); }
    catch (e) { toast(e.message, true); }
  });

  $('d-save-info').addEventListener('click', async () => {
    try {
      const r = await api('/api/admin/text', { method: 'POST', body: { info: collectInfo() } });
      fillInfoInputs(r.info);
      toast('站点资讯已保存');
    }
    catch (e) { toast(e.message, true); }
  });

  $('d-logout').addEventListener('click', async () => {
    try { await api('/api/admin/logout', { method: 'POST', body: {} }); } catch (e) {}
    setSteps('view-login', 1);
    showView('view-login');
  });

  $('d-reset2fa').addEventListener('click', async () => {
    try {
      const r = await api('/api/admin/reset-2fa', { method: 'POST', body: {} });
      $('rebind-qr').innerHTML = r.qr;
      $('rebind-secret').value = r.secret;
      $('rebind-code').value = '';
      $('rebind-form').hidden = false;
      $('rebind-done').hidden = true;
      showView('view-rebind');
    } catch (e) { toast(e.message, true); }
  });

  /* 2FA 开关：勾选 → 走绑定流程（成功后自动置为启用）；取消 → 密码确认后关闭 */
  $('d-2fa-toggle').addEventListener('change', (e) => {
    if (e.target.checked) {
      e.target.checked = false;
      $('d-reset2fa').click();
      return;
    }
    $('d-2fa-pw').value = '';
    $('d-2fa-off-row').hidden = false;
    $('d-2fa-pw').focus();
  });
  $('d-2fa-off-confirm').addEventListener('click', async () => {
    const btn = $('d-2fa-off-confirm');
    btn.disabled = true;
    try {
      await api('/api/admin/2fa/disable', { method: 'POST', body: { password: $('d-2fa-pw').value } });
      toast('已关闭 2FA，下次登录只需密码');
      loadDashboard();
    } catch (e) { toast(e.message, true); }
    finally { btn.disabled = false; }
  });
  $('d-2fa-off-cancel').addEventListener('click', () => {
    $('d-2fa-off-row').hidden = true;
    $('d-2fa-toggle').checked = true;
  });

  ['wechat', 'reward', 'logo', 'favicon'].forEach((kind) => {
    $('file-' + kind).addEventListener('change', (e) => onFile(kind, e.target));
    $('del-' + kind).addEventListener('click', async () => {
      try { await api('/api/admin/remove', { method: 'POST', body: { kind } }); setPreview(kind, null); toast('已删除'); }
      catch (e) { toast(e.message, true); }
    });
  });

  const rebindVerify = async () => {
    const code = g('rebind-code');
    const btn = $('rebind-verify');
    btn.disabled = true;
    try {
      const r = await api('/api/admin/reset-2fa/verify', { method: 'POST', body: { code } });
      renderRecovery('rebind-recovery', r.recoveryCodes);
      $('rebind-form').hidden = true;
      $('rebind-done').hidden = false;
    } catch (e) { toast(e.message, true); }
    finally { btn.disabled = false; }
  };
  $('rebind-verify').addEventListener('click', rebindVerify);
  onEnter('rebind-code', rebindVerify);
  $('rebind-copy').addEventListener('click', async () => {
    const codes = [...document.querySelectorAll('#rebind-recovery code')].map((c) => c.textContent);
    toast((await copyText(codes.join('\n'))) ? '恢复码已复制' : '复制失败');
  });
  $('rebind-back').addEventListener('click', () => loadDashboard());
  $('rebind-cancel').addEventListener('click', () => loadDashboard());
}

/* ---------- 启动 ---------- */

async function boot() {
  initTheme();
  bindSetup();
  bindLogin();
  bindDash();
  try {
    const st = await api('/api/admin/status');
    if (!st.initialized) showView('view-setup');
    else if (st.loggedIn) loadDashboard();
    else { setSteps('view-login', 1); showView('view-login'); }
  } catch (e) {
    setSteps('view-login', 1);
    showView('view-login');
  }
}

boot();
