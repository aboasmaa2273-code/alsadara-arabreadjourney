import {
  Award,
  BookOpen,
  Brain,
  Compass,
  Crown,
  Feather,
  Flame,
  MessageSquare,
  PenTool,
  Scale,
  Search,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';

export function DynamicIcon({
  name,
  className = 'w-5 h-5',
  color,
}: {
  name: string;
  className?: string;
  color?: string;
}) {
  const style = color ? { color } : undefined;
  switch (name) {
    case 'compass':
      return <Compass className={className} style={style} />;
    case 'search':
      return <Search className={className} style={style} />;
    case 'scale':
      return <Scale className={className} style={style} />;
    case 'feather':
      return <Feather className={className} style={style} />;
    case 'flame':
      return <Flame className={className} style={style} />;
    case 'book-open':
      return <BookOpen className={className} style={style} />;
    case 'brain':
      return <Brain className={className} style={style} />;
    case 'message-square':
      return <MessageSquare className={className} style={style} />;
    case 'pen-tool':
      return <PenTool className={className} style={style} />;
    case 'sparkles':
      return <Sparkles className={className} style={style} />;
    case 'shield-check':
      return <ShieldCheck className={className} style={style} />;
    case 'crown':
      return <Crown className={className} style={style} />;
    default:
      return <Award className={className} style={style} />;
  }
}

export function HeroFallbackIllustration({
  title,
  subtitle,
  challengeTitle,
  schoolName,
}: {
  title: string;
  subtitle?: string;
  challengeTitle?: string;
  schoolName: string;
}) {
  return (
    <div className="relative w-full h-full min-h-[300px] bg-gradient-to-br from-emerald-950 via-emerald-900 to-slate-900 text-amber-50 p-8 flex flex-col justify-between overflow-hidden rounded-2xl">
      <svg
        viewBox="0 0 400 300"
        aria-hidden="true"
        className="absolute inset-0 w-full h-full opacity-20 pointer-events-none"
      >
        <defs>
          <pattern id="archPattern" width="80" height="80" patternUnits="userSpaceOnUse">
            <path
              d="M40 0 L80 40 L40 80 L0 40 Z"
              fill="none"
              stroke="currentColor"
              strokeWidth="1"
            />
            <circle cx="40" cy="40" r="18" fill="none" stroke="currentColor" strokeWidth="1" />
          </pattern>
        </defs>
        <rect width="400" height="300" fill="url(#archPattern)" />
      </svg>

      <div className="relative z-10 flex items-center justify-between text-xs text-amber-200/90">
        <span>{schoolName}</span>
        <span>٥ جوازات قرائية · ٥٠ محطة معرفية</span>
      </div>

      <div className="relative z-10 my-auto py-8 flex flex-col items-center text-center gap-3">
        <div className="w-16 h-16 rounded-2xl bg-amber-500/15 border border-amber-400/30 flex items-center justify-center">
          <BookOpen className="w-8 h-8 text-amber-300" />
        </div>
        <div className="space-y-1">
          <p className="font-display text-2xl font-extrabold text-white max-w-sm leading-snug">{title}</p>
          {subtitle && <p className="font-display text-base font-bold text-amber-300">{subtitle}</p>}
          {challengeTitle && <p className="text-xs font-semibold text-emerald-100/90">{challengeTitle}</p>}
        </div>
        <p className="text-xs text-emerald-100/80 max-w-xs pt-1">
          رحلة متدرجة تجمع بين الفهم العميق، الاستنتاج، النقد البنّاء، والتلخيص الذاتي
        </p>
      </div>

      <div className="relative z-10 border-t border-white/10 pt-3 flex items-center justify-between text-xs text-emerald-100/75">
        <span>القراءة الواعية</span>
        <span>·</span>
        <span>التفكير الناقد</span>
        <span>·</span>
        <span>التلخيص الإبداعي</span>
      </div>
    </div>
  );
}
