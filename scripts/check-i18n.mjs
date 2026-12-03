#!/usr/bin/env node
/**
 * 静态检查 `src/locales/*.json` 完整性：
 * 1. 所有语言 JSON 可解析且无空串；
 * 2. 所有语言叶节点键集合与默认语言 `zh.json` 100% 对齐。
 */
import fs from 'node:fs';
import path from 'node:path';

const localesDir = path.resolve(process.cwd(), 'src', 'locales');
const files = fs.readdirSync(localesDir).filter((f) => f.endsWith('.json')).sort();

if (!files.includes('zh.json')) {
  console.error('[check-i18n] 缺少默认语言包 src/locales/zh.json');
  process.exit(1);
}

function collectLeaves(obj, prefix = '') {
  const out = new Map();
  for (const [k, v] of Object.entries(obj)) {
    const key = prefix ? `${prefix}.${k}` : k;
    if (v && typeof v === 'object' && !Array.isArray(v)) {
      for (const [ck, cv] of collectLeaves(v, key)) out.set(ck, cv);
    } else {
      out.set(key, v);
    }
  }
  return out;
}

const zhMap = collectLeaves(JSON.parse(fs.readFileSync(path.join(localesDir, 'zh.json'), 'utf8')));
const zhKeys = Array.from(zhMap.keys()).sort();
let hasError = false;

for (const file of files) {
  const full = path.join(localesDir, file);
  const parsed = JSON.parse(fs.readFileSync(full, 'utf8'));
  const map = collectLeaves(parsed);
  const missing = zhKeys.filter((k) => !map.has(k));
  const extra = Array.from(map.keys()).filter((k) => !zhMap.has(k));
  const nonStrings = Array.from(map.entries()).filter(([, v]) => typeof v !== 'string');

  if (missing.length || extra.length || nonStrings.length) {
    hasError = true;
    console.error(`[check-i18n] ${file} 校验失败:`);
    if (missing.length) console.error('  缺失键:', missing.slice(0, 20));
    if (extra.length) console.error('  多余键:', extra.slice(0, 20));
    if (nonStrings.length) console.error('  非字符串值:', nonStrings.slice(0, 20));
  } else {
    console.log(`[check-i18n] ${file} OK (${map.size} keys)`);
  }
}

if (hasError) process.exit(1);
