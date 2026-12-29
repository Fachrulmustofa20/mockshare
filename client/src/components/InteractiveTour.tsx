import { ArrowLeft, ArrowRight, X } from 'lucide-react';
import { useEffect, useLayoutEffect, useState } from 'react';
import { Button } from './ui/Button';

interface TourStep {
  target: string;
  title: string;
  description: string;
}

const MOCK_TOUR_STEPS: TourStep[] = [
  {
    target: '[data-tour="project-bar"]',
    title: 'Project & Shareable URL',
    description:
      'Select or create a mock API project here. Each project has a unique Base URL (/m/<slug>) ready to share.',
  },
  {
    target: '[data-tour="endpoints-sidebar"]',
    title: 'Folders & Endpoints List',
    description:
      'Click Add to create a new Endpoint or Folder. You can drag & drop endpoints into or out of folders and resize the panel.',
  },
  {
    target: '[data-tour="rules-list"]',
    title: 'Multiple Response Rules',
    description:
      'Each endpoint supports multiple response scenarios evaluated by priority (#1 highest) with a Default Fallback when no rule matches.',
  },
  {
    target: '[data-tour="rule-editor"]',
    title: 'Request Conditions, Response & Delay',
    description:
      'Configure Header, Query, or Body (Postman-style JSON) matching, custom Status/Body responses, and optional Simulate Delay.',
  },
  {
    target: '[data-tour="test-request"]',
    title: 'Test Request Instantly',
    description:
      'Click Test Request to test your endpoint directly from the browser (unsaved rule changes are auto-saved).',
  },
  {
    target: '[data-tour="logs-tab"]',
    title: 'Live Request Logs',
    description:
      'Open Live Logs to inspect every incoming request, headers, body, matched rule, and latency in real time.',
  },
];

const HTTP_TOUR_STEPS: TourStep[] = [
  {
    target: '[data-tour="http-sidebar"]',
    title: 'Folders, Requests & Environments',
    description:
      'Organize saved HTTP requests into folders (drag & drop), manage Environment variables ({{key}}), and create new requests.',
  },
  {
    target: '[data-tour="http-url-bar"]',
    title: 'URL, Auto cURL & Env Highlighting',
    description:
      'Enter a URL or paste any cURL command to auto-fill method, params, headers, auth, and body. {{env}} variables appear blue when defined and red when missing.',
  },
  {
    target: '[data-tour="http-request-tabs"]',
    title: 'Params, Auth, Headers, Body & Script',
    description:
      'Configure query params, Bearer/Basic auth, headers, JSON/raw body, and run Before Request & After Response pm.* scripts.',
  },
  {
    target: '[data-tour="http-response-pane"]',
    title: 'Response & Save as Mock Example',
    description:
      'Inspect response body, headers, test assertions, and console logs. Click Save as Mock Example to save any live response as a local mock rule.',
  },
  {
    target: '[data-tour="logs-tab"]',
    title: 'HTTP Client Live Logs',
    description:
      'Open Live Logs to inspect every HTTP Client request and response separately from MockShare mock logs.',
  },
];

interface InteractiveTourProps {
  open: boolean;
  mode?: 'mock' | 'http';
  onClose: () => void;
}

export function InteractiveTour({ open, mode = 'mock', onClose }: InteractiveTourProps) {
  const [stepIndex, setStepIndex] = useState(0);
  const [rect, setRect] = useState<DOMRect | null>(null);

  const steps = mode === 'http' ? HTTP_TOUR_STEPS : MOCK_TOUR_STEPS;
  const currentStep = steps[stepIndex] ?? steps[0];
  const isLast = stepIndex === steps.length - 1;

  useEffect(() => {
    if (open) {
      setStepIndex(0);
    }
  }, [open, mode]);

  useLayoutEffect(() => {
    if (!open) return;

    const measure = () => {
      const el = document.querySelector(currentStep.target);
      if (el) {
        const r = el.getBoundingClientRect();
        if (r.width > 0 && r.height > 0) {
          setRect(r);
          return;
        }
      }
      setRect(null);
    };

    measure();
    // Re-measure after layout settles (e.g. async data load or sidebar animation)
    const rafId = requestAnimationFrame(measure);
    const timerId = window.setTimeout(measure, 120);

    const observer = new MutationObserver(measure);
    observer.observe(document.body, { childList: true, subtree: true });

    window.addEventListener('resize', measure);
    window.addEventListener('scroll', measure, true);
    return () => {
      cancelAnimationFrame(rafId);
      clearTimeout(timerId);
      observer.disconnect();
      window.removeEventListener('resize', measure);
      window.removeEventListener('scroll', measure, true);
    };
  }, [open, currentStep.target]);

  useEffect(() => {
    if (!open) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setStepIndex(0);
        onClose();
      } else if (e.key === 'ArrowRight') {
        if (isLast) {
          setStepIndex(0);
          onClose();
        } else {
          setStepIndex((s) => s + 1);
        }
      } else if (e.key === 'ArrowLeft' && stepIndex > 0) {
        setStepIndex((s) => s - 1);
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [open, stepIndex, isLast, onClose]);

  if (!open) return null;

  const handleClose = () => {
    setStepIndex(0);
    onClose();
  };

  // Compute tooltip position clamped inside viewport
  const tooltipWidth = 320;
  const tooltipEstimatedHeight = 190;
  const margin = 12;

  let tooltipTop = window.innerHeight / 2 - tooltipEstimatedHeight / 2;
  let tooltipLeft = window.innerWidth / 2 - tooltipWidth / 2;

  if (rect) {
    const spaceBelow = window.innerHeight - rect.bottom;
    const spaceRight = window.innerWidth - rect.right;
    const spaceLeft = rect.left;

    if (spaceRight >= tooltipWidth + margin * 2 && rect.height > 180) {
      tooltipLeft = rect.right + margin;
      tooltipTop = Math.max(
        margin,
        Math.min(window.innerHeight - tooltipEstimatedHeight - margin, rect.top + 12)
      );
    } else if (spaceLeft >= tooltipWidth + margin * 2 && rect.height > 180) {
      tooltipLeft = rect.left - tooltipWidth - margin;
      tooltipTop = Math.max(
        margin,
        Math.min(window.innerHeight - tooltipEstimatedHeight - margin, rect.top + 12)
      );
    } else if (spaceBelow >= tooltipEstimatedHeight + margin * 2) {
      tooltipTop = rect.bottom + margin;
      tooltipLeft = Math.max(
        margin,
        Math.min(window.innerWidth - tooltipWidth - margin, rect.left)
      );
    } else {
      tooltipTop = Math.max(margin, rect.top - tooltipEstimatedHeight - margin);
      tooltipLeft = Math.max(
        margin,
        Math.min(window.innerWidth - tooltipWidth - margin, rect.left)
      );
    }
  }

  return (
    <div className="fixed inset-0 z-50 pointer-events-auto" aria-live="polite">
      {/* Clickable backdrop when target is not yet visible */}
      {!rect && (
        <div
          className="fixed inset-0 bg-[#50514F]/35"
          onClick={handleClose}
        />
      )}

      {/* Spotlight highlight box (keeps inner content 100% bright & readable) */}
      {rect && (
        <div
          style={{
            top: Math.max(4, rect.top - 4),
            left: Math.max(4, rect.left - 4),
            width: rect.width + 8,
            height: rect.height + 8,
            boxShadow: '0 0 0 9999px rgba(80, 81, 79, 0.35)',
          }}
          className="pointer-events-none fixed rounded-xl border-2 border-[#247BA0] transition-all duration-200"
        />
      )}

      {/* Floating Guide Popover */}
      <div
        style={{ top: tooltipTop, left: tooltipLeft, width: tooltipWidth }}
        className="fixed z-50 rounded-xl border border-[#E0E1DF] bg-white p-4 text-[#50514F] shadow-[0_16px_40px_rgba(80,81,79,0.22)] transition-all duration-200"
      >
        <div className="flex items-start justify-between gap-2">
          <span className="rounded-md bg-[#247BA0]/12 px-2 py-0.5 font-mono text-[10px] font-semibold tabular-nums text-[#247BA0]">
            Step {stepIndex + 1} / {steps.length}
          </span>
          <Button
            variant="ghost"
            size="icon"
            onClick={handleClose}
            aria-label="Close guide"
            className="p-1"
          >
            <X className="h-3.5 w-3.5" />
          </Button>
        </div>

        <h3 className="mt-2.5 text-sm font-semibold text-[#50514F]">{currentStep.title}</h3>
        <p className="mt-1 text-xs leading-relaxed text-[#50514F]/80">
          {currentStep.description}
        </p>

        <div className="mt-4 flex items-center justify-between gap-2 border-t border-[#EFECE6] pt-3">
          <Button variant="ghost" size="xs" onClick={handleClose}>
            Skip
          </Button>

          <div className="flex items-center gap-1.5">
            {stepIndex > 0 && (
              <Button variant="secondary" size="xs" onClick={() => setStepIndex((s) => s - 1)}>
                <ArrowLeft className="h-3 w-3" />
                Back
              </Button>
            )}
            <Button
              variant="primary"
              size="xs"
              onClick={() => {
                if (isLast) {
                  handleClose();
                } else {
                  setStepIndex((s) => s + 1);
                }
              }}
            >
              {isLast ? 'Finish' : 'Next'}
              {!isLast && <ArrowRight className="h-3 w-3" />}
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}
