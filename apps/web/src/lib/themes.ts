/** Colour themes: an accent scale (50 to 900) plus the navy used by the sidebar and lead tiles. */
export interface AppTheme {
  id: string;
  name: string;
  /** 50, 100, 200, 300, 400, 500, 600, 700, 800, 900 */
  scale: [string, string, string, string, string, string, string, string, string, string];
  navy: string;
}

export const DEFAULT_THEME_ID = 'indigo';
export const THEME_KEY = 'medicore-theme';
const STYLE_ID = 'medicore-theme-style';
const STEPS = [50, 100, 200, 300, 400, 500, 600, 700, 800, 900];

export const THEMES: AppTheme[] = [
  { id: 'indigo', name: 'Indigo (default)', navy: '#0B1220', scale: ['#EEF2FF', '#E0E7FF', '#C7D2FE', '#A5B4FC', '#818CF8', '#6366F1', '#4F46E5', '#4338CA', '#3730A3', '#312E81'] },
  { id: 'blue', name: 'Blue', navy: '#172554', scale: ['#EFF6FF', '#DBEAFE', '#BFDBFE', '#93C5FD', '#60A5FA', '#3B82F6', '#2563EB', '#1D4ED8', '#1E40AF', '#1E3A8A'] },
  { id: 'teal', name: 'Teal', navy: '#042F2E', scale: ['#F0FDFA', '#CCFBF1', '#99F6E4', '#5EEAD4', '#2DD4BF', '#14B8A6', '#0D9488', '#0F766E', '#115E59', '#134E4A'] },
  { id: 'emerald', name: 'Emerald', navy: '#022C22', scale: ['#ECFDF5', '#D1FAE5', '#A7F3D0', '#6EE7B7', '#34D399', '#10B981', '#059669', '#047857', '#065F46', '#064E3B'] },
  { id: 'violet', name: 'Violet', navy: '#2E1065', scale: ['#F5F3FF', '#EDE9FE', '#DDD6FE', '#C4B5FD', '#A78BFA', '#8B5CF6', '#7C3AED', '#6D28D9', '#5B21B6', '#4C1D95'] },
  { id: 'rose', name: 'Rose', navy: '#4C0519', scale: ['#FFF1F2', '#FFE4E6', '#FECDD3', '#FDA4AF', '#FB7185', '#F43F5E', '#E11D48', '#BE123C', '#9F1239', '#881337'] },
  { id: 'orange', name: 'Orange', navy: '#431407', scale: ['#FFF7ED', '#FFEDD5', '#FED7AA', '#FDBA74', '#FB923C', '#F97316', '#EA580C', '#C2410C', '#9A3412', '#7C2D12'] },
  { id: 'slate', name: 'Slate', navy: '#1E293B', scale: ['#F8FAFC', '#F1F5F9', '#E2E8F0', '#CBD5E1', '#94A3B8', '#64748B', '#475569', '#334155', '#1E293B', '#0F172A'] },
  { id: 'sky', name: 'Sky', navy: '#082F49', scale: ['#F0F9FF', '#E0F2FE', '#BAE6FD', '#7DD3FC', '#38BDF8', '#0EA5E9', '#0284C7', '#0369A1', '#075985', '#0C4A6E'] },
  { id: 'cyan', name: 'Cyan', navy: '#083344', scale: ['#ECFEFF', '#CFFAFE', '#A5F3FC', '#67E8F9', '#22D3EE', '#06B6D4', '#0891B2', '#0E7490', '#155E75', '#164E63'] },
  { id: 'lime', name: 'Lime', navy: '#1A2E05', scale: ['#F7FEE7', '#ECFCCB', '#D9F99D', '#BEF264', '#A3E635', '#84CC16', '#4D7C0F', '#3F6212', '#365314', '#1A2E05'] },
  { id: 'amber', name: 'Amber', navy: '#451A03', scale: ['#FFFBEB', '#FEF3C7', '#FDE68A', '#FCD34D', '#FBBF24', '#F59E0B', '#B45309', '#92400E', '#78350F', '#451A03'] },
  { id: 'pink', name: 'Pink', navy: '#500724', scale: ['#FDF2F8', '#FCE7F3', '#FBCFE8', '#F9A8D4', '#F472B6', '#EC4899', '#DB2777', '#BE185D', '#9D174D', '#831843'] },
  { id: 'fuchsia', name: 'Fuchsia', navy: '#4A044E', scale: ['#FDF4FF', '#FAE8FF', '#F5D0FE', '#F0ABFC', '#E879F9', '#D946EF', '#C026D3', '#A21CAF', '#86198F', '#701A75'] },
  { id: 'brown', name: 'Brown', navy: '#292524', scale: ['#FAF5F0', '#F0E6DA', '#E0CDB5', '#CBAE8C', '#B38D63', '#9A7248', '#7C5A38', '#654830', '#503826', '#3B291C'] },
  { id: 'graphite', name: 'Graphite', navy: '#18181B', scale: ['#FAFAFA', '#F4F4F5', '#E4E4E7', '#D4D4D8', '#A1A1AA', '#71717A', '#3F3F46', '#27272A', '#18181B', '#09090B'] },
];

export const getTheme = (id: string | null | undefined) => THEMES.find((t) => t.id === id) ?? THEMES[0];

export function storedThemeId(): string {
  try {
    return getTheme(localStorage.getItem(THEME_KEY)).id;
  } catch {
    return DEFAULT_THEME_ID;
  }
}

/** CSS for a theme's variables. Wrapped in @media screen so printed pages keep the default colours. */
export const themeCss = (t: AppTheme) =>
  `@media screen{:root{${t.scale.map((c, i) => `--brand-${STEPS[i]}:${c};`).join('')}--navy:${t.navy};}}`;

/** Applies (or, for the default, clears) the theme on the page and remembers it. */
export function applyTheme(id: string) {
  const t = getTheme(id);
  try {
    if (t.id === DEFAULT_THEME_ID) localStorage.removeItem(THEME_KEY);
    else localStorage.setItem(THEME_KEY, t.id);
  } catch {
    /* storage blocked: the theme still applies for this visit */
  }
  let el = document.getElementById(STYLE_ID) as HTMLStyleElement | null;
  if (t.id === DEFAULT_THEME_ID) {
    el?.remove();
    return;
  }
  if (!el) {
    el = document.createElement('style');
    el.id = STYLE_ID;
    document.head.appendChild(el);
  }
  el.textContent = themeCss(t);
}

/** Runs before first paint (inline in <head>) so a chosen theme never flashes the default. */
export const themeBootScript = `(function(){try{var id=localStorage.getItem('${THEME_KEY}');if(!id)return;var T=${JSON.stringify(
  THEMES.filter((t) => t.id !== DEFAULT_THEME_ID).map((t) => ({ id: t.id, css: themeCss(t) })),
)};for(var i=0;i<T.length;i++){if(T[i].id===id){var s=document.createElement('style');s.id='${STYLE_ID}';s.textContent=T[i].css;document.head.appendChild(s);}}}catch(e){}})();`;
