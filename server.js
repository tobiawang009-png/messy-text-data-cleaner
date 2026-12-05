// Messy Text & Data Cleaner — deterministic, stateless, zero-dependency API.
// Node.js stdlib only. No data is stored; every request is processed in memory.
// RapidAPI gateway auth: if RAPIDAPI_PROXY_SECRET is set, requests must carry
// the matching X-RapidAPI-Proxy-Secret header (RapidAPI sends it on every
// proxied call). Without it set (local dev), all requests are accepted.
'use strict';
const http = require('http');

const PORT = Number(process.env.PORT || 3000);
const MAX_BODY_BYTES = 1024 * 1024; // 1 MiB
const MAX_TEXT_CHARS = 100000;

// ---------------------------------------------------------------- helpers
function send(res, status, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Content-Length': Buffer.byteLength(body) });
  res.end(body);
}
function badRequest(res, msg) { send(res, 400, { error: msg }); }

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (c) => {
      size += c.length;
      if (size > MAX_BODY_BYTES) { reject(new Error('body exceeds 1 MiB')); req.destroy(); return; }
      chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}
async function readJson(req, res) {
  let raw;
  try { raw = await readBody(req); } catch (e) { badRequest(res, e.message); return null; }
  if (!raw.trim()) { badRequest(res, 'empty body: expected a JSON object'); return null; }
  try { return JSON.parse(raw); } catch { badRequest(res, 'invalid JSON body'); return null; }
}
function isPlainObject(v) { return v !== null && typeof v === 'object' && !Array.isArray(v); }

// --- DeepSeek-drafted helpers (verified by local tests in test.js) --------
function parseCSV(text) {
  if (typeof text !== 'string') text = String(text);
  if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);
  const rows = [];
  let row = [], field = '', inQuotes = false, recordStarted = false, i = 0;
  const endField = () => { row.push(field); field = ''; };
  const endRecord = () => { endField(); rows.push(row); row = []; recordStarted = false; };
  while (i < text.length) {
    const c = text[i];
    if (inQuotes) {
      if (c === '"') {
        if (text[i + 1] === '"') { field += '"'; i += 2; recordStarted = true; continue; }
        inQuotes = false; i++; recordStarted = true; continue;
      }
      field += c; i++; recordStarted = true; continue;
    }
    if (c === '"') {
      if (field === '') { inQuotes = true; i++; recordStarted = true; continue; }
      field += c; i++; recordStarted = true; continue;
    }
    if (c === ',') { endField(); recordStarted = true; i++; continue; }
    if (c === '\r' || c === '\n') {
      endRecord();
      if (c === '\r' && text[i + 1] === '\n') i += 2; else i++;
      continue;
    }
    field += c; i++; recordStarted = true;
  }
  if (recordStarted || row.length > 0 || field !== '' || inQuotes) { row.push(field); rows.push(row); }
  if (rows.length === 0) throw Error('empty csv');
  return rows;
}

function parseChineseAmount(s) {
  if (typeof s !== 'string') return null;
  const t = s.replace(/[\s,，¥￥$元圆]/g, '');
  const m = t.match(/^([+-]?(?:\d+(?:\.\d*)?|\.\d+))(万|千|亿)?$/);
  if (!m) return null;
  const n = Number(m[1]);
  if (!Number.isFinite(n)) return null;
  const mult = m[2] === '亿' ? 100000000 : m[2] === '万' ? 10000 : m[2] === '千' ? 1000 : 1;
  return n * mult;
}

function parseDateFlexible(s) {
  if (typeof s !== 'string') return null;
  const str = s.trim();
  if (!str) return null;
  const iso = (y, m, d) => {
    if (!Number.isInteger(y) || !Number.isInteger(m) || !Number.isInteger(d)) return null;
    if (y < 1 || y > 9999 || m < 1 || m > 12 || d < 1) return null;
    const leap = (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
    const md = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
    if (d > md[m - 1]) return null;
    return `${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  };
  let m = str.match(/^(\d{4})\s*[-\/年]\s*(\d{1,2})\s*[-\/月]\s*(\d{1,2})\s*日?$/);
  if (m) return iso(+m[1], +m[2], +m[3]);
  const months = {
    jan: 1, january: 1, feb: 2, february: 2, mar: 3, march: 3, apr: 4, april: 4,
    may: 5, jun: 6, june: 6, jul: 7, july: 7, aug: 8, august: 8, sep: 9, sept: 9,
    september: 9, oct: 10, october: 10, nov: 11, november: 11, dec: 12, december: 12
  };
  m = str.match(/^([A-Za-z]+)\.?\s+(\d{1,2})(?:st|nd|rd|th)?\s*,?\s*(\d{4})$/i);
  if (m) { const mo = months[m[1].toLowerCase()]; if (mo) return iso(+m[3], mo, +m[2]); }
  m = str.match(/^(\d{1,2})(?:st|nd|rd|th)?\s+([A-Za-z]+)\.?\s*,?\s*(\d{4})$/i);
  if (m) { const mo = months[m[2].toLowerCase()]; if (mo) return iso(+m[3], mo, +m[1]); }
  return null;
}

// --- text cleaning --------------------------------------------------------
const INVISIBLE_RE = /[\u200b-\u200f\u202a-\u202e\u2060-\u2064\ufeff\u00ad\u180e]/g;
const SMART_QUOTES = { '‘': "'", '’': "'", '‚': "'", '“': '"', '”': '"', '„': '"', '«': '"', '»': '"' };
function fullwidthToHalfwidth(s) {
  let out = '';
  for (const ch of s) {
    const code = ch.codePointAt(0);
    if (code === 0x3000) out += ' ';
    else if (code >= 0xff01 && code <= 0xff5e) out += String.fromCodePoint(code - 0xfee0);
    else out += ch;
  }
  return out;
}
function cleanText(text, opts = {}) {
  const o = {
    fullwidth_to_halfwidth: opts.fullwidth_to_halfwidth !== false,
    normalize_quotes: opts.normalize_quotes !== false,
    remove_invisible: opts.remove_invisible !== false,
    collapse_whitespace: opts.collapse_whitespace !== false,
    trim: opts.trim !== false,
  };
  const changes = [];
  let s = text.normalize('NFC');
  if (o.remove_invisible) {
    const before = s.length;
    s = s.replace(INVISIBLE_RE, '').replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/g, '');
    if (s.length !== before) changes.push({ rule: 'remove_invisible', removed_chars: before - s.length });
  }
  if (o.fullwidth_to_halfwidth) {
    const t = fullwidthToHalfwidth(s);
    if (t !== s) changes.push({ rule: 'fullwidth_to_halfwidth', changed: true });
    s = t;
  }
  if (o.normalize_quotes) {
    const t = s.replace(/[‘’‚“”„«»]/g, (c) => SMART_QUOTES[c]);
    if (t !== s) changes.push({ rule: 'normalize_quotes', changed: true });
    s = t;
  }
  if (o.collapse_whitespace) {
    const t = s.replace(/[ \t\u00a0]+/g, ' ').replace(/\n{3,}/g, '\n\n');
    if (t !== s) changes.push({ rule: 'collapse_whitespace', changed: true });
    s = t;
  }
  if (o.trim) s = s.trim();
  return { cleaned: s, changes };
}

// --- text stats (Chinese-aware) -------------------------------------------
const CJK_RE = /[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]/g;
const SENTENCE_END_RE = /[。！？!?.…]+/g;
function textStats(text) {
  const chars = Array.from(text);
  const cjk = (text.match(CJK_RE) || []).length;
  const latinWords = text.replace(CJK_RE, ' ').match(/[A-Za-z][A-Za-z'’-]*(\.[A-Za-z]+)*/g) || [];
  const digits = (text.match(/[0-9]/g) || []).length;
  const punctuation = (text.match(/\p{P}/gu) || []).length;
  const sentences = text.split(SENTENCE_END_RE).map((s) => s.trim()).filter(Boolean).length;
  const paragraphs = text.split(/\n+/).map((s) => s.trim()).filter(Boolean).length;
  const readingTimeMinutes = Math.max(1, Math.round(((cjk / 400) + (latinWords.length / 200)) * 10) / 10);
  const estimatedTokens = Math.round(cjk + (chars.length - cjk) / 4);
  return {
    characters: chars.length,
    cjk_characters: cjk,
    latin_words: latinWords.length,
    digits,
    punctuation,
    sentences,
    paragraphs,
    reading_time_minutes: readingTimeMinutes,
    estimated_tokens: estimatedTokens,
  };
}

function slugify(text, opts = {}) {
  const keepCjk = opts.keep_cjk === true;
  const maxLength = Number(opts.max_length || 80);
  let s = text.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  s = s.toLowerCase();
  s = s.replace(keepCjk ? /[^\p{L}\p{N}]+/gu : /[^a-z0-9]+/g, '-');
  s = s.replace(/-+/g, '-').replace(/^-|-$/g, '');
  if (maxLength > 0 && s.length > maxLength) s = s.slice(0, maxLength).replace(/-+$/g, '');
  return s;
}

// --- record cleaning --------------------------------------------------------
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
function cleanPhone(raw, defaultCountry) {
  const s = String(raw).trim();
  if (!s) return { value: null, warning: 'empty phone' };
  let digits = s.replace(/[^\d+]/g, '');
  if (digits.startsWith('+')) {
    const d = digits.slice(1).replace(/\D/g, '');
    if (d.length >= 10 && d.length <= 15) return { value: '+' + d, warning: null };
    return { value: s, warning: 'unrecognized international phone format' };
  }
  digits = digits.replace(/\D/g, '');
  if (digits.length === 13 && digits.startsWith('86')) return { value: '+' + digits, warning: null };
  if (digits.length === 11 && digits.startsWith('1')) return { value: '+86' + digits, warning: null };
  if (digits.length === 10 && defaultCountry === 'US') return { value: '+1' + digits, warning: null };
  if (digits.length === 11 && digits.startsWith('0')) return { value: s, warning: 'trunk-0 number kept as-is; add country code for E.164' };
  return { value: s, warning: 'could not normalize phone to E.164; kept as-is' };
}
function toSnakeCase(h) {
  let s = String(h).trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  s = s.replace(/[\s\-]+/g, '_').replace(/[^a-z0-9_\u4e00-\u9fff]/g, '');
  s = s.replace(/_+/g, '_').replace(/^_+|_+$/g, '');
  return s || 'column';
}
function cleanRecord(rec, defaultCountry, warnings, idx) {
  const out = {};
  for (const [key, value] of Object.entries(rec)) {
    const k = key.toLowerCase();
    if (typeof value === 'string') {
      const v = value.trim().replace(/\s+/g, ' ');
      if (/email|邮箱|邮件/.test(k)) {
        const e = v.toLowerCase();
        out[key] = e;
        if (e && !EMAIL_RE.test(e)) warnings.push({ record_index: idx, field: key, message: 'email failed validation' });
      } else if (/phone|tel|mobile|手机|电话/.test(k)) {
        const r = cleanPhone(v, defaultCountry);
        out[key] = r.value;
        if (r.warning) warnings.push({ record_index: idx, field: key, message: r.warning });
      } else if (/date|time|生日|日期/.test(k)) {
        const d = parseDateFlexible(v);
        out[key] = d === null ? v : d;
        if (d === null && v) warnings.push({ record_index: idx, field: key, message: 'date not recognized; kept as-is' });
      } else if (/amount|price|total|money|金额|价格|费用/.test(k)) {
        const n = parseChineseAmount(v);
        out[key] = n === null ? v : n;
        if (n === null && v) warnings.push({ record_index: idx, field: key, message: 'amount not recognized; kept as-is' });
      } else if (/name|姓名|名字/.test(k)) {
        out[key] = v.replace(/\b[a-z]+/g, (w) => w.charAt(0).toUpperCase() + w.slice(1));
      } else {
        out[key] = v;
      }
    } else {
      out[key] = value;
    }
  }
  return out;
}
function inferValue(s) {
  const t = s.trim();
  if (t === '' || t.toLowerCase() === 'null' || t.toLowerCase() === 'n/a') return null;
  if (/^(true|false)$/i.test(t)) return t.toLowerCase() === 'true';
  if (/^[+-]?\d+(\.\d+)?$/.test(t)) return Number(t);
  return s;
}
function csvEscape(v, delim) {
  const s = v === null || v === undefined ? '' : String(v);
  if (s.includes(delim) || s.includes('"') || s.includes('\n') || s.includes('\r')) return '"' + s.replace(/"/g, '""') + '"';
  return s;
}

// --- routing ---------------------------------------------------------------
function checkProxySecret(req, res) {
  const secret = process.env.RAPIDAPI_PROXY_SECRET;
  if (!secret) return true;
  if (req.headers['x-rapidapi-proxy-secret'] === secret) return true;
  send(res, 401, { error: 'missing or invalid X-RapidAPI-Proxy-Secret' });
  return false;
}

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://localhost');
    const path = url.pathname.replace(/\/+$/, '') || '/';
    if (req.method === 'GET' && path === '/') {
      return send(res, 200, { name: 'messy-text-data-cleaner', version: '1.0.0', description: 'Deterministic text & record cleaning, Chinese-aware stats, CSV/JSON conversion. Stateless; nothing is stored.', endpoints: ['POST /v1/clean/text', 'POST /v1/text/stats', 'POST /v1/text/slug', 'POST /v1/clean/record', 'POST /v1/convert/csv-to-json', 'POST /v1/convert/json-to-csv'] });
    }
    if (req.method === 'GET' && path === '/health') return send(res, 200, { status: 'ok' });
    if (req.method !== 'POST') return send(res, 404, { error: 'not found' });
    if (!checkProxySecret(req, res)) return;
    const body = await readJson(req, res);
    if (body === null) return;

    if (path === '/v1/clean/text') {
      if (typeof body.text !== 'string') return badRequest(res, 'text (string) is required');
      if (body.text.length > MAX_TEXT_CHARS) return badRequest(res, 'text exceeds 100,000 characters');
      const r = cleanText(body.text, body.options || {});
      return send(res, 200, { cleaned: r.cleaned, changes: r.changes, original_characters: Array.from(body.text).length, cleaned_characters: Array.from(r.cleaned).length });
    }
    if (path === '/v1/text/stats') {
      if (typeof body.text !== 'string') return badRequest(res, 'text (string) is required');
      if (body.text.length > MAX_TEXT_CHARS) return badRequest(res, 'text exceeds 100,000 characters');
      return send(res, 200, textStats(body.text));
    }
    if (path === '/v1/text/slug') {
      if (typeof body.text !== 'string') return badRequest(res, 'text (string) is required');
      const slug = slugify(body.text, body.options || {});
      if (!slug) return badRequest(res, 'slug would be empty for this input');
      return send(res, 200, { slug });
    }
    if (path === '/v1/clean/record') {
      if (!Array.isArray(body.records) || body.records.length === 0) return badRequest(res, 'records (non-empty array) is required');
      if (body.records.length > 1000) return badRequest(res, 'at most 1000 records per request');
      const defaultCountry = body.default_country === 'US' ? 'US' : 'CN';
      const warnings = [];
      let cleaned = body.records.map((r, i) => {
        if (!isPlainObject(r)) { warnings.push({ record_index: i, field: null, message: 'record is not an object; kept as-is' }); return r; }
        return cleanRecord(r, defaultCountry, warnings, i);
      });
      let dropped = [];
      if (Array.isArray(body.dedupe_keys) && body.dedupe_keys.length > 0) {
        const seen = new Set();
        const kept = [];
        cleaned.forEach((r, i) => {
          const key = JSON.stringify(body.dedupe_keys.map((k) => (isPlainObject(r) ? r[k] : undefined)));
          if (seen.has(key)) dropped.push({ record_index: i, reason: 'duplicate on ' + body.dedupe_keys.join(',') });
          else { seen.add(key); kept.push(r); }
        });
        cleaned = kept;
      }
      return send(res, 200, { records: cleaned, input_count: body.records.length, output_count: cleaned.length, dropped_duplicates: dropped, warnings });
    }
    if (path === '/v1/convert/csv-to-json') {
      if (typeof body.csv !== 'string') return badRequest(res, 'csv (string) is required');
      let rows;
      try { rows = parseCSV(body.csv); } catch (e) { return badRequest(res, e.message); }
      const infer = body.infer_types !== false;
      let columns;
      let data = rows;
      if (Array.isArray(body.header)) {
        columns = body.header.map(toSnakeCase);
      } else {
        columns = rows[0].map(toSnakeCase);
        data = rows.slice(1);
        const seen = new Map();
        columns = columns.map((c) => {
          if (!seen.has(c)) { seen.set(c, 1); return c; }
          const n = seen.get(c) + 1; seen.set(c, n); return c + '_' + n;
        });
      }
      const out = data.filter((r) => r.some((c) => String(c).trim() !== '')).map((r) => {
        const obj = {};
        columns.forEach((c, i) => { obj[c] = infer ? inferValue(r[i] ?? '') : (r[i] ?? ''); });
        return obj;
      });
      return send(res, 200, { rows: out, columns, row_count: out.length });
    }
    if (path === '/v1/convert/json-to-csv') {
      if (!Array.isArray(body.rows) || body.rows.length === 0) return badRequest(res, 'rows (non-empty array) is required');
      const delim = typeof body.delimiter === 'string' && body.delimiter.length === 1 ? body.delimiter : ',';
      const columns = Array.isArray(body.columns) && body.columns.length > 0
        ? body.columns
        : [...new Set(body.rows.flatMap((r) => (isPlainObject(r) ? Object.keys(r) : [])))];
      const lines = [columns.map((c) => csvEscape(c, delim)).join(delim)];
      for (const r of body.rows) lines.push(columns.map((c) => csvEscape(isPlainObject(r) ? r[c] : '', delim)).join(delim));
      return send(res, 200, { csv: lines.join('\r\n'), columns, row_count: body.rows.length });
    }
    return send(res, 404, { error: 'not found' });
  } catch (e) {
    return send(res, 500, { error: 'internal error: ' + e.message });
  }
});

if (require.main === module) {
  server.listen(PORT, () => console.log(`messy-text-data-cleaner listening on ${PORT}`));
}
module.exports = { server, cleanText, textStats, slugify, parseCSV, parseChineseAmount, parseDateFlexible };
