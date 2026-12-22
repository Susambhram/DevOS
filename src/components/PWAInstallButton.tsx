import { CheckCircle2, Download, Monitor, Smartphone, X } from 'lucide-react';
import { useState } from 'react';
import { usePWAInstall } from '../hooks/usePWAInstall.ts';

export function PWAInstallButton() {
  const { isInstallable, isInstalled, platform, browser, triggerInstall } = usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);
  const [busy, setBusy] = useState(false);

  const handleClick = async () => {
    if (isInstalled) {
      setShowGuide(true);
      return;
    }
    if (isInstallable) {
      setBusy(true);
      try {
        const outcome = await triggerInstall();
        if (outcome === 'unavailable') setShowGuide(true);
      } finally {
        setBusy(false);
      }
      return;
    }
    setShowGuide(true);
  };

  if (isInstalled) {
    return (
      <button
        type="button"
        onClick={() => setShowGuide(true)}
        className="flex items-center gap-2 rounded-md border border-[#1E3A2F] bg-[#10B981]/10 px-3 py-1.5 text-xs font-medium text-[#6EE7B7] hover:bg-[#10B981]/15 transition-colors whitespace-nowrap shrink-0"
        title="DevOS is running in installed standalone mode"
      >
        <CheckCircle2 className="h-3.5 w-3.5" />
        <span>Installed</span>
      </button>
    );
  }

  return (
    <>
      <button
        type="button"
        onClick={() => void handleClick()}
        disabled={busy}
        className="flex items-center gap-2 rounded-md border border-[#2B4C86] bg-[#3B82F6] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#2563EB] disabled:opacity-60 transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#3B82F6] focus-visible:ring-offset-2 focus-visible:ring-offset-[#0B0D11]"
      >
        <Download className="h-3.5 w-3.5" />
        <span>{busy ? 'Installing...' : 'Install App'}</span>
      </button>

      {showGuide && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          aria-labelledby="devos-install-title"
        >
          <div className="w-full max-w-lg rounded-lg border border-[#1F2532] bg-[#0F1218] shadow-2xl">
            <div className="flex items-center justify-between border-b border-[#1F2532] px-5 py-4">
              <div>
                <h2 id="devos-install-title" className="text-sm font-semibold text-[#E6EAF2]">
                  {isInstalled ? 'DevOS Standalone App Active' : 'Install DevOS as a Web App'}
                </h2>
                <p className="mt-0.5 text-xs text-[#98A2B3]">
                  Progressive Web App (not a native Windows executable)
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowGuide(false)}
                className="rounded-md p-1.5 text-[#98A2B3] hover:bg-[#191F2B] hover:text-[#E6EAF2] transition-colors"
                aria-label="Close install guide"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="space-y-4 px-5 py-4 text-sm text-[#CBD2DF]">
              {isInstalled ? (
                <p className="text-xs leading-relaxed text-[#98A2B3]">
                  DevOS is currently running in standalone application mode on this device. Offline shell caching is active for static assets only; private workspace files and credentials are never cached by the service worker.
                </p>
              ) : (
                <>
                  <p className="text-xs leading-relaxed text-[#98A2B3]">
                    {browser === 'chromium'
                      ? 'Your browser supports PWA installation, though the automatic install prompt has not fired yet (this can happen in embedded previews or after a prior dismissal). Install directly using the browser menu below:'
                      : 'Your current browser does not expose the automatic install prompt API. Use the platform-specific installation method below:'}
                  </p>

                  <div className="space-y-3">
                    <div className={`rounded-md border p-3.5 ${platform === 'windows' || platform === 'linux' || platform === 'macos' ? 'border-[#3B82F6]/40 bg-[#3B82F6]/5' : 'border-[#1F2532] bg-[#141821]'}`}>
                      <div className="flex items-center gap-2 text-xs font-semibold text-[#E6EAF2]">
                        <Monitor className="h-3.5 w-3.5 text-[#3B82F6]" />
                        <span>Windows / Desktop (Chrome or Edge)</span>
                      </div>
                      <ol className="mt-2 list-decimal space-y-1 pl-4 text-xs text-[#98A2B3]">
                        <li>Open DevOS in its own browser tab (not inside an iframe preview).</li>
                        <li>Click the install icon in the right side of the address bar, or open menu → Apps → Install DevOS.</li>
                        <li>Confirm installation to launch DevOS in a dedicated standalone window.</li>
                      </ol>
                    </div>

                    <div className={`rounded-md border p-3.5 ${platform === 'android' ? 'border-[#3B82F6]/40 bg-[#3B82F6]/5' : 'border-[#1F2532] bg-[#141821]'}`}>
                      <div className="flex items-center gap-2 text-xs font-semibold text-[#E6EAF2]">
                        <Smartphone className="h-3.5 w-3.5 text-[#3B82F6]" />
                        <span>Android (Chrome / Edge)</span>
                      </div>
                      <ol className="mt-2 list-decimal space-y-1 pl-4 text-xs text-[#98A2B3]">
                        <li>Tap the browser menu (three dots) in the top right.</li>
                        <li>Select Add to Home screen or Install app.</li>
                        <li>DevOS will launch in standalone mode from your app drawer.</li>
                      </ol>
                    </div>

                    <div className={`rounded-md border p-3.5 ${platform === 'ios' ? 'border-[#3B82F6]/40 bg-[#3B82F6]/5' : 'border-[#1F2532] bg-[#141821]'}`}>
                      <div className="flex items-center gap-2 text-xs font-semibold text-[#E6EAF2]">
                        <Smartphone className="h-3.5 w-3.5 text-[#3B82F6]" />
                        <span>iPhone / iPad (Safari)</span>
                      </div>
                      <ol className="mt-2 list-decimal space-y-1 pl-4 text-xs text-[#98A2B3]">
                        <li>Tap the Share button in Safari&apos;s toolbar.</li>
                        <li>Scroll down and tap Add to Home Screen.</li>
                        <li>Tap Add in the upper-right corner to install DevOS.</li>
                      </ol>
                    </div>
                  </div>
                </>
              )}
            </div>

            <div className="flex items-center justify-between border-t border-[#1F2532] px-5 py-3">
              <span className="text-[11px] text-[#667085]">
                Detected: {platform} · {browser}
              </span>
              <button
                type="button"
                onClick={() => setShowGuide(false)}
                className="rounded-md border border-[#262D3B] bg-[#151922] px-3.5 py-1.5 text-xs font-medium text-[#E6EAF2] hover:bg-[#1D2330] transition-colors"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
