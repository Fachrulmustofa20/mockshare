import { ArrowRightLeft, Check, Copy, Play, Terminal } from 'lucide-react';
import { useState } from 'react';
import type { Endpoint, KeyValueItem, Project, ResponseRule } from '../types';
import { buildCurlCommand } from '../utils/curl';
import { MethodBadge } from './MethodBadge';
import { Button } from './ui/Button';

async function copyToClipboard(text: string): Promise<void> {
  if (navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return;
    } catch {
      // Fallback below
    }
  }
  const textarea = document.createElement('textarea');
  textarea.value = text;
  textarea.style.position = 'fixed';
  textarea.style.opacity = '0';
  document.body.appendChild(textarea);
  textarea.select();
  document.execCommand('copy');
  document.body.removeChild(textarea);
}

function setNestedPath(target: Record<string, unknown>, path: string, value: unknown) {
  const keys = path.split('.').filter(Boolean);
  if (keys.length === 0) return;
  let curr: Record<string, unknown> = target;
  for (let i = 0; i < keys.length - 1; i++) {
    const k = keys[i];
    if (!curr[k] || typeof curr[k] !== 'object' || Array.isArray(curr[k])) {
      curr[k] = {};
    }
    curr = curr[k] as Record<string, unknown>;
  }
  curr[keys[keys.length - 1]] = value;
}

interface EndpointHeaderProps {
  project: Project;
  endpoint: Endpoint;
  activeRule: ResponseRule | null;
  shareableBaseUrl: string;
  onToggleEnabled: () => void;
  onTogglePassthrough: () => void;
  onConfigureTargetUrl: () => void;
  onTestRequest: () => void;
}

export function EndpointHeader({
  project,
  endpoint,
  activeRule,
  shareableBaseUrl,
  onToggleEnabled,
  onTogglePassthrough,
  onConfigureTargetUrl,
  onTestRequest,
}: EndpointHeaderProps) {
  const [copiedUrl, setCopiedUrl] = useState(false);
  const [copiedCurl, setCopiedCurl] = useState(false);

  const fullUrl = `${shareableBaseUrl}${endpoint.path}`;

  const handleCopyUrl = async () => {
    await copyToClipboard(fullUrl);
    setCopiedUrl(true);
    setTimeout(() => setCopiedUrl(false), 1600);
  };

  const handleCopyCurl = async () => {
    const method = endpoint.method === 'ANY' ? 'POST' : endpoint.method;
    const resolvedPath = endpoint.path.replace(/:([a-zA-Z0-9_]+)/g, '123');
    const targetUrl = `${shareableBaseUrl}${resolvedPath}`;

    const params: KeyValueItem[] = [];
    const headers: KeyValueItem[] = [];
    let bodyType: 'none' | 'json' | 'raw' = 'none';
    let body = '';

    if (activeRule && !activeRule.isDefault) {
      for (const q of activeRule.matchQuery) {
        if (q.key) {
          params.push({ key: q.key, value: q.value || 'value', enabled: true });
        }
      }
      for (const h of activeRule.matchHeaders) {
        if (h.key) {
          headers.push({ key: h.key, value: h.value || 'value', enabled: true });
        }
      }
      if (activeRule.matchBody.length > 0 && method !== 'GET') {
        const rawCond = activeRule.matchBody.find((b) => b.path === '$raw');
        if (rawCond) {
          bodyType = 'raw';
          body = rawCond.value || '';
        } else {
          if (!headers.some((h) => h.key.toLowerCase() === 'content-type')) {
            headers.push({ key: 'Content-Type', value: 'application/json', enabled: true });
          }
          const bodyObj: Record<string, unknown> = {};
          for (const b of activeRule.matchBody) {
            if (b.path && b.path !== '$raw') {
              setNestedPath(bodyObj, b.path, b.value || 'value');
            }
          }
          bodyType = 'json';
          body = JSON.stringify(bodyObj, null, 2);
        }
      }
    }

    const curlText = buildCurlCommand({
      method,
      url: targetUrl,
      params,
      headers,
      bodyType,
      body,
    });
    await copyToClipboard(curlText);
    setCopiedCurl(true);
    setTimeout(() => setCopiedCurl(false), 1600);
  };

  return (
    <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E0E1DF] bg-[#F5F5F4] px-6 py-2.5">
      <div className="flex min-w-0 items-center gap-2.5">
        <MethodBadge method={endpoint.method} />
        <code className="truncate font-mono text-xs font-medium text-[#50514F]">
          {endpoint.path}
        </code>
        <Button variant="ghost" size="icon" onClick={handleCopyUrl} title="Copy full mock URL">
          {copiedUrl ? (
            <Check className="h-3.5 w-3.5 text-[#70C1B3]" />
          ) : (
            <Copy className="h-3.5 w-3.5" />
          )}
        </Button>
        <Button variant="secondary" size="xs" onClick={handleCopyCurl} title="Copy cURL command">
          {copiedCurl ? (
            <Check className="h-3 w-3 text-[#70C1B3]" />
          ) : (
            <Terminal className="h-3 w-3 text-[#247BA0]" />
          )}
          {copiedCurl ? 'Copied cURL' : 'Copy cURL'}
        </Button>
      </div>

      <div className="flex items-center gap-2.5">
        <label
          className={`flex cursor-pointer items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-medium transition ${
            endpoint.passthrough
              ? 'border-[#247BA0]/45 bg-[#247BA0]/10 text-[#247BA0]'
              : 'border-[#E0E1DF] bg-white text-[#50514F]'
          }`}
          title="Forward matching requests to Project Target URL"
        >
          <input
            type="checkbox"
            checked={endpoint.passthrough}
            onChange={onTogglePassthrough}
            className="h-3.5 w-3.5 rounded border-[#E0E1DF] accent-[#247BA0]"
          />
          <ArrowRightLeft className="h-3 w-3" />
          Pass-through
        </label>

        {endpoint.passthrough && !project.passthroughUrl && (
          <Button variant="softBlue" size="xs" onClick={onConfigureTargetUrl}>
            Set Target URL
          </Button>
        )}

        <label className="flex cursor-pointer items-center gap-1.5 rounded-lg border border-[#E0E1DF] bg-white px-2.5 py-1 text-xs font-medium text-[#50514F]">
          <input
            type="checkbox"
            checked={endpoint.enabled}
            onChange={onToggleEnabled}
            className="h-3.5 w-3.5 rounded border-[#E0E1DF] accent-[#70C1B3]"
          />
          Active
        </label>
        <Button data-tour="test-request" variant="success" size="sm" onClick={onTestRequest}>
          <Play className="h-3 w-3" />
          Test Request
        </Button>
      </div>
    </div>
  );
}
