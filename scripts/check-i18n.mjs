// Dijalankan sebelum build (npm run build, backend): mastiin semua bahasa punya
// key yang sama persis dengan bahasa Indonesia (sumber kebenaran), tidak
// ada teks kosong, dan placeholder {nama} di tiap terjemahan sama dengan
// versi Indonesianya. Gagal = build berhenti, jadi nggak ada teks bolong
// atau placeholder hilang yang lolos ke produksi.
//
//   node scripts/check-i18n.mjs            → cek semua bahasa
//   node scripts/check-i18n.mjs id en      → cek bahasa tertentu saja
import { readdirSync, readFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', 'src', 'i18n', 'locales')
const SOURCE = 'id'
const only = process.argv.slice(2)
// Backend: satu file per bahasa (src/i18n/locales/<lang>.json).
const langs = readdirSync(ROOT)
  .filter((f) => f.endsWith('.json'))
  .map((f) => f.replace(/\.json$/, ''))
  .filter((l) => only.length === 0 || only.includes(l) || l === SOURCE)

function flatten(obj, prefix = '', out = {}) {
  for (const [k, v] of Object.entries(obj)) {
    const key = prefix ? `${prefix}.${k}` : k
    if (v !== null && typeof v === 'object' && !Array.isArray(v)) flatten(v, key, out)
    else out[key] = v
  }
  return out
}

function load(lang) {
  try {
    return flatten(JSON.parse(readFileSync(join(ROOT, `${lang}.json`), 'utf8')))
  } catch (e) {
    throw new Error(`${lang}.json: JSON tidak valid — ${e.message}`)
  }
}

const placeholders = (s) => [...String(s).matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort().join(',')

const source = load(SOURCE)
const errors = []
for (const [key, val] of Object.entries(source)) {
  if (typeof val !== 'string' || val.trim() === '') errors.push(`${SOURCE}: ${key} harus teks dan tidak boleh kosong`)
}
for (const lang of langs.filter((l) => l !== SOURCE)) {
  const dict = load(lang)
  for (const key of Object.keys(source)) {
    if (!(key in dict)) errors.push(`${lang}: key hilang ${key}`)
    else if (typeof dict[key] !== 'string' || dict[key].trim() === '') errors.push(`${lang}: ${key} kosong`)
    else if (placeholders(dict[key]) !== placeholders(source[key]))
      errors.push(`${lang}: ${key} placeholder beda ({${placeholders(dict[key])}} vs {${placeholders(source[key])}})`)
  }
  for (const key of Object.keys(dict)) if (!(key in source)) errors.push(`${lang}: key lebih ${key} (tidak ada di ${SOURCE})`)
}

if (errors.length) {
  console.error(`check-i18n: ${errors.length} masalah\n` + errors.slice(0, 80).join('\n'))
  if (errors.length > 80) console.error(`… dan ${errors.length - 80} lagi`)
  process.exit(1)
}
console.log(`check-i18n: OK — ${Object.keys(source).length} key × ${langs.length} bahasa (${langs.join(', ')})`)
