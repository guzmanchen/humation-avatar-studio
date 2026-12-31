'use strict';

const state = {
  seed: '',
  selections: {},
  colors: {},
  background: '#F6F5F4',
  transparent: false
};

let meta = null;
let allParts = [];
let activeGroup = 'all';
let keyword = '';
let lastSvg = '';
let lastResolved = {};
let requestSeq = 0;
let timer = null;
let supportData = null;
let siteInfo = null;

const I18N = {
  zh: {
    themeSystem: '自动', themeLight: '白天', themeDark: '夜间',
    navMaterial: '素材 · Humation 1',
    brandName: '知夏IT头像社', brandSub: 'ZHIXIA IT AVATAR CLUB', footerText: '@知夏IT',
    footerPrefix: 'Powered By',
    kicker: '自建头像工坊 · 本地渲染',
    heroTitle1: '给每个 ID', heroTitle2: '一张自己的脸',
    lede: '同一种子，永远同一个头像。86 个部件全部开放，随取随存。',
    loading: '生成中…',
    seedLabel: '头像种子', seedPlaceholder: '昵称、邮箱或任意文字', diceTitle: '随机种子',
    bgLabel: '背景', transparent: '透明背景',
    dlPng: '下载 PNG', sizeTitle: '导出尺寸', dlSvg: '下载 SVG', copySvg: '复制 SVG',
    shuffle: '随机搭配', share: '复制链接',
    hint: '渲染在本地完成，不上传任何内容。',
    searchPlaceholder: '搜索部件', colorsHeading: '配色', reset: '恢复默认',
    colorHint: '左侧取色盘可自由取色，下方色块为快捷配色', customColor: '自定义取色',
    cpHue: '色相', cpSat: '饱和', cpLight: '明度', cpDone: '完成',
    footNote: '再次点击已选部件可取消，交回种子决定',
    galleryTitle: '挑一个现成的', gallerySub: '10 个默认头像，点一下就能接着改',
    tabAll: '全部', noMatch: '没有匹配的部件',
    toastPng: 'PNG 已开始下载', toastSvg: 'SVG 已开始下载', toastCopySvg: 'SVG 代码已复制',
    toastShare: '分享链接已复制', toastFail: '生成失败，请稍后重试',
    toastPngFail: 'PNG 导出失败，可改用 SVG',
    supportTip: '点击放大'
  },
  en: {
    themeSystem: 'Auto', themeLight: 'Light', themeDark: 'Dark',
    navMaterial: 'Assets · Humation 1',
    brandName: '知夏IT头像社', brandSub: 'ZHIXIA IT AVATAR CLUB', footerText: '@知夏IT',
    footerPrefix: 'Powered By',
    kicker: 'Avatar studio · rendered locally',
    heroTitle1: 'Every ID', heroTitle2: 'gets its own face',
    lede: 'Same seed, same avatar. All 86 parts unlocked, save anytime.',
    loading: 'Rendering…',
    seedLabel: 'Avatar seed', seedPlaceholder: 'Nickname, email or any text', diceTitle: 'Random seed',
    bgLabel: 'Background', transparent: 'Transparent',
    dlPng: 'Download PNG', sizeTitle: 'Export size', dlSvg: 'Download SVG', copySvg: 'Copy SVG',
    shuffle: 'Surprise me', share: 'Copy link',
    hint: 'Rendered locally, nothing is uploaded.',
    searchPlaceholder: 'Search parts', colorsHeading: 'Colors', reset: 'Reset',
    colorHint: 'Use the picker on the left for any color, or the swatches below', customColor: 'Custom color',
    cpHue: 'Hue', cpSat: 'Sat', cpLight: 'Light', cpDone: 'Done',
    footNote: 'Click a selected part again to hand it back to the seed',
    galleryTitle: 'Pick one to start', gallerySub: '10 fresh avatars every reload',
    tabAll: 'All', noMatch: 'No matching parts',
    toastPng: 'PNG download started', toastSvg: 'SVG download started', toastCopySvg: 'SVG copied',
    toastShare: 'Link copied', toastFail: 'Generation failed, please retry',
    toastPngFail: 'PNG export failed, try SVG',
    supportTip: 'Tap to enlarge'
  }
};

let lang = 'zh';
let themeMode = 'system';
/* 用户是否显式设置过主题/语言（否则采用后台默认值） */
let langExplicit = false;
let themeExplicit = false;
/* 是否从分享链接还原过配置（有则不套用后台默认背景） */
let urlConfigured = false;

/* 后台可自定义的资讯：i18n 键 → /api/site info 字段 */
const INFO_KEYS = {
  brandName: 'siteName', brandSub: 'brandSub',
  kicker: 'kicker', heroTitle1: 'hero1', heroTitle2: 'hero2', lede: 'lede',
  hint: 'hint',
  galleryTitle: 'galleryTitle', gallerySub: 'gallerySub',
  footerPrefix: 'footerPrefix', footerText: 'footerText'
};

const t = (key) => {
  const infoKey = INFO_KEYS[key];
  if (infoKey && siteInfo && siteInfo[infoKey]) {
    const v = siteInfo[infoKey][lang] || siteInfo[infoKey].zh || siteInfo[infoKey].en;
    if (v) return v;
  }
  return (I18N[lang] && I18N[lang][key]) || I18N.zh[key] || key;
};
const pickLabel = (obj) => (lang === 'en' ? (obj.labelEn || obj.label) : obj.label);
const pickPartName = (part) => (lang === 'en' ? (part.nameEn || part.name) : part.name);
const pickGroupName = (part) => (lang === 'en' ? (part.groupLabelEn || part.groupLabel) : part.groupLabel);

const $ = (id) => document.getElementById(id);
const avatarEl = $('avatar');
const stageEl = $('stage');

/* ---------- 工具 ---------- */

function toast(message) {
  const el = $('toast');
  el.textContent = message;
  el.classList.add('show');
  clearTimeout(toast._t);
  toast._t = setTimeout(() => el.classList.remove('show'), 1800);
}

function b64urlEncode(text) {
  const bytes = new TextEncoder().encode(text);
  let bin = '';
  bytes.forEach((b) => { bin += String.fromCharCode(b); });
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function b64urlDecode(value) {
  const bin = atob(value.replace(/-/g, '+').replace(/_/g, '/'));
  const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
  return new TextDecoder().decode(bytes);
}

function hex(value, fallback) {
  if (typeof value !== 'string') return fallback;
  const filled = value.startsWith('#') ? value : `#${value}`;
  return /^#([0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(filled) ? filled : fallback;
}

/* ---------- 主题与语言 ---------- */

function applyTheme(mode) {
  themeMode = mode;
  try { localStorage.setItem('touxiang-theme', mode); } catch (err) {}
  const prefersDark = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches;
  const dark = mode === 'dark' || (mode === 'system' && prefersDark);
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  const metaColor = document.querySelector('meta[name="theme-color"]');
  if (metaColor) metaColor.setAttribute('content', dark ? '#000000' : '#f5f5f7');
  document.querySelectorAll('#theme-switch button').forEach((btn) => {
    btn.setAttribute('aria-pressed', String(btn.dataset.themeMode === mode));
  });
}

function applyI18n() {
  document.querySelectorAll('[data-i18n]').forEach((el) => {
    el.textContent = t(el.dataset.i18n);
  });
  document.querySelectorAll('[data-i18n-ph]').forEach((el) => {
    el.placeholder = t(el.dataset.i18nPh);
  });
  document.querySelectorAll('[data-i18n-title]').forEach((el) => {
    el.title = t(el.dataset.i18nTitle);
  });
  document.documentElement.lang = lang === 'en' ? 'en' : 'zh-CN';
  document.querySelectorAll('#lang-switch button').forEach((btn) => {
    btn.setAttribute('aria-pressed', String(btn.dataset.lang === lang));
  });
}

function applyLang(next) {
  lang = next === 'en' ? 'en' : 'zh';
  try { localStorage.setItem('touxiang-lang', lang); } catch (err) {}
  applyI18n();
  applySiteInfo();
  if (meta) {
    renderTabs();
    renderParts();
    renderColors();
  }
  renderSupport();
}

function initPrefs() {
  let savedTheme = 'system';
  let savedLang = 'zh';
  try {
    savedTheme = localStorage.getItem('touxiang-theme') || 'system';
    savedLang = localStorage.getItem('touxiang-lang') || 'zh';
    themeExplicit = Boolean(localStorage.getItem('touxiang-theme'));
    langExplicit = Boolean(localStorage.getItem('touxiang-lang'));
  } catch (err) {}
  lang = savedLang === 'en' ? 'en' : 'zh';
  applyI18n();
  applyTheme(['system', 'light', 'dark'].includes(savedTheme) ? savedTheme : 'system');
  if (window.matchMedia) {
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = () => { if (themeMode === 'system') applyTheme('system'); };
    if (mq.addEventListener) mq.addEventListener('change', onChange);
    else if (mq.addListener) mq.addListener(onChange);
  }
}

/* ---------- 渲染请求 ---------- */

function scheduleRender() {
  clearTimeout(timer);
  timer = setTimeout(render, 90);
}

async function render() {
  const seq = ++requestSeq;
  stageEl.dataset.loading = '1';
  const payload = {
    seed: state.seed,
    selections: state.selections,
    colors: state.colors,
    background: state.transparent ? 'transparent' : state.background
  };
  try {
    const res = await fetch('/api/avatar', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const data = await res.json();
    if (seq !== requestSeq) return;
    lastSvg = data.svg;
    lastResolved = data.resolved || {};
    avatarEl.src = data.dataUri;
    syncSelectionHighlight();
  } catch (err) {
    if (seq === requestSeq) toast(t('toastFail'));
  } finally {
    if (seq === requestSeq) stageEl.dataset.loading = '0';
  }
}

/* ---------- 部位面板 ---------- */

function renderTabs() {
  const wrap = $('tabs');
  wrap.textContent = '';

  const entries = [
    { id: 'all', label: t('tabAll'), count: allParts.length },
    ...meta.groups.map((g) => ({ id: g.id, label: pickLabel(g), count: g.parts.length }))
  ];

  entries.forEach((entry) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'tab';
    btn.role = 'tab';
    btn.setAttribute('aria-selected', String(entry.id === activeGroup));
    btn.dataset.group = entry.id;
    btn.append(document.createTextNode(entry.label));
    const count = document.createElement('span');
    count.className = 'count';
    count.textContent = entry.count;
    btn.appendChild(count);
    wrap.appendChild(btn);
  });
}

function currentParts() {
  let list;
  if (activeGroup === 'all') {
    list = allParts;
  } else {
    const group = meta.groups.find((g) => g.id === activeGroup);
    list = group ? allParts.filter((p) => p.group === group.id) : allParts;
  }
  if (!keyword) return list;
  const key = keyword.toLowerCase();
  return list.filter((p) => p.name.toLowerCase().includes(key) || (p.nameEn || '').toLowerCase().includes(key)
    || p.id.toLowerCase().includes(key) || (p.rawName || '').toLowerCase().includes(key)
    || (p.groupLabel || '').includes(keyword) || (p.groupLabelEn || '').toLowerCase().includes(key));
}

function renderParts() {
  const wrap = $('parts');
  wrap.textContent = '';
  const list = currentParts();

  if (!list.length) {
    const empty = document.createElement('p');
    empty.className = 'muted';
    empty.textContent = t('noMatch');
    empty.style.gridColumn = '1 / -1';
    wrap.appendChild(empty);
    return;
  }

  const frag = document.createDocumentFragment();
  list.forEach((part) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'part';
    btn.dataset.part = part.id;
    btn.dataset.slot = part.slot;
    btn.title = part.rawName || part.name;
    btn.setAttribute('aria-pressed', String(lastResolved[part.slot] === part.id));

    const img = document.createElement('img');
    img.src = part.preview;
    img.alt = '';
    img.loading = 'lazy';
    img.decoding = 'async';

    const name = document.createElement('span');
    name.textContent = pickPartName(part);

    btn.append(img, name);
    if (activeGroup === 'all') {
      const tag = document.createElement('i');
      tag.className = 'slot-tag';
      tag.textContent = pickGroupName(part);
      btn.appendChild(tag);
    }
    btn.addEventListener('click', () => togglePart(part));
    frag.appendChild(btn);
  });
  wrap.appendChild(frag);
}

function togglePart(part) {
  if (state.selections[part.slot] === part.id) {
    delete state.selections[part.slot];
    lastResolved[part.slot] = null;
  } else {
    state.selections[part.slot] = part.id;
    lastResolved[part.slot] = part.id;
  }
  syncSelectionHighlight();
  scheduleRender();
}

function syncSelectionHighlight() {
  document.querySelectorAll('.part').forEach((btn) => {
    btn.setAttribute('aria-pressed', String(lastResolved[btn.dataset.slot] === btn.dataset.part));
  });
}

/* ---------- 配色 ---------- */

/* ---------- 取色面板（自绘：色域 + 色相条 + RGB） ---------- */

let colorPanel = null;
let colorPanelInput = null;
let colorPanelSlot = null;
let cpState = { h: 0, s: 0, v: 0 };

function hsvToRgb(h, s, v) {
  const sat = s / 100;
  const val = v / 100;
  const c = val * sat;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = val - c;
  let r = 0, g = 0, b = 0;
  if (h < 60) [r, g, b] = [c, x, 0];
  else if (h < 120) [r, g, b] = [x, c, 0];
  else if (h < 180) [r, g, b] = [0, c, x];
  else if (h < 240) [r, g, b] = [0, x, c];
  else if (h < 300) [r, g, b] = [x, 0, c];
  else [r, g, b] = [c, 0, x];
  return {
    r: Math.round((r + m) * 255),
    g: Math.round((g + m) * 255),
    b: Math.round((b + m) * 255)
  };
}

function rgbToHsv(r, g, b) {
  const rn = r / 255, gn = g / 255, bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const d = max - min;
  let h = 0;
  if (d) {
    if (max === rn) h = ((gn - bn) / d + (gn < bn ? 6 : 0)) * 60;
    else if (max === gn) h = ((bn - rn) / d + 2) * 60;
    else h = ((rn - gn) / d + 4) * 60;
  }
  return { h: Math.round(h), s: Math.round((max ? d / max : 0) * 100), v: Math.round(max * 100) };
}

const rgbToHex = (r, g, b) => `#${[r, g, b].map((v) => Math.max(0, Math.min(255, v)).toString(16).padStart(2, '0')).join('')}`;

function hexToRgb(value) {
  const clean = hex(value, '#000000').slice(1);
  const full = clean.length === 3 ? clean.split('').map((c) => c + c).join('') : clean;
  return {
    r: parseInt(full.slice(0, 2), 16),
    g: parseInt(full.slice(2, 4), 16),
    b: parseInt(full.slice(4, 6), 16)
  };
}

function buildColorPanel() {
  const panel = document.createElement('div');
  panel.className = 'cp';
  panel.hidden = true;

  const area = document.createElement('div');
  area.className = 'cp-area';
  const dot = document.createElement('span');
  dot.className = 'cp-dot';
  area.appendChild(dot);

  const mid = document.createElement('div');
  mid.className = 'cp-mid';

  const eye = document.createElement('button');
  eye.type = 'button';
  eye.className = 'cp-eye';
  eye.innerHTML = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 20l1.2-4.2L15.6 5.4a2.1 2.1 0 0 1 3 3L8.2 18.8 4 20z"/><path d="M13.5 7.5l3 3"/></svg>';

  const current = document.createElement('span');
  current.className = 'cp-current';

  const hue = document.createElement('div');
  hue.className = 'cp-hue';
  const hueDot = document.createElement('span');
  hueDot.className = 'cp-hue-dot';
  hue.appendChild(hueDot);

  mid.append(eye, current, hue);

  const rgbRow = document.createElement('div');
  rgbRow.className = 'cp-rgb';
  const rgbInputs = {};
  [['r', 'R'], ['g', 'G'], ['b', 'B']].forEach(([key, label]) => {
    const wrap = document.createElement('label');
    const input = document.createElement('input');
    input.type = 'number';
    input.min = '0';
    input.max = '255';
    input.step = '1';
    const text = document.createElement('span');
    text.textContent = label;
    wrap.append(input, text);
    rgbRow.appendChild(wrap);
    rgbInputs[key] = input;
  });

  const actions = document.createElement('div');
  actions.className = 'cp-actions';
  const done = document.createElement('button');
  done.type = 'button';
  done.className = 'cp-done';
  done.textContent = '完成';
  actions.appendChild(done);

  panel.append(area, mid, rgbRow, actions);
  document.body.appendChild(panel);

  const api = { panel, area, dot, hue, hueDot, current, rgbInputs, done, eye };
  return api;
}

function paintColorPanel() {
  if (!colorPanel) return;
  const { area, dot, hue, hueDot, current, rgbInputs } = colorPanel;
  const { r, g, b } = hsvToRgb(cpState.h, cpState.s, cpState.v);
  const value = rgbToHex(r, g, b);

  area.style.background =
    `linear-gradient(to top, #000, rgba(0,0,0,0)), linear-gradient(to right, #fff, hsl(${cpState.h} 100% 50%))`;
  dot.style.left = `${cpState.s}%`;
  dot.style.top = `${100 - cpState.v}%`;
  hueDot.style.left = `${(cpState.h / 360) * 100}%`;
  current.style.background = value;

  if (document.activeElement !== rgbInputs.r) rgbInputs.r.value = String(r);
  if (document.activeElement !== rgbInputs.g) rgbInputs.g.value = String(g);
  if (document.activeElement !== rgbInputs.b) rgbInputs.b.value = String(b);

  if (colorPanelInput) {
    colorPanelInput.value = value;
    colorPanelInput.dispatchEvent(new Event('input', { bubbles: true }));
  }
  return value;
}

function openColorPanel(input, slot) {
  if (!colorPanel) colorPanel = buildColorPanel();
  const { panel, area, hue, rgbInputs, done, eye } = colorPanel;
  colorPanelInput = input;
  colorPanelSlot = slot;

  const rgb = hexToRgb(input.value);
  cpState = rgbToHsv(rgb.r, rgb.g, rgb.b);

  const labels = [t('cpDone')];
  done.textContent = labels[0];

  // 吸管仅在有 EyeDropper API 时显示
  eye.hidden = !window.EyeDropper;

  panel.hidden = false;
  panel.style.visibility = 'hidden';
  paintColorPanel();

  const rect = input.getBoundingClientRect();
  const width = panel.offsetWidth || 252;
  const height = panel.offsetHeight || 260;
  const left = Math.min(Math.max(rect.left, 10), window.innerWidth - width - 10);
  let top = rect.bottom + 8;
  if (top + height > window.innerHeight - 10) top = Math.max(10, rect.top - height - 8);
  panel.style.left = `${left}px`;
  panel.style.top = `${top}px`;
  panel.style.visibility = 'visible';

  const moveArea = (e) => {
    const box = area.getBoundingClientRect();
    const x = Math.min(Math.max(e.clientX - box.left, 0), box.width);
    const y = Math.min(Math.max(e.clientY - box.top, 0), box.height);
    cpState.s = Math.round((x / box.width) * 100);
    cpState.v = Math.round((1 - y / box.height) * 100);
    paintColorPanel();
  };

  const moveHue = (e) => {
    const box = hue.getBoundingClientRect();
    const x = Math.min(Math.max(e.clientX - box.left, 0), box.width);
    cpState.h = Math.round((x / box.width) * 360);
    paintColorPanel();
  };

  area.onpointerdown = (e) => {
    e.preventDefault();
    area.setPointerCapture(e.pointerId);
    moveArea(e);
    area.onpointermove = (ev) => { if (ev.buttons) moveArea(ev); };
  };
  area.onpointerup = () => { area.onpointermove = null; };

  hue.onpointerdown = (e) => {
    e.preventDefault();
    hue.setPointerCapture(e.pointerId);
    moveHue(e);
    hue.onpointermove = (ev) => { if (ev.buttons) moveHue(ev); };
  };
  hue.onpointerup = () => { hue.onpointermove = null; };

  Object.entries(rgbInputs).forEach(([key, el]) => {
    el.onchange = () => {
      const idx = { r: 0, g: 1, b: 2 }[key];
      const rgbNow = hsvToRgb(cpState.h, cpState.s, cpState.v);
      const arr = [rgbNow.r, rgbNow.g, rgbNow.b];
      arr[idx] = Math.max(0, Math.min(255, Number(el.value) || 0));
      cpState = rgbToHsv(arr[0], arr[1], arr[2]);
      paintColorPanel();
    };
  });

  eye.onclick = async () => {
    try {
      const result = await new window.EyeDropper().open();
      const picked = hexToRgb(result.sRGBHex);
      cpState = rgbToHsv(picked.r, picked.g, picked.b);
      paintColorPanel();
    } catch (err) { /* 用户取消 */ }
  };

  done.onclick = closeColorPanel;
}

function closeColorPanel() {
  if (colorPanel) colorPanel.panel.hidden = true;
  colorPanelInput = null;
  colorPanelSlot = null;
}

function placeColorPanel() {
  if (!colorPanel || colorPanel.panel.hidden || !colorPanelInput) return;
  const rect = colorPanelInput.getBoundingClientRect();
  const width = colorPanel.panel.offsetWidth;
  const height = colorPanel.panel.offsetHeight;
  const left = Math.min(Math.max(rect.left, 10), window.innerWidth - width - 10);
  let top = rect.bottom + 8;
  if (top + height > window.innerHeight - 10) top = Math.max(10, rect.top - height - 8);
  colorPanel.panel.style.left = `${left}px`;
  colorPanel.panel.style.top = `${top}px`;
}

function renderColors() {
  const wrap = $('colors');
  wrap.textContent = '';
  meta.colorSlots.forEach((slot) => {
    const item = document.createElement('div');
    item.className = 'color-item';

    const head = document.createElement('div');
    head.className = 'color-head';

    const input = document.createElement('input');
    input.type = 'color';
    input.value = state.colors[slot.id] || slot.default;
    input.className = 'color-picker';
    input.title = t('customColor');
    input.setAttribute('aria-label', `${pickLabel(slot)} · ${t('customColor')}`);

    const name = document.createElement('span');
    name.textContent = pickLabel(slot);

    const code = document.createElement('code');
    code.textContent = input.value;

    head.append(input, name, code);

    const swatches = document.createElement('div');
    swatches.className = 'swatches';
    const presets = paletteFor(slot.id, slot.default).slice(0, 8);
    presets.forEach((value) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'swatch';
      btn.dataset.value = value;
      btn.style.background = value;
      btn.title = value;
      btn.setAttribute('aria-pressed', String(
        (state.colors[slot.id] || slot.default).toLowerCase() === value.toLowerCase()
      ));
      btn.addEventListener('click', () => {
        state.colors[slot.id] = value;
        input.value = value;
        code.textContent = value;
        swatches.querySelectorAll('.swatch').forEach((el) => {
          el.setAttribute('aria-pressed', String(el.dataset.value.toLowerCase() === value.toLowerCase()));
        });
        scheduleRender();
      });
      swatches.appendChild(btn);
    });

    input.addEventListener('click', (e) => {
      e.preventDefault();
      openColorPanel(input, slot.id);
    });

    input.addEventListener('input', () => {
      state.colors[slot.id] = input.value;
      code.textContent = input.value;
      swatches.querySelectorAll('.swatch').forEach((el) => {
        el.setAttribute('aria-pressed', String(el.dataset.value.toLowerCase() === input.value.toLowerCase()));
      });
      scheduleRender();
    });

    item.append(head, swatches);
    wrap.appendChild(item);
  });
}

/* ---------- 下载 ---------- */

function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

function filename(ext) {
  const base = (state.seed || 'avatar').replace(/[\\/:*?"<>|\s]+/g, '-').slice(0, 32) || 'avatar';
  return `${base}-${ext}`;
}

async function downloadPng() {
  if (!lastSvg) return;
  const size = Number($('size').value) || 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const blob = new Blob([lastSvg], { type: 'image/svg+xml;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  try {
    const img = await new Promise((resolve, reject) => {
      const image = new Image();
      image.onload = () => resolve(image);
      image.onerror = reject;
      image.src = url;
    });
    ctx.drawImage(img, 0, 0, size, size);
    canvas.toBlob((png) => {
      if (png) {
        downloadBlob(png, filename('png'));
        toast(t('toastPng'));
      }
    }, 'image/png');
  } catch (err) {
    toast(t('toastPngFail'));
  } finally {
    URL.revokeObjectURL(url);
  }
}

function downloadSvg() {
  if (!lastSvg) return;
  downloadBlob(new Blob([lastSvg], { type: 'image/svg+xml;charset=utf-8' }), filename('svg'));
  toast(t('toastSvg'));
}

function copySvg() {
  if (!lastSvg) return;
  if (navigator.clipboard && window.isSecureContext) {
    navigator.clipboard.writeText(lastSvg).then(() => toast(t('toastCopySvg'))).catch(() => fallbackCopy(lastSvg));
  } else {
    fallbackCopy(lastSvg);
  }
}

const PALETTES = {
  hair: ['#000000', '#5B5BF0', '#E2603F', '#2FD0A5', '#8B5E3C', '#F4F2EE'],
  skin: ['#FFFFFF', '#FFE8D6', '#F3D2B3', '#E0B08C', '#C68642', '#8D5524'],
  clothes: ['#FFFFFF', '#5B5BF0', '#2FD0A5', '#E2603F', '#24263A', '#F2C14E'],
  bottom: ['#000000', '#3B4C7A', '#8B5E3C', '#E2603F', '#2FD0A5', '#24263A'],
  stroke: ['#000000', '#24263A', '#5B4B3A', '#5B5BF0', '#5C5C62', '#9D9DA3']
};

/* 后台可覆盖快捷配色：优先 /api/site 的 palettes，再回落内置 */
function paletteFor(slotId, fallback) {
  const p = siteInfo && siteInfo.palettes && siteInfo.palettes[slotId];
  if (Array.isArray(p) && p.length) return p;
  return PALETTES[slotId] || [fallback || '#000000'];
}

function pick(list) {
  return list[Math.floor(Math.random() * list.length)];
}

function randomSeed() {
  const pool = ['sakura', 'momo', 'kumo', 'haru', 'yuki', 'sora', 'rin', 'aki', 'nori', 'mika', 'taro', 'ume'];
  return `${pick(pool)}-${Math.random().toString(36).slice(2, 7)}`;
}

function shuffleAll() {
  state.seed = randomSeed();
  state.selections = {};
  state.colors = {};
  Object.keys(PALETTES).forEach((slot) => {
    if (meta.colorSlots.some((c) => c.id === slot)) state.colors[slot] = pick(paletteFor(slot));
  });
  syncControls();
  renderColors();
  syncGalleryHighlight();
  render();
}

/* ---------- 分享 ---------- */

function shareLink() {
  const data = {
    s: state.seed,
    p: state.selections,
    c: state.colors,
    b: state.transparent ? 'transparent' : state.background
  };
  const url = `${location.origin}${location.pathname}?c=${b64urlEncode(JSON.stringify(data))}`;
  if (navigator.clipboard && window.isSecureContext) {
    navigator.clipboard.writeText(url).then(() => toast(t('toastShare'))).catch(() => fallbackCopy(url));
  } else {
    fallbackCopy(url);
  }
}

function fallbackCopy(text) {
  const area = document.createElement('textarea');
  area.value = text;
  area.setAttribute('readonly', '');
  area.style.position = 'fixed';
  area.style.opacity = '0';
  document.body.appendChild(area);
  area.select();
  let ok = false;
  try { ok = document.execCommand('copy'); } catch (err) { ok = false; }
  area.remove();
  toast(ok ? '分享链接已复制' : text);
}

/* ---------- 默认头像墙 ---------- */

function syncGalleryHighlight() {
  document.querySelectorAll('.gallery-item').forEach((btn) => {
    btn.setAttribute('aria-pressed', String(btn.dataset.seed === state.seed));
  });
}

async function loadGallery() {
  const wrap = $('gallery');
  if (!wrap) return;
  try {
    const res = await fetch('/api/gallery');
    if (!res.ok) throw new Error('gallery');
    const list = await res.json();
    wrap.textContent = '';
    const gsec = document.querySelector('.gallery-section');
    if (gsec) gsec.hidden = list.length === 0;
    list.forEach((item) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'gallery-item';
      btn.dataset.seed = item.seed;
      btn.setAttribute('aria-pressed', String(item.seed === state.seed));

      const img = document.createElement('img');
      img.src = item.dataUri;
      img.alt = `${lang === 'en' ? 'Avatar' : '头像'} ${item.seed}`;
      img.loading = 'lazy';

      const name = document.createElement('span');
      name.textContent = item.seed;

      btn.append(img, name);
      btn.addEventListener('click', () => applyGallery(item.seed));
      wrap.appendChild(btn);
    });
  } catch (err) {
    wrap.textContent = '';
  }
}

function applyGallery(seed) {
  state.seed = seed;
  state.selections = {};
  state.colors = {};
  state.transparent = meta.defaults.background === 'transparent';
  state.background = state.transparent ? '#F6F5F4' : meta.defaults.background;
  syncControls();
  renderColors();
  syncGalleryHighlight();
  render();
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

/* ---------- 站点资讯（后台可自定义的标题等） ---------- */

function applySiteInfo() {
  if (!siteInfo) return;
  const pickText = (key) => {
    const v = siteInfo[key];
    return v ? (v[lang] || v.zh || v.en || '') : '';
  };
  const title = pickText('seoTitle');
  if (title) document.title = title;
  const desc = pickText('seoDesc');
  if (desc) {
    const m = document.querySelector('meta[name="description"]');
    if (m) m.setAttribute('content', desc);
  }
  const link = $('footer-link');
  if (link && /^https?:\/\//.test(siteInfo.footerUrl || '')) link.href = siteInfo.footerUrl;

  /* 导出尺寸下拉按后台配置重建，保留当前选择 */
  const sel = $('size');
  if (sel && siteInfo.exportSizes) {
    const list = String(siteInfo.exportSizes).split(',')
      .map((s) => Number.parseInt(s, 10))
      .filter((n) => Number.isFinite(n) && n > 0);
    if (list.length) {
      const cur = Number(sel.value);
      sel.textContent = '';
      list.forEach((n) => {
        const opt = document.createElement('option');
        opt.value = String(n);
        opt.textContent = `${n} px`;
        sel.appendChild(opt);
      });
      sel.value = String(list.includes(cur) ? cur : (list.includes(512) ? 512 : list[Math.floor(list.length / 2)]));
    }
  }

  /* 品牌图：logo 替换顶栏标记，favicon 替换站点图标 */
  const mark = document.querySelector('.brand-mark');
  if (mark && siteInfo.logoUrl) {
    mark.textContent = '';
    const img = document.createElement('img');
    img.src = siteInfo.logoUrl;
    img.alt = '';
    img.className = 'brand-logo';
    mark.appendChild(img);
  }
  if (siteInfo.faviconUrl) {
    const icon = document.querySelector('link[rel="icon"]');
    if (icon) icon.href = siteInfo.faviconUrl;
  }

  /* 头像墙数量设为 0 时整段隐藏 */
  const gsec = document.querySelector('.gallery-section');
  if (gsec && siteInfo.galleryCount === 0) gsec.hidden = true;
}

async function loadSite() {
  try {
    const res = await fetch('/api/site');
    if (!res.ok) return;
    const data = await res.json();
    siteInfo = data.info || null;
    if (!siteInfo) return;

    /* 后台默认值：仅在用户没有本地偏好 / URL 配置时套用 */
    if (!urlConfigured && !state.transparent && siteInfo.defaultBg) {
      state.background = hex(siteInfo.defaultBg, state.background);
    }
    if (!themeExplicit && ['system', 'light', 'dark'].includes(siteInfo.defaultTheme)) applyTheme(siteInfo.defaultTheme);

    applySiteInfo();
    applyI18n();
    if (meta) renderColors();
    syncControls();
    scheduleRender();

    if (!langExplicit && (siteInfo.defaultLang === 'en' || siteInfo.defaultLang === 'zh') && siteInfo.defaultLang !== lang) {
      applyLang(siteInfo.defaultLang);
    }
  } catch (err) { /* 接口不可用时保留内置文案 */ }
}

/* ---------- 支持区块（公众号 / 赞赏） ---------- */

const pickText = (obj) => (obj ? (lang === 'en' ? (obj.en || obj.zh) : (obj.zh || obj.en)) : '');

function renderSupport() {
  const wrap = $('support');
  const grid = $('support-grid');
  if (!wrap || !grid) return;
  if (!supportData || !supportData.enabled) {
    wrap.hidden = true;
    return;
  }
  wrap.hidden = false;
  $('support-title').textContent = pickText(supportData.title);
  $('support-sub').textContent = pickText(supportData.sub);
  grid.textContent = '';
  ['wechat', 'reward'].forEach((key) => {
    const item = supportData[key];
    if (!item || !item.url) return;
    const card = document.createElement('button');
    card.type = 'button';
    card.className = 'support-card';
    card.setAttribute('aria-label', pickText(item.label));

    const img = document.createElement('img');
    img.src = item.url;
    img.alt = pickText(item.label) || key;
    img.loading = 'lazy';

    const cap = document.createElement('span');
    cap.className = 'support-cap';
    cap.textContent = pickText(item.label);

    const tip = document.createElement('span');
    tip.className = 'support-tip';
    tip.textContent = t('supportTip');

    card.append(img, cap, tip);
    card.addEventListener('click', () => openLightbox(item.url, pickText(item.label)));
    grid.appendChild(card);
  });
}

async function loadSupport() {
  try {
    const res = await fetch('/api/support');
    if (!res.ok) return;
    supportData = await res.json();
    renderSupport();
  } catch (err) { /* 无支持内容时静默隐藏 */ }
}

function openLightbox(url, caption) {
  const box = $('lightbox');
  if (!box) return;
  $('lightbox-img').src = url;
  $('lightbox-cap').textContent = caption || '';
  box.hidden = false;
  document.body.style.overflow = 'hidden';
}

function closeLightbox() {
  const box = $('lightbox');
  if (!box || box.hidden) return;
  box.hidden = true;
  $('lightbox-img').removeAttribute('src');
  document.body.style.overflow = '';
}

function bindSupport() {
  const box = $('lightbox');
  if (!box) return;
  $('lightbox-close').addEventListener('click', closeLightbox);
  box.addEventListener('click', (e) => { if (e.target === box) closeLightbox(); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeLightbox(); });
}

/* ---------- 状态同步 ---------- */

function applyStateFromUrl() {
  const raw = new URLSearchParams(location.search).get('c');
  if (!raw) return false;
  try {
    const data = JSON.parse(b64urlDecode(raw));
    if (typeof data.s === 'string') state.seed = data.s.slice(0, 80);
    if (data.p && typeof data.p === 'object') {
      Object.entries(data.p).forEach(([slot, id]) => {
        if (typeof id === 'string') state.selections[slot] = id;
      });
    }
    if (data.c && typeof data.c === 'object') {
      Object.entries(data.c).forEach(([slot, value]) => {
        const v = hex(value, '');
        if (v) state.colors[slot] = v;
      });
    }
    if (data.b === 'transparent') state.transparent = true;
    else if (typeof data.b === 'string') state.background = hex(data.b, state.background);
    return true;
  } catch (err) { /* 忽略损坏的分享链接 */ }
  return false;
}

function syncControls() {
  $('seed').value = state.seed;
  $('bg').value = state.background;
  $('bg-none').checked = state.transparent;
  $('bg').disabled = state.transparent;
}

/* ---------- 事件绑定 ---------- */

function bind() {
  $('seed').addEventListener('input', (e) => {
    const pos = e.target.selectionStart;
    state.seed = e.target.value.replace(/[\u0000-\u001f\u007f]/g, '').slice(0, 80);
    e.target.value = state.seed;
    e.target.setSelectionRange(Math.min(pos, 80), Math.min(pos, 80));
    scheduleRender();
  });

  $('dice').addEventListener('click', () => {
    state.seed = randomSeed();
    $('seed').value = state.seed;
    syncGalleryHighlight();
    scheduleRender();
  });

  // 标签栏用事件委托，避免重建按钮后丢失监听
  $('tabs').addEventListener('click', (e) => {
    const btn = e.target.closest('.tab');
    if (!btn || !btn.dataset.group) return;
    if (btn.dataset.group === activeGroup) return;
    activeGroup = btn.dataset.group;
    renderTabs();
    renderParts();
  });

  $('theme-switch').addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-theme-mode]');
    if (btn) { themeExplicit = true; applyTheme(btn.dataset.themeMode); }
  });

  $('lang-switch').addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-lang]');
    if (btn) { langExplicit = true; applyLang(btn.dataset.lang); }
  });

  document.addEventListener('mousedown', (e) => {
    if (!colorPanel || colorPanel.panel.hidden) return;
    if (e.target.closest('.cp') || e.target.closest('.color-picker')) return;
    closeColorPanel();
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') closeColorPanel();
  });

  window.addEventListener('resize', placeColorPanel);
  window.addEventListener('scroll', placeColorPanel, true);

  $('shuffle-all').addEventListener('click', shuffleAll);
  $('copy-svg').addEventListener('click', copySvg);

  document.addEventListener('keydown', (e) => {
    const tag = (e.target.tagName || '').toLowerCase();
    if (tag === 'input' || tag === 'select' || tag === 'textarea' || e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.key.toLowerCase() === 'r') {
      e.preventDefault();
      shuffleAll();
    }
  });

  $('search').addEventListener('input', (e) => {
    keyword = e.target.value.trim();
    renderParts();
  });

  $('bg').addEventListener('input', (e) => {
    state.background = e.target.value;
    scheduleRender();
  });

  $('bg-none').addEventListener('change', (e) => {
    state.transparent = e.target.checked;
    $('bg').disabled = state.transparent;
    scheduleRender();
  });

  $('dl-png').addEventListener('click', downloadPng);
  $('dl-svg').addEventListener('click', downloadSvg);
  $('share').addEventListener('click', shareLink);

  $('reset').addEventListener('click', () => {
    state.seed = '';
    state.selections = {};
    state.colors = {};
    state.transparent = meta.defaults.background === 'transparent';
    state.background = state.transparent ? '#F6F5F4' : meta.defaults.background;
    keyword = '';
    $('search').value = '';
    history.replaceState(null, '', location.pathname);
    syncControls();
    renderColors();
    render();
  });
}

/* ---------- 启动 ---------- */

async function init() {
  initPrefs();
  try {
    const res = await fetch('/api/meta');
    if (!res.ok) throw new Error('meta');
    meta = await res.json();
  } catch (err) {
    $('loading').textContent = lang === 'en' ? 'Failed to load assets, please refresh' : '素材加载失败，请刷新页面';
    return;
  }

  allParts = [];
  meta.groups.forEach((group) => {
    group.parts.forEach((part) => {
      allParts.push({
        ...part,
        group: group.id,
        groupLabel: group.label,
        groupLabelEn: group.labelEn || group.label,
        rawName: part.rawName || part.id
      });
    });
  });

  const hasConfig = applyStateFromUrl();
  urlConfigured = hasConfig;
  if (!state.seed) {
    state.seed = `guest-${Math.random().toString(36).slice(2, 7)}`;
  }
  if (hasConfig) {
    state.background = hex(state.background, '#F6F5F4');
  } else {
    state.transparent = meta.defaults.background === 'transparent';
    state.background = state.transparent ? '#F6F5F4' : (meta.defaults.background || '#F6F5F4');
  }

  renderTabs();
  renderParts();
  renderColors();
  syncControls();
  bind();
  bindSupport();
  render();
  loadGallery();
  loadSupport();
  loadSite();
}

init();