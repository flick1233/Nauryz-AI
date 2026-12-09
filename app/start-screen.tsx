'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Camera, Mic, Calculator, Globe, ArrowUpRight, ChevronLeft, ChevronRight } from 'lucide-react';
import { WORKSPACE_COPY } from '@/lib/workspace-copy';
import { TopicIcon } from './topic-icons';

export interface Suggestion { id: string; emoji: string; text: string; textKk: string }
type Copy = (typeof WORKSPACE_COPY)['ru'];

interface StartScreenProps {
  design: Copy;
  lang: 'ru' | 'kk';
  suggestions: Suggestion[];
  photoDisabled: boolean;
  voiceDisabled: boolean;
  onPhoto: () => void;
  onVoice: () => void;
  onCalc: () => void;
  onAsk: (s: Suggestion) => void;
}

/** A picture from /public that falls back to a drawn tile until the file exists. */
function ArtImage({ src, fallback, className = '' }: { src: string; fallback: ReactNode; className?: string }) {
  const [failed, setFailed] = useState(false);
  const img = useRef<HTMLImageElement>(null);
  // The SSR <img> can fail before hydration attaches onError.
  useEffect(() => { if (img.current?.complete && !img.current.naturalWidth) setFailed(true); }, []);
  return (
    <span className={`art ${className}`} aria-hidden="true">
      {failed ? fallback : <img ref={img} src={src} alt="" loading="lazy" onError={() => setFailed(true)} />}
    </span>
  );
}

function Carousel({ title, sub, prev, next, children }: { title: string; sub: string; prev: string; next: string; children: ReactNode }) {
  const row = useRef<HTMLDivElement>(null);
  const go = (dir: 1 | -1) => {
    const el = row.current;
    if (el) el.scrollBy({ left: dir * Math.max(280, el.clientWidth * 0.8), behavior: 'smooth' });
  };
  return (
    <section className="carousel" aria-label={title}>
      <header className="section-head">
        <div><h2 className="mono-label">{title}</h2><p className="section-sub">{sub}</p></div>
        <div className="arrows">
          <button className="round-btn" onClick={() => go(-1)} aria-label={prev}><ChevronLeft size={18} aria-hidden="true" /></button>
          <button className="round-btn" onClick={() => go(1)} aria-label={next}><ChevronRight size={18} aria-hidden="true" /></button>
        </div>
      </header>
      <div className="scroll-row" ref={row}>{children}</div>
    </section>
  );
}

export function StartScreen({ design, lang, suggestions, photoDisabled, voiceDisabled, onPhoto, onVoice, onCalc, onAsk }: StartScreenProps) {
  const label = (s: Suggestion) => (lang === 'kk' ? s.textKk : s.text);
  const top = suggestions.slice(0, 4);
  const rest = suggestions.slice(4);
  const badgeIcons = [Camera, Mic, Calculator, Globe];
  const [aTitle, aText, aCta] = design.featureA;
  const [bTitle, bText, bCta] = design.featureB;

  const home = useRef<HTMLDivElement>(null);
  // Sections and cards slide in as they scroll into view. The class is added here, so without JS nothing is hidden.
  useEffect(() => {
    const root = home.current;
    if (!root || typeof IntersectionObserver === 'undefined') return;
    const items = root.querySelectorAll<HTMLElement>('.story, .badges, .carousel, .tcard, .feature, .more-title, .mcard, .home-foot');
    const io = new IntersectionObserver(entries => entries.forEach(e => { if (e.isIntersecting) { e.target.classList.add('in'); io.unobserve(e.target); } }), { threshold: 0.12 });
    items.forEach(el => { el.classList.add('js-reveal'); io.observe(el); });
    return () => io.disconnect();
  }, []);

  return (
    <div className="home" ref={home}>
      {/* 1. Big picture with the promise */}
      <section className="hero">
        <span className="hero-photo" aria-hidden="true" />
        <span className="hero-sun" aria-hidden="true" />
        <span className="hero-haze" aria-hidden="true" />
        <div className="hero-inner">
          <p className="mono-label hero-label">{design.eyebrow}</p>
          <h1 className="hero-title">{design.titleLine}<br />{design.titlePre}<em>{design.titleAccent}</em>{design.titlePost}</h1>
          <div className="hero-actions">
            <button className="btn btn-light" disabled={photoDisabled} onClick={onPhoto}><Camera size={18} aria-hidden="true" />{design.heroPhoto}</button>
            <button className="btn btn-glass" disabled={voiceDisabled} onClick={onVoice}><Mic size={18} aria-hidden="true" />{design.heroVoice}</button>
          </div>
        </div>
      </section>

      {/* 2. Quote in an arch */}
      <section className="story" aria-label={design.storyLabel}>
        <div className="arch">
          <span className="arch-ring arch-ring-1" aria-hidden="true" />
          <span className="arch-ring arch-ring-2" aria-hidden="true" />
          <span className="arch-pin" aria-hidden="true" />
          <div className="arch-photo">
            <p className="mono-label arch-label">{design.storyLabel}</p>
            <p className="arch-quote">{design.story}</p>
          </div>
        </div>
      </section>

      {/* 3. Four round badges */}
      <ul className="badges">
        {design.badges.map((text, i) => {
          const Icon = badgeIcons[i];
          return <li key={text}><span className="badge-ring"><Icon size={24} strokeWidth={1.5} aria-hidden="true" /></span><span className="mono-label">{text}</span></li>;
        })}
      </ul>

      {/* 4. Frequent questions as a horizontal carousel */}
      <Carousel title={design.start} sub={design.startSub} prev={design.prev} next={design.next}>
        {top.map((s, i) => (
          <button key={s.id} className="tcard" onClick={() => onAsk(s)}>
            <ArtImage src={`/topics/${s.id}.jpg`} className={`tile tile-${i % 4}`} fallback={<span className="tile-icon"><TopicIcon id={s.id} fallback={s.emoji} /></span>} />
            <span className="tcard-cap">
              <span className="mono-label">{design.categories[i]}</span>
              <span className="tcard-text">{label(s)}</span>
              <span className="tcard-open">{design.open} <ArrowUpRight size={15} aria-hidden="true" /></span>
            </span>
          </button>
        ))}
      </Carousel>

      {/* 5. Two feature blocks, picture and centred text */}
      <section className="feature">
        <ArtImage src="/art/feature-photo.jpg" className="feature-img tile-scene tile-scene-a" fallback={<span className="scene-icon"><Camera size={72} strokeWidth={1.1} /></span>} />
        <div className="feature-copy">
          <h2 className="feature-title">{aTitle}</h2>
          <p>{aText}</p>
          <button className="text-link mono-label" disabled={photoDisabled} onClick={onPhoto}>{aCta}</button>
        </div>
      </section>
      <section className="feature feature-flip">
        <ArtImage src="/art/feature-feed.jpg" className="feature-img tile-scene tile-scene-b" fallback={<span className="scene-icon"><Calculator size={72} strokeWidth={1.1} /></span>} />
        <div className="feature-copy">
          <h2 className="feature-title">{bTitle}</h2>
          <p>{bText}</p>
          <button className="text-link mono-label" onClick={onCalc}>{bCta}</button>
        </div>
      </section>

      {/* 6. Other topics as a card grid */}
      <section className="more" aria-label={design.more}>
        <h2 className="more-title">{design.more}</h2>
        <div className="more-grid">
          {rest.map(s => (
            <button key={s.id} className="mcard" onClick={() => onAsk(s)}>
              <span className="mcard-icon"><TopicIcon id={s.id} fallback={s.emoji} /></span>
              <span className="mcard-text">{label(s)}</span>
              <span className="mcard-go" aria-hidden="true"><ArrowUpRight size={18} /></span>
            </button>
          ))}
        </div>
      </section>

      <p className="mono-label home-foot">{design.composerHint}</p>
    </div>
  );
}
