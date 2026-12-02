export interface PassportColorPreset {
  name: string;
  hex: string;
  headerGradient: string;
  headerText: string;
  headerSubtext: string;
  headerBrandText: string;
  headerIconBg: string;
  headerPillBg: string;
  headerDivider: string;
  bodyBg: string;
  borderColor: string;
  dividerColor: string;
  buttonBg: string;
  badgeTextColor: string;
}

export const PASSPORT_COLOR_PRESETS: PassportColorPreset[] = [
  {
    name: 'الأحمر',
    hex: '#B91C1C',
    headerGradient: 'linear-gradient(135deg, #991B1B 0%, #DC2626 100%)',
    headerText: '#FFFFFF',
    headerSubtext: 'rgba(255, 255, 255, 0.92)',
    headerBrandText: '#FDE68A',
    headerIconBg: 'rgba(255, 255, 255, 0.20)',
    headerPillBg: 'rgba(0, 0, 0, 0.22)',
    headerDivider: 'rgba(255, 255, 255, 0.24)',
    bodyBg: '#FEE2E2',
    borderColor: '#EF4444',
    dividerColor: '#FCA5A5',
    buttonBg: '#B91C1C',
    badgeTextColor: '#991B1B',
  },
  {
    name: 'الأخضر',
    hex: '#0F5132',
    headerGradient: 'linear-gradient(135deg, #065F46 0%, #16A34A 100%)',
    headerText: '#FFFFFF',
    headerSubtext: 'rgba(255, 255, 255, 0.92)',
    headerBrandText: '#FDE68A',
    headerIconBg: 'rgba(255, 255, 255, 0.20)',
    headerPillBg: 'rgba(0, 0, 0, 0.22)',
    headerDivider: 'rgba(255, 255, 255, 0.24)',
    bodyBg: '#DCFCE7',
    borderColor: '#22C55E',
    dividerColor: '#86EFAC',
    buttonBg: '#0F5132',
    badgeTextColor: '#065F46',
  },
  {
    name: 'الأزرق',
    hex: '#0369A1',
    headerGradient: 'linear-gradient(135deg, #075985 0%, #0284C7 100%)',
    headerText: '#FFFFFF',
    headerSubtext: 'rgba(255, 255, 255, 0.92)',
    headerBrandText: '#FDE68A',
    headerIconBg: 'rgba(255, 255, 255, 0.20)',
    headerPillBg: 'rgba(0, 0, 0, 0.22)',
    headerDivider: 'rgba(255, 255, 255, 0.24)',
    bodyBg: '#DBEAFE',
    borderColor: '#3B82F6',
    dividerColor: '#93C5FD',
    buttonBg: '#0369A1',
    badgeTextColor: '#075985',
  },
  {
    name: 'الفضي',
    hex: '#94A3B8',
    headerGradient: 'linear-gradient(135deg, #94A3B8 0%, #F1F5F9 45%, #CBD5E1 100%)',
    headerText: '#0F172A',
    headerSubtext: '#334155',
    headerBrandText: '#1E293B',
    headerIconBg: 'rgba(15, 23, 42, 0.10)',
    headerPillBg: 'rgba(15, 23, 42, 0.12)',
    headerDivider: 'rgba(15, 23, 42, 0.18)',
    bodyBg: '#E2E8F0',
    borderColor: '#64748B',
    dividerColor: '#94A3B8',
    buttonBg: '#475569',
    badgeTextColor: '#334155',
  },
  {
    name: 'الذهبي',
    hex: '#D97706',
    headerGradient: 'linear-gradient(135deg, #CA8A04 0%, #FDE047 48%, #EAB308 100%)',
    headerText: '#451A03',
    headerSubtext: '#78350F',
    headerBrandText: '#78350F',
    headerIconBg: 'rgba(69, 26, 3, 0.12)',
    headerPillBg: 'rgba(69, 26, 3, 0.14)',
    headerDivider: 'rgba(69, 26, 3, 0.18)',
    bodyBg: '#FEF3C7',
    borderColor: '#D97706',
    dividerColor: '#F59E0B',
    buttonBg: '#B45309',
    badgeTextColor: '#92400E',
  },
  {
    name: 'البنفسجي',
    hex: '#6D28D9',
    headerGradient: 'linear-gradient(135deg, #5B21B6 0%, #7C3AED 100%)',
    headerText: '#FFFFFF',
    headerSubtext: 'rgba(255, 255, 255, 0.90)',
    headerBrandText: '#FDE68A',
    headerIconBg: 'rgba(255, 255, 255, 0.20)',
    headerPillBg: 'rgba(0, 0, 0, 0.20)',
    headerDivider: 'rgba(255, 255, 255, 0.22)',
    bodyBg: '#F5F3FF',
    borderColor: '#C4B5FD',
    dividerColor: '#DDD6FE',
    buttonBg: '#6D28D9',
    badgeTextColor: '#5B21B6',
  },
  {
    name: 'الفيروزي',
    hex: '#0F766E',
    headerGradient: 'linear-gradient(135deg, #115E59 0%, #0D9488 100%)',
    headerText: '#FFFFFF',
    headerSubtext: 'rgba(255, 255, 255, 0.90)',
    headerBrandText: '#FDE68A',
    headerIconBg: 'rgba(255, 255, 255, 0.20)',
    headerPillBg: 'rgba(0, 0, 0, 0.20)',
    headerDivider: 'rgba(255, 255, 255, 0.22)',
    bodyBg: '#F0FDFA',
    borderColor: '#5EEAD4',
    dividerColor: '#99F6E4',
    buttonBg: '#0F766E',
    badgeTextColor: '#115E59',
  },
];

const COLOR_ALIASES: Record<string, string> = {
  '#64748B': '#94A3B8',
  '#475569': '#94A3B8',
  '#CBD5E1': '#94A3B8',
  '#B45309': '#D97706',
  '#F59E0B': '#D97706',
  '#DC2626': '#B91C1C',
  '#15803D': '#0F5132',
  '#0284C7': '#0369A1',
};

function parseHexRgb(hex: string): { r: number; g: number; b: number } | null {
  const clean = hex.trim().replace(/^#/, '');
  if (/^[0-9a-fA-F]{3}$/.test(clean)) {
    return {
      r: parseInt(clean[0] + clean[0], 16),
      g: parseInt(clean[1] + clean[1], 16),
      b: parseInt(clean[2] + clean[2], 16),
    };
  }
  if (/^[0-9a-fA-F]{6}$/.test(clean)) {
    return {
      r: parseInt(clean.slice(0, 2), 16),
      g: parseInt(clean.slice(2, 4), 16),
      b: parseInt(clean.slice(4, 6), 16),
    };
  }
  return null;
}

export function getPassportPalette(rawColor?: string, fallbackIndex = 0): PassportColorPreset {
  const normalized = (rawColor || '').trim().toUpperCase();
  const resolvedHex = COLOR_ALIASES[normalized] || normalized;
  const matchedPreset = PASSPORT_COLOR_PRESETS.find((p) => p.hex.toUpperCase() === resolvedHex);
  if (matchedPreset) return matchedPreset;

  const rgb = resolvedHex ? parseHexRgb(resolvedHex) : null;
  if (rgb) {
    const { r, g, b } = rgb;
    const luminance = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
    const isLight = luminance > 0.62;
    const darker = `rgb(${Math.max(0, Math.round(r * 0.78))}, ${Math.max(0, Math.round(g * 0.78))}, ${Math.max(0, Math.round(b * 0.78))})`;
    const lighter = `rgb(${Math.min(255, Math.round(r + (255 - r) * 0.16))}, ${Math.min(255, Math.round(g + (255 - g) * 0.16))}, ${Math.min(255, Math.round(b + (255 - b) * 0.16))})`;
    return {
      name: 'لون مخصص',
      hex: resolvedHex.startsWith('#') ? resolvedHex : `#${resolvedHex}`,
      headerGradient: `linear-gradient(135deg, ${darker} 0%, ${lighter} 100%)`,
      headerText: isLight ? '#0F172A' : '#FFFFFF',
      headerSubtext: isLight ? '#334155' : 'rgba(255, 255, 255, 0.90)',
      headerBrandText: isLight ? '#1E293B' : '#FDE68A',
      headerIconBg: isLight ? 'rgba(15, 23, 42, 0.10)' : 'rgba(255, 255, 255, 0.20)',
      headerPillBg: isLight ? 'rgba(15, 23, 42, 0.10)' : 'rgba(0, 0, 0, 0.20)',
      headerDivider: isLight ? 'rgba(15, 23, 42, 0.14)' : 'rgba(255, 255, 255, 0.22)',
      bodyBg: `rgba(${r}, ${g}, ${b}, 0.08)`,
      borderColor: `rgba(${r}, ${g}, ${b}, 0.36)`,
      dividerColor: `rgba(${r}, ${g}, ${b}, 0.22)`,
      buttonBg: isLight ? darker : (resolvedHex.startsWith('#') ? resolvedHex : `#${resolvedHex}`),
      badgeTextColor: darker,
    };
  }

  return PASSPORT_COLOR_PRESETS[fallbackIndex % 5];
}
