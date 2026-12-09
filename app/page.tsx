'use client';

import { useState, useRef, useEffect, useCallback, useId } from 'react';
import { Menu, Plus, Camera, Mic, Send, X, Square, Globe, Calculator, ChevronLeft, Sun, Moon, ArrowUpRight, ShieldCheck, Info } from 'lucide-react';
import { WORKSPACE_COPY } from '@/lib/workspace-copy';
import { StartScreen } from './start-screen';
import { buildChatContext, messagesForRetry } from '@/lib/chat-context';
import { interruptedReplyText, recoverInterruptedMessages } from '@/lib/chat-recovery';
import { firstControlMarker, readChatStream, requireStreamBody, visibleStreamText, streamCostUsd, streamHistoryTrimmed, streamSources, isIncompleteReply } from '@/lib/chat-stream';

interface ImageData { data: string; mediaType: string; preview: string }
type Severity = 'low' | 'medium' | 'high' | 'critical';
interface Cause { name: string; severity: Severity }
interface DiagnosisData {
  inspection: string; symptoms: string[]; causes: Cause[];
  homeCare: string[]; recommendations: string[]; needsVet: boolean;
}
interface ClarifyGroup { heading: string; itemsText: string }
interface ClarifyData { title: string; intro: string; groups: ClarifyGroup[]; causesPreview: string[]; closing: string }
interface Message {
  id: string; role: 'user' | 'assistant'; content: string;
  image?: ImageData; frames?: ImageData[]; videoPreview?: string;
  diagnosis?: DiagnosisData;
  clarify?: ClarifyData;
  isCalcCard?: boolean;
  transportError?: boolean;
  pending?: boolean;
  retryCostUsd?: number;
  costUsd?: number; sources?: string[]; historyTrimmed?: boolean; timestamp: Date;
}
interface Chat { id: string; title: string; messages: Message[]; createdAt: Date; }

// design_handoff_nauryz_ai/README.md — Severity colors (diagnosis causes)
const SEVERITY_STYLE: Record<Severity, { bar: string; text: string; bg: string }> = {
  high: { bar: '#bb7827', text: '#74470d', bg: '#fff0d6' },
  critical: { bar: '#c84949', text: '#812626', bg: '#fde8e8' },
  medium: { bar: 'var(--color-accent-2-500)', text: 'var(--color-accent-2-800)', bg: 'var(--color-accent-2-100)' },
  low: { bar: 'var(--color-neutral-400)', text: 'var(--color-neutral-700)', bg: 'var(--color-neutral-100)' },
};

const SUGGESTIONS = [
  { id: 'lame', emoji: '🐔', text: 'Курица хромает, что делать?', textKk: 'Тауық ақсайды, не істеу керек?' },
  { id: 'eggs', emoji: '🥚', text: 'Куры перестали нести яйца', textKk: 'Тауықтар жұмыртқаламай қалды' },
  { id: 'feed', emoji: '🌾', text: 'Норма корма для бройлеров', textKk: 'Бройлерге арналған жем нормасы' },
  { id: 'vitamin', emoji: '🌿', text: 'Признаки авитаминоза у кур', textKk: 'Тауықтардағы авитаминоз белгілері' },
  { id: 'birdflu', emoji: '🦠', text: 'Птичий грипп — признаки', textKk: 'Құс тұмауы — белгілері' },
  { id: 'subsidy', emoji: '📋', text: 'Субсидии МСХ РК 2026', textKk: 'ҚР АШМ субсидиялары 2026' },
  { id: 'bizplan', emoji: '📈', text: 'Бизнес-план птицефабрики', textKk: 'Құс фабрикасына арналған бизнес-жоспар' },
  { id: 'breeding', emoji: '🔬', text: 'Селекция бройлеров — кроссы', textKk: 'Бройлер селекциясы — кросстар' },
];

// Инлайн-калькулятор в чате (клик на "Норма корма для бройлеров") — design_handoff README.
const AGE_GROUPS = [
  { id: 'd1', label: '1–7 дней', labelKk: '1–7 күн', min: 15, max: 20, protein: '22–24%' },
  { id: 'd2', label: '8–21 день', labelKk: '8–21 күн', min: 40, max: 60, protein: '20–22%' },
  { id: 'd3', label: '22–35 дней', labelKk: '22–35 күн', min: 80, max: 120, protein: '18–20%' },
  { id: 'd4', label: '36+ дней', labelKk: '36+ күн', min: 130, max: 160, protein: '16–18%' },
];

// Полноценный калькулятор (кнопка в сайдбаре): вид птицы → подвид → возраст.
// Базовые ориентиры комбикорма/зерна, г на голову в сутки, по верхней границе возраста в днях.
// Куры — подробнее (бройлер / несушка / обычная), остальные виды — базовые нормы на старте.
type Species = 'chicken' | 'quail' | 'goose' | 'duck' | 'turkey';
type FeedBand = [maxAgeDays: number, min: number, max: number];
const FEED_NORMS: Record<string, FeedBand[]> = {
  'chicken.broiler': [[7, 15, 20], [21, 40, 60], [35, 80, 120], [Infinity, 130, 160]],
  'chicken.layer': [[28, 10, 25], [56, 30, 50], [112, 50, 75], [140, 75, 95], [Infinity, 110, 125]],
  'chicken.common': [[28, 10, 25], [56, 35, 55], [112, 60, 85], [Infinity, 120, 140]],
  'quail.meat': [[7, 4, 6], [21, 12, 18], [42, 25, 35], [Infinity, 30, 35]],
  'quail.egg': [[7, 3, 5], [21, 10, 15], [42, 18, 25], [Infinity, 25, 30]],
  goose: [[10, 30, 60], [30, 100, 200], [60, 250, 350], [Infinity, 200, 300]],
  duck: [[10, 20, 50], [20, 80, 140], [40, 150, 220], [Infinity, 180, 250]],
  turkey: [[14, 15, 40], [28, 50, 90], [56, 100, 180], [112, 200, 300], [Infinity, 250, 350]],
};
const SPECIES: { id: Species; emoji: string; subtypes?: string[] }[] = [
  { id: 'chicken', emoji: '🐔', subtypes: ['broiler', 'layer', 'common'] },
  { id: 'quail', emoji: '🐦', subtypes: ['meat', 'egg'] },
  { id: 'goose', emoji: '🪿' },
  { id: 'duck', emoji: '🦆' },
  { id: 'turkey', emoji: '🦃' },
];
const BIRD_LABELS: Record<'ru' | 'kk', Record<string, string>> = {
  ru: { chicken: 'Курица', quail: 'Перепел', goose: 'Гусь', duck: 'Утка', turkey: 'Индейка', broiler: 'Бройлер', layer: 'Несушка', common: 'Обычная', meat: 'Мясной', egg: 'Яичный' },
  kk: { chicken: 'Тауық', quail: 'Бөдене', goose: 'Қаз', duck: 'Үйрек', turkey: 'Күркетауық', broiler: 'Бройлер', layer: 'Жұмыртқалағыш', common: 'Жай тауық', meat: 'Ет бағыты', egg: 'Жұмыртқа бағыты' },
};
function feedCalcRange(species: Species, subtype: string | undefined, ageValue: number, ageUnit: 'days' | 'weeks') {
  const ageDays = ageUnit === 'weeks' ? ageValue * 7 : ageValue;
  const bands = FEED_NORMS[subtype ? `${species}.${subtype}` : species];
  const [, min, max] = bands.find(([maxAge]) => ageDays <= maxAge) ?? bands[bands.length - 1];
  return { min, max };
}
function fmtRu(n: number) { return (Math.round(n * 10) / 10).toString().replace('.', ','); }

const MONTHS_RU = ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня', 'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря'];
const MONTHS_KK = ['қаңтар', 'ақпан', 'наурыз', 'сәуір', 'мамыр', 'маусым', 'шілде', 'тамыз', 'қыркүйек', 'қазан', 'қараша', 'желтоқсан'];
function formatChatDate(d: Date, lang: 'ru' | 'kk') {
  const now = new Date();
  const time = d.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' });
  const sameDay = (a: Date, b: Date) => a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
  const today = lang === 'kk' ? 'Бүгін' : 'Сегодня';
  const yesterdayLabel = lang === 'kk' ? 'Кеше' : 'Вчера';
  if (sameDay(d, now)) return `${today}, ${time}`;
  const yesterday = new Date(now); yesterday.setDate(now.getDate() - 1);
  if (sameDay(d, yesterday)) return `${yesterdayLabel}, ${time}`;
  const months = lang === 'kk' ? MONTHS_KK : MONTHS_RU;
  return `${d.getDate()} ${months[d.getMonth()]}`;
}

// design_handoff_nauryz_ai/README.md — "переключатель ҚАЗ/RU для UI-подписей... глубокий
// контент (диагнозы/рекомендации) пока остаётся только на русском — осознанное ограничение".
interface UiDict {
  kgPerDay: string; isKk: boolean;
  subtitle: string; emptyHeading: string; emptySubtitle: string;
  inputPlaceholder: string; inputPlaceholderShort: string; recording: string; photoBtn: string; voiceBtn: string;
  ariaHideHistory: string; ariaShowHistory: string; ariaClose: string; ariaRemove: string; ariaStop: string; ariaSend: string; ariaDeleteChat: string; ariaTheme: string;
  newChat: string; newChatTitle: string; chatFallback: string; historySection: string; noChats: string; farmer: string;
  searchOn: string; searchOff: string; feedCalcBtn: string;
  tagInspection: string; tagSymptoms: string; tagCauses: string; detailBtn: string; tagClarify: string; probableDirections: string;
  diagnosisTitle: string; causesHeading: string; homeCareHeading: string; vetHeading: string; doneSaveBtn: string;
  inlineCalcTitle: string; calcAgeLabel: string; calcHeadsLabel: string; calcResultPrefix: string; calcProteinLabel: string; calcWaterNote: string; calcHeadsShort: string;
  feedCalcTitle: string; birdTypeLabel: string; ageLabel: string; headsLabel: string; priceLabel: string; pricePlaceholder: string;
  resultLabel: string; perHeadSub: string; dailySub: string; monthlySub: string; costSub: string; waterSub: string; doneBtn: string;
  subtypeLabel: string; calcBaseNote: string; calcGreensNote: string; unitDays: string; unitWeeks: string;
  analyzingTitle: string; analyzingCaption: string;
  langToggle: string;
}

const UI: Record<'ru' | 'kk', UiDict> = {
  ru: {
    subtitle: 'Агро-ассистент', emptyHeading: 'Сәлем! Чем помочь?', emptySubtitle: 'Задай вопрос о птицеводстве или прикрепи фото курицы/птичника — дам предварительную оценку и безопасные следующие шаги',
    inputPlaceholder: 'Опиши проблему или задай вопрос…', inputPlaceholderShort: 'Опиши проблему…', recording: 'Запись…', photoBtn: 'Фото / видео', voiceBtn: 'Голос',
    ariaHideHistory: 'Скрыть историю', ariaShowHistory: 'Показать историю', ariaClose: 'Закрыть', ariaRemove: 'Убрать', ariaStop: 'Остановить', ariaSend: 'Отправить', ariaDeleteChat: 'Удалить чат', ariaTheme: 'Тема',
    newChat: 'Новый чат', newChatTitle: 'Новый чат', chatFallback: 'Чат', historySection: 'История', noChats: 'Нет чатов', farmer: 'Фермер',
    searchOn: 'Веб-поиск включён', searchOff: 'Веб-поиск выключен', feedCalcBtn: 'Калькулятор нормы корма',
    tagInspection: 'Осмотр', tagSymptoms: 'Симптомы', tagCauses: 'Вероятные причины', detailBtn: 'Подробный разбор →', tagClarify: 'Уточняющие вопросы', probableDirections: '⚠️ Вероятные направления',
    diagnosisTitle: 'Предварительная оценка', causesHeading: 'Возможные причины', homeCareHeading: '🏠 Уход до осмотра ветеринаром', vetHeading: 'Когда обращаться к ветеринару', doneSaveBtn: 'Понятно, сохранить в историю',
    inlineCalcTitle: '🧮 Калькулятор корма для бройлеров', calcAgeLabel: 'Возраст птицы', calcHeadsLabel: 'Поголовье (голов)', calcResultPrefix: 'Суточная норма для', calcProteinLabel: 'Белок в корме:', calcWaterNote: 'Вода нужна примерно вдвое больше объёма корма, особенно в жару.', calcHeadsShort: 'гол.',
    feedCalcTitle: 'Калькулятор нормы корма', birdTypeLabel: 'Вид птицы', ageLabel: 'Возраст', headsLabel: 'Количество голов', priceLabel: 'Цена корма за кг, ₸ (необязательно)', pricePlaceholder: 'Например, 250',
    resultLabel: 'Результат', perHeadSub: 'на голову в сутки', dailySub: 'кг/сутки на всё стадо', monthlySub: 'кг в месяц', costSub: 'в месяц на корм', waterSub: 'Ориентировочный расход воды в сутки', doneBtn: 'Готово',
    subtypeLabel: 'Направление', calcBaseNote: 'Это ориентир. Точную норму смотрите на мешке корма или спросите помощника в чате.', calcGreensNote: 'Это ориентир по зерну и комбикорму. Гусям и уткам добавляйте траву и зелень вволю.', unitDays: 'Дни', unitWeeks: 'Недели',
    analyzingTitle: '📸 Анализирую фото…', analyzingCaption: 'Определяю симптомы по изображению…',
    langToggle: 'ҚАЗ', kgPerDay: 'кг/сутки', isKk: false,
  },
  kk: {
    subtitle: 'Агро-көмекші', emptyHeading: 'Сәлем! Немен көмектесейін?', emptySubtitle: 'Құстардың жағдайы, жем және шаруашылық есебі туралы сұраңыз. Жағдайды сипаттаңыз немесе фото тіркеңіз.',
    inputPlaceholder: 'Мәселені сипаттаңыз немесе сұрақ қойыңыз…', inputPlaceholderShort: 'Мәселені сипаттаңыз…', recording: 'Жазылуда…', photoBtn: 'Фото / видео', voiceBtn: 'Дауыс',
    ariaHideHistory: 'Тарихты жасыру', ariaShowHistory: 'Тарихты көрсету', ariaClose: 'Жабу', ariaRemove: 'Алып тастау', ariaStop: 'Тоқтату', ariaSend: 'Жіберу', ariaDeleteChat: 'Чатты жою', ariaTheme: 'Күндізгі / түнгі режим',
    newChat: 'Жаңа чат', newChatTitle: 'Жаңа чат', chatFallback: 'Чат', historySection: 'Тарих', noChats: 'Чаттар жоқ', farmer: 'Фермер',
    searchOn: 'Веб-іздеу қосулы', searchOff: 'Веб-іздеу өшірулі', feedCalcBtn: 'Жем нормасының калькуляторы',
    tagInspection: 'Не көрінеді', tagSymptoms: 'Белгілер', tagCauses: 'Ықтимал себептер', detailBtn: 'Толық талдау →', tagClarify: 'Нақтылау сұрақтары', probableDirections: '⚠️ Ықтимал бағыттар',
    diagnosisTitle: 'Алдын ала бағалау', causesHeading: 'Ықтимал себептер', homeCareHeading: '🏠 Ветеринарға дейінгі күтім', vetHeading: 'Ветеринарға қашан жүгіну керек', doneSaveBtn: 'Түсінікті, тарихқа сақтау',
    inlineCalcTitle: '🧮 Бройлерге арналған жем калькуляторы', calcAgeLabel: 'Құстың жасы', calcHeadsLabel: 'Бас саны', calcResultPrefix: 'Тәуліктік норма', calcProteinLabel: 'Жемдегі ақуыз:', calcWaterNote: 'Су жемнен шамамен екі есе көп керек, ыстықта одан да көп.', calcHeadsShort: 'бас',
    feedCalcTitle: 'Жем нормасының калькуляторы', birdTypeLabel: 'Құс түрі', ageLabel: 'Жасы', headsLabel: 'Бас саны', priceLabel: 'Жемнің 1 кг бағасы, ₸ (міндетті емес)', pricePlaceholder: 'Мысалы, 250',
    resultLabel: 'Нәтиже', perHeadSub: 'бір басқа тәулігіне', dailySub: 'кг тәулігіне, барлық құсқа', monthlySub: 'кг айына', costSub: 'айына жемге', waterSub: 'Тәулігіне шамамен қажет су', doneBtn: 'Дайын',
    subtypeLabel: 'Бағыты', calcBaseNote: 'Бұл — бағдар. Нақты норманы жем қапшығынан қараңыз немесе чатта көмекшіден сұраңыз.', calcGreensNote: 'Бұл — дән мен құрама жемге арналған бағдар. Қаз бен үйрекке шөп пен көк балаусаны еркін беріңіз.', unitDays: 'Күн', unitWeeks: 'Апта',
    analyzingTitle: '📸 Фотоны талдап жатырмын…', analyzingCaption: 'Суреттен белгілерді анықтап жатырмын…',
    langToggle: 'RU', kgPerDay: 'кг/тәулік', isKk: true,
  },
};

// Логотип-росток из design-handoff (Nauryz AI - Web.dc.html) — воспроизведён как есть, не заменён на Lucide.
// Keep the Kazakh welcome copy aligned with the preliminary-assessment safety wording.
UI.kk.emptySubtitle = 'Құс шаруашылығы туралы сұрақ қойыңыз немесе тауықтың не құс қораның фотосын тіркеңіз — алдын ала бағалап, қауіпсіз келесі қадамдарды ұсынамын';

// Vector redraw of the original logo (public/brand/nauryz-logo.png): egg, rooster and a
// "circuit" comb. Colors come from --logo-line / --logo-accent so it sits on any surface
// without a white plate. Keep in sync with public/brand/nauryz-mark.svg and app/icon.svg.
function LogoMark({ className = '', decorative = false }: { className?: string; decorative?: boolean }) {
  return (
    <svg className={`nauryz-mark ${className}`} viewBox="0 0 100 120" focusable="false"
      {...(decorative ? { 'aria-hidden': true } : { role: 'img', 'aria-label': 'Nauryz AI' })}>
      <path fill="var(--logo-line, #173b2f)" fillRule="evenodd" d="M50 7C73 7 92 41 92 71C92 98 73 114 50 114C27 114 8 98 8 71C8 41 27 7 50 7ZM51 10.2C71.5 10.2 89.4 42 89.4 71C89.4 96 71.5 110.6 50.5 110.6C29.5 110.6 12.6 96 12.6 71C12.6 42 29.5 10.2 51 10.2Z" />
      <g fill="none" stroke="var(--logo-line, #173b2f)" strokeWidth={3.1} strokeLinecap="round" strokeLinejoin="round">
        <path d="M73.1 58.5C68.5 53 62 49 55 48.6C47 48.2 40 51.5 35 57.5C30.5 63.5 29 70 28.8 77C28.6 87 30.5 95 34.5 100.5C38.5 105 47.5 105.5 53 102.5C58.5 99.5 61 93.5 61 87.5C61 82 61 78 59.7 74.4" />
        <path d="M73.1 58.5L64.2 59.6" />
        <path d="M62.2 60.4C57.4 63.6 55.6 68.8 58 72.4C60.4 75.2 64.8 73.8 65.8 70.2C66.6 66.8 64.8 63 62.2 60.4Z" strokeWidth={2.8} />
      </g>
      <ellipse cx="56" cy="53.4" rx="1.9" ry="1.6" fill="var(--logo-line, #173b2f)" />
      <g fill="none" stroke="var(--logo-accent, #d67f48)" strokeLinecap="round" strokeLinejoin="round">
        <path d="M40.8 50.6C37.2 46.2 35 39.6 34.6 32.6C37.6 35 40.6 36 42.6 35.4C42.6 32.8 43.6 30.8 45.6 29.4C46.6 32.4 48.6 34 50.6 34C51.6 31.6 53.6 30 56.2 29.6C56.2 32.4 57.2 34.6 58.6 35.6C60.6 35 62.6 35.6 64.6 37C63.2 39.8 63.4 43.4 63.8 48.4" strokeWidth={2.8} />
        <path d="M44.4 46L46.6 41.8M49.6 45.6V39.8M54.4 45.6L56.4 41.6M59.2 47L60.8 43.4" strokeWidth={1.4} />
      </g>
      <g fill="var(--logo-accent, #d67f48)">
        <circle cx="46.9" cy="41.2" r="1.3" /><circle cx="49.6" cy="39.2" r="1.3" /><circle cx="56.7" cy="41" r="1.3" /><circle cx="61.1" cy="42.8" r="1.3" />
      </g>
    </svg>
  );
}

// Mark plus the NAURYZ wordmark, for the sidebar brand block.
function Logo({ className = '', sub, role }: { className?: string; sub?: string; role?: string }) {
  return (
    <span className={`nauryz-lockup ${className}`} role="img" aria-label="Nauryz AI">
      <LogoMark decorative />
      <span className="nauryz-word" aria-hidden="true">NAURYZ{sub && <small>{sub}</small>}{role && <small className="nauryz-role">{role}</small>}</span>
    </span>
  );
}

// design_handoff README: "swaps a set of CSS custom properties... on the root container
// with a .25s transition; accent hues stay the same in both themes". Values copied 1:1
// from the prototype's darkThemeVars(). --color-accent-onbg is the token used for any
// accent-colored text sitting directly on the page/card background (see SEVERITY_STYLE
// and .chat-del:hover for why: accent-700/800 text hardcoded on a bg that flips dark
// would go near-invisible — this token flips instead so the text stays readable).
// Theme tokens live in workspace.css on <html> (:root / :root.theme-dark), so dialogs
// rendered outside the layout get the same theme.

// Қошқар мүйіз (ram's horn) — the base motif of Kazakh ornament, drawn in a 60×40 box.
const HORN_PATH = 'M30 39V24M30 24C30 11 19 6 12.5 11.5C7 16.5 10.5 25 17 23.5C21.5 22.5 20.5 16.5 16.5 17M30 24C30 11 41 6 47.5 11.5C53 16.5 49.5 25 43 23.5C38.5 22.5 39.5 16.5 43.5 17';

// Шаңырақ (yurt crown) as a thin-line technical drawing; only the tick scale moves, slowly.
function ShanyrakDrawing({ shanyrakNote, hornNote }: { shanyrakNote?: string; hornNote?: string }) {
  return (
    <div className="sh-drawing" aria-hidden="true">
      <svg viewBox="-220 -220 440 440">
        <circle r="200" className="sh-line" />
        <circle r="176" className="sh-line" strokeDasharray="1 5" />
        <g className="sh-ticks">
          {Array.from({ length: 36 }, (_, i) => <line key={i} x1="0" y1="-146" x2="0" y2="-160" transform={`rotate(${i * 10})`} />)}
        </g>
        <g className="sh-horns">
          {[0, 90, 180, 270].map(a => <path key={a} d={HORN_PATH} vectorEffect="non-scaling-stroke" transform={`rotate(${a}) translate(-16 -214) scale(${32 / 60} ${21 / 40})`} />)}
        </g>
        <path className="sh-line-2" d="M-200 0H-140M140 0H200M90 -90L150 -150H215M-90 90L-150 150H-215" />
        <g className="sh-brass">
          <circle r="128" strokeWidth="1.2" />
          <circle r="120" strokeWidth=".6" strokeOpacity=".6" />
          <path strokeWidth="1.4" strokeOpacity=".85" d="M-117 -36Q0 -72 117 -36M-118 0Q0 -36 118 0M-117 36Q0 0 117 36M-36 -117Q-72 0 -36 117M0 -118Q-36 0 0 118M36 -117Q0 0 36 117" />
        </g>
        <circle r="62" className="sh-core" />
      </svg>
      <div className="sh-logo"><LogoMark decorative /></div>
      {shanyrakNote && <div className="sh-callout sh-callout-a"><span>Шаңырақ</span>{shanyrakNote}</div>}
      {hornNote && <div className="sh-callout sh-callout-b"><span>Қошқар мүйіз</span>{hornNote}</div>}
    </div>
  );
}

// Низкоопаcity фоновый паттерн (пшеница/лист/яйцо/перо) — design_handoff README
// "Background ornaments". data-URI строится через encodeURIComponent (не ручной
// #→%23), иначе спецсимволы ломают background-image.
function ornamentBg(darkMode: boolean): string {
  const c = darkMode ? { wheat: '#f6a06b', leaf: '#b9c79a', op: '0.09' } : { wheat: '#c67139', leaf: '#7a8a5e', op: '0.06' };
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="260" height="260" viewBox="0 0 260 260">`
    + `<g fill="none" stroke="${c.wheat}" stroke-width="1.6" stroke-linecap="round" opacity="${c.op}">`
    + `<line x1="30" y1="20" x2="30" y2="80"/>`
    + `<ellipse cx="25" cy="30" rx="5" ry="9" transform="rotate(-20 25 30)"/><ellipse cx="35" cy="30" rx="5" ry="9" transform="rotate(20 35 30)"/>`
    + `<ellipse cx="25" cy="45" rx="5" ry="9" transform="rotate(-20 25 45)"/><ellipse cx="35" cy="45" rx="5" ry="9" transform="rotate(20 35 45)"/>`
    + `<ellipse cx="25" cy="60" rx="5" ry="9" transform="rotate(-20 25 60)"/><ellipse cx="35" cy="60" rx="5" ry="9" transform="rotate(20 35 60)"/>`
    + `</g>`
    + `<g fill="none" stroke="${c.leaf}" stroke-width="1.6" opacity="${c.op}">`
    + `<path d="M170 50 C190 55 198 75 185 95 C170 85 165 65 170 50Z"/>`
    + `<line x1="170" y1="50" x2="185" y2="95"/>`
    + `</g>`
    + `<g fill="none" stroke="${c.wheat}" stroke-width="1.4" opacity="${c.op}">`
    + `<ellipse cx="70" cy="180" rx="16" ry="21"/>`
    + `</g>`
    + `<g fill="none" stroke="${c.leaf}" stroke-width="1.4" opacity="${c.op}">`
    + `<path d="M200 180 C215 185 220 200 212 212 C200 215 190 202 200 180Z"/>`
    + `<path d="M200 180 C198 195 200 205 206 212" stroke-width="1"/>`
    + `</g>`
    + `</svg>`;
  return `url("data:image/svg+xml,${encodeURIComponent(svg)}")`;
}

function DiagnosisCard({ diagnosis, onOpen, ui }: { diagnosis: DiagnosisData; onOpen: () => void; ui: UiDict }) {
  const topCauses = diagnosis.causes.slice(0, 2);
  return (
    <div className="diag-card">
      <span className="tag tag-accent">{ui.tagInspection}</span>
      <div className="diag-text">{diagnosis.inspection}</div>
      <span className="tag tag-accent-2">{ui.tagSymptoms}</span>
      <ul className="diag-symptoms">{diagnosis.symptoms.map((s, i) => <li key={i}>{s}</li>)}</ul>
      {topCauses.length > 0 && (
        <>
          <span className="tag tag-neutral">{ui.tagCauses}</span>
          <div className="diag-causes">
            {topCauses.map((c, i) => (
              <div key={i}>
                <div className="diag-cause-row"><span>{c.name}</span></div>
                <div className="diag-bar-track"><div className="diag-bar-fill" style={{ width: '100%', background: SEVERITY_STYLE[c.severity].bar }} /></div>
              </div>
            ))}
          </div>
        </>
      )}
      <button className="pill-btn" style={{ marginTop: 2, alignSelf: 'flex-start' }} onClick={onOpen}>{ui.detailBtn}</button>
    </div>
  );
}

function useDialog(onClose: () => void) {
  const ref = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const close = useRef(onClose); close.current = onClose;
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    const background = document.querySelector('.layout') as HTMLElement | null;
    const wasInert = background?.inert;
    if (background) background.inert = true;
    const sheet = ref.current;
    if (!sheet) return;
    const controls = () => Array.from(sheet.querySelectorAll<HTMLElement>('button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex="0"]')).filter(el => el.getClientRects().length);
    (controls()[0] ?? sheet).focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') { event.preventDefault(); close.current(); }
      if (event.key !== 'Tab') return;
      const items = controls();
      if (!items.length) { event.preventDefault(); sheet.focus(); return; }
      if (event.shiftKey && (document.activeElement === items[0] || document.activeElement === sheet)) { event.preventDefault(); items[items.length - 1].focus(); }
      else if (!event.shiftKey && document.activeElement === items[items.length - 1]) { event.preventDefault(); items[0].focus(); }
    };
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
      if (background) background.inert = !!wasInert;
      if (previous?.isConnected) previous.focus();
    };
  }, []);
  return { ref, titleId };
}

function DiagnosisModal({ diagnosis, onClose, ui }: { diagnosis: DiagnosisData; onClose: () => void; ui: UiDict }) {
  const dialog = useDialog(onClose);
  return (
    <div className="dlg-backdrop" onClick={e => e.target === e.currentTarget && onClose()}>
      <div ref={dialog.ref} role="dialog" aria-modal="true" aria-labelledby={dialog.titleId} tabIndex={-1} className="dlg-sheet">
        <div className="dlg-header">
          <span id={dialog.titleId}>{ui.diagnosisTitle}</span>
          <button className="icon-btn" onClick={onClose} aria-label={ui.ariaClose}><X size={14} strokeWidth={2.75} /></button>
        </div>
        <div className="dlg-body">
          <div className="dlg-inspection">
            <span className="tag tag-accent">{ui.tagInspection}</span>
            <div className="dlg-inspection-text">{diagnosis.inspection}</div>
          </div>

          <div>
            <h4 className="dlg-h4">{ui.tagSymptoms}</h4>
            <div className="dlg-symptom-chips">{diagnosis.symptoms.map((s, i) => <span key={i} className="tag tag-neutral">{s}</span>)}</div>
          </div>

          {diagnosis.causes.length > 0 && (
            <div>
              <h4 className="dlg-h4">{ui.causesHeading}</h4>
              <div className="dlg-causes">
                {diagnosis.causes.map((c, i) => {
                  const sev = SEVERITY_STYLE[c.severity];
                  return (
                    <div key={i} className="dlg-cause-card" style={{ background: sev.bg }}>
                      <div className="dlg-cause-row"><span style={{ color: sev.text }}>{c.name}</span></div>
                      <div className="diag-bar-track" style={{ background: 'rgba(255,255,255,0.6)' }}><div className="diag-bar-fill" style={{ width: '100%', background: sev.bar }} /></div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {diagnosis.homeCare.length > 0 && (
            <div>
              <h4 className="dlg-h4">{ui.homeCareHeading}</h4>
              <div className="dlg-numbered">
                {diagnosis.homeCare.map((t, i) => <div key={i} className="dlg-numbered-row"><span className="dlg-num dlg-num-care">{i + 1}</span><span>{t}</span></div>)}
              </div>
            </div>
          )}

          {diagnosis.recommendations.length > 0 && (
            <div>
              <h4 className="dlg-h4">{ui.vetHeading}</h4>
              <div className="dlg-numbered">
                {diagnosis.recommendations.map((t, i) => <div key={i} className="dlg-numbered-row"><span className="dlg-num dlg-num-vet">{i + 1}</span><span>{t}</span></div>)}
              </div>
            </div>
          )}
        </div>
        <div className="dlg-actions">
          <button className="sb-new" style={{ width: 'auto', padding: '10px 20px' }} onClick={onClose}>{ui.doneSaveBtn}</button>
        </div>
      </div>
    </div>
  );
}

// Уточняющие вопросы вместо мгновенного диагноза при неполном описании симптомов
// (TASK_DESIGN_IMPLEMENTATION.md п.4 — реальное поведение бэкенда, см. CLARIFY_JSON_INSTRUCTIONS
// в app/api/chat/route.ts). Ответ пользователя на эти вопросы — обычное следующее сообщение
// в том же чате; модель сама увидит, что деталей достаточно, и даст обычный markdown-разбор.
function ClarifyCard({ clarify, ui }: { clarify: ClarifyData; ui: UiDict }) {
  return (
    <div className="diag-card">
      <span className="tag tag-accent">{ui.tagClarify}</span>
      <div className="calc-card-title" style={{ fontSize: 16 }}>{clarify.title}</div>
      <div className="diag-text">{inlineMd(clarify.intro)}</div>
      {clarify.groups.map((g, i) => (
        <div key={i}>
          <div className="clarify-group-heading">{g.heading}</div>
          <div className="diag-text">{inlineMd(g.itemsText)}</div>
        </div>
      ))}
      {clarify.causesPreview.length > 0 && (
        <>
          <div className="clarify-group-heading">{ui.probableDirections}</div>
          <div className="clarify-causes-preview">
            {clarify.causesPreview.map((c, i) => <div key={i}>• {inlineMd(c)}</div>)}
          </div>
        </>
      )}
      <div className="clarify-closing">{inlineMd(clarify.closing)}</div>
    </div>
  );
}

// Живой калькулятор в самом сообщении чата — реальное состояние, не заскриптованный текст
// (design_handoff README: "Норма корма для бройлеров" quick question).
function InlineCalcCard({ ageId, heads, onAgeChange, onHeadsChange, ui }: {
  ageId: string; heads: number; onAgeChange: (id: string) => void; onHeadsChange: (n: number) => void; ui: UiDict;
}) {
  const group = AGE_GROUPS.find(g => g.id === ageId) || AGE_GROUPS[0];
  const resultText = heads > 0 ? `${fmtRu(heads * group.min / 1000)}–${fmtRu(heads * group.max / 1000)} ${ui.kgPerDay}` : '—';
  return (
    <div className="diag-card">
      <div className="calc-card-title">{ui.inlineCalcTitle}</div>
      <div className="calc-field">
        <label className="calc-label">{ui.calcAgeLabel}</label>
        <div className="calc-seg-wrap">
          {AGE_GROUPS.map(g => (
            <button key={g.id} className={`calc-seg-btn ${g.id === ageId ? 'active' : ''}`} onClick={() => onAgeChange(g.id)}>{ui.isKk ? g.labelKk : g.label}</button>
          ))}
        </div>
      </div>
      <div className="calc-field">
        <label className="calc-label">{ui.calcHeadsLabel}</label>
        <input className="calc-input" type="number" aria-label={ui.headsLabel} min={0} value={heads} onChange={e => onHeadsChange(Math.max(0, parseInt(e.target.value, 10) || 0))} />
      </div>
      <div className="calc-result">
        <div className="calc-result-label">{ui.calcResultPrefix} {heads} {ui.calcHeadsShort} ({ui.isKk ? group.labelKk : group.label})</div>
        <div className="calc-result-big">{resultText}</div>
        <div className="calc-result-sub">{ui.calcProteinLabel} {group.protein}</div>
      </div>
      <div className="calc-note">{ui.calcWaterNote}</div>
    </div>
  );
}

function FeedCalcModal({ onClose, ui, lang }: { onClose: () => void; ui: UiDict; lang: 'ru' | 'kk' }) {
  const dialog = useDialog(onClose);
  const [species, setSpecies] = useState<Species>('chicken');
  const [subtypes, setSubtypes] = useState<Record<string, string>>({ chicken: 'broiler', quail: 'meat' });
  const [ageValue, setAgeValue] = useState(14);
  const [ageUnit, setAgeUnit] = useState<'days' | 'weeks'>('days');
  const [heads, setHeads] = useState(100);
  const [price, setPrice] = useState(0);

  const speciesInfo = SPECIES.find(s => s.id === species)!;
  const subtype = speciesInfo.subtypes ? subtypes[species] : undefined;
  const range = feedCalcRange(species, subtype, ageValue, ageUnit);
  const labels = BIRD_LABELS[lang];
  const avgG = (range.min + range.max) / 2;
  const dailyKg = (avgG * heads) / 1000;
  const monthlyKg = (avgG * heads * 30) / 1000;
  const monthlyCost = Math.round(monthlyKg * price);
  const waterL = dailyKg * 2;

  return (
    <div className="dlg-backdrop" onClick={e => e.target === e.currentTarget && onClose()}>
      <div ref={dialog.ref} role="dialog" aria-modal="true" aria-labelledby={dialog.titleId} tabIndex={-1} className="dlg-sheet" style={{ width: 'min(460px, 100%)' }}>
        <div className="dlg-header">
          <span id={dialog.titleId}>{ui.feedCalcTitle}</span>
          <button className="icon-btn" onClick={onClose} aria-label={ui.ariaClose}><X size={14} strokeWidth={2.75} /></button>
        </div>
        <div className="dlg-body">
          <div className="calc-field">
            <span className="calc-label">{ui.birdTypeLabel}</span>
            <div className="calc-species" role="group" aria-label={ui.birdTypeLabel}>
              {SPECIES.map(s => (
                <button key={s.id} className={`calc-species-btn ${s.id === species ? 'active' : ''}`} aria-pressed={s.id === species} onClick={() => setSpecies(s.id)}>
                  <span className="calc-species-emoji" aria-hidden="true">{s.emoji}</span>{labels[s.id]}
                </button>
              ))}
            </div>
          </div>
          {speciesInfo.subtypes && (
            <div className="calc-field">
              <span className="calc-label">{ui.subtypeLabel}</span>
              <div className="calc-seg-wrap" role="group" aria-label={ui.subtypeLabel}>
                {speciesInfo.subtypes.map(id => (
                  <button key={id} className={`calc-seg-btn flex1 ${id === subtype ? 'active' : ''}`} aria-pressed={id === subtype} onClick={() => setSubtypes(p => ({ ...p, [species]: id }))}>{labels[id]}</button>
                ))}
              </div>
            </div>
          )}
          <div className="calc-field">
            <label className="calc-label">{ui.ageLabel}</label>
            <div className="calc-age-row">
              <input className="calc-input" aria-label={ui.ageLabel} type="number" min={0} value={ageValue} onChange={e => setAgeValue(Math.max(0, parseInt(e.target.value, 10) || 0))} style={{ flex: 1 }} />
              <div className="calc-seg-wrap">
                <button className={`calc-seg-btn ${ageUnit === 'days' ? 'active' : ''}`} onClick={() => setAgeUnit('days')}>{ui.unitDays}</button>
                <button className={`calc-seg-btn ${ageUnit === 'weeks' ? 'active' : ''}`} onClick={() => setAgeUnit('weeks')}>{ui.unitWeeks}</button>
              </div>
            </div>
          </div>
          <div className="calc-field">
            <label className="calc-label">{ui.headsLabel}</label>
            <input className="calc-input" aria-label={ui.headsLabel} type="number" min={0} value={heads} onChange={e => setHeads(Math.max(0, parseInt(e.target.value, 10) || 0))} />
          </div>
          <div className="calc-field">
            <label className="calc-label">{ui.priceLabel}</label>
            <input className="calc-input" aria-label={ui.priceLabel} type="number" min={0} placeholder={ui.pricePlaceholder} value={price || ''} onChange={e => setPrice(Math.max(0, parseFloat(e.target.value) || 0))} />
          </div>

          <div className="calc-result">
            <div className="calc-result-label">{ui.resultLabel}</div>
            <div className="calc-result-big">{range.min}–{range.max} г</div>
            <div className="calc-result-sub">{ui.perHeadSub}</div>
            <div className="calc-hr" />
            <div className="calc-result-mid">{fmtRu(dailyKg)} кг</div>
            <div className="calc-result-sub">{ui.dailySub}</div>
            <div className="calc-result-mid">{Math.round(monthlyKg)} кг</div>
            <div className="calc-result-sub">{ui.monthlySub}</div>
            {price > 0 && (
              <>
                <div className="calc-result-mid">{monthlyCost.toLocaleString('ru-RU')} ₸</div>
                <div className="calc-result-sub">{ui.costSub}</div>
              </>
            )}
          </div>

          <div className="calc-water-card">
            <div className="calc-water-title">💧 {fmtRu(waterL)} л</div>
            <div className="calc-result-sub">{ui.waterSub}</div>
          </div>
          <div className="calc-note">{species === 'goose' || species === 'duck' ? ui.calcGreensNote : ui.calcBaseNote}</div>
        </div>
        <div className="dlg-actions">
          <button className="sb-new" style={{ width: 'auto', padding: '10px 20px' }} onClick={onClose}>{ui.doneBtn}</button>
        </div>
      </div>
    </div>
  );
}

// Project info lives here, not on the start screen: the start screen stays a plain
// "ask a question" page for farmers who are not used to apps.
const ABILITY_ICONS: Record<string, typeof Camera> = { photo: Camera, voice: Mic, calc: Calculator, lang: Globe };
function AboutModal({ onClose, lang }: { onClose: () => void; lang: 'ru' | 'kk' }) {
  const dialog = useDialog(onClose);
  const copy = WORKSPACE_COPY[lang];
  return (
    <div className="dlg-backdrop" onClick={e => e.target === e.currentTarget && onClose()}>
      <div ref={dialog.ref} role="dialog" aria-modal="true" aria-labelledby={dialog.titleId} tabIndex={-1} className="dlg-sheet about-sheet">
        <div className="dlg-header">
          <span id={dialog.titleId}>{copy.aboutTitle}</span>
          <button className="icon-btn" onClick={onClose} aria-label={UI[lang].ariaClose}><X size={14} strokeWidth={2.75} /></button>
        </div>
        <div className="dlg-body">
          <p className="about-intro">{copy.aboutIntro}</p>
          <h3 className="about-h">{copy.abilitiesTitle}</h3>
          <ul className="about-abilities">
            {copy.abilities.map(([icon, title, text]) => {
              const Icon = ABILITY_ICONS[icon];
              return (
                <li key={icon}>
                  <span className="about-icon" aria-hidden="true"><Icon size={22} strokeWidth={1.75} /></span>
                  <span><strong>{title}</strong>{text}</span>
                </li>
              );
            })}
          </ul>
          <h3 className="about-h">{copy.symbolsTitle}</h3>
          <div className="about-symbols">
            <ShanyrakDrawing shanyrakNote={copy.shanyrakNote} hornNote={copy.hornNote} />
            <p>{copy.symbolsText}</p>
          </div>
        </div>
        <div className="dlg-actions">
          <button className="sb-new" style={{ width: 'auto', padding: '10px 20px' }} onClick={onClose}>{copy.aboutCta}</button>
        </div>
      </div>
    </div>
  );
}

/** Reveals a live answer gradually instead of in network-sized jumps; old messages show at once. */
function SmoothText({ text, live, onGrow }: { text: string; live: boolean; onGrow?: () => void }) {
  const animate = useRef<boolean | null>(null);
  const [shown, setShown] = useState(0);
  if (animate.current === null) animate.current = live;
  const visible = animate.current ? Math.min(shown, text.length) : text.length;
  useEffect(() => {
    if (!animate.current || shown >= text.length) return;
    const frame = requestAnimationFrame(() => {
      const left = text.length - shown;
      // ~2 chars a frame, faster when far behind so a long answer never lags much.
      setShown(n => Math.min(text.length, n + Math.max(2, Math.ceil(left / 24))));
      onGrow?.();
    });
    return () => cancelAnimationFrame(frame);
  }, [shown, text, onGrow]);
  return <>{renderMarkdown(text.slice(0, visible))}{visible < text.length && <span className="type-caret" aria-hidden="true" />}</>;
}

function renderMarkdown(text: string) {
  const lines = text.split('\n');
  const result: React.ReactNode[] = [];
  let i = 0;
  while (i < lines.length) {
    const blockKey = i; // Stable start line; consuming a block must not reuse the next block's key.
    const line = lines[i];
    if (i + 1 < lines.length && lines[i + 1].match(/^\|[-: |]+\|$/)) {
      const tl: string[] = [];
      while (i < lines.length && lines[i].startsWith('|')) { tl.push(lines[i]); i++; }
      const rows = tl.map(l => l.split('|').filter((_, x, a) => x > 0 && x < a.length - 1).map(c => c.trim()));
      const [hdr, , ...body] = rows;
      result.push(
        <div key={blockKey} className="md-table-wrap">
          <table className="md-table">
            <thead><tr>{hdr.map((c, j) => <th key={j}>{inlineMd(c)}</th>)}</tr></thead>
            <tbody>{body.map((r, ri) => <tr key={ri}>{r.map((c, ci) => <td key={ci}>{inlineMd(c)}</td>)}</tr>)}</tbody>
          </table>
        </div>
      ); continue;
    }
    if (line.startsWith('# ')) result.push(<h1 key={blockKey} className="md-h1">{inlineMd(line.slice(2))}</h1>);
    else if (line.startsWith('## ')) result.push(<h2 key={blockKey} className="md-h2">{inlineMd(line.slice(3))}</h2>);
    else if (line.startsWith('### ')) result.push(<h3 key={blockKey} className="md-h3">{inlineMd(line.slice(4))}</h3>);
    else if (line.match(/^---+$/)) result.push(<hr key={blockKey} className="md-hr" />);
    else if (line.startsWith('```')) {
      const cl: string[] = []; i++;
      while (i < lines.length && !lines[i].startsWith('```')) { cl.push(lines[i]); i++; }
      result.push(<pre key={blockKey} className="md-code"><code>{cl.join('\n')}</code></pre>);
    } else if (line.match(/^[-*•] /)) {
      const items: string[] = [];
      while (i < lines.length && lines[i].match(/^[-*•] /)) { items.push(lines[i].replace(/^[-*•] /, '')); i++; }
      result.push(<ul key={blockKey} className="md-ul">{items.map((it, j) => <li key={j}>{inlineMd(it)}</li>)}</ul>); continue;
    } else if (line.match(/^\d+\. /)) {
      const items: string[] = [];
      while (i < lines.length && lines[i].match(/^\d+\. /)) { items.push(lines[i].replace(/^\d+\. /, '')); i++; }
      result.push(<ol key={blockKey} className="md-ol">{items.map((it, j) => <li key={j}>{inlineMd(it)}</li>)}</ol>); continue;
    } else if (line.trim() === '') result.push(<div key={blockKey} className="md-sp" />);
    else result.push(<p key={blockKey} className="md-p">{inlineMd(line)}</p>);
    i++;
  }
  return result;
}

function inlineMd(text: string): React.ReactNode {
  return text.split(/(\*\*.*?\*\*|\*.*?\*|`.*?`)/g).map((p, i) => {
    if (p.startsWith('**') && p.endsWith('**')) return <strong key={i}>{p.slice(2, -2)}</strong>;
    if (p.startsWith('*') && p.endsWith('*')) return <em key={i}>{p.slice(1, -1)}</em>;
    if (p.startsWith('`') && p.endsWith('`')) return <code key={i} className="md-ic">{p.slice(1, -1)}</code>;
    return p;
  });
}

export default function NauryzAI() {
  const [chats, setChats] = useState<Chat[]>([]);
  const [activeChatId, setActiveChatId] = useState<string | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [pendingImage, setPendingImage] = useState<ImageData | null>(null);
  const [pendingVideo, setPendingVideo] = useState<{ frames: ImageData[]; preview: string } | null>(null);
  const [isExtractingVideo, setIsExtractingVideo] = useState(false);
  const [isRecording, setIsRecording] = useState(false);
  const [showFeedCalc, setShowFeedCalc] = useState(false);
  const [showAbout, setShowAbout] = useState(false);
  const [calcAgeId, setCalcAgeId] = useState('d1');
  const [calcHeads, setCalcHeads] = useState(50);
  const [searchMode, setSearchMode] = useState(false);
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [darkMode, setDarkMode] = useState(false);
  const [lang, setLang] = useState<'ru' | 'kk'>('ru');
  const [preferencesReady, setPreferencesReady] = useState(false);
  const [historyReady, setHistoryReady] = useState(false);
  const [historyError, setHistoryError] = useState<'read' | 'write' | null>(null);
  const [demoMode, setDemoMode] = useState(false);
  const [abortController, setAbortController] = useState<AbortController | null>(null);
  const [sessionCost, setSessionCost] = useState(0);
  const [activeDiagnosis, setActiveDiagnosis] = useState<DiagnosisData | null>(null);

  const [requestError, setRequestError] = useState('');
  const sidebarRef = useRef<HTMLElement>(null);
  useEffect(() => { if (sidebarRef.current) sidebarRef.current.inert = !sidebarOpen; }, [sidebarOpen]);
  const bottomRef = useRef<HTMLDivElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const recognitionRef = useRef<any>(null);
  const activeRequestRef = useRef<AbortController | null>(null);
  const requestIdRef = useRef(0);

  useEffect(() => { setSidebarOpen(false); }, []);
  // The one-row mobile composer (globals.css, max-width 767px) needs a placeholder that fits.
  const [compactComposer, setCompactComposer] = useState(false);
  useEffect(() => {
    const query = window.matchMedia('(max-width: 767px)');
    const update = () => setCompactComposer(query.matches);
    update();
    query.addEventListener('change', update);
    return () => query.removeEventListener('change', update);
  }, []);
  useEffect(() => {
    const controller = new AbortController();
    fetch('/api/chat/status', { cache: 'no-store', signal: controller.signal })
      .then(response => response.ok ? response.json() : null)
      .then(status => { if (!controller.signal.aborted) setDemoMode(status?.mode === 'mock'); }).catch(() => {});
    return () => controller.abort();
  }, []);
  useEffect(() => {
    try {
      const savedDark = localStorage.getItem('nauryz-dark'); if (savedDark) setDarkMode(savedDark === '1');
      const savedLang = localStorage.getItem('nauryz-lang'); if (savedLang === 'kk' || savedLang === 'ru') setLang(savedLang);
    } catch {}
    setPreferencesReady(true);
  }, []);
  // Do not overwrite stored preferences with the initial SSR defaults before hydration.
  useEffect(() => { if (preferencesReady) try { localStorage.setItem('nauryz-dark', darkMode ? '1' : '0'); } catch {} }, [darkMode, preferencesReady]);
  useEffect(() => {
    document.documentElement.classList.toggle('theme-dark', darkMode);
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', darkMode ? '#12170e' : '#ebe6dc');
  }, [darkMode]);
  useEffect(() => {
    if (!preferencesReady) return;
    document.documentElement.lang = lang;
    try { localStorage.setItem('nauryz-lang', lang); } catch {}
  }, [lang, preferencesReady]);
  useEffect(() => {
    try {
      const saved = localStorage.getItem('nauryz-v4');
      if (saved) {
        const parsed: Chat[] = JSON.parse(saved);
        const savedLanguage = localStorage.getItem('nauryz-lang') === 'kk' ? 'kk' : 'ru';
        const c = parsed.map(ch => ({ ...ch, createdAt: new Date(ch.createdAt), messages: recoverInterruptedMessages(ch.messages.map(m => ({ ...m, timestamp: new Date(m.timestamp) })), interruptedReplyText(savedLanguage)) }));
        setChats(c);
        if (c.length > 0) { setActiveChatId(c[c.length - 1].id); setMessages(c[c.length - 1].messages); }
      }
      setHistoryReady(true);
    } catch { setHistoryError('read'); }
  }, []);
  // Persist questions, partial replies, and errors too, not only successful completions.
  useEffect(() => {
    if (!activeChatId) return;
    setChats(prev => prev.map(chat => chat.id === activeChatId ? { ...chat, messages } : chat));
  }, [messages, activeChatId]);
  useEffect(() => {
    // Never replace existing storage with the initial empty SSR state or after a failed read.
    if (!historyReady) return;
    try { localStorage.setItem('nauryz-v4', JSON.stringify(chats)); setHistoryError(null); }
    catch { setHistoryError('write'); }
  }, [chats, historyReady]);
  // One scroll owner for the feed. Restarting a smooth scroll on every streamed chunk made the screen
  // shake, so only a newly added message glides into view; growing text follows instantly, and only
  // while the reader is already near the bottom.
  const messageCountRef = useRef(0);
  useEffect(() => {
    const box = document.querySelector<HTMLElement>('.content');
    if (!box) return;
    const added = messages.length !== messageCountRef.current;
    messageCountRef.current = messages.length;
    if (added) box.scrollTo({ top: box.scrollHeight, behavior: 'smooth' });
    else if (box.scrollHeight - box.scrollTop - box.clientHeight < 160) box.scrollTop = box.scrollHeight;
  }, [messages, isLoading]);
  useEffect(() => { if (!input && textareaRef.current) textareaRef.current.style.height = 'auto'; }, [input]);
  useEffect(() => () => {
    requestIdRef.current += 1;
    activeRequestRef.current?.abort();
  }, []);

  const homeLabel = 'Nauryz AI — ' + (lang === 'kk' ? 'Басты бет' : 'Главная');
  // Logo = home: an empty chat just scrolls back to the top; a chat with messages stays in history.
  const goHome = () => {
    setSidebarOpen(false);
    if (messages.length === 0) { document.querySelector('.content')?.scrollTo({ top: 0, behavior: 'smooth' }); return; }
    createNewChat();
  };
  const followBottom = useCallback(() => {
    const box = document.querySelector('.content');
    if (box && box.scrollHeight - box.scrollTop - box.clientHeight < 160) box.scrollTop = box.scrollHeight;
  }, []);

  const createNewChat = () => {
    requestIdRef.current += 1;
    activeRequestRef.current?.abort();
    activeRequestRef.current = null;
    setIsLoading(false); setAbortController(null);
    const id = Date.now().toString();
    setChats(prev => [...prev.map(chat => chat.id === activeChatId ? { ...chat, messages: isLoading ? recoverInterruptedMessages(messages, interruptedReplyText(lang)) : messages } : chat), { id, title: lang === 'kk' ? 'Жаңа чат' : 'Новый чат', messages: [], createdAt: new Date() }]);
    setActiveChatId(id); setMessages([]); setSessionCost(0);
    setSidebarOpen(false);
  };

  const switchChat = (chatId: string) => {
    requestIdRef.current += 1;
    activeRequestRef.current?.abort();
    activeRequestRef.current = null;
    setIsLoading(false); setAbortController(null);
    if (activeChatId) setChats(prev => prev.map(c => c.id === activeChatId ? { ...c, messages: isLoading ? recoverInterruptedMessages(messages, interruptedReplyText(lang)) : messages } : c));
    const chat = chats.find(c => c.id === chatId);
    if (chat) { setActiveChatId(chatId); setMessages(recoverInterruptedMessages(chat.messages, interruptedReplyText(lang))); setSessionCost(0); }
    setSidebarOpen(false);
  };

  const deleteChat = (chatId: string, e: React.MouseEvent) => {
    e.stopPropagation();
    if (activeChatId === chatId) {
      requestIdRef.current += 1;
      activeRequestRef.current?.abort();
      activeRequestRef.current = null;
      setIsLoading(false); setAbortController(null); setSessionCost(0);
      setActiveChatId(null); setMessages([]);
    }
    setChats(prev => prev.filter(c => c.id !== chatId));
  };

  const MAX_IMAGE_EDGE = 1568; // оптимальный длинный край для vision-моделей Claude — большие фото Claude всё равно сначала уменьшит
  const MAX_UPLOAD_BYTES = 5 * 1024 * 1024; // лимит Anthropic API на одно изображение в base64

  const handleFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]; e.target.value = ''; if (!file) return;
    setRequestError('');
    if (file.type.startsWith('video/')) { extractFrames(file); return; }
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      URL.revokeObjectURL(url);
      const scale = Math.min(1, MAX_IMAGE_EDGE / Math.max(img.width, img.height));
      const needsResize = scale < 1 || file.size > MAX_UPLOAD_BYTES;
      if (!needsResize) {
        const r = new FileReader();
        r.onload = ev => { const d = ev.target?.result as string; setPendingVideo(null); setPendingImage({ data: d.split(',')[1], mediaType: file.type, preview: d }); };
        r.readAsDataURL(file);
        return;
      }
      const c = document.createElement('canvas');
      c.width = Math.round(img.width * scale) || img.width;
      c.height = Math.round(img.height * scale) || img.height;
      const ctx = c.getContext('2d');
      ctx?.drawImage(img, 0, 0, c.width, c.height);
      const d = c.toDataURL('image/jpeg', 0.85);
      setPendingVideo(null); setPendingImage({ data: d.split(',')[1], mediaType: 'image/jpeg', preview: d });
    };
    img.onerror = () => { URL.revokeObjectURL(url); setRequestError(lang === 'kk' ? 'Фото ашылмады. JPG немесе PNG қолданыңыз.' : 'Фото не открылось. Попробуйте JPG или PNG.'); };
    img.src = url;
  };

  const extractFrames = (file: File) => {
    setIsExtractingVideo(true);
    const url = URL.createObjectURL(file);
    const v = document.createElement('video'); v.src = url; v.muted = true; v.playsInline = true;
    const fail = () => { setIsExtractingVideo(false); URL.revokeObjectURL(url); setRequestError(lang === 'kk' ? 'Видеоны өңдеу мүмкін болмады. Қысқа ролик не фото жіберіп көріңіз.' : 'Не удалось обработать видео. Попробуйте короткий ролик или фото.'); };
    v.onloadedmetadata = async () => {
      try {
        if (!Number.isFinite(v.duration) || v.duration <= 0 || v.duration > 20 || !v.videoWidth || !v.videoHeight) throw new Error('Invalid video');
        const c = document.createElement('canvas');
        const scale = Math.min(1, 768 / Math.max(v.videoWidth, v.videoHeight));
        c.width = Math.max(1, Math.round(v.videoWidth * scale)); c.height = Math.max(1, Math.round(v.videoHeight * scale));
        const ctx = c.getContext('2d'); if (!ctx) throw new Error('Canvas unavailable');
        const frames: ImageData[] = [];
        for (let i = 0; i < 7; i++) {
          const target = Math.max(0, Math.min(v.duration * i / 6, v.duration - 0.05));
          await new Promise<void>((resolve, reject) => {
            const cleanup = () => { clearTimeout(timer); v.removeEventListener('seeked', ready); v.removeEventListener('loadeddata', ready); };
            const ready = () => { if (v.readyState >= 2 && Math.abs(v.currentTime - target) < 0.1) { cleanup(); resolve(); } };
            const timer = setTimeout(() => { cleanup(); reject(new Error('Video timeout')); }, 10_000);
            v.addEventListener('seeked', ready); v.addEventListener('loadeddata', ready);
            v.currentTime = target; ready();
          });
          ctx.drawImage(v, 0, 0, c.width, c.height);
          const d = c.toDataURL('image/jpeg', 0.7);
          frames.push({ data: d.split(',')[1], mediaType: 'image/jpeg', preview: d });
        }
        setPendingImage(null); setPendingVideo({ frames, preview: url }); setIsExtractingVideo(false);
      } catch { fail(); }
    };
    v.onerror = fail;
  };

  const startVoice = () => {
    const SR = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SR) { alert('Только в Chrome'); return; }
    const r = new SR(); r.lang = lang === 'kk' ? 'kk-KZ' : 'ru-RU'; r.continuous = false; r.interimResults = false;
    r.onresult = (e: any) => { setInput(e.results[0][0].transcript); setIsRecording(false); };
    r.onerror = () => setIsRecording(false); r.onend = () => setIsRecording(false);
    recognitionRef.current = r; r.start(); setIsRecording(true);
  };

  const sendMessage = useCallback(async (text?: string, retry = false) => {
    if (isLoading || isExtractingVideo) return;
    const content = (text ?? input).trim();
    if (!content && !pendingImage && !pendingVideo) return;
    let chatId = activeChatId;
    if (!chatId) {
      const id = Date.now().toString();
      setChats(prev => [...prev, { id, title: content?.slice(0, 30) || 'Новый чат', messages: [], createdAt: new Date() }]);
      setActiveChatId(id); chatId = id;
    }
    const userMsg: Message = { id: Date.now().toString(), role: 'user', content: content || (pendingVideo ? '🎥 Видео' : '📸 Фото'), image: pendingImage || undefined, frames: pendingVideo?.frames, videoPreview: pendingVideo?.preview, timestamp: new Date() };
    // Retry replaces the last transport error and reuses the existing user message.
    const carriedCostUsd = retry ? messages[messages.length - 1]?.costUsd : undefined;
    // Keep known charges on the reused question too, including a reload before response headers.
    const newMsgs = retry ? messagesForRetry(messages, true).map((m, i, all) => i === all.length - 1 && m.role === 'user' && carriedCostUsd !== undefined ? { ...m, retryCostUsd: carriedCostUsd } : m) : [...messages, userMsg];
    setMessages(newMsgs); setInput(''); setPendingImage(null); setPendingVideo(null); setIsLoading(true);
    if (messages.length === 0) setChats(prev => prev.map(c => c.id === chatId ? { ...c, title: content?.slice(0, 35) || 'Чат' } : c));
    const ac = new AbortController();
    const requestId = ++requestIdRef.current;
    activeRequestRef.current = ac;
    const isCurrentRequest = () => requestId === requestIdRef.current;
    const updateMessages = (update: React.SetStateAction<Message[]>) => {
      if (isCurrentRequest()) setMessages(update);
    };
    setAbortController(ac);
    // Keep cards in the conversation, cap history, and only attach media to this request.
    const apiMsgs = buildChatContext(newMsgs);
    let aid = '';
    let serverError = '';
    try {
      const res = await fetch('/api/chat', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ messages: apiMsgs, search: searchMode }), signal: ac.signal });
      if (!res.ok) {
        // The server returns a short, sanitized message (validation, busy, unavailable).
        const data = await res.json().catch(() => null);
        serverError = typeof data?.error === 'string' ? data.error : '';
        throw new Error('Chat request failed');
      }
      const body = requireStreamBody(res);
      let text2 = ''; aid = (Date.now() + 1).toString();
      updateMessages(prev => [...prev, { id: aid, role: 'assistant', content: '', pending: true, costUsd: carriedCostUsd, timestamp: new Date() }]);
      text2 = await readChatStream(body, ac.signal, received => {
        text2 = received;
        updateMessages(prev => prev.map(m => m.id === aid ? { ...m, content: visibleStreamText(received) } : m));
      });
      const di = text2.indexOf('\n___DIAGNOSIS___');
      const cli = text2.indexOf('\n___CLARIFY___');
      const ci = text2.indexOf('\n___COST___');
      const ei = text2.indexOf('\n___ERROR___');
      const si = text2.indexOf('\n___SOURCES___');
      const afterMarker = (start: number) => {
        const following = [di, cli, ci, si, ei].filter(i => i > start);
        return following.length ? Math.min(...following) : undefined;
      };
      let diagnosis: DiagnosisData | undefined;
      if (di >= 0) {
        try { diagnosis = JSON.parse(text2.slice(di + '\n___DIAGNOSIS___'.length, afterMarker(di))); } catch {}
      }
      let clarify: ClarifyData | undefined;
      // Prose the model wrote around a recovered card (e.g. urgent signs); replaces the raw JSON text.
      let clarifyNote: string | undefined;
      if (cli >= 0) {
        try {
          const { note, ...card } = JSON.parse(text2.slice(cli + '\n___CLARIFY___'.length, afterMarker(cli)));
          clarify = card;
          clarifyNote = typeof note === 'string' ? note : '';
        } catch {}
      }
      const firstMarker = firstControlMarker(text2);
      const plainContent = clarifyNote !== undefined ? clarifyNote : firstMarker >= 0 ? text2.slice(0, firstMarker) : text2;
      const costUsd = streamCostUsd(text2);
      const totalCostUsd = costUsd === undefined ? carriedCostUsd : (carriedCostUsd ?? 0) + costUsd;
      if (!isCurrentRequest()) return;
      if (costUsd !== undefined) {
        setSessionCost(p => p + costUsd);
        updateMessages(prev => prev.map(m => m.id === aid ? { ...m, costUsd: totalCostUsd } : m));
      }
      // Usage is independent of completion: a truncated reply can still incur a charge.
      if (ei >= 0 || ci < 0) throw new Error(isIncompleteReply(text2) ? 'Response incomplete' : 'Stream interrupted');
      // Use one final record for the visible reply and persisted chat, including zero cost.
      const assistantMsg: Message = { id: aid, role: 'assistant', content: plainContent, diagnosis, clarify, sources: streamSources(text2), historyTrimmed: streamHistoryTrimmed(text2) || undefined, costUsd: totalCostUsd, timestamp: new Date() };
      updateMessages(prev => prev.map(m => m.id === aid ? assistantMsg : m));
      setChats(prev => prev.map(c => c.id === chatId ? { ...c, messages: [...newMsgs, assistantMsg] } : c));
    } catch (err: any) {
      // A stream can fail after the placeholder exists. Update it instead of adding a duplicate reply.
      if (aid) {
        const cancelled = err?.name === 'AbortError' || ac.signal.aborted;
        const content = err?.message === 'Response incomplete'
          ? (lang === 'kk' ? 'Жауап толық аяқталмады. Оны толық кеңес деп қабылдамаңыз. Қаласаңыз, қайта жіберіңіз.' : 'Ответ не завершён. Не считайте его полной рекомендацией. При желании повторите запрос.')
          : cancelled
          ? (lang === 'kk' ? 'Жауап тоқтатылды.' : 'Ответ остановлен.')
          : (lang === 'kk' ? 'Желіде немесе жауап ағынында қате болды. Қайталап көріңіз.' : 'Ошибка сети или потока ответа. Попробуйте ещё раз.');
        updateMessages(prev => prev.map(m => m.id === aid ? { ...m, content, pending: false, transportError: true } : m));
        return;
      }
      if (err.name !== 'AbortError') updateMessages(prev => [...prev, { id: Date.now().toString(), role: 'assistant', content: serverError || (lang === 'kk' ? 'Желі қатесі. Қайталап көріңіз.' : 'Ошибка сети. Попробуйте ещё раз.'), transportError: true, costUsd: carriedCostUsd, timestamp: new Date() }]);
    } finally {
      if (isCurrentRequest()) {
        activeRequestRef.current = null;
        setIsLoading(false); setAbortController(null);
      }
    }
  }, [input, pendingImage, pendingVideo, messages, searchMode, activeChatId, isLoading, isExtractingVideo, lang]);

  const retryLastMessage = () => {
    const lastUser = [...messages].reverse().find(m => m.role === 'user');
    if (lastUser) sendMessage(lastUser.content, true);
  };

  const stopResponse = () => {
    requestIdRef.current += 1;
    activeRequestRef.current?.abort();
    activeRequestRef.current = null;
    setAbortController(null); setIsLoading(false);
    setMessages(prev => recoverInterruptedMessages(prev, interruptedReplyText(lang)));
  };

  // "Норма корма для бройлеров" — живой калькулятор в чате, а не запрос к API
  // (design_handoff README: "implement as real client-side state bound to number inputs").
  const askQuickQuestion = (s: { id: string; text: string; textKk?: string }) => {
    if (isLoading) return;
    const question = lang === 'kk' ? s.textKk || s.text : s.text;
    if (s.id !== 'feed') { sendMessage(question); return; }
    let chatId = activeChatId;
    if (!chatId) {
      const id = Date.now().toString();
      setChats(prev => [...prev, { id, title: question, messages: [], createdAt: new Date() }]);
      setActiveChatId(id); chatId = id;
    }
    const userMsg: Message = { id: Date.now().toString(), role: 'user', content: question, timestamp: new Date() };
    const calcMsg: Message = { id: (Date.now() + 1).toString(), role: 'assistant', content: '', isCalcCard: true, timestamp: new Date() };
    const newMsgs = [...messages, userMsg, calcMsg];
    setMessages(newMsgs);
    if (messages.length === 0) setChats(prev => prev.map(c => c.id === chatId ? { ...c, title: question } : c));
    setChats(prev => prev.map(c => c.id === chatId ? { ...c, messages: newMsgs } : c));
  };

  const isEmpty = messages.length === 0;
  const lastMsg = messages[messages.length - 1];
  // До появления пустого assistant-плейсхолдера источник — последнее user-сообщение;
  // после того как стрим начал писать в него (плейсхолдер уже в messages) — предпоследнее.
  const pendingSourceMsg = !isLoading ? undefined
    : lastMsg?.role === 'user' ? lastMsg
    : lastMsg?.role === 'assistant' && lastMsg.content === '' ? messages[messages.length - 2]
    : undefined;
  const isAwaitingReply = isLoading && lastMsg?.role === 'user';
  const isAnalyzingPhoto = !!(pendingSourceMsg?.image || pendingSourceMsg?.frames);
  const ui = UI[lang];
  const design = WORKSPACE_COPY[lang];

  const Composer = (
    <div className="composer-area">
    <div className="composer-wrap">
      <div className="composer">
        <textarea
          ref={textareaRef} value={input} rows={1}
          aria-label={design.question}
          onChange={e => { setInput(e.target.value); e.target.style.height = 'auto'; e.target.style.height = Math.min(e.target.scrollHeight, 120) + 'px'; }}
          onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); sendMessage(); } }}
          placeholder={compactComposer ? ui.inputPlaceholderShort : ui.inputPlaceholder} maxLength={8000} disabled={isLoading}
        />
        <input ref={fileRef} type="file" accept="image/*,video/*" style={{ display: 'none' }} onChange={handleFile} />
        <button className="c-btn c-btn-photo" disabled={isLoading || isExtractingVideo} onClick={() => fileRef.current?.click()}><Camera size={15} strokeWidth={2.75} />{ui.photoBtn}</button>
        <button className={`c-btn c-btn-voice ${isRecording ? 'rec' : ''}`} disabled={isLoading} onClick={isRecording ? () => { recognitionRef.current?.stop(); setIsRecording(false); } : startVoice}>
          <Mic size={15} strokeWidth={2.75} />{isRecording ? ui.recording : ui.voiceBtn}
        </button>
        {isLoading
          ? <button className="c-send stop" onClick={stopResponse} aria-label={ui.ariaStop}><Square size={15} strokeWidth={2.75} fill="currentColor" /></button>
          : <button className="c-send" onClick={() => sendMessage()} disabled={isExtractingVideo || (!input.trim() && !pendingImage && !pendingVideo)} aria-label={ui.ariaSend}><Send size={16} strokeWidth={2.75} /></button>}
      </div>
    </div>
    <div className="composer-footnote"><span>{design.composerHint}</span><span className="keyboard-hint">{design.keyboard}</span></div>
    </div>
  );

  return (
    <>
      <div className={`layout workspace-v2 ${darkMode ? 'theme-dark' : ''}`} style={{ position: 'relative' }}>
        {sidebarOpen && <div className="sb-overlay" onClick={() => setSidebarOpen(false)} />}

        {/* SIDEBAR */}
        <aside ref={sidebarRef} aria-label={ui.historySection} className={`sidebar ${sidebarOpen ? '' : 'closed'}`}>
          <div className="sb-brand">
            {/* The wordmark leads home (start screen), like a site logo. */}
            <button className="brand-btn" onClick={goHome} aria-label={homeLabel} title={homeLabel}>
              <Logo className="sb-brand-logo" sub={design.brandSub} role={design.assistant} />
            </button>
            <button className="sb-hide-btn" onClick={() => setSidebarOpen(false)} aria-label={ui.ariaHideHistory}><ChevronLeft size={16} strokeWidth={2.75} /></button>
          </div>

          <button className="sb-new" onClick={createNewChat}><Plus size={14} strokeWidth={2.75} />{ui.newChat}</button>
                    <button className="sb-tool" onClick={() => setShowFeedCalc(true)}><Calculator size={18} aria-hidden="true" />{ui.feedCalcBtn}<ArrowUpRight size={15} aria-hidden="true" /></button>
          <div className="sb-section-label">{ui.historySection}</div>
          <div className="sb-chats">
            {chats.length === 0 && <div className="sb-empty">{ui.noChats}</div>}
            {chats.slice().reverse().map(chat => {
              const lastMsg = chat.messages[chat.messages.length - 1];
              return (
                <div key={chat.id} className={`chat-row ${chat.id === activeChatId ? 'act' : ''}`}>
                  <button className="chat-open" aria-current={chat.id === activeChatId ? 'page' : undefined} onClick={() => switchChat(chat.id)}>
                    <span className="chat-row-title">{chat.title}</span>
                    <span className="chat-row-snippet">{lastMsg?.diagnosis?.inspection.slice(0, 40) || lastMsg?.content.slice(0, 40) || ''}</span>
                    <span className="chat-row-date">{formatChatDate(chat.createdAt, lang)}</span>
                  </button>
                  <button className="chat-del" onClick={e => deleteChat(chat.id, e)} aria-label={ui.ariaDeleteChat}><X size={12} strokeWidth={2.75} /></button>
                </div>
              );
            })}
          </div>

          <button className="sb-about" onClick={() => { setShowAbout(true); setSidebarOpen(false); }}>
            <span className="sb-about-icon" aria-hidden="true"><Info size={18} /></span>
            <span className="sb-about-text"><strong>{design.about}</strong><span>{design.aboutTitle}</span></span>
            <ArrowUpRight size={16} aria-hidden="true" />
          </button>
          <div className="sb-note"><ShieldCheck size={16} aria-hidden="true" /><span>{design.local}</span></div>
        </aside>

        {/* MAIN */}
        <main className="main">
          {historyError && <div role="alert" style={{ padding: '10px 16px', background: 'var(--color-neutral-100)', color: 'var(--color-neutral-900)', borderBottom: '1px solid var(--color-neutral-300)' }}>
            {historyError === 'read'
              ? (lang === 'kk' ? 'Тарих жүктелмеді. Бұрынғы деректер қайта жазылмады; жаңа өзгерістер сақталмайды.' : 'Не удалось загрузить историю. Старые данные не перезаписаны; новые изменения не сохраняются.')
              : (lang === 'kk' ? 'Чат тарихы сақталмады. Терезені жаппаңыз: қайта жүктегенде соңғы хабарлар жоғалуы мүмкін.' : 'История чата не сохранена. Не закрывайте окно: после перезагрузки последние сообщения могут быть потеряны.')}
          </div>}
          <header className="topbar">
            <div className="topbar-left">
              <button className="icon-btn" onClick={() => setSidebarOpen(true)} aria-label={ui.ariaShowHistory}><Menu size={18} aria-hidden="true" /></button>
              <button className="brand-btn" onClick={goHome} aria-label={homeLabel} title={homeLabel}><Logo className="topbar-logo" /></button>
            </div>
            {isEmpty ? (
              <nav className="topbar-nav" aria-label={design.workspace}>
                <button disabled={isLoading || isExtractingVideo} onClick={() => fileRef.current?.click()}>{design.heroPhoto}</button>
                <button disabled={isLoading} onClick={startVoice}>{design.heroVoice}</button>
                <button onClick={() => setShowFeedCalc(true)}>{ui.feedCalcBtn}</button>
              </nav>
            ) : <div className="topbar-title">{messages[0]?.content || ui.chatFallback}</div>}
            <div className="topbar-right">
              <button className={`pill-btn ${searchMode ? 'on' : ''}`} onClick={() => setSearchMode(!searchMode)} aria-label={searchMode ? ui.searchOn : ui.searchOff} aria-pressed={searchMode} title={searchMode ? ui.searchOn : ui.searchOff}>
                <Globe size={16} aria-hidden="true" /><span className="pill-btn-label">{searchMode ? ui.searchOn : ui.searchOff}</span>
              </button>
              <button className="icon-btn" onClick={() => setDarkMode(d => !d)} aria-label={ui.ariaTheme}>
                {darkMode ? <Moon size={18} aria-hidden="true" /> : <Sun size={18} aria-hidden="true" />}
              </button>
              <button className="icon-btn lang-btn" onClick={() => setLang(l => l === 'ru' ? 'kk' : 'ru')} aria-label={lang === 'kk' ? 'Тіл: қазақша. Орысшаға ауысу' : 'Язык: русский. Переключить на казахский'}>{ui.langToggle}</button>
            </div>
          </header>
          {demoMode && <div className="demo-strip" role="status"><span className="demo-dot" /><strong>{design.demo}</strong><span className="demo-detail">{design.demoDetail}</span></div>}

          <div className="content" aria-busy={isLoading}>
            {isEmpty ? (
              <StartScreen
                design={design} lang={lang} suggestions={SUGGESTIONS}
                photoDisabled={isLoading || isExtractingVideo} voiceDisabled={isLoading}
                onPhoto={() => fileRef.current?.click()} onVoice={startVoice}
                onCalc={() => setShowFeedCalc(true)} onAsk={askQuickQuestion}
              />
            ) : (
              <div className="feed">
                <div className="feed-inner">
                  {messages.map(msg => (
                    <div key={msg.id} className={`row ${msg.role}`}>
                      {msg.role === 'assistant' && <div className="a-avatar"><LogoMark decorative /></div>}
                      <div className="bubble-col">
                        {msg.role === 'user' ? (
                          <>
                            {(msg.videoPreview || msg.image) && (
                              <div className="u-photo-frame">
                                {msg.videoPreview && <video src={msg.videoPreview} controls />}
                                {msg.image && !msg.videoPreview && <img src={msg.image.preview} alt="" />}
                              </div>
                            )}
                            {msg.content && !['📸 Фото', '🎥 Видео'].includes(msg.content) && <div className="u-bubble">{msg.content}</div>}
                          </>
                        ) : msg.diagnosis ? (
                          <DiagnosisCard diagnosis={msg.diagnosis} onOpen={() => setActiveDiagnosis(msg.diagnosis!)} ui={ui} />
                        ) : msg.clarify ? (
                          <>
                            <ClarifyCard clarify={msg.clarify} ui={ui} />
                            {msg.content.trim() && <div className="a-card clarify-note">{renderMarkdown(msg.content)}</div>}
                          </>
                        ) : msg.isCalcCard ? (
                          <InlineCalcCard ageId={calcAgeId} heads={calcHeads} onAgeChange={setCalcAgeId} onHeadsChange={setCalcHeads} ui={ui} />
                        ) : msg.content === '' && isLoading && msg.id === lastMsg?.id ? (
                          isAnalyzingPhoto ? (
                            <div className="analyzing-card">
                              <div className="analyzing-title">{ui.analyzingTitle}</div>
                              <div className="analyzing-track"><div className="analyzing-bar" /></div>
                              <div className="analyzing-caption">{ui.analyzingCaption}</div>
                            </div>
                          ) : (
                            <div className="typing-card" role="status" aria-label={lang === 'kk' ? 'Жауап дайындалуда' : 'Готовлю ответ'}><span /><span /><span /></div>
                          )
                        ) : (
                          <div className="a-card a-card-in"><SmoothText text={msg.content} live={isLoading && msg.id === lastMsg?.id} onGrow={followBottom} /></div>
                        )}
                        {msg.transportError && msg.id === lastMsg?.id && !isLoading && (
                          <button className="pill-btn" style={{ marginTop: 8 }} onClick={retryLastMessage}>
                            {lang === 'kk' ? 'Қайталау' : 'Повторить'}
                          </button>
                        )}
                        {msg.sources?.length ? <details className="answer-sources"><summary>{lang === 'kk' ? 'Жауапқа пайдаланылған дереккөздер' : 'Источники, переданные для ответа'} · {msg.sources.length}</summary><ul>{msg.sources.map(source => <li key={source}>{source}</li>)}</ul></details> : null}
                        {msg.historyTrimmed && <div className="context-note">{lang === 'kk' ? 'Алғашқы сұрақ пен соңғы хабарлар қолданылды. Маңызды мәліметтерді қажет болса қайталаңыз.' : 'Использованы начальный вопрос и последние сообщения. При необходимости повторите важные детали.'}</div>}
                        <div className="msg-time">
                          {msg.timestamp.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' })}
                        </div>
                      </div>
                    </div>
                  ))}
                  {isAwaitingReply && (
                    <div className="row assistant">
                      <div className="a-avatar"><LogoMark decorative /></div>
                      {isAnalyzingPhoto ? (
                        <div className="analyzing-card">
                          <div className="analyzing-title">📸 Анализирую фото…</div>
                          <div className="analyzing-track"><div className="analyzing-bar" /></div>
                          <div className="analyzing-caption">Определяю симптомы по изображению…</div>
                        </div>
                      ) : (
                        <div className="typing-card" role="status" aria-label={lang === 'kk' ? 'Жауап дайындалуда' : 'Готовлю ответ'}><span /><span /><span /></div>
                      )}
                    </div>
                  )}
                  <div ref={bottomRef} />
                </div>
              </div>
            )}
          </div>

          {pendingImage && <div className="preview"><img src={pendingImage.preview} alt="" /><span className="preview-label">{lang === 'kk' ? '📸 Фото тіркелді' : '📸 Фото прикреплено'}</span><button className="preview-rm" onClick={() => setPendingImage(null)} aria-label={ui.ariaRemove}><X size={16} strokeWidth={2.75} /></button></div>}
          {isExtractingVideo && <div className="preview"><span className="preview-label">{lang === 'kk' ? '🎥 Видео өңделуде…' : '🎥 Обрабатываю видео…'}</span></div>}
          {pendingVideo && !isExtractingVideo && <div className="preview"><video src={pendingVideo.preview} /><span className="preview-label">{lang === 'kk' ? `🎥 Видео тіркелді · ${pendingVideo.frames.length} кадр` : `🎥 Видео прикреплено · ${pendingVideo.frames.length} кадров`}</span><button className="preview-rm" onClick={() => setPendingVideo(null)} aria-label={ui.ariaRemove}><X size={16} strokeWidth={2.75} /></button></div>}

          {requestError && <div className="request-error" role="alert"><span>{requestError}</span><button onClick={() => setRequestError('')}>{ui.ariaClose}</button></div>}
          {searchMode && <div className="composer-hint">{lang === 'kk' ? 'Интернеттен іздеу қосулы · жаңа деректер керек болмаса, өшіріңіз' : 'Интернет-поиск включён · отключайте, когда свежие данные не нужны'}</div>}
          {Composer}
        </main>
      </div>

      {showFeedCalc && <FeedCalcModal onClose={() => setShowFeedCalc(false)} ui={ui} lang={lang} />}
      {showAbout && <AboutModal onClose={() => setShowAbout(false)} lang={lang} />}

      {activeDiagnosis && <DiagnosisModal diagnosis={activeDiagnosis} onClose={() => setActiveDiagnosis(null)} ui={ui} />}
    </>
  );
}
