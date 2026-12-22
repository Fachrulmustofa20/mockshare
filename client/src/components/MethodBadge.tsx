import type { HttpMethod } from '../types';

const METHOD_STYLES: Record<string, string> = {
  GET: 'bg-[#70C1B3]/20 text-[#265C53] border-[#70C1B3]/45',
  POST: 'bg-[#247BA0]/12 text-[#247BA0] border-[#247BA0]/30',
  PUT: 'bg-[#FFE066]/40 text-[#6E590B] border-[#FFE066]',
  PATCH: 'bg-[#247BA0]/10 text-[#50514F] border-[#247BA0]/25',
  DELETE: 'bg-[#F25F5C]/15 text-[#B8322F] border-[#F25F5C]/35',
  ANY: 'bg-[#50514F]/10 text-[#50514F] border-[#50514F]/25',
};

export function MethodBadge({ method }: { method: HttpMethod | string }) {
  const upper = method.toUpperCase();
  const cls = METHOD_STYLES[upper] ?? METHOD_STYLES.ANY;
  return (
    <span
      className={`inline-flex items-center justify-center rounded-md border px-1.5 py-0.5 font-mono text-[10px] font-semibold tracking-wide ${cls}`}
    >
      {upper}
    </span>
  );
}
