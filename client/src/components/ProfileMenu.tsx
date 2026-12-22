import { ChevronDown, Info } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { AboutMeContent } from './AboutMeContent';
import { ModalDialog } from './ui/Dialog';

export function ProfileMenu() {
  const [menuOpen, setMenuOpen] = useState(false);
  const [aboutOpen, setAboutOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!menuOpen) return;
    const handlePointerDown = (e: PointerEvent) => {
      if (!containerRef.current?.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMenuOpen(false);
    };
    document.addEventListener('pointerdown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [menuOpen]);

  return (
    <>
      <div ref={containerRef} className="relative">
        <button
          type="button"
          onClick={() => setMenuOpen((prev) => !prev)}
          aria-expanded={menuOpen}
          aria-haspopup="menu"
          className="flex items-center gap-1.5 rounded-lg border border-[#E0E1DF] bg-[#F5F5F4] px-2.5 py-1.5 text-xs font-medium text-[#50514F] transition hover:bg-[#EBECEB]"
        >
          <Info className="h-3.5 w-3.5 text-[#247BA0]" />
          <span>About</span>
          <ChevronDown className="h-3.5 w-3.5 text-[#50514F]/60" />
        </button>

        {menuOpen && (
          <div
            role="menu"
            className="absolute right-0 z-50 mt-1.5 w-48 rounded-xl border border-[#E0E1DF] bg-white p-1.5 shadow-[0_12px_32px_rgba(80,81,79,0.14)]"
          >
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setMenuOpen(false);
                setAboutOpen(true);
              }}
              className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs text-[#50514F] transition hover:bg-[#F5F5F4]"
            >
              <Info className="h-3.5 w-3.5 text-[#247BA0]" />
              <span>About Me &amp; Donation</span>
            </button>
          </div>
        )}
      </div>

      <ModalDialog
        open={aboutOpen}
        title="About Me & Donation"
        onClose={() => setAboutOpen(false)}
        maxWidthClass="max-w-md"
      >
        <div className="p-6">
          <AboutMeContent />
        </div>
      </ModalDialog>
    </>
  );
}
