import { WifiOff } from 'lucide-react';
import { useOnlineStatus } from '../hooks/usePWAInstall';

export function OfflineIndicator() {
  const isOnline = useOnlineStatus();

  if (isOnline) return null;

  return (
    <div className="no-print fixed bottom-4 left-4 z-50 flex items-center gap-2 rounded-xl bg-amber-900 text-amber-50 px-3.5 py-2 text-xs font-semibold shadow-lg border border-amber-700">
      <WifiOff className="w-4 h-4 text-amber-300 shrink-0" />
      <span>وضع عدم الاتصال — يتم استخدام البيانات المحفوظة مؤقتًا</span>
    </div>
  );
}
