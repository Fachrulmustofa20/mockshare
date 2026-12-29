import { Check, Copy, Globe, RefreshCw, ShieldAlert, Smartphone, Wifi } from 'lucide-react';
import { useEffect, useState } from 'react';
import { api } from '../api';
import type { Project } from '../types';
import { Button } from './ui/Button';
import { ModalDialog } from './ui/Dialog';

interface ShareLanModalProps {
  open: boolean;
  project: Project | null;
  onClose: () => void;
}

export function ShareLanModal({ open, project, onClose }: ShareLanModalProps) {
  const [localIp, setLocalIp] = useState('');
  const [port, setPort] = useState<number>(4785);
  const [loading, setLoading] = useState(false);
  const [copiedUrl, setCopiedUrl] = useState(false);
  const [copiedCurl, setCopiedCurl] = useState(false);

  const loadNetworkInfo = async () => {
    setLoading(true);
    try {
      const settings = await api.getSettings();
      setLocalIp(settings.localIp?.trim() || '');
      setPort(settings.port);
    } catch {
      // ignore
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (open) {
      setCopiedUrl(false);
      setCopiedCurl(false);
      loadNetworkInfo();
    }
  }, [open]);

  if (!project) return null;

  const lanBaseUrl = localIp
    ? `http://${localIp}:${port}/m/${project.slug}`
    : `${window.location.origin}/m/${project.slug}`;

  const sampleCurl = `curl ${lanBaseUrl}/orders`;

  const copyText = async (text: string, type: 'url' | 'curl') => {
    await navigator.clipboard.writeText(text);
    if (type === 'url') {
      setCopiedUrl(true);
      setTimeout(() => setCopiedUrl(false), 2000);
    } else {
      setCopiedCurl(true);
      setTimeout(() => setCopiedCurl(false), 2000);
    }
  };

  return (
    <ModalDialog
      open={open}
      onClose={onClose}
      title="Share Mock API on Same Wi-Fi / LAN"
      maxWidthClass="max-w-lg"
    >
      <div className="space-y-5 p-6">
        {/* Detected LAN URL & 1-Click Share */}
        <div className="rounded-xl border border-[#247BA0]/25 bg-[#247BA0]/[0.04] p-4">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Wifi className="h-4 w-4 text-[#247BA0]" />
              <span className="text-xs font-semibold text-[#50514F]">
                {localIp ? `Detected Local IP: ${localIp}` : 'Local IP not detected (using current host)'}
              </span>
            </div>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              onClick={loadNetworkInfo}
              disabled={loading}
              title="Refresh IP"
            >
              <RefreshCw className={`h-3.5 w-3.5 text-[#247BA0] ${loading ? 'animate-spin' : ''}`} />
            </Button>
          </div>

          <div className="mt-3 flex items-center gap-2">
            <code className="min-w-0 flex-1 truncate rounded-lg border border-[#E2DFD7] bg-white px-3 py-2 font-mono text-xs font-medium text-[#247BA0]">
              {lanBaseUrl}
            </code>
            <Button
              type="button"
              variant="primary"
              size="sm"
              onClick={() => copyText(lanBaseUrl, 'url')}
            >
              {copiedUrl ? (
                <>
                  <Check className="h-3.5 w-3.5" /> Copied!
                </>
              ) : (
                <>
                  <Copy className="h-3.5 w-3.5" /> Share URL
                </>
              )}
            </Button>
          </div>

          <div className="mt-2.5 flex items-center justify-between gap-2 rounded-lg bg-white/80 px-2.5 py-1.5 text-[11px] text-[#50514F]/75">
            <code className="truncate font-mono">{sampleCurl}</code>
            <button
              type="button"
              onClick={() => copyText(sampleCurl, 'curl')}
              className="shrink-0 font-medium text-[#247BA0] hover:underline"
            >
              {copiedCurl ? 'Copied' : 'Copy cURL'}
            </button>
          </div>
        </div>

        {/* Step-by-Step Guide */}
        <div className="space-y-3">
          <h3 className="text-xs font-semibold uppercase tracking-wider text-[#50514F]/70">
            Step-by-Step Guide (Same Wi-Fi)
          </h3>

          <div className="space-y-2.5">
            <div className="flex items-start gap-3 rounded-lg border border-[#EFECE6] bg-[#FAF9F6] p-3">
              <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[#247BA0] text-[11px] font-semibold text-white">
                1
              </span>
              <div className="text-xs leading-relaxed text-[#50514F]">
                <div className="font-semibold flex items-center gap-1.5">
                  <Smartphone className="h-3.5 w-3.5 text-[#247BA0]" />
                  Connect to the Same Wi-Fi
                </div>
                <p className="mt-0.5 text-[#50514F]/75">
                  Make sure the other device (phone, laptop, or emulator) is on the exact same Wi-Fi / LAN network as this computer.
                </p>
              </div>
            </div>

            <div className="flex items-start gap-3 rounded-lg border border-[#EFECE6] bg-[#FAF9F6] p-3">
              <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[#247BA0] text-[11px] font-semibold text-white">
                2
              </span>
              <div className="text-xs leading-relaxed text-[#50514F]">
                <div className="font-semibold flex items-center gap-1.5">
                  <Globe className="h-3.5 w-3.5 text-[#247BA0]" />
                  Replace localhost with the LAN URL
                </div>
                <p className="mt-0.5 text-[#50514F]/75">
                  Click <strong>Share URL</strong> above and paste it into the other device&apos;s app, Postman, or browser (with your endpoint path appended).
                </p>
              </div>
            </div>

            <div className="flex items-start gap-3 rounded-lg border border-[#EFECE6] bg-[#FAF9F6] p-3">
              <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[#247BA0] text-[11px] font-semibold text-white">
                3
              </span>
              <div className="text-xs leading-relaxed text-[#50514F]">
                <div className="font-semibold flex items-center gap-1.5">
                  <ShieldAlert className="h-3.5 w-3.5 text-[#6E590B]" />
                  Allow Firewall Access (if blocked)
                </div>
                <p className="mt-0.5 text-[#50514F]/75">
                  If the connection times out, allow incoming connections for <strong>MockShare</strong> (or <strong>Node</strong>) in System Settings &rarr; Network &rarr; Firewall.
                </p>
              </div>
            </div>
          </div>
        </div>

        <div className="flex justify-end border-t border-[#EFECE6] pt-4">
          <Button type="button" variant="secondary" onClick={onClose}>
            Close
          </Button>
        </div>
      </div>
    </ModalDialog>
  );
}
