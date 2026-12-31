'use strict';

/**
 * 管理后台与站点内容模块
 * - 账号：scrypt 口令哈希 + TOTP(RFC 6238) + 恢复码，全部使用 Node 内置 crypto
 * - 会话：内存 session + httpOnly Cookie，SameSite=Lax，写接口要求自定义头防 CSRF
 * - 内容：公众号二维码 / 赞赏码（base64 上传，校验类型与大小），落宿主挂载卷
 * - 持久化：admin.json / site.json 与 uploads/ 均写入 DATA_DIR（容器内 /app/data）
 */

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import express from 'express';
import QRCode from 'qrcode-generator';

/* ---------- 常量 ---------- */

const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const SESSION_TTL = 8 * 60 * 60 * 1000;   // 会话 8 小时
const PENDING_TTL = 5 * 60 * 1000;        // 登录待验证 5 分钟
const RL_MAX = 8;                          // 连续失败阈值
const RL_LOCK = 15 * 60 * 1000;           // 锁定 15 分钟
const TOTP_PERIOD = 30;
const TOTP_DIGITS = 6;
const TOTP_WINDOW = 1;                     // ±1 时间窗
const MAX_UPLOAD = 5 * 1024 * 1024;        // 单图 5MB

const MIME_EXT = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/webp': 'webp',
  'image/gif': 'gif'
};
const KINDS = ['wechat', 'reward', 'logo', 'favicon'];

const ISSUER = '知夏IT头像社';

/* 前台快捷配色默认值（后台可覆盖） */
const DEFAULT_PALETTES = {
  hair: ['#000000', '#5B5BF0', '#E2603F', '#2FD0A5', '#8B5E3C', '#F4F2EE'],
  skin: ['#FFFFFF', '#FFE8D6', '#F3D2B3', '#E0B08C', '#C68642', '#8D5524'],
  clothes: ['#FFFFFF', '#5B5BF0', '#2FD0A5', '#E2603F', '#24263A', '#F2C14E'],
  bottom: ['#000000', '#3B4C7A', '#8B5E3C', '#E2603F', '#2FD0A5', '#24263A'],
  stroke: ['#000000', '#24263A', '#5B4B3A', '#5B5BF0', '#5C5C62', '#9D9DA3']
};
const PALETTE_SLOTS = Object.keys(DEFAULT_PALETTES);

const DEFAULT_TEXT = {
  title: { zh: '支持知夏IT', en: 'Support ZhiXia IT' },
  sub: { zh: '扫码关注公众号，或请作者喝杯咖啡', en: 'Follow us on WeChat, or buy the author a coffee' },
  wechatLabel: { zh: '微信公众号', en: 'WeChat Official' },
  rewardLabel: { zh: '赞赏支持', en: 'Buy me a coffee' }
};

/* 站点资讯：前台标题、功能默认值等，均可在后台自定义（文案中英各一份） */
const DEFAULT_INFO = {
  siteName: { zh: '知夏IT头像社', en: '知夏IT头像社' },
  brandSub: { zh: 'ZHIXIA IT AVATAR CLUB', en: 'ZHIXIA IT AVATAR CLUB' },
  kicker: { zh: '自建头像工坊 · 本地渲染', en: 'Avatar studio · rendered locally' },
  hero1: { zh: '给每个 ID', en: 'Every ID' },
  hero2: { zh: '一张自己的脸', en: 'gets its own face' },
  lede: { zh: '同一种子，永远同一个头像。86 个部件全部开放，随取随存。', en: 'Same seed, same avatar. All 86 parts unlocked, save anytime.' },
  hint: { zh: '渲染在本地完成，不上传任何内容。', en: 'Rendered locally, nothing is uploaded.' },
  galleryTitle: { zh: '挑一个现成的', en: 'Pick one to start' },
  gallerySub: { zh: '10 个默认头像，点一下就能接着改', en: '10 fresh avatars every reload' },
  footerPrefix: { zh: 'Powered By', en: 'Powered By' },
  footerText: { zh: '@知夏IT', en: '@知夏IT' },
  footerUrl: 'https://zxit.top',
  seoTitle: { zh: '知夏IT头像社', en: 'Zhixia IT Avatar Club' },
  seoDesc: {
    zh: '知夏IT头像社：输入一个种子即可生成头像，86 个部件全部开放，自由搭配发型、上衣、下装、眼镜与配饰，本地渲染，导出 PNG / SVG。',
    en: 'Zhixia IT Avatar Club: type any seed to generate an avatar. All 86 parts unlocked, rendered locally, export PNG / SVG.'
  },
  galleryCount: 10,
  exportSizes: '256,512,1024',
  defaultTheme: 'system',
  defaultLang: 'zh',
  defaultBg: '#F6F5F4',
  palettes: JSON.parse(JSON.stringify(DEFAULT_PALETTES))
};
const INFO_PAIRS = ['siteName', 'brandSub', 'kicker', 'hero1', 'hero2', 'hint', 'galleryTitle', 'gallerySub', 'footerPrefix', 'footerText', 'seoTitle'];
const INFO_LONG = ['lede', 'seoDesc'];

/* ---------- 资讯字段校验 ---------- */

const HEX_RE = /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/;

function normCount(v) {
  const n = Number.parseInt(v, 10);
  return Number.isFinite(n) ? Math.min(40, Math.max(0, n)) : DEFAULT_INFO.galleryCount;
}
function normSizes(v) {
  const list = [...new Set(String(v ?? '').split(/[,\s]+/).map((s) => Number.parseInt(s, 10))
    .filter((n) => Number.isFinite(n) && n >= 64 && n <= 4096))].sort((a, b) => a - b).slice(0, 6);
  return list.length ? list.join(',') : DEFAULT_INFO.exportSizes;
}
function normEnum(v, allowed, fallback) {
  return allowed.includes(v) ? v : fallback;
}
function normBg(v) {
  const s = String(v ?? '').trim();
  return HEX_RE.test(s) ? s : DEFAULT_INFO.defaultBg;
}
function normPalette(v, slot) {
  const raw = Array.isArray(v) ? v : String(v ?? '').split(/[,\s]+/);
  const list = [...new Set(raw.map((x) => String(x).trim()).filter((x) => HEX_RE.test(x)))];
  return list.length ? list.slice(0, 8) : DEFAULT_PALETTES[slot];
}

/* ---------- 工具：base32 / TOTP ---------- */

function b32Encode(buf) {
  let bits = 0, value = 0, out = '';
  for (const b of buf) {
    value = (value << 8) | b; bits += 8;
    while (bits >= 5) { out += B32[(value >>> (bits - 5)) & 31]; bits -= 5; }
  }
  if (bits > 0) out += B32[(value << (5 - bits)) & 31];
  return out;
}

function b32Decode(input) {
  let bits = 0, value = 0;
  const out = [];
  for (const ch of String(input).toUpperCase().replace(/=+$/, '').replace(/\s/g, '')) {
    const idx = B32.indexOf(ch);
    if (idx === -1) return null;
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) { out.push((value >>> (bits - 8)) & 0xff); bits -= 8; }
  }
  return Buffer.from(out);
}

function genSecret() {
  return b32Encode(crypto.randomBytes(20)); // 160 bit，符合 RFC 4226 推荐
}

function totpCode(secretB32, ms = Date.now()) {
  const key = b32Decode(secretB32);
  if (!key || !key.length) return '';
  const counter = Math.floor(ms / 1000 / TOTP_PERIOD);
  const buf = Buffer.alloc(8);
  let c = counter;
  for (let i = 7; i >= 0; i--) { buf[i] = c & 0xff; c = Math.floor(c / 256); }
  const hmac = crypto.createHmac('sha1', key).update(buf).digest();
  const off = hmac[hmac.length - 1] & 0x0f;
  const bin = ((hmac[off] & 0x7f) << 24) | (hmac[off + 1] << 16) | (hmac[off + 2] << 8) | hmac[off + 3];
  return String(bin % 10 ** TOTP_DIGITS).padStart(TOTP_DIGITS, '0');
}

function safeEqual(a, b) {
  const ab = Buffer.from(String(a));
  const bb = Buffer.from(String(b));
  if (ab.length !== bb.length) return false;
  return crypto.timingSafeEqual(ab, bb);
}

function verifyTotp(secretB32, code, now = Date.now()) {
  if (typeof code !== 'string' || !new RegExp(`^\\d{${TOTP_DIGITS}}$`).test(code)) return false;
  for (let w = -TOTP_WINDOW; w <= TOTP_WINDOW; w++) {
    if (safeEqual(totpCode(secretB32, now + w * TOTP_PERIOD * 1000), code)) return true;
  }
  return false;
}

function otpauthUri(label, secret, issuer = ISSUER) {
  const labelEnc = encodeURIComponent(label);
  const issuerEnc = encodeURIComponent(issuer || ISSUER);
  return `otpauth://totp/${labelEnc}?secret=${secret}&issuer=${issuerEnc}&algorithm=SHA1&digits=${TOTP_DIGITS}&period=${TOTP_PERIOD}`;
}

function qrSvg(data) {
  const qr = QRCode(0, 'M');
  qr.addData(data);
  qr.make();
  return qr.createSvgTag({ cellSize: 4, margin: 2, scalable: true });
}

/* ---------- 工具：口令 / 恢复码 ---------- */

function hashPassword(password, saltHex) {
  const salt = Buffer.from(saltHex, 'hex');
  return crypto.scryptSync(password, salt, 64, { N: 16384, r: 8, p: 1, maxmem: 64 * 1024 * 1024 }).toString('hex');
}

function verifyPassword(password, saltHex, hashHex) {
  if (typeof password !== 'string' || !saltHex || !hashHex) return false;
  let calc;
  try { calc = hashPassword(password, saltHex); } catch (err) { return false; }
  return safeEqual(calc, hashHex);
}

function genRecoveryCodes(n = 8) {
  const plain = [];
  const hashes = [];
  for (let i = 0; i < n; i++) {
    const raw = crypto.randomBytes(5).toString('hex').toUpperCase();
    plain.push(`${raw.slice(0, 5)}-${raw.slice(5)}`);
    hashes.push({ hash: sha256(raw), used: false });
  }
  return { plain, hashes };
}

function sha256(text) {
  return crypto.createHash('sha256').update(String(text)).digest('hex');
}

/* ---------- 工具：文件 / Cookie / IP ---------- */

function readJson(file, fallback) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch (err) { return fallback; }
}

function writeJson(file, obj, mode) {
  const tmp = `${file}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(obj, null, 2));
  if (mode) { try { fs.chmodSync(tmp, mode); } catch (err) {} }
  fs.renameSync(tmp, file);
}

function readCookie(req, name) {
  const header = req.headers.cookie || '';
  for (const part of header.split(/;\s*/)) {
    const i = part.indexOf('=');
    if (i > 0 && part.slice(0, i) === name) {
      try { return decodeURIComponent(part.slice(i + 1)); } catch (err) { return null; }
    }
  }
  return null;
}

function clientIp(req) {
  const fwd = req.headers['x-forwarded-for'];
  if (typeof fwd === 'string' && fwd) return fwd.split(',')[0].trim();
  return req.ip || req.socket?.remoteAddress || 'unknown';
}

function parseDataUrl(dataUrl) {
  if (typeof dataUrl !== 'string') return null;
  const m = /^data:([a-z0-9.+-]+\/[a-z0-9.+-]+)(?:;[a-z0-9=,-]+)*;base64,([A-Za-z0-9+/=]+)$/i.exec(dataUrl.trim());
  if (!m) return null;
  return { mime: m[1].toLowerCase(), buffer: Buffer.from(m[2], 'base64') };
}

function sniffMime(buf) {
  if (buf.length >= 8 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) return 'image/png';
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'image/jpeg';
  if (buf.length >= 6 && buf.slice(0, 4).toString('ascii') === 'GIF8') return 'image/gif';
  if (buf.length >= 12 && buf.slice(0, 4).toString('ascii') === 'RIFF' && buf.slice(8, 12).toString('ascii') === 'WEBP') return 'image/webp';
  return null;
}

/* ---------- 主挂载 ---------- */

export function mountAdmin(app, options) {
  const dataDir = options.dataDir;
  const publicDir = options.publicDir;
  const uploadsDir = path.join(dataDir, 'uploads');
  const adminFile = path.join(dataDir, 'admin.json');
  const siteFile = path.join(dataDir, 'site.json');

  fs.mkdirSync(uploadsDir, { recursive: true });

  /* 内存态 */
  const sessions = new Map();   // sid -> { exp, ip }
  const pending = new Map();    // token -> { username, exp }
  const rate = new Map();       // key -> { count, until }

  function rlAllowed(key) {
    const r = rate.get(key);
    if (r && r.until && r.until > Date.now()) return false;
    return true;
  }
  function rlFail(key) {
    const now = Date.now();
    let r = rate.get(key);
    if (!r || (r.until && r.until < now)) r = { count: 0, until: 0 };
    r.count += 1;
    if (r.count >= RL_MAX) { r.until = now + RL_LOCK; r.count = 0; }
    rate.set(key, r);
  }
  function rlReset(key) { rate.delete(key); }

  function loadAdmin() { return readJson(adminFile, null); }
  function saveAdmin(a) { writeJson(adminFile, a, 0o600); }

  function loadSite() {
    const s = readJson(siteFile, null);
    if (!s) {
      const fresh = { enabled: true, text: JSON.parse(JSON.stringify(DEFAULT_TEXT)), info: JSON.parse(JSON.stringify(DEFAULT_INFO)) };
      for (const k of KINDS) fresh[k] = { file: null, updated: 0 };
      return fresh;
    }
    s.text = Object.assign(JSON.parse(JSON.stringify(DEFAULT_TEXT)), s.text || {});
    s.info = mergeInfo(s.info);
    for (const k of KINDS) s[k] = s[k] || { file: null, updated: 0 };
    if (typeof s.enabled !== 'boolean') s.enabled = true;
    return s;
  }
  function saveSite(s) { writeJson(siteFile, s); }

  /* 资讯合并：空值/非法值回落默认，保证前台永远有文案与合理配置 */
  function mergeInfo(input) {
    const out = JSON.parse(JSON.stringify(DEFAULT_INFO));
    const src = input && typeof input === 'object' ? input : {};
    for (const key of INFO_PAIRS.concat(INFO_LONG)) {
      const v = src[key];
      if (v && typeof v === 'object') {
        const zh = String(v.zh ?? '').trim();
        const en = String(v.en ?? '').trim();
        if (zh) out[key].zh = zh;
        if (en) out[key].en = en;
      }
    }
    const url = String(src.footerUrl || '').trim();
    if (/^https?:\/\/\S{1,300}$/.test(url)) out.footerUrl = url;
    out.galleryCount = normCount(src.galleryCount);
    out.exportSizes = normSizes(src.exportSizes);
    out.defaultTheme = normEnum(src.defaultTheme, ['system', 'light', 'dark'], DEFAULT_INFO.defaultTheme);
    out.defaultLang = normEnum(src.defaultLang, ['zh', 'en'], DEFAULT_INFO.defaultLang);
    out.defaultBg = normBg(src.defaultBg);
    const pal = src.palettes && typeof src.palettes === 'object' ? src.palettes : {};
    for (const slot of PALETTE_SLOTS) out.palettes[slot] = normPalette(pal[slot], slot);
    return out;
  }

  function isInitialized() {
    const a = loadAdmin();
    return Boolean(a && a.totpBound);
  }

  function getSession(req) {
    const sid = readCookie(req, 'tx_sid');
    if (!sid) return null;
    const s = sessions.get(sid);
    if (!s) return null;
    if (s.exp < Date.now()) { sessions.delete(sid); return null; }
    return { sid, ...s };
  }

  function requireAdmin(req, res, next) {
    const s = getSession(req);
    if (!s) return res.status(401).json({ error: '未登录或会话已过期' });
    if (req.headers['x-touxiang-admin'] !== '1') {
      return res.status(403).json({ error: '非法请求来源' });
    }
    req.adminSession = s;
    next();
  }

  function sendSessionCookie(res, sid) {
    res.setHeader('Set-Cookie', `tx_sid=${sid}; HttpOnly; Path=/; SameSite=Lax; Max-Age=${Math.floor(SESSION_TTL / 1000)}`);
  }
  function clearSessionCookie(res) {
    res.setHeader('Set-Cookie', 'tx_sid=; HttpOnly; Path=/; SameSite=Lax; Max-Age=0');
  }

  /* 周期清理过期条目，避免内存无限增长 */
  const cleaner = setInterval(() => {
    const now = Date.now();
    for (const [k, v] of sessions) if (v.exp < now) sessions.delete(k);
    for (const [k, v] of pending) if (v.exp < now) pending.delete(k);
    for (const [k, v] of rate) if (v.until && v.until < now) rate.delete(k);
  }, 10 * 60 * 1000);
  cleaner.unref?.();

  /* ---------- 路由 ---------- */

  const router = express.Router();
  router.use(express.json({ limit: '3mb' }));

  /* 后台页面 */
  router.get('/admin', (req, res) => {
    res.set('Cache-Control', 'no-store');
    res.sendFile(path.join(publicDir, 'admin.html'));
  });

  /* 状态 */
  router.get('/api/admin/status', (req, res) => {
    res.set('Cache-Control', 'no-store');
    const a = loadAdmin();
    res.json({
      accountExists: Boolean(a),
      initialized: Boolean(a && a.totpBound),
      loggedIn: Boolean(getSession(req))
    });
  });

  /* 初始化向导 步骤1：设账号，返回二维码 */
  router.post('/api/admin/setup', (req, res) => {
    if (isInitialized()) return res.status(409).json({ error: '系统已初始化' });
    const ip = clientIp(req);
    if (!rlAllowed('setup:' + ip)) return res.status(429).json({ error: '尝试过于频繁，请稍后再试' });

    const username = String(req.body?.username || '').trim();
    const password = String(req.body?.password || '');
    if (!/^[A-Za-z0-9_.-]{3,32}$/.test(username)) {
      return res.status(400).json({ error: '用户名需为 3-32 位字母、数字或 _ . -' });
    }
    if (password.length < 8 || password.length > 128) {
      return res.status(400).json({ error: '密码长度需在 8-128 位之间' });
    }

    const salt = crypto.randomBytes(16).toString('hex');
    const secret = genSecret();
    const admin = {
      username,
      salt,
      pwHash: hashPassword(password, salt),
      totpSecret: secret,
      totpBound: false,
      totpEnabled: true,
      recovery: [],
      createdAt: Date.now()
    };
    saveAdmin(admin);
    const uri = otpauthUri(username, secret, loadSite().info.siteName.zh);
    res.json({ secret, otpauthUri: uri, qr: qrSvg(uri) });
  });

  /* 初始化向导 步骤2：验证动态码，激活并返回恢复码 */
  router.post('/api/admin/setup/verify', (req, res) => {
    const admin = loadAdmin();
    if (!admin || admin.totpBound) return res.status(409).json({ error: '当前状态不可执行该操作' });
    const ip = clientIp(req);
    if (!rlAllowed('setupv:' + ip)) return res.status(429).json({ error: '尝试过于频繁，请稍后再试' });
    if (!verifyTotp(admin.totpSecret, String(req.body?.code || '').trim())) {
      rlFail('setupv:' + ip);
      return res.status(401).json({ error: '动态码不正确' });
    }
    const { plain, hashes } = genRecoveryCodes();
    admin.totpBound = true;
    admin.totpEnabled = true;
    admin.recovery = hashes;
    delete admin.pendingReset;
    saveAdmin(admin);
    rlReset('setupv:' + ip);
    // 初始化成功后直接建立会话，免二次登录
    const sid = crypto.randomBytes(24).toString('hex');
    sessions.set(sid, { exp: Date.now() + SESSION_TTL, ip });
    sendSessionCookie(res, sid);
    res.json({ ok: true, loggedIn: true, recoveryCodes: plain });
  });

  /* 初始化向导：暂不启用 2FA（之后可在后台「账号」卡片随时开启） */
  router.post('/api/admin/setup/skip', (req, res) => {
    const admin = loadAdmin();
    if (!admin || admin.totpBound) return res.status(409).json({ error: '当前状态不可执行该操作' });
    const ip = clientIp(req);
    if (!rlAllowed('setupskip:' + ip)) return res.status(429).json({ error: '尝试过于频繁，请稍后再试' });
    admin.totpBound = true;
    admin.totpEnabled = false;
    delete admin.pendingSecret;
    saveAdmin(admin);
    const sid = crypto.randomBytes(24).toString('hex');
    sessions.set(sid, { exp: Date.now() + SESSION_TTL, ip });
    sendSessionCookie(res, sid);
    res.json({ ok: true, loggedIn: true });
  });

  /* 登录 步骤1：账号密码 */
  router.post('/api/admin/login', (req, res) => {
    if (!isInitialized()) return res.status(409).json({ error: '系统尚未初始化' });
    const ip = clientIp(req);
    if (!rlAllowed('login:' + ip)) return res.status(429).json({ error: '尝试过于频繁，已被临时锁定，请稍后再试' });

    const admin = loadAdmin();
    const username = String(req.body?.username || '').trim();
    const password = String(req.body?.password || '');
    if (!admin || username !== admin.username || !verifyPassword(password, admin.salt, admin.pwHash)) {
      rlFail('login:' + ip);
      return res.status(401).json({ error: '用户名或密码错误' });
    }
    /* 2FA 已关闭：密码验证通过直接建立会话 */
    if (admin.totpEnabled === false) {
      rlReset('login:' + ip);
      const sid = crypto.randomBytes(24).toString('hex');
      sessions.set(sid, { exp: Date.now() + SESSION_TTL, ip });
      sendSessionCookie(res, sid);
      return res.json({ stage: 'done', loggedIn: true });
    }
    const token = crypto.randomBytes(20).toString('hex');
    pending.set(token, { username, exp: Date.now() + PENDING_TTL });
    res.json({ stage: 'totp', pendingToken: token });
  });

  /* 登录 步骤2：动态码 / 恢复码 */
  router.post('/api/admin/verify', (req, res) => {
    const ip = clientIp(req);
    if (!rlAllowed('verify:' + ip)) return res.status(429).json({ error: '尝试过于频繁，请稍后再试' });
    const token = String(req.body?.pendingToken || '');
    const p = pending.get(token);
    if (!p || p.exp < Date.now()) return res.status(400).json({ error: '验证会话已失效，请重新登录' });

    const admin = loadAdmin();
    if (!admin) return res.status(409).json({ error: '系统尚未初始化' });
    const code = String(req.body?.code || '').trim();
    let ok = verifyTotp(admin.totpSecret, code);
    let usedRecovery = null;

    if (!ok) {
      const norm = code.replace(/\s/g, '').toUpperCase();
      const hit = (admin.recovery || []).find((r) => !r.used && safeEqual(sha256(norm.replace(/-/g, '')), r.hash));
      if (hit) { hit.used = true; usedRecovery = norm; ok = true; saveAdmin(admin); }
    }

    if (!ok) {
      rlFail('verify:' + ip);
      return res.status(401).json({ error: '动态码或恢复码不正确' });
    }

    pending.delete(token);
    rlReset('verify:' + ip);
    const sid = crypto.randomBytes(24).toString('hex');
    sessions.set(sid, { exp: Date.now() + SESSION_TTL, ip });
    sendSessionCookie(res, sid);
    res.json({ ok: true, usedRecovery: Boolean(usedRecovery) });
  });

  /* 登出 */
  router.post('/api/admin/logout', (req, res) => {
    const s = getSession(req);
    if (s) sessions.delete(s.sid);
    clearSessionCookie(res);
    res.json({ ok: true });
  });

  /* 内容读取（后台） */
  router.get('/api/admin/content', requireAdmin, (req, res) => {
    const site = loadSite();
    const admin = loadAdmin();
    const images = {};
    for (const kind of KINDS) {
      images[kind] = {
        exists: Boolean(site[kind].file),
        updated: site[kind].updated,
        url: site[kind].file ? `/uploads/${site[kind].file}?v=${site[kind].updated}` : null
      };
    }
    res.json({
      account: { username: admin.username, createdAt: admin.createdAt, totpEnabled: admin.totpEnabled !== false },
      site: Object.assign(images, { text: site.text, info: site.info, enabled: site.enabled })
    });
  });

  /* 上传二维码 / 赞赏码 */
  router.post('/api/admin/upload', requireAdmin, (req, res) => {
    const kind = String(req.body?.kind || '');
    if (!KINDS.includes(kind)) return res.status(400).json({ error: '未知的上传类型' });
    const parsed = parseDataUrl(req.body?.dataUrl);
    if (!parsed) return res.status(400).json({ error: '图片数据格式不正确' });
    if (parsed.buffer.length > MAX_UPLOAD) return res.status(413).json({ error: '图片超过 5MB 限制' });

    const real = sniffMime(parsed.buffer);
    if (!real || !MIME_EXT[real]) return res.status(400).json({ error: '仅支持 PNG / JPEG / WebP / GIF 图片' });
    if (parsed.mime !== 'image/jpeg' && parsed.mime !== real) {
      return res.status(400).json({ error: '图片声明类型与实际内容不符' });
    }

    const site = loadSite();
    const ext = MIME_EXT[real];
    const filename = `${kind}.${ext}`;
    const target = path.join(uploadsDir, filename);

    // 删除旧的（扩展名可能变化）
    if (site[kind].file && site[kind].file !== filename) {
      try { fs.unlinkSync(path.join(uploadsDir, site[kind].file)); } catch (err) {}
    }
    fs.writeFileSync(target, parsed.buffer);
    site[kind] = { file: filename, updated: Date.now() };
    saveSite(site);
    res.json({ ok: true, kind, url: `/uploads/${filename}?v=${site[kind].updated}` });
  });

  /* 删除图片 */
  router.post('/api/admin/remove', requireAdmin, (req, res) => {
    const kind = String(req.body?.kind || '');
    if (!KINDS.includes(kind)) return res.status(400).json({ error: '未知的类型' });
    const site = loadSite();
    if (site[kind].file) {
      try { fs.unlinkSync(path.join(uploadsDir, site[kind].file)); } catch (err) {}
    }
    site[kind] = { file: null, updated: Date.now() };
    saveSite(site);
    res.json({ ok: true });
  });

  /* 保存文案 / 站点资讯与开关 */
  router.post('/api/admin/text', requireAdmin, (req, res) => {
    const site = loadSite();
    if (typeof req.body?.enabled === 'boolean') site.enabled = req.body.enabled;
    const text = req.body?.text;
    if (text && typeof text === 'object') {
      for (const key of Object.keys(DEFAULT_TEXT)) {
        if (text[key] && typeof text[key] === 'object') {
          site.text[key] = {
            zh: String(text[key].zh ?? site.text[key].zh).slice(0, 80),
            en: String(text[key].en ?? site.text[key].en).slice(0, 120)
          };
        }
      }
    }
    const info = req.body?.info;
    if (info && typeof info === 'object') {
      for (const key of INFO_PAIRS.concat(INFO_LONG)) {
        const v = info[key];
        if (v && typeof v === 'object') {
          const long = INFO_LONG.includes(key);
          const zh = String(v.zh ?? '').trim().slice(0, long ? 220 : 60);
          const en = String(v.en ?? '').trim().slice(0, long ? 220 : 120);
          site.info[key] = { zh: zh || DEFAULT_INFO[key].zh, en: en || DEFAULT_INFO[key].en };
        }
      }
      if (typeof info.footerUrl === 'string') {
        const u = info.footerUrl.trim().slice(0, 300);
        site.info.footerUrl = /^https?:\/\/\S+$/i.test(u) ? u : DEFAULT_INFO.footerUrl;
      }
      if ('galleryCount' in info) site.info.galleryCount = normCount(info.galleryCount);
      if ('exportSizes' in info) site.info.exportSizes = normSizes(info.exportSizes);
      if ('defaultTheme' in info) site.info.defaultTheme = normEnum(info.defaultTheme, ['system', 'light', 'dark'], DEFAULT_INFO.defaultTheme);
      if ('defaultLang' in info) site.info.defaultLang = normEnum(info.defaultLang, ['zh', 'en'], DEFAULT_INFO.defaultLang);
      if ('defaultBg' in info) site.info.defaultBg = normBg(info.defaultBg);
      if (info.palettes && typeof info.palettes === 'object') {
        for (const slot of PALETTE_SLOTS) site.info.palettes[slot] = normPalette(info.palettes[slot], slot);
      }
    }
    saveSite(site);
    res.json({ ok: true, text: site.text, info: site.info, enabled: site.enabled });
  });

  /* 重置 2FA（需已登录）：生成待确认新密钥，旧密钥确认前仍有效 */
  router.post('/api/admin/reset-2fa', requireAdmin, (req, res) => {
    const admin = loadAdmin();
    const secret = genSecret();
    admin.pendingSecret = secret;
    saveAdmin(admin);
    const uri = otpauthUri(admin.username, secret, loadSite().info.siteName.zh);
    res.json({ secret, otpauthUri: uri, qr: qrSvg(uri) });
  });

  /* 确认更换 2FA：验证新动态码后正式切换并重置恢复码 */
  router.post('/api/admin/reset-2fa/verify', requireAdmin, (req, res) => {
    const admin = loadAdmin();
    if (!admin.pendingSecret) return res.status(400).json({ error: '没有进行中的重置操作' });
    if (!verifyTotp(admin.pendingSecret, String(req.body?.code || '').trim())) {
      return res.status(401).json({ error: '动态码不正确' });
    }
    admin.totpSecret = admin.pendingSecret;
    delete admin.pendingSecret;
    admin.totpEnabled = true;   /* 确认绑定即视为开启 2FA */
    const { plain, hashes } = genRecoveryCodes();
    admin.recovery = hashes;
    saveAdmin(admin);
    res.json({ ok: true, recoveryCodes: plain });
  });

  /* 关闭 2FA：需已登录 + 当前密码确认；密钥与恢复码保留，随时可再开启 */
  router.post('/api/admin/2fa/disable', requireAdmin, (req, res) => {
    const admin = loadAdmin();
    const ip = clientIp(req);
    if (!rlAllowed('2faoff:' + ip)) return res.status(429).json({ error: '尝试过于频繁，请稍后再试' });
    if (!verifyPassword(String(req.body?.password || ''), admin.salt, admin.pwHash)) {
      rlFail('2faoff:' + ip);
      return res.status(401).json({ error: '密码不正确' });
    }
    admin.totpEnabled = false;
    delete admin.pendingSecret;
    saveAdmin(admin);
    res.json({ ok: true, totpEnabled: false });
  });

  /* 前台公开：站点资讯（标题等文案 + 品牌图地址） */
  const supportRouter = express.Router();
  supportRouter.get('/api/site', (req, res) => {
    const site = loadSite();
    const info = site.info;
    if (site.logo.file) info.logoUrl = `/uploads/${site.logo.file}?v=${site.logo.updated}`;
    if (site.favicon.file) info.faviconUrl = `/uploads/${site.favicon.file}?v=${site.favicon.updated}`;
    res.set('Cache-Control', 'no-store');
    res.json({ info });
  });
  supportRouter.get('/api/support', (req, res) => {
    const site = loadSite();
    const hasWechat = Boolean(site.wechat.file);
    const hasReward = Boolean(site.reward.file);
    res.set('Cache-Control', 'no-store');
    res.json({
      enabled: site.enabled && (hasWechat || hasReward),
      wechat: hasWechat ? { url: `/uploads/${site.wechat.file}?v=${site.wechat.updated}`, label: site.text.wechatLabel } : null,
      reward: hasReward ? { url: `/uploads/${site.reward.file}?v=${site.reward.updated}`, label: site.text.rewardLabel } : null,
      title: site.text.title,
      sub: site.text.sub
    });
  });

  app.use(supportRouter);
  app.use(router);
  app.use('/uploads', express.static(uploadsDir, {
    index: false,
    fallthrough: false,
    maxAge: '1d',
    setHeaders(res) { res.setHeader('Cache-Control', 'public, max-age=86400'); }
  }));

  return {
    stop() { clearInterval(cleaner); },
    getGalleryCount() { return loadSite().info.galleryCount; }
  };
}
