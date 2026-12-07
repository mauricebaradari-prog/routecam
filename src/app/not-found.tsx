import type { Metadata } from 'next';
import Link from 'next/link';
import LogoLockup from '@/components/LogoLockup';
import { ArrowRight } from 'lucide-react';

// Eigene 404-Seite (ersetzt Next.js' Standard-UI) – wird beim statischen Export als
// /out/404.html gebaut und von Cloudflare für jede unbekannte URL ausgeliefert.
// Next.js setzt für 404-Antworten automatisch <meta name="robots" content="noindex">.
export const metadata: Metadata = {
  title: 'Seite nicht gefunden – routecam',
  description: 'Diese Seite gibt es nicht oder nicht mehr.',
};

function Copy() {
  return (
    <>
      <p className="font-mono text-xs font-semibold uppercase tracking-[0.14em] text-[#CCFF00]">
        Route nicht gefunden
      </p>
      <h1 className="font-mono text-7xl font-bold leading-none text-white sm:text-8xl md:text-[108px]">
        404
      </h1>
      <h2 className="text-xl font-semibold leading-snug text-white md:text-2xl">
        Hier endet die Straße – keine Kurve mehr, nur Klippe.
      </h2>
      <p className="max-w-sm text-[15px] leading-relaxed text-white/60">
        Die Seite, die du suchst, gibt es nicht oder nicht mehr. Dreh um, bevor es zu spät ist.
      </p>
      <div className="flex flex-wrap items-center gap-5 pt-1">
        <Link
          href="/"
          className="inline-flex items-center gap-2 rounded-full bg-[#CCFF00] px-6 py-3 text-sm font-bold text-black transition hover:brightness-110"
        >
          Zur Startseite
          <ArrowRight size={16} strokeWidth={2.5} />
        </Link>
        <Link
          href="/routes/"
          className="text-sm text-white/75 underline decoration-white/30 underline-offset-4 transition hover:text-white hover:decoration-white/60"
        >
          Alle Routen ansehen
        </Link>
      </div>
    </>
  );
}

// Die Szene: dunkle Karte (Stil der SEO-Routenseiten) mit Höhenlinien, einer
// glühenden Route und einer felsigen Bruchkante, an der die Strecke endet.
function Scene() {
  return (
    <svg
      className="absolute inset-0 h-full w-full"
      viewBox="0 0 1200 680"
      preserveAspectRatio="xMidYMid slice"
      aria-hidden="true"
    >
      <defs>
        <radialGradient id="rc404-bg" cx="38%" cy="46%" r="75%">
          <stop offset="0%" stopColor="#14181a" />
          <stop offset="55%" stopColor="#0a0c0d" />
          <stop offset="100%" stopColor="#000" />
        </radialGradient>
        <linearGradient id="rc404-void" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0%" stopColor="#050506" />
          <stop offset="100%" stopColor="#000" />
        </linearGradient>
        <filter id="rc404-glow" x="-200%" y="-200%" width="500%" height="500%">
          <feGaussianBlur stdDeviation="7" />
        </filter>
      </defs>

      <rect width="1200" height="680" fill="url(#rc404-bg)" />

      {/* Höhenlinien, Festland */}
      <g stroke="#fff" strokeOpacity="0.055" strokeWidth="1.2" fill="none">
        <path d="M -20 90 C 160 70, 340 120, 520 95 C 560 90, 600 70, 640 75" />
        <path d="M -20 190 C 180 165, 360 220, 540 185 C 590 175, 630 150, 668 150" />
        <path d="M -20 300 C 160 330, 320 260, 480 290 C 560 305, 610 270, 650 260" />
        <path d="M -20 420 C 150 400, 300 460, 460 430 C 540 415, 600 440, 660 420" />
        <path d="M -20 540 C 140 560, 300 510, 470 545 C 550 562, 610 540, 660 530" />
        <path d="M -20 630 C 160 650, 340 610, 520 640" />
      </g>

      {/* Leere (rechts der Klippe) */}
      <path
        d="M 760 -20 L 1220 -20 L 1220 700 L 712 700
           L 740 620 L 698 568 L 747 522 L 702 471 L 751 423 L 710 367
           L 745 334 L 705 299 L 749 238 L 699 179 L 753 119 L 705 54 Z"
        fill="url(#rc404-void)"
      />
      <g stroke="#fff" strokeOpacity="0.04" fill="none" strokeWidth="1">
        <ellipse cx="1040" cy="330" rx="230" ry="230" />
        <ellipse cx="1040" cy="330" rx="340" ry="340" />
        <ellipse cx="1040" cy="330" rx="450" ry="450" />
      </g>

      {/* Bruchkante */}
      <path
        d="M 760 -20 L 705 54 L 753 119 L 699 179 L 749 238 L 705 299 L 745 334
           L 710 367 L 751 423 L 702 471 L 747 522 L 698 568 L 740 620 L 712 700"
        fill="none"
        stroke="#fff"
        strokeOpacity="0.3"
        strokeWidth="1.5"
      />

      {/* Route: Leuchtspur + scharfer Kern, zeichnet sich einmal ein */}
      <path
        className="rc-404-route"
        d="M -20 650 C 80 630, 150 560, 120 500 C 100 430, 30 405, 85 345 C 145 275, 260 295, 320 235
           C 380 175, 480 205, 520 150 C 560 100, 630 140, 650 210 C 668 270, 636 310, 695 330"
        fill="none"
        stroke="#CCFF00"
        strokeOpacity="0.5"
        strokeWidth="15"
        strokeLinecap="round"
        strokeLinejoin="round"
        filter="url(#rc404-glow)"
      />
      <path
        className="rc-404-route"
        d="M -20 650 C 80 630, 150 560, 120 500 C 100 430, 30 405, 85 345 C 145 275, 260 295, 320 235
           C 380 175, 480 205, 520 150 C 560 100, 630 140, 650 210 C 668 270, 636 310, 695 330"
        fill="none"
        stroke="#CCFF00"
        strokeWidth="5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />

      {/* Absperrung kurz vor dem Abgrund */}
      <g transform="translate(668,300) rotate(42)" stroke="#fff" strokeOpacity="0.8" strokeWidth="4" strokeLinecap="round">
        <line x1="-16" y1="-8" x2="16" y2="-8" />
        <line x1="-16" y1="4" x2="16" y2="4" />
      </g>

      {/* Position: Strecke endet hier */}
      <circle cx="695" cy="330" r="30" fill="#CCFF00" opacity="0.28" filter="url(#rc404-glow)" />
      <circle className="rc-404-pulse" cx="695" cy="330" r="14" fill="none" stroke="#CCFF00" strokeWidth="2" />
      <circle cx="695" cy="330" r="9" fill="#CCFF00" stroke="#05060a" strokeWidth="3" />
    </svg>
  );
}

export default function NotFound() {
  return (
    <main className="relative min-h-screen overflow-hidden bg-black">
      {/* Illustration: volle Höhe ab Tablet, schmaler Streifen oben auf dem Handy */}
      <div className="relative h-[46vh] min-h-[300px] overflow-hidden md:h-screen md:min-h-screen">
        <Scene />
        <div className="rc-404-vignette absolute inset-0" />

        <div className="absolute left-6 top-6 md:left-10 md:top-8">
          <LogoLockup />
        </div>

        {/* Text-Overlay ab Tablet, links über der Karte */}
        <div className="absolute inset-0 hidden flex-col justify-center gap-4 pl-10 pr-6 md:flex lg:pl-16">
          <div className="max-w-md space-y-4">
            <Copy />
          </div>
        </div>
      </div>

      {/* Text unter der Illustration auf dem Handy */}
      <div className="space-y-4 px-6 py-10 md:hidden">
        <Copy />
      </div>
    </main>
  );
}
