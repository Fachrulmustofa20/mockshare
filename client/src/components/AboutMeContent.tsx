import { Coffee, ExternalLink, Globe, User } from 'lucide-react';

export function AboutMeContent() {
  return (
    <div className="space-y-5 text-[#50514F]">
      <div>
        <h2 className="text-base font-semibold tracking-tight text-[#50514F]">About Me</h2>
        <p className="mt-0.5 text-xs text-[#50514F]/70">
          Creator &amp; maintainer of MockShare.
        </p>
      </div>

      <div className="rounded-xl border border-[#E0E1DF] bg-[#FAF9F6] p-4">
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
      </div>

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
    </div>
  );
}
