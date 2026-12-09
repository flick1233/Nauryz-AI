// Загрузка локальных PDF/DOCX в RAG-базу Nauryz AI (таблица knowledge_chunks).
//
//   node scripts/ingest-local-files.cjs --dry-run <файлы или папка...>   — только извлечь текст и посчитать чанки
//   node scripts/ingest-local-files.cjs <файлы или папка...>             — извлечь, получить эмбеддинги и записать
//
// Ключи берутся из .env.ingest.local (в .gitignore): SUPABASE_URL, SUPABASE_SERVICE_KEY, OPENAI_API_KEY.
// Чанки как в Drive-синхронизации (1500 символов, нахлёст 150), но без лимита 400 чанков и 15 МБ.
// Идемпотентно: chunk_id = local_<sha256 содержимого файла>_<номер>; перед записью старые чанки
// этого файла удаляются, одинаковые файлы под разными именами загружаются один раз.

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { execFileSync } = require('child_process');
const { getEmbeddings } = require('../lib/embeddings.cjs');
const pdfParse = require('pdf-parse/lib/pdf-parse.js');

function loadEnvFile(file) {
  if (!fs.existsSync(file)) return;
  for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^([A-Z_][A-Z0-9_]*)=(.*)$/);
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2].trim().replace(/^["']|["']$/g, '');
  }
}
loadEnvFile(path.join(__dirname, '..', '.env.ingest.local'));

// Readable source names: they are shown to users under the answer.
const TITLES = {
  "Каталог НПК Фарминдустрия.pdf": "НПК «Фарминдустрия» — Справочник распространённых болезней домашних птиц",
  "LB_eMG_Alternative-Haltung_Printversion_EN_06.21_V01-21_high.pdf": "Lohmann Breeders — Management Guide: Alternative Systems (Barn, Aviary, Free-Range)",
  "Management_Guide_Alternative_Housing_Systems_L0240-vs5.pdf": "Commercial Management Guide: Alternative Housing Systems (L0240)",
  "Management_Guide_Parent_Stock_RU__L2250-3.pdf": "Руководство по содержанию: родительское стадо (L2250)",
  "Aviagen-AA-Broiler-Handbook-EN.pdf": "Aviagen Arbor Acres — Broiler Management Handbook 2025",
  "Aviagen-ROSS-Broiler-Handbook-EN.pdf": "Aviagen Ross — Broiler Management Handbook 2025",
  "LB_MG_PS_EN_02.25_V03-25_low.pdf": "Lohmann Breeders — Management Guide: Parent Stock (2025)",
  "Nutrition_Guide_2025_vs1_es.pdf": "Guía de nutrición 2025 (ES)",
  "Nutrition_Guide_2025_vs2.pdf": "Nutrition Guide 2025",
  "main.pdf": "Traditional Chinese herbal feed supplement: growth, immunity and gut health in chickens (Ningdu yellow chickens)",
  "main (1).pdf": "Phytogenic feed additives as natural antibiotic alternatives in animal health and production: a review",
  "s.2024.09.047 (1).pdf": "鸡白痢的治疗方案与防控措施 — Пуллороз кур: лечение и профилактика (2024)",
  "s.2024.09.047.pdf": "鸡白痢的治疗方案与防控措施 — Пуллороз кур: лечение и профилактика (2024)",
  "STUDIES_ON_ANTICOCCIDIAL_DRUGS_AND_DRUG_RESISTANCE_OF_COCCIDIOSIS (2).pdf": "Studies on anticoccidial drugs and drug resistance of coccidiosis (2018)",
  "2023-EthnoveterinaryPracticesIndigenousPoultry.pdf": "Ethnoveterinary Practices for Indigenous Poultry Health Management by Smallholder Farmers (2023)",
  "life-12-00449.pdf": "Medicinal Plants as an Alternative to Control Poultry Parasitic Diseases (Life, 2022)",
  "vetsci-12-00407.pdf": "Control of Gastrointestinal Parasites of Village Chickens Using Ethnoveterinary Intervention (2025)",
  "4.pdf": "British Journal of Poultry Sciences 8(2): 44–52 (2019)",
  "中兽药在畜禽健康养殖中的作用与应用.pdf": "中兽药在畜禽健康养殖中的作用与应用 — Китайская ветеринарная фитотерапия в птицеводстве (2025)",
  "Vetworld-14-2889.pdf": "Review of herbal medicine works in the avian species (Veterinary World, 2021)",
  "中草药防治鸡大肠杆菌病.pdf": "中草药防治鸡大肠杆菌病 — Травы против колибактериоза кур (2025)",
  "HG_Hatchery_Guide_UPDATE_Febr_2024_L9180-3.pdf": "Hatchery Management Guide (L9180-3, 2024)",
  "Broiler-Guide_English-2021-min.pdf": "Cobb Broiler Management Guide (2021)",
  "Management_Guide_Hot_and_Tropical_Climate_EN_4.pdf": "Commercial Management Guide: Hot & Tropical Climates",
  "3.03.14_NEWCASTLE_DIS.pdf": "WOAH Terrestrial Manual 2021 — Newcastle disease (ch. 3.3.14)",
  "Commercial__Management_Guide_Cage_Housing_Systems_L0260-5b.pdf": "Руководство по клеточному содержанию коммерческой несушки (L0260)",
  "a0738e00.pdf": "FAO Animal Production and Health (A0738E)",
  "Ross_BroilerNutritionSpecifications2022_RU.pdf": "Ross — Спецификации рационов бройлеров 2022",
  "A2880.pdf": "Chicken Breeds and Varieties (Skinner & Hady, A2880)",
  "BRN STD ENG.pdf": "Performance Standards Guide: Commercial Layers, Conventional Systems",
  "Справочник_по_породам_кур_источники_для_базы.pdf": "Справочник по породам кур (Enactus)",
  "Chicken_Breed_Chart_to_Help_Choose_Your_Chicken.pdf": "Chicken Breed Chart to Help Choose Your Chicken",
  "fsa-8012.pdf": "Poultry Breeds for the Small Farm (University of Arkansas, FSA8012)",
  "P3036_web.pdf": "Choosing the Right Breed for Your Backyard Flock (P3036)",
  "PS01300.pdf": "The Araucana Chicken (UF/IFAS PS19)",
  "Narodnaya meditsina ptitsevodstvo.docx": "Народная медицина в птицеводстве"
};

const SUPABASE_KEY = process.env.SUPABASE_SERVICE_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_ANON_KEY;
const args = process.argv.slice(2);
const dryRun = args.includes('--dry-run');
const inputs = args.filter(a => a !== '--dry-run');
if (!inputs.length) { console.error('Укажите файлы или папку'); process.exit(1); }

const files = inputs.flatMap(p => fs.statSync(p).isDirectory()
  ? fs.readdirSync(p).map(f => path.join(p, f))
  : [p]).filter(f => /\.(pdf|docx)$/i.test(f));

function docxText(file) {
  // .docx = zip; text lives in word/document.xml. tar on Windows 10+ reads zip.
  const xml = execFileSync(process.platform === 'win32' ? 'C:/Windows/System32/tar.exe' : 'tar', ['-xOf', file, 'word/document.xml'], { maxBuffer: 256 * 1024 * 1024 }).toString('utf8');
  return xml.replace(/<\/w:p>/g, '\n').replace(/<w:tab\/>/g, ' ').replace(/<[^>]+>/g, '')
    .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'");
}

function chunk(text, hash, source) {
  const clean = text.replace(/\u0000/g, '').replace(/\s+/g, ' ').trim();
  const topic = source.toLowerCase();
  const out = [];
  let start = 0;
  while (start < clean.length) {
    let end = Math.min(start + 1500, clean.length);
    if (end < clean.length) { const b = clean.lastIndexOf(' ', end); if (b > start + 750) end = b; }
    out.push({ chunk_id: `local_${hash.slice(0, 32)}_${out.length}`, source, topic, content: clean.slice(start, end) });
    if (end === clean.length) break;
    start = end - 150;
  }
  return out;
}

async function db(method, query, body) {
  const res = await fetch(`${process.env.SUPABASE_URL}/rest/v1/knowledge_chunks${query}`, {
    method,
    headers: {
      // New sb_secret_/sb_publishable_ keys go only in apikey; legacy JWT keys also as Bearer.
      apikey: SUPABASE_KEY, ...(SUPABASE_KEY.startsWith('sb_') ? {} : { Authorization: `Bearer ${SUPABASE_KEY}` }),
      'Content-Type': 'application/json', Prefer: 'return=minimal,resolution=merge-duplicates',
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!res.ok) throw new Error(`Supabase ${method} HTTP ${res.status}: ${(await res.text()).slice(0, 300)}`);
}

(async () => {
  if (!dryRun && !(process.env.SUPABASE_URL && SUPABASE_KEY && process.env.OPENAI_API_KEY)) {
    console.error('Нужны SUPABASE_URL, SUPABASE_SERVICE_KEY (или SUPABASE_ANON_KEY) и OPENAI_API_KEY в .env.ingest.local'); process.exit(1);
  }
  const seen = new Map();
  let total = 0;
  for (const file of files) {
    const name = path.basename(file);
    const bytes = fs.readFileSync(file);
    const hash = crypto.createHash('sha256').update(bytes).digest('hex');
    if (seen.has(hash)) { console.log(`ДУБЛЬ  ${name} = ${seen.get(hash)}`); continue; }
    seen.set(hash, name);
    let text = '', pages = '';
    try {
      if (/\.docx$/i.test(name)) text = docxText(file);
      else { const r = await pdfParse(bytes); text = r.text; pages = `${r.numpages} стр.`; }
    } catch (e) { console.log(`ОШИБКА ${name}: ${e.message}`); continue; }
    const letters = (text.match(/\p{L}/gu) || []).length;
    if (letters < 500) { console.log(`СКАН   ${name} (${pages}, текста нет — нужен OCR)`); continue; }
    const chunks = chunk(text, hash, TITLES[name] || name.replace(/\.(pdf|docx)$/i, ''));
    total += chunks.length;
    console.log(`OK     ${name} — ${pages} ${chunks.length} чанков`);
    if (dryRun) continue;
    await db('DELETE', `?chunk_id=like.local_${hash.slice(0, 32)}_*`);
    for (let i = 0; i < chunks.length; i += 64) {
      const batch = chunks.slice(i, i + 64);
      const vectors = await getEmbeddings(batch.map(c => c.content));
      await db('POST', '?on_conflict=chunk_id', batch.map((c, j) => ({ ...c, embedding: vectors[j] })));
    }
    console.log(`       записано ${chunks.length}`);
  }
  console.log(`\nУникальных файлов: ${seen.size}, чанков: ${total}${dryRun ? ' (пробный прогон, в базу ничего не записано)' : ''}`);
})().catch(e => { console.error(e.message); process.exit(1); });
