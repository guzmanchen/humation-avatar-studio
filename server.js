import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import compression from 'compression';
import { createAvatar, getPartsForUiGroup, createPartPreview } from '@humation/core';
import { humation1 } from '@humation/assets-humation-1';
import { mountAdmin } from './admin.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const app = express();
const PORT = Number(process.env.PORT || 8120);
const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, 'data');
const manifest = humation1;
const MAX_SEED = 80;
const APP_VERSION = JSON.parse(fs.readFileSync(path.join(__dirname, 'package.json'), 'utf8')).version;

/* ---------- 中文文案 ---------- */

const GROUP_LABELS = {
  head: '发型',
  body: '上衣',
  bottom: '下装',
  glasses: '眼镜',
  item: '配饰'
};
const GROUP_ORDER = ['head', 'body', 'bottom', 'glasses', 'item'];

const GROUP_LABELS_EN = {
  head: 'Hair',
  body: 'Top',
  bottom: 'Bottom',
  glasses: 'Glasses',
  item: 'Accessories'
};

const COLOR_LABELS_EN = {
  hair: 'Hair',
  skin: 'Skin',
  clothes: 'Clothes',
  bottom: 'Bottom',
  stroke: 'Outline'
};

const COLOR_LABELS = {
  hair: '发色',
  skin: '肤色',
  clothes: '衣服',
  bottom: '下装',
  stroke: '描边'
};

const PART_LABELS = {
  // 下装
  'wide-pants': '阔腿裤', 'tapered-pants': '锥形裤', culottes: '裙裤', 'long-skirt': '长裙',
  'mini-skirt': '短裙', 'midi-skirt': '中长裙', 'flared-skirt': '喇叭裙', 'cropped-pants': '九分裤',
  // 上衣
  'cropped-shirt': '露脐上衣', 'tank-top': '背心', 'drape-tee': '垂感 T 恤', polo: '保罗衫',
  tee: 'T 恤', shirt: '衬衫', jacket: '夹克', hoodie: '连帽衫',
  // 发型
  'fluffy-bob': '蓬松波波头', 'round-bob': '圆波波头', short: '短发', 'curly-short': '短卷发',
  'short-bangs': '齐刘海短发', 'side-swept-short': '侧分短发', 'messy-short': '凌乱短发',
  'wavy-medium': '中长卷发', 'flipped-long': '外翘长发', lob: '锁骨发', 'long-straight': '长直发',
  'side-swept-lob': '侧分锁骨发', 'blunt-bob': '齐平波波头', bun: '丸子头', 'low-side-bun': '低侧丸子头',
  'low-twin-buns': '低双丸子', ponytail: '马尾', 'low-ponytail': '低马尾', 'low-twin-tails': '低双马尾',
  braids: '麻花辫', 'blunt-long': '齐平长发', 'side-swept-long': '侧分长发', 'wavy-long': '长卷发',
  'curly-long': '长卷卷发',
  // 配饰
  none: '无', 'santa-hat': '圣诞帽', 'tabby-cat': '虎斑猫', duck: '小鸭', 'cream-cat': '奶油猫',
  'ice-cream': '冰淇淋', 'ginger-cat': '橘猫', flower: '小花', 'white-cat': '白猫', crown: '皇冠',
  'black-cat': '黑猫', halo: '光环', 'siamese-cat': '暹罗猫', 'bunny-ears': '兔耳', 'gray-cat': '灰猫',
  antennae: '触角', 'tabby-tuxedo-cat': '燕尾虎斑猫', 'crab-headband': '螃蟹发箍',
  'calico-cat': '三花猫', 'tuna-sushi': '金枪鱼寿司', 'brown-tabby-cat': '棕虎斑猫', sprout: '小嫩芽',
  'tuxedo-cat': '燕尾猫', beer: '啤酒', camera: '相机', 'shrimp-sushi': '虾寿司',
  'wind-chime': '风铃', 'frog-alt': '青蛙', ramune: '波子汽水', takoyaki: '章鱼烧',
  'chocolate-banana': '巧克力香蕉', yoyo: '悠悠球', 'beach-ball': '沙滩球', sunflower: '向日葵',
  eggplant: '茄子', shark: '鲨鱼', 'fox-mask': '狐狸面具', banana: '香蕉', watermelon: '西瓜',
  pineapple: '菠萝', 'candied-apple': '苹果糖', sunglasses: '太阳镜', goggles: '护目镜',
  // 眼镜
  round: '圆框眼镜', tiny: '小方框'
};

const prettify = (name) => String(name || '')
  .split('-')
  .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
  .join(' ');

const withHash = (value) => (typeof value === 'string' && value && value !== 'transparent' ? `#${value.replace(/^#/, '')}` : value);

app.disable('x-powered-by');
app.use(compression());
/* 上传接口以 base64 传图，体积膨胀约 4/3，需在全局 64kb 限制之前单独放宽 */
app.use('/api/admin/upload', express.json({ limit: '8mb' }));
app.use(express.json({ limit: '64kb' }));
/* body 解析错误转为 JSON，前端可展示具体提示 */
app.use((err, req, res, next) => {
  if (err && err.type === 'entity.too.large') return res.status(413).json({ error: '请求体过大，请将图片压缩到 5MB 以内' });
  if (err && err.type === 'entity.parse.failed') return res.status(400).json({ error: '请求数据格式不正确' });
  next(err);
});
app.use(express.static(path.join(__dirname, 'public'), {
  etag: true,
  lastModified: true,
  maxAge: 0,
  setHeaders(res, filePath) {
    // 静态资源每次协商，避免浏览器拿旧样式/脚本
    res.setHeader('Cache-Control', 'no-cache, must-revalidate');
    if (filePath.endsWith('.html')) res.setHeader('Cache-Control', 'no-store');
  }
}));

/* ---------- 元数据：部位、颜色、默认值（启动时构建并缓存） ---------- */

function buildMeta() {
  const defaults = manifest.defaults || {};
  const ordered = [...(manifest.uiGroups || [])].sort(
    (a, b) => GROUP_ORDER.indexOf(a.id) - GROUP_ORDER.indexOf(b.id)
  );

  const groups = ordered.map((group) => {
    const parts = getPartsForUiGroup(manifest, group.id)
      .filter((part) => !part.deprecated)
      .map((part) => ({
        id: part.id,
        name: PART_LABELS[part.name] || part.name || part.id,
        nameEn: prettify(part.name),
        rawName: part.name || '',
        slot: part.selectionSlot,
        // 单部件缩略图，前端据此渲染选择网格
        preview: createPartPreview(manifest, part, {
          colors: defaults.colors,
          background: 'transparent'
        }).toDataUri()
      }));
    return {
      id: group.id,
      label: GROUP_LABELS[group.id] || group.label || group.id,
      labelEn: GROUP_LABELS_EN[group.id] || group.label || group.id,
      parts
    };
  });

  const colorSlots = (manifest.colors || [])
    .filter((slot) => slot.id !== 'background')
    .map((slot) => ({
      id: slot.id,
      label: COLOR_LABELS[slot.id] || slot.label || slot.id,
      labelEn: COLOR_LABELS_EN[slot.id] || slot.label || slot.id,
      default: withHash(slot.default),
      allowTransparent: Boolean(slot.allowTransparent)
    }));

  return {
    version: manifest.template && manifest.template.version,
    defaults: {
      selections: defaults.selections || {},
      colors: Object.fromEntries(Object.entries(defaults.colors || {}).map(([k, v]) => [k, withHash(v)])),
      background: withHash(defaults.background) || '#F6F5F4'
    },
    groups,
    colorSlots
  };
}

let metaCache = null;
const meta = () => (metaCache = metaCache || buildMeta());

/* ---------- 参数校验 ---------- */

const HEX_RE = /^#?([0-9a-fA-F]{3}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/;

function cleanSeed(value) {
  if (value === undefined || value === null) return '';
  return String(value).replace(/[\u0000-\u001f\u007f]/g, '').slice(0, MAX_SEED);
}

function cleanColors(input) {
  const out = {};
  if (!input || typeof input !== 'object') return out;
  const known = new Set((manifest.colors || []).map((c) => c.id));
  for (const [key, value] of Object.entries(input)) {
    if (!known.has(key) || key === 'background' || typeof value !== 'string') continue;
    if (HEX_RE.test(value)) out[key] = value.startsWith('#') ? value : `#${value}`;
  }
  return out;
}

function cleanSelections(input) {
  const out = {};
  if (!input || typeof input !== 'object') return out;
  const byId = new Map((manifest.parts || []).map((p) => [p.id, p]));
  for (const [, partId] of Object.entries(input)) {
    if (typeof partId !== 'string' || partId.length > 120) continue;
    const part = byId.get(partId);
    if (part) out[part.selectionSlot] = partId;
  }
  return out;
}

function cleanBackground(value) {
  if (value === 'transparent') return 'transparent';
  if (typeof value === 'string' && HEX_RE.test(value)) {
    return value.startsWith('#') ? value : `#${value}`;
  }
  return undefined;
}

function buildOptions(source) {
  const options = { seed: cleanSeed(source.seed ?? source.s) };
  const selections = cleanSelections(source.selections || source.parts);
  if (Object.keys(selections).length) options.selections = selections;
  const colors = cleanColors(source.colors);
  if (Object.keys(colors).length) options.colors = colors;
  const background = cleanBackground(source.background !== undefined ? source.background : source.bg);
  if (background) options.background = background;
  return options;
}

function render(options) {
  const avatar = createAvatar(manifest, options);
  const json = avatar.toJSON();
  return {
    svg: avatar.toString(),
    dataUri: avatar.toDataUri(),
    resolved: json.selections,
    colors: Object.fromEntries(Object.entries(json.colors || {}).map(([k, v]) => [k, withHash(v)])),
    background: withHash(json.background)
  };
}

function sendError(res, status, message) {
  res.status(status).json({ error: message });
}

function parseColorsQuery(query) {
  const colors = {};
  for (const [key, value] of Object.entries(query)) {
    if (key.startsWith('c_') && typeof value === 'string') colors[key.slice(2)] = value;
  }
  return colors;
}

/* ---------- 接口 ---------- */

app.get('/api/meta', (req, res) => {
  res.set('Cache-Control', 'public, max-age=3600');
  res.json(meta());
});

/* ---------- 默认头像墙 ---------- */

const GALLERY_COUNT = 10;
const GALLERY_WORDS = ['sakura', 'momo', 'kumo', 'haru', 'yuki', 'sora', 'rin', 'aki',
  'nori', 'mika', 'taro', 'ume', 'hina', 'kaede', 'suzu', 'yuzu'];

/* 管理后台挂载后注入，用于读取后台配置的头像墙数量 */
let adminModule = null;

function randomSeed() {
  const word = GALLERY_WORDS[Math.floor(Math.random() * GALLERY_WORDS.length)];
  const tail = Math.random().toString(36).slice(2, 7);
  return `${word}-${tail}`;
}

// 每次请求重新随机 N 个种子，保证刷新后头像不同；数量可在后台自定义
function buildGallery() {
  const count = adminModule ? adminModule.getGalleryCount() : GALLERY_COUNT;
  if (!count) return [];
  const seeds = new Set();
  let guard = 0;
  while (seeds.size < count && guard++ < 400) seeds.add(randomSeed());
  return [...seeds].map((seed) => {
    const avatar = createAvatar(manifest, { seed });
    return { seed, dataUri: avatar.toDataUri() };
  });
}

app.get('/api/gallery', (req, res) => {
  try {
    res.set('Cache-Control', 'no-store');
    res.json(buildGallery());
  } catch (err) {
    console.error('[gallery]', err);
    sendError(res, 500, '默认头像生成失败');
  }
});

app.post('/api/avatar', (req, res) => {
  try {
    res.json(render(buildOptions(req.body || {})));
  } catch (err) {
    console.error('[avatar]', err);
    sendError(res, 400, '头像生成失败，请检查参数');
  }
});

// 可直接嵌入 <img src> 的 SVG 地址
app.get('/api/avatar.svg', (req, res) => {
  try {
    const options = buildOptions({
      s: req.query.s || req.query.seed,
      bg: req.query.bg,
      colors: parseColorsQuery(req.query)
    });
    res.type('image/svg+xml').set('Cache-Control', 'public, max-age=86400').send(render(options).svg);
  } catch (err) {
    console.error('[avatar.svg]', err);
    sendError(res, 400, '头像生成失败，请检查参数');
  }
});

app.get('/api/health', (req, res) => res.json({ ok: true, version: APP_VERSION }));

/* ---------- 管理后台 / 内容 / 上传 ---------- */

try {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  adminModule = mountAdmin(app, { dataDir: DATA_DIR, publicDir: path.join(__dirname, 'public') });
} catch (err) {
  console.error('[admin] 管理后台初始化失败:', err);
}

app.use((req, res) => sendError(res, 404, '接口不存在'));

app.listen(PORT, '0.0.0.0', () => {
  console.log(`头像工坊已启动: http://0.0.0.0:${PORT}`);
});