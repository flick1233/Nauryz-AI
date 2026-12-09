import type { ReactNode } from 'react';

/** Line icons for the start-screen topics (visual only). Unknown ids fall back to the emoji. */
const SHAPES: Record<string, ReactNode> = {
  // hen
  lame: (<>
    <ellipse cx="30" cy="38" rx="17" ry="13" fill="currentColor" fillOpacity=".16" />
    <circle cx="44" cy="22" r="7" fill="currentColor" fillOpacity=".16" />
    <path d="M40 16c0-4 3-5 5-3 2-3 6-1 5 3" />
    <path d="M51 22l6 2-6 3z" fill="currentColor" fillOpacity=".3" />
    <circle cx="46" cy="21" r="1.2" fill="currentColor" stroke="none" />
    <path d="M47 29c2 4-1 6-1 6" />
    <path d="M13 34c-4-4-3-10 0-12 1 4 3 6 5 8" />
    <path d="M24 37c4 6 13 6 18 0" />
    <path d="M26 51v7M34 51v7M22 58h8M30 58h8" />
  </>),
  // egg with sparkle
  eggs: (<>
    <path d="M30 10c10 0 17 20 17 30a17 17 0 0 1-34 0C13 30 20 10 30 10z" fill="currentColor" fillOpacity=".16" />
    <path d="M22 38c1-8 4-13 8-16" />
    <path d="M51 8v8M47 12h8" />
    <path d="M12 14v4M10 16h4" />
  </>),
  // wheat ear
  feed: (<>
    <path d="M32 58V24" />
    <path d="M32 6c-4 4-4 10 0 15 4-5 4-11 0-15z" fill="currentColor" fillOpacity=".16" />
    <path d="M32 28c-8 1-12-3-13-10 8-1 12 3 13 10z" fill="currentColor" fillOpacity=".16" />
    <path d="M32 28c8 1 12-3 13-10-8-1-12 3-13 10z" fill="currentColor" fillOpacity=".16" />
    <path d="M32 41c-8 1-12-3-13-10 8-1 12 3 13 10z" fill="currentColor" fillOpacity=".16" />
    <path d="M32 41c8 1 12-3 13-10-8-1-12 3-13 10z" fill="currentColor" fillOpacity=".16" />
    <path d="M32 54c-8 1-12-3-13-10 8-1 12 3 13 10z" fill="currentColor" fillOpacity=".16" />
    <path d="M32 54c8 1 12-3 13-10-8-1-12 3-13 10z" fill="currentColor" fillOpacity=".16" />
  </>),
  // leaf + drop
  vitamin: (<>
    <path d="M10 50C10 26 26 11 52 11c0 25-14 41-38 39z" fill="currentColor" fillOpacity=".16" />
    <path d="M14 48C24 37 34 27 46 17" />
    <path d="M51 36c4 5 6 8 6 11a6 6 0 0 1-12 0c0-3 2-6 6-11z" fill="currentColor" fillOpacity=".3" />
  </>),
  // virus
  birdflu: (<>
    <circle cx="32" cy="32" r="12" fill="currentColor" fillOpacity=".16" />
    <circle cx="28" cy="29" r="2" /><circle cx="36" cy="35" r="2.6" />
    <path d="M32 20V11M32 44v9M20 32h-9M44 32h9M23.5 23.5l-6-6M40.5 40.5l6 6M40.5 23.5l6-6M23.5 40.5l-6 6" />
    <circle cx="32" cy="9" r="2.4" fill="currentColor" /><circle cx="32" cy="55" r="2.4" fill="currentColor" />
    <circle cx="9" cy="32" r="2.4" fill="currentColor" /><circle cx="55" cy="32" r="2.4" fill="currentColor" />
  </>),
  // document with check
  subsidy: (<>
    <path d="M16 8h22l10 10v38a2 2 0 0 1-2 2H16a2 2 0 0 1-2-2V10a2 2 0 0 1 2-2z" fill="currentColor" fillOpacity=".16" />
    <path d="M38 8v10h10" />
    <path d="M22 28h20M22 35h14" />
    <path d="M23 48l5 5 11-11" />
  </>),
  // rising chart
  bizplan: (<>
    <path d="M9 56h46" />
    <rect x="13" y="40" width="9" height="16" rx="2" fill="currentColor" fillOpacity=".16" />
    <rect x="27" y="30" width="9" height="26" rx="2" fill="currentColor" fillOpacity=".16" />
    <rect x="41" y="22" width="9" height="34" rx="2" fill="currentColor" fillOpacity=".16" />
    <path d="M11 28l14-10 9 6 18-16" />
    <path d="M44 8h8v8" />
  </>),
  // DNA
  breeding: (<>
    <path d="M22 6c0 14 20 14 20 26S22 46 22 58" />
    <path d="M42 6c0 14-20 14-20 26s20 14 20 26" />
    <path d="M27 13h10M24 24h16M24 40h16M27 51h10" />
  </>),
};

export function TopicIcon({ id, fallback }: { id: string; fallback: string }) {
  const shape = SHAPES[id];
  if (!shape) return <>{fallback}</>;
  return (
    <svg className="topic-icon" viewBox="0 0 64 64" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      {shape}
    </svg>
  );
}
