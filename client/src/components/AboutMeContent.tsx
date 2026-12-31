import {
  CheckCircle2,
  Coffee,
  Download,
  ExternalLink,
  Globe,
  Loader2,
  RefreshCw,
  Tag,
  User,
} from 'lucide-react';
import { useState } from 'react';
import { Button } from './ui/Button';
import { ModalDialog } from './ui/Dialog';

const REPO = 'Fachrulmustofa20/mockshare';
const LATEST_RELEASE_API = `https://api.github.com/repos/${REPO}/releases/latest`;
const RELEASES_URL = `https://github.com/${REPO}/releases`;

interface GithubAsset {
  name: string;
  browser_download_url: string;
}

interface LatestReleaseInfo {
  tagName: string;
  htmlUrl: string;
  downloadUrl: string;
  osLabel: string;
  notes: string;
}

function parseSemver(version: string): [number, number, number] {
  const clean = version.trim().replace(/^v/i, '').split('-')[0] || '0.0.0';
  const [maj = 0, min = 0, pat = 0] = clean.split('.').map((n) => Number.parseInt(n, 10) || 0);
  return [maj, min, pat];
}

function isNewerVersion(latest: string, current: string): boolean {
  const a = parseSemver(latest);
  const b = parseSemver(current);
  for (let i = 0; i < 3; i += 1) {
    if (a[i] > b[i]) return true;
    if (a[i] < b[i]) return false;
  }
  return false;
}

function pickInstallerForOs(assets: GithubAsset[], fallbackUrl: string) {
  const ua = navigator.userAgent.toLowerCase();
  const platform = (
    (navigator as Navigator & { userAgentData?: { platform?: string } }).userAgentData?.platform ||
    navigator.platform ||
    ''
  ).toLowerCase();

  const findAsset = (patterns: RegExp[]) =>
    assets.find((a) => patterns.some((re) => re.test(a.name)))?.browser_download_url;

  if (!/android|iphone|ipad|ipod/.test(ua)) {
    if (platform.includes('mac') || ua.includes('macintosh')) {
      return {
        osLabel: 'macOS',
        downloadUrl: findAsset([/\.dmg$/i, /\.app\.tar\.gz$/i]) || fallbackUrl,
      };
    }
    if (platform.includes('win') || ua.includes('windows')) {
      return {
        osLabel: 'Windows',
        downloadUrl: findAsset([/setup\.exe$/i, /\.msi$/i]) || fallbackUrl,
      };
    }
    if (platform.includes('linux') || ua.includes('linux')) {
      return {
        osLabel: 'Linux',
        downloadUrl: findAsset([/\.AppImage$/i, /\.deb$/i, /\.rpm$/i]) || fallbackUrl,
      };
    }
  }

  return { osLabel: 'Desktop', downloadUrl: fallbackUrl };
}

export function AboutMeContent() {
  const currentVersion = __APP_VERSION__;
  const [checking, setChecking] = useState(false);
  const [checkMessage, setCheckMessage] = useState<{
    type: 'latest' | 'error';
    text: string;
  } | null>(null);
  const [updateInfo, setUpdateInfo] = useState<LatestReleaseInfo | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);

  const handleCheckUpdate = async () => {
    setChecking(true);
    setCheckMessage(null);
    try {
      const res = await fetch(LATEST_RELEASE_API, { cache: 'no-store' });
      if (!res.ok) {
        throw new Error(`GitHub API returned ${res.status}`);
      }
      const data = (await res.json()) as {
        tag_name?: string;
        html_url?: string;
        body?: string;
        assets?: GithubAsset[];
      };

      const tagName = (data.tag_name || '').trim();
      if (!tagName) {
        throw new Error('Could not read latest release version.');
      }

      if (isNewerVersion(tagName, currentVersion)) {
        const htmlUrl = data.html_url || RELEASES_URL;
        const assets = Array.isArray(data.assets) ? data.assets : [];
        const { osLabel, downloadUrl } = pickInstallerForOs(assets, htmlUrl);
        setUpdateInfo({
          tagName,
          htmlUrl,
          downloadUrl,
          osLabel,
          notes: (data.body || '').trim(),
        });
        setConfirmOpen(true);
      } else {
        setCheckMessage({
          type: 'latest',
          text: `You're using the latest version (v${currentVersion}).`,
        });
      }
    } catch (err) {
      setCheckMessage({
        type: 'error',
        text: err instanceof Error ? err.message : 'Failed to check for updates.',
      });
    } finally {
      setChecking(false);
    }
  };

  const handleConfirmUpdate = () => {
    if (!updateInfo) return;
    window.open(updateInfo.downloadUrl, '_blank', 'noopener,noreferrer');
    setConfirmOpen(false);
  };

  return (
    <div className="space-y-5 text-[#50514F]">
      <div>
        <h2 className="text-base font-semibold tracking-tight text-[#50514F]">About MockShare</h2>
        <p className="mt-0.5 text-xs text-[#50514F]/70">
          App version, update checker, creator &amp; support.
        </p>
      </div>

      {/* Author & Version (Unified Card) */}
      <div className="rounded-xl border border-[#E0E1DF] bg-[#FAF9F6] p-4 space-y-4">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#50514F] text-white">
            <User className="h-4 w-4 text-[#70C1B3]" />
          </div>
          <div className="min-w-0 flex-1">
            <div className="text-sm font-semibold text-[#50514F]">Fachrul Mustofa</div>
            <a
              href="https://fachrulmustofa.site/"
              target="_blank"
              rel="noopener noreferrer"
              className="mt-0.5 inline-flex items-center gap-1.5 text-xs font-medium text-[#247BA0] hover:underline"
            >
              <Globe className="h-3.5 w-3.5" />
              <span>https://fachrulmustofa.site/</span>
              <ExternalLink className="h-3 w-3" />
            </a>
          </div>
        </div>

        <div className="border-t border-[#E7E5E0] pt-3.5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#247BA0]/12 text-[#247BA0]">
                <Tag className="h-3.5 w-3.5" />
              </div>
              <div>
                <div className="text-[11px] font-medium text-[#50514F]/70">Current Version</div>
                <div className="font-mono text-xs font-semibold tabular-nums text-[#50514F]">
                  v{currentVersion}
                </div>
              </div>
            </div>

            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={handleCheckUpdate}
              disabled={checking}
            >
              {checking ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <RefreshCw className="h-3.5 w-3.5 text-[#247BA0]" />
              )}
              <span>{checking ? 'Checking...' : 'Check for Updates'}</span>
            </Button>
          </div>

          {checkMessage && (
            <div
              className={`flex items-center gap-2 rounded-lg border px-3 py-2 text-xs ${
                checkMessage.type === 'latest'
                  ? 'border-[#70C1B3]/50 bg-[#70C1B3]/18 text-[#265C53]'
                  : 'border-[#F25F5C]/35 bg-[#F25F5C]/10 text-[#B8322F]'
              }`}
            >
              {checkMessage.type === 'latest' && <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />}
              <span>{checkMessage.text}</span>
            </div>
          )}
        </div>
      </div>

      {/* Donation */}
      <div className="rounded-xl border border-[#FFE066] bg-[#FFE066]/20 p-4">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h3 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-[#6E590B]">
              <Coffee className="h-3.5 w-3.5" />
              Donation
            </h3>
            <p className="mt-1 text-xs leading-relaxed text-[#50514F]/85">
              Support the development of this app via Saweria:
            </p>
          </div>
        </div>
        <a
          href="https://saweria.co/fachrulmustofa"
          target="_blank"
          rel="noopener noreferrer"
          className="mt-3 inline-flex items-center gap-1.5 rounded-lg bg-[#50514F] px-3.5 py-2 text-xs font-medium text-white transition hover:bg-[#3E3F3D]"
        >
          <Coffee className="h-3.5 w-3.5 text-[#FFE066]" />
          <span>Donate via Saweria</span>
          <ExternalLink className="h-3 w-3 opacity-80" />
        </a>
      </div>

      {/* Update Confirmation Modal */}
      <ModalDialog
        open={confirmOpen && Boolean(updateInfo)}
        onClose={() => setConfirmOpen(false)}
        title="Update Available"
        maxWidthClass="max-w-md"
      >
        <div className="space-y-4 p-6">
          <div className="rounded-xl border border-[#247BA0]/25 bg-[#247BA0]/8 px-4 py-3">
            <div className="flex items-center justify-between text-xs">
              <span className="text-[#50514F]/75">Current Version</span>
              <span className="font-mono font-medium tabular-nums text-[#50514F]">
                v{currentVersion}
              </span>
            </div>
            <div className="mt-1.5 flex items-center justify-between text-xs">
              <span className="text-[#50514F]/75">Latest Version</span>
              <span className="font-mono font-semibold tabular-nums text-[#247BA0]">
                {updateInfo?.tagName}
              </span>
            </div>
          </div>

          <p className="text-xs leading-relaxed text-[#50514F]/80">
            A new version of MockShare is available. Do you want to download the{' '}
            <strong>{updateInfo?.osLabel}</strong> installer now?
          </p>

          {updateInfo?.notes && (
            <pre className="max-h-36 overflow-y-auto whitespace-pre-wrap rounded-lg border border-[#E7E5E0] bg-[#F7F5F0] p-3 font-mono text-[11px] leading-relaxed text-[#50514F]/85">
              {updateInfo.notes}
            </pre>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#EFECE6] pt-3">
            <a
              href={updateInfo?.htmlUrl || RELEASES_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 text-xs font-medium text-[#247BA0] hover:underline"
            >
              <span>View Release Notes</span>
              <ExternalLink className="h-3 w-3" />
            </a>

            <div className="flex items-center gap-2">
              <Button type="button" variant="secondary" size="sm" onClick={() => setConfirmOpen(false)}>
                Later
              </Button>
              <Button type="button" variant="primary" size="sm" onClick={handleConfirmUpdate}>
                <Download className="h-3.5 w-3.5" />
                <span>Update Now</span>
              </Button>
            </div>
          </div>
        </div>
      </ModalDialog>
    </div>
  );
}
