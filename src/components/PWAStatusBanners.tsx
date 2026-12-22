import { RefreshCw, WifiOff, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useRegisterSW } from 'virtual:pwa-register/react';

export function PWAStatusBanners() {
  const [isOnline, setIsOnline] = useState(
    typeof navigator !== 'undefined' ? navigator.onLine : true,
  );

  const {
    needRefresh: [needRefresh, setNeedRefresh],
    updateServiceWorker,
  } = useRegisterSW({
    onRegisterError() {
      // Service worker registration may be restricted in sandboxed preview iframes.
    },
  });

  useEffect(() => {
    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  return (
    <>
      {!isOnline && (
        <div className="fixed bottom-4 left-4 z-50 flex items-center gap-2 rounded-md border border-[#F59E0B]/40 bg-[#1B160C] px-3.5 py-2 text-xs font-medium text-[#FCD34D] shadow-lg">
          <WifiOff className="h-3.5 w-3.5" />
          <span>Offline mode — cached shell active; backend APIs paused.</span>
        </div>
      )}

      {needRefresh && (
        <div className="fixed bottom-4 right-4 z-50 flex items-center gap-3 rounded-md border border-[#3B82F6]/40 bg-[#0F172A] px-4 py-2.5 text-xs text-[#E6EAF2] shadow-xl">
          <RefreshCw className="h-3.5 w-3.5 text-[#3B82F6]" />
          <span>A new version of DevOS is available.</span>
          <button
            type="button"
            onClick={() => void updateServiceWorker(true)}
            className="rounded bg-[#3B82F6] px-2.5 py-1 text-xs font-semibold text-white hover:bg-[#2563EB] transition-colors"
          >
            Refresh
          </button>
          <button
            type="button"
            onClick={() => setNeedRefresh(false)}
            className="text-[#98A2B3] hover:text-white"
            aria-label="Dismiss update notification"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}
    </>
  );
}
