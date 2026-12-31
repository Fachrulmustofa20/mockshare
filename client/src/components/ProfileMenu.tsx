import { Info } from 'lucide-react';
import { useState } from 'react';
import { AboutMeContent } from './AboutMeContent';
import { ModalDialog } from './ui/Dialog';

export function ProfileMenu() {
  const [aboutOpen, setAboutOpen] = useState(false);

  return (
    <>
      <button
        type="button"
        onClick={() => setAboutOpen(true)}
        className="flex items-center gap-1.5 rounded-lg border border-[#E0E1DF] bg-[#F5F5F4] px-2.5 py-1.5 text-xs font-medium text-[#50514F] transition hover:bg-[#EBECEB]"
      >
        <Info className="h-3.5 w-3.5 text-[#247BA0]" />
        <span>About</span>
      </button>

      <ModalDialog
        open={aboutOpen}
        title="About MockShare"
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
