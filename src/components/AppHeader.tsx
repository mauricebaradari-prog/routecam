'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { createPortal } from 'react-dom';
import PeaceHand from '@/components/icons/PeaceHand';
import { Menu, Search, Plus, User, X, Map as MapIcon, LayoutGrid, ArrowLeft, ChevronDown, ChevronRight, LogOut, Settings, LifeBuoy, Layers, ShieldCheck, Info, SquareUser as UserSquare, Smartphone, ListChecks, Route as RouteIcon, BookOpen } from 'lucide-react';
import { useDb } from '@/lib/db';
import { channelHref, ownerOf } from '@/lib/channels';
import { useAllRoutes } from '@/lib/userRoutes';
import { useRouteGroups } from '@/lib/routeGroups';
import { leaveWhilePlaying } from '@/lib/nav';
import { useRouteInteractions } from '@/lib/routeInteractions';
import type { RouteConfig } from '@/hooks/useEditorState';
import LogoLockup from '@/components/LogoLockup';
import NotificationBell from '@/components/NotificationBell';
import Onboarding from '@/components/Onboarding';
import SignupWall from '@/components/SignupWall';
import { requireAccount } from '@/lib/signupWall';
import { useAuth } from '@/lib/auth';
import { t, rich, useT, locale } from '@/lib/i18n';
import { openConsent } from '@/lib/consent';
import UserAvatar from '@/components/UserAvatar';
import { consentCopy } from '@/components/ConsentBanner';
import { useTrackerTeaserDismissed } from '@/lib/trackerTeaser';
import { BentoButton } from '@/components/BentoPicker';

export const HEADER_HEIGHT = 56;

interface Props {
  routes: RouteConfig[];
  activeRouteId: string;
  onSelectRoute: (id: string) => void;
  onCreate: () => void;
  current?: 'map' | 'dashboard' | 'about' | 'other'; // highlights the matching drawer link
  showSearch?: boolean;          // the dashboard has its own search → no header search there
  trackerCta?: boolean;          // Hauptseite: nach dem Wegklicken des Tracker-Teasers „GPS Tracker App“ neben „Anlegen“
  sticky?: boolean;              // sticky inside a scrolling page instead of floating over the map
}

// YouTube-style top bar: menu + logo | search | create, notifications, account.
// Create / notifications / account are placeholders until accounts exist (see 07_TODO.md).
export default function AppHeader({ routes, activeRouteId, onSelectRoute, onCreate: onCreateRaw, current = 'map', showSearch: showSearchProp = true, sticky = false, trackerCta = false }: Props) {
  const teaserGone = useTrackerTeaserDismissed();
  useT();
  // creating a ride needs an account – visitors get the sign-up wall instead
  const onCreate = () => { if (requireAccount('create')) onCreateRaw(); };
  const [drawerOpen, setDrawerOpen] = useState(false);
  const { user } = useAuth();
  // Signed out: no search, no notifications, no ride list; over the map the bar is transparent
  // (from tablet width up – on a phone the ride thumbnails on the map would run under logo and buttons)
  const showSearch = showSearchProp && !!user;
  const transparent = !user && !sticky;
  // Drawer groups (route lists) are collapsed by default
  const [routesOpen, setRoutesOpen] = useState(false);
  const [likedOpen, setLikedOpen] = useState(false);
  const { statsOf } = useRouteInteractions();
  const likedRoutes = routes.filter(r => statsOf(r.id).liked);
  // "Meine Routen" = rides of the signed-in account (all of them, also private / unlisted)
  const allRoutes = useAllRoutes();
  const myRoutes = useMemo(() => (user ? allRoutes.filter(r => ownerOf(r).id === user.id) : []), [allRoutes, user]);
  // "Meine Gruppen": groups made of own rides (e.g. a trip), each opens to its rides
  const { groups } = useRouteGroups();
  const [groupsOpen, setGroupsOpen] = useState(false);
  const [openGroupId, setOpenGroupId] = useState<string | null>(null);
  const myGroups = useMemo(() => {
    const mine = new Map(myRoutes.map(r => [r.id, r]));
    return groups
      .map(g => ({ group: g, rides: g.routeIds.map(id => mine.get(id)).filter((r): r is RouteConfig => !!r) }))
      .filter(x => x.rides.length > 0)
      .sort((a, b) => (b.group.updatedAt ?? b.group.createdAt).localeCompare(a.group.updatedAt ?? a.group.createdAt));
  }, [groups, myRoutes]);
  const [mobileSearch, setMobileSearch] = useState(false);

  useEffect(() => {
    if (!drawerOpen) return;
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setDrawerOpen(false); };
    document.addEventListener('keydown', esc);
    return () => document.removeEventListener('keydown', esc);
  }, [drawerOpen]);

  const select = (id: string) => {
    onSelectRoute(id);
    setDrawerOpen(false);
    setMobileSearch(false);
  };

  return (
    <>
      <header
        style={{ height: HEADER_HEIGHT }}
        className={`${sticky ? 'sticky' : 'absolute'} top-0 inset-x-0 z-[70] ${mobileSearch ? 'flex' : 'hidden sm:flex'} items-center gap-2 md:gap-4 px-2 md:px-4 transition-colors ${
          transparent
            // Smartphone: deckend in der Kanal-Farbe statt Blur (spart Rechenleistung)
            ? 'bg-[#0b0d10] border-b border-white/5 md:bg-transparent md:border-transparent'
            : 'bg-[#0b0d10] border-b border-white/5 md:bg-[#0f0f0f]/85 md:backdrop-blur-md'
        }`}
      >
        {mobileSearch ? (
          // Mobile: search takes over the whole bar
          <div className="flex items-center gap-2 w-full">
            <IconButton label={t('Zurück')} onClick={() => setMobileSearch(false)}><ArrowLeft size={22} /></IconButton>
            <RouteSearch routes={routes} onSelect={select} autoFocus />
          </div>
        ) : (
          <>
            {/* Left: menu + logo – Smartphone: nur das Logo (Menü kommt woanders hin) */}
            <div className="flex items-center gap-1 md:gap-3 shrink-0 pl-2 sm:pl-0">
              <span className="hidden sm:inline-flex">
                <IconButton label={t('Menü')} onClick={() => setDrawerOpen(true)}><Menu size={22} /></IconButton>
              </span>
              <Link href="/" className="flex flex-col items-start pr-2" title={t('RouteCam – Startseite')}>
                <LogoLockup />
                <BuildStamp />
              </Link>
            </div>

            {/* Center: search (desktop) */}
            {showSearch ? (
              <>
                <div className="hidden md:flex flex-1 justify-center">
                  <div className="w-full max-w-[640px]">
                    <RouteSearch routes={routes} onSelect={select} />
                  </div>
                </div>
                <div className="flex-1 md:hidden" />
              </>
            ) : (
              <div className="flex-1" />
            )}

            {/* Right: actions */}
            <div className="flex items-center gap-1 md:gap-2 shrink-0">
              {showSearch && (
                <span className="md:hidden">
                  <IconButton label={t('Suchen')} onClick={() => setMobileSearch(true)}><Search size={20} /></IconButton>
                </span>
              )}
              {/* Hauptseite: Ansicht (frei / feste Bento-Anordnung), nur Desktop */}
              {trackerCta && <BentoButton />}
              {/* Tracker-Teaser weggeklickt → der Weg zur App bleibt hier in der Kopfzeile */}
              {trackerCta && teaserGone && (
                <>
                  <Link href="/tracker" onClick={leaveWhilePlaying}
                    className="hidden sm:inline-flex items-center gap-1.5 h-9 pl-3 pr-4 rounded-full text-sm font-medium text-[#CCFF00] border border-[#CCFF00]/45 hover:bg-[#CCFF00]/10 transition-colors">
                    <Smartphone size={17} />
                    {t('GPS Tracker App')}
                  </Link>
                  <Link href="/tracker" onClick={leaveWhilePlaying} title={t('GPS Tracker App')} aria-label={t('GPS Tracker App')}
                    className="hidden w-9 h-9 rounded-full flex items-center justify-center text-[#CCFF00] border border-[#CCFF00]/45 hover:bg-[#CCFF00]/10 transition-colors">
                    <Smartphone size={18} />
                  </Link>
                </>
              )}
              {/* signed out: the lime call to action – the one thing a new visitor should notice */}
              <button
                onClick={onCreate}
                className={`hidden sm:inline-flex items-center gap-1.5 h-9 pl-3 pr-4 rounded-full text-sm transition-colors ${
                  user ? 'bg-white/10 hover:bg-white/20 font-medium text-white' : 'bg-[#CCFF00] hover:brightness-110 font-semibold text-black'
                }`}
              >
                <Plus size={20} />
                {t('Anlegen')}
              </button>
              {/* Smartphone: Anlegen kommt woanders hin */}
              <span className="hidden">
                {user ? (
                  <IconButton label={t('Anlegen')} onClick={onCreate}><Plus size={22} /></IconButton>
                ) : (
                  <button
                    onClick={onCreate}
                    title={t('Anlegen')}
                    aria-label={t('Anlegen')}
                    className="w-9 h-9 rounded-full flex items-center justify-center bg-[#CCFF00] text-black hover:brightness-110 transition"
                  >
                    <Plus size={20} />
                  </button>
                )}
              </span>
              {user && <NotificationBell />}
              {/* Smartphone: Konto kommt woanders hin */}
              <span className="hidden sm:contents"><AccountMenu /></span>
            </div>
          </>
        )}

      </header>

      <Onboarding onCreate={onCreate} />
      <SignupWall />

      {/* Smartphone: schwebende Navigation unten – Karte · Anlegen · Profil */}
      {/* Smartphone: keine Kopfzeile – Logo weg, Suche und Glocke sitzen hier unten. Die Suche öffnet oben ihre eigene Leiste. */}
      {!mobileSearch && <BottomNav current={current} onCreate={onCreate} onSearch={showSearch ? () => setMobileSearch(true) : null} showBell={!!user} />}

      {/* Drawer (left side menu) */}
      {drawerOpen && (
        <div className="fixed inset-0 z-[80]">
          <div className="absolute inset-0 bg-black/50" onClick={() => setDrawerOpen(false)} />
          <nav className="absolute top-0 left-0 bottom-0 w-64 bg-[#0f0f0f] border-r border-white/5 flex flex-col">
            {/* Same spacing as the header's left section, so button and logo stay put when the drawer opens */}
            <div style={{ height: HEADER_HEIGHT }} className="flex items-center gap-1 md:gap-3 px-2 md:px-4 shrink-0">
              <IconButton label={t('Menü schließen')} onClick={() => setDrawerOpen(false)}><X size={22} /></IconButton>
              <Link href="/" onClick={() => setDrawerOpen(false)} className="flex items-center gap-2 pr-2" title={t('RouteCam – Startseite')}>
                <LogoLockup />
              </Link>
            </div>
            {/* Groups: scroll together if the menu gets long */}
            <div className="flex-1 overflow-y-auto no-scrollbar pb-4">
              {/* Main navigation – always visible, not collapsible */}
              <div className="px-3 pt-2 flex flex-col gap-1">
                <DrawerLink href="/" icon={<MapIcon size={20} />} active={current === 'map'}>{t('Karte')}</DrawerLink>
                {user && <DrawerLink href="/dashboard" icon={<LayoutGrid size={20} />} active={current === 'dashboard'}>Dashboard</DrawerLink>}
                <DrawerLink href="/routes/" icon={<RouteIcon size={20} />} plain>Routes</DrawerLink>
                <DrawerLink href="/blog/" icon={<BookOpen size={20} />} plain>Blog</DrawerLink>
                <DrawerLink href="/about" icon={<Info size={20} />} active={current === 'about'}>About</DrawerLink>
              </div>

              {user && <div className="mx-3 my-2 border-t border-white/10" />}

              {user && <DrawerGroup title={t('Meine Routen')} count={myRoutes.length} open={routesOpen} onToggle={() => setRoutesOpen(o => !o)}>
                {myRoutes.length === 0 ? (
                  <p className="pl-6 pr-3 py-2 text-xs text-white/40">{t('Noch keine eigene Fahrt – oben rechts auf „Anlegen“.')}</p>
                ) : (
                  myRoutes.map(r => (
                    <RouteItem key={r.id} name={r.name} active={r.id === activeRouteId} onClick={() => select(r.id)} />
                  ))
                )}
              </DrawerGroup>}

              {user && <>
              <div className="mx-3 my-2 border-t border-white/10" />

              <DrawerGroup
                title={t('Meine Gruppen')}
                icon={<Layers size={14} className="text-white/60" />}
                count={myGroups.length}
                open={groupsOpen}
                onToggle={() => setGroupsOpen(o => !o)}
              >
                {myGroups.length === 0 ? (
                  <p className="pl-6 pr-3 py-2 text-xs text-white/40">{t('Noch keine Gruppe – im Dashboard mehrere Fahrten auswählen und zusammenfassen, z. B. zu einer Reise.')}</p>
                ) : (
                  myGroups.map(({ group, rides }) => {
                    const isOpen = openGroupId === group.id;
                    return (
                      <div key={group.id}>
                        <button
                          type="button"
                          onClick={() => setOpenGroupId(isOpen ? null : group.id)}
                          aria-expanded={isOpen}
                          className="w-full pl-6 pr-3 h-10 rounded-lg flex items-center gap-2 text-sm text-white/80 hover:bg-white/5 hover:text-white"
                        >
                          <ChevronRight size={14} className={`shrink-0 text-white/50 transition-transform ${isOpen ? 'rotate-90' : ''}`} />
                          <span className="truncate flex-1 text-left">{group.name}</span>
                          <span className="text-xs font-mono text-white/40">{rides.length}</span>
                        </button>
                        {isOpen && (
                          <div className="flex flex-col gap-0.5 ml-4 border-l border-white/10">
                            {rides.map(r => (
                              <RouteItem key={r.id} name={r.name} active={r.id === activeRouteId} onClick={() => select(r.id)} />
                            ))}
                          </div>
                        )}
                      </div>
                    );
                  })
                )}
              </DrawerGroup>

              <div className="mx-3 my-2 border-t border-white/10" />

              <DrawerGroup
                title={t('Gelikte Routen')}
                icon={<PeaceHand size={14} className="text-[#CCFF00]" />}
                count={likedRoutes.length}
                open={likedOpen}
                onToggle={() => setLikedOpen(o => !o)}
              >
                {likedRoutes.length === 0 ? (
                  <p className="pl-6 pr-3 py-2 text-xs text-white/40">{t('Noch keine Route geliked – tippe im Community-Fenster auf die Peace-Hand.')}</p>
                ) : (
                  likedRoutes.map(r => (
                    <RouteItem key={r.id} name={r.name} active={r.id === activeRouteId} onClick={() => select(r.id)} />
                  ))
                )}
              </DrawerGroup>
              </>}
            </div>
            <div className="shrink-0 border-t border-white/10 px-6 py-4 flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-white/40">
              <a href="/site/" className="hover:text-white/80">About routecam</a>
              <a href="/routes/" className="hover:text-white/80">Routes</a>
              <a href="/blog/" className="hover:text-white/80">Blog</a>
              <Link href="/about#impressum" onClick={leaveWhilePlaying} className="hover:text-white/80">{t('Impressum')}</Link>
              <Link href="/about#datenschutz" onClick={leaveWhilePlaying} className="hover:text-white/80">{t('Datenschutz')}</Link>
              <Link href="/about#agb" onClick={leaveWhilePlaying} className="hover:text-white/80">{t('Nutzungsbedingungen')}</Link>
              <Link href="/about#kontakt" onClick={leaveWhilePlaying} className="hover:text-white/80">{t('Kontakt')}</Link>
              <button type="button" onClick={() => { setDrawerOpen(false); openConsent(); }} className="hover:text-white/80">{consentCopy().settings}</button>
            </div>
          </nav>
        </div>
      )}
    </>
  );
}

// Avatar top right: "Sign in with Google" when signed out, profile + sign-out when signed in
function AccountMenu({ variant = 'header' }: { variant?: 'header' | 'bottom' }) {
  useT();
  const bottom = variant === 'bottom';
  // Unten: Panel per Portal, damit „fixed“ sich auf den Bildschirm bezieht und nicht auf die Leiste
  const portal = (node: React.ReactNode) => (bottom && typeof document !== 'undefined' ? createPortal(node, document.body) : node);
  const { user, signOut, renderSignInButton, configured } = useAuth();
  const isFounder = !!useDb().me?.is_founder;
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const ref = useRef<HTMLDivElement>(null);
  const btnRef = useRef<HTMLDivElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => {
      const el = e.target as Node;
      if (!ref.current?.contains(el) && !panelRef.current?.contains(el)) setOpen(false);
    };
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', close);
    document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('mousedown', close); document.removeEventListener('keydown', esc); };
  }, [open]);

  // render Google's button when the menu opens while signed out
  useEffect(() => {
    if (!open || user || !configured || !btnRef.current) return;
    setError(null);
    renderSignInButton(btnRef.current).catch(e => setError(e.message));
  }, [open, user, configured, renderSignInButton]);

  // close the menu once the sign-in went through
  const [prevUser, setPrevUser] = useState(user);
  if (user !== prevUser) {
    setPrevUser(user);
    if (user) setOpen(false);
  }

  return (
    <div ref={ref} className={bottom ? 'contents' : 'relative ml-1'}>
      <button
        onClick={() => setOpen(o => !o)}
        title={user ? user.name : t('Anmelden')}
        aria-label={user ? t('Konto: {name}', { name: user.name }) : t('Anmelden')}
        aria-expanded={open}
        className={bottom
          ? `w-14 h-12 rounded-full flex items-center justify-center transition-colors ${open ? 'bg-white/10 text-white' : 'text-white/60 hover:text-white'}`
          : 'w-8 h-8 rounded-full overflow-hidden bg-white/10 hover:bg-white/20 flex items-center justify-center text-white/80 transition-colors'}
      >
        {user
          ? <UserAvatar name={user.name} picture={user.picture} seed={user.id} size={bottom ? 28 : 32} className={bottom && open ? 'ring-2 ring-[#CCFF00]' : ''} />
          : <User size={bottom ? 22 : 18} />}
      </button>

      {open && portal(
        <div ref={panelRef} className={bottom
          ? 'fixed left-3 right-3 bottom-[calc(84px+env(safe-area-inset-bottom))] z-[90] max-h-[calc(100dvh-160px)] overflow-y-auto no-scrollbar rounded-2xl border border-white/10 bg-[#212121] shadow-2xl'
          : 'absolute right-0 top-full mt-2 w-72 rounded-xl border border-white/10 bg-[#212121] shadow-2xl overflow-hidden'}>
          {user ? (
            <>
              <div className="flex items-center gap-3 p-4 border-b border-white/10">
                <UserAvatar name={user.name} picture={user.picture} seed={user.id} size={40} />
                <div className="min-w-0">
                  <div className="text-sm font-semibold text-white truncate">{user.name}</div>
                  <div className="text-xs text-white/50 truncate">{user.email}</div>
                </div>
              </div>
              <div className="py-1.5">
                <MenuLink href="/" icon={<MapIcon size={16} />} onClick={() => setOpen(false)}>{t('Karte')}</MenuLink>
                <MenuLink href={channelHref(user.id)} icon={<UserSquare size={16} />} onClick={() => setOpen(false)}>{t('Mein Kanal')}</MenuLink>
                <MenuLink href="/dashboard" icon={<LayoutGrid size={16} />} onClick={() => setOpen(false)}>Dashboard</MenuLink>
                <MenuLink href="/settings" icon={<Settings size={16} />} onClick={() => setOpen(false)}>{t('Einstellungen')}</MenuLink>
                <MenuLink href="/about#support" icon={<LifeBuoy size={16} />} onClick={() => setOpen(false)}>Support</MenuLink>
                {isFounder && <MenuLink href="/admin" icon={<ShieldCheck size={16} />} onClick={() => setOpen(false)}>Admin</MenuLink>}
                {isFounder && <MenuLink href="/admin#launch" icon={<ListChecks size={16} />} onClick={() => setOpen(false)}>Launchliste</MenuLink>}
                {bottom && <MenuLink href="/tracker" icon={<Smartphone size={16} />} onClick={() => setOpen(false)}>{t('GPS Tracker App')}</MenuLink>}
                {bottom && <MenuLink href="/about" icon={<Info size={16} />} onClick={() => setOpen(false)}>About</MenuLink>}
              </div>
              <div className="border-t border-white/10 py-1.5">
                <button onClick={() => { signOut(); setOpen(false); }} className="w-full flex items-center gap-3 px-4 py-2.5 text-sm text-white hover:bg-white/10">
                  <LogOut size={16} /> {t('Abmelden')}
                </button>
              </div>
            </>
          ) : (
            <div className="p-4">
              <div className="text-sm font-semibold text-white">{t('Bei RouteCam anmelden')}</div>
              <p className="text-xs text-white/50 mt-1 mb-4">{t('Mit deinem Google-Konto – zum Anlegen, Liken und Kommentieren.')}</p>
              {configured ? (
                <div ref={btnRef} className="min-h-[44px] flex justify-center" />
              ) : (
                <p className="text-xs text-amber-300">Google-Login ist noch nicht eingerichtet: <code className="text-white/80">NEXT_PUBLIC_GOOGLE_CLIENT_ID</code> fehlt in <code className="text-white/80">.env.local</code>.</p>
              )}
              {error && <p className="text-xs text-red-300 mt-2">{error}</p>}
              {bottom && (
                <div className="mt-4 -mx-4 border-y border-white/10 py-1.5">
                  <MenuLink href="/tracker" icon={<Smartphone size={16} />} onClick={() => setOpen(false)}>{t('GPS Tracker App')}</MenuLink>
                  <MenuLink href="/about" icon={<Info size={16} />} onClick={() => setOpen(false)}>About</MenuLink>
                </div>
              )}
              <p className="text-[11px] leading-snug text-white/40 mt-4">
                {rich('Mit der Anmeldung akzeptierst du die <0>Nutzungsbedingungen</0> und hast die <1>Datenschutzerklärung</1> gelesen.', [
                  s => <Link href="/about#agb" onClick={() => setOpen(false)} className="text-white/70 underline underline-offset-2 hover:text-white">{s}</Link>,
                  s => <Link href="/about#datenschutz" onClick={() => setOpen(false)} className="text-white/70 underline underline-offset-2 hover:text-white">{s}</Link>,
                ])}
              </p>
            </div>
          )}
          {bottom && (
            <div className="border-t border-white/10 px-4 py-3 flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-white/40">
              <a href="/site/" className="hover:text-white/80">About routecam</a>
              <a href="/routes/" className="hover:text-white/80">Routes</a>
              <a href="/blog/" className="hover:text-white/80">Blog</a>
              <Link href="/about#impressum" onClick={e => { setOpen(false); leaveWhilePlaying(e); }} className="hover:text-white/80">{t('Impressum')}</Link>
              <Link href="/about#datenschutz" onClick={e => { setOpen(false); leaveWhilePlaying(e); }} className="hover:text-white/80">{t('Datenschutz')}</Link>
              <Link href="/about#agb" onClick={e => { setOpen(false); leaveWhilePlaying(e); }} className="hover:text-white/80">{t('Nutzungsbedingungen')}</Link>
              <Link href="/about#kontakt" onClick={e => { setOpen(false); leaveWhilePlaying(e); }} className="hover:text-white/80">{t('Kontakt')}</Link>
              <button type="button" onClick={() => { setOpen(false); openConsent(); }} className="hover:text-white/80">{consentCopy().settings}</button>
            </div>
          )}
        </div>,
      )}
    </div>
  );
}

/** Smartphone: schwebende Leiste unten mit Karte, Anlegen (Plus) und Profil. Ab 640 px gibt es sie nicht. */
function BottomNav({ current, onCreate, onSearch, showBell }: { current: Props['current']; onCreate: () => void; onSearch: (() => void) | null; showBell: boolean }) {
  useT();
  const onMap = current === 'map';
  return (
    <nav
      aria-label={t('Navigation')}
      className="rc-bottom-nav sm:hidden fixed inset-x-0 mx-auto w-fit bottom-[calc(16px+env(safe-area-inset-bottom))] z-[75] flex items-center gap-1 p-1.5 rounded-full border border-white/10 bg-[#0b0d10] shadow-[0_10px_40px_rgba(0,0,0,0.55)]"
    >
      <Link
        href="/"
        onClick={leaveWhilePlaying}
        aria-label={t('Karte')}
        aria-current={onMap ? 'page' : undefined}
        className={`w-14 h-12 rounded-full flex items-center justify-center transition-colors ${onMap ? 'text-[#CCFF00]' : 'text-white/60 hover:text-white'}`}
      >
        <MapIcon size={22} />
      </Link>
      {onSearch && (
        <button type="button" onClick={onSearch} aria-label={t('Suchen')}
          className="w-12 h-12 rounded-full flex items-center justify-center text-white/60 hover:text-white transition-colors">
          <Search size={22} />
        </button>
      )}
      <button
        type="button"
        onClick={onCreate}
        aria-label={t('Anlegen')}
        className="w-14 h-12 rounded-full flex items-center justify-center bg-[#CCFF00] text-black hover:brightness-110 active:scale-95 transition"
      >
        <Plus size={24} strokeWidth={2.4} />
      </button>
      {showBell && <NotificationBell variant="bottom" />}
      <AccountMenu variant="bottom" />
    </nav>
  );
}

/** Version under the logo: build date/time and commit, so it's clear which state is live. */
function BuildStamp() {
  const sha = process.env.NEXT_PUBLIC_BUILD_SHA;
  const iso = process.env.NEXT_PUBLIC_BUILD_TIME;
  // formatted after mount: the static page is prerendered in UTC, the viewer wants local time
  const [when, setWhen] = useState('');
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- local time only in the browser (static export)
    if (iso) setWhen(new Date(iso).toLocaleString(locale(), { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }));
  }, [iso]);
  if (!sha && !iso) return null;
  return (
    <span className="hidden sm:block text-[9px] leading-none text-white/35 tabular-nums -mt-0.5 pl-[39px]">
      v {when}{when && sha ? ' · ' : ''}{sha}
    </span>
  );
}

function MenuLink({ href, icon, onClick, children }: { href: string; icon: React.ReactNode; onClick: () => void; children: React.ReactNode }) {
  return (
    <Link href={href} onClick={e => { onClick(); leaveWhilePlaying(e); }} className="flex items-center gap-3 px-4 py-2.5 text-sm text-white hover:bg-white/10">
      {icon}
      {children}
    </Link>
  );
}

function DrawerGroup({ title, icon, count, open, onToggle, children }: {
  title: string; icon?: React.ReactNode; count?: number; open: boolean; onToggle: () => void; children: React.ReactNode;
}) {
  return (
    <div className="px-3">
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={open}
        className="w-full px-3 h-10 rounded-lg flex items-center gap-2 text-sm font-medium text-white hover:bg-white/5"
      >
        {icon}
        <span>{title}</span>
        {count !== undefined && <span className="text-xs font-mono text-white/40">{count}</span>}
        <ChevronDown size={18} className={`ml-auto text-white/60 transition-transform ${open ? '' : '-rotate-90'}`} />
      </button>
      {open && <div className="flex flex-col gap-0.5 mt-0.5">{children}</div>}
    </div>
  );
}

function RouteItem({ name, active, onClick }: { name: string; active: boolean; onClick: () => void }) {
  return (
    <button
      onClick={onClick}
      className={`text-left pl-6 pr-3 h-10 shrink-0 rounded-lg text-sm truncate transition-colors ${
        active ? 'bg-white/10 text-white font-medium' : 'text-white/70 hover:bg-white/5 hover:text-white'
      }`}
    >
      {name}
    </button>
  );
}

function IconButton({ label, onClick, children }: { label: string; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      onClick={onClick}
      title={label}
      aria-label={label}
      className="w-10 h-10 rounded-full flex items-center justify-center text-white hover:bg-white/10 active:bg-white/20 transition-colors"
    >
      {children}
    </button>
  );
}

function DrawerLink({ href, icon, active, plain, children }: { href: string; icon: React.ReactNode; active?: boolean; plain?: boolean; children: React.ReactNode }) {
  const cls = `flex items-center gap-5 px-3 h-10 rounded-lg text-sm transition-colors ${
    active ? 'bg-white/10 text-white font-medium' : 'text-white/80 hover:bg-white/5'
  }`;
  // plain: static pages outside the Next app (/routes/, /blog/) need a full page load
  if (plain) return <a href={href} className={cls}>{icon}{children}</a>;
  return (
    <Link href={href} onClick={leaveWhilePlaying} className={cls}>
      {icon}
      {children}
    </Link>
  );
}

// Search across route names and waypoint names; results drop down below the field.
function RouteSearch({ routes, onSelect, autoFocus }: { routes: RouteConfig[]; onSelect: (id: string) => void; autoFocus?: boolean }) {
  useT();
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);
  const [highlight, setHighlight] = useState(0);
  const ref = useRef<HTMLDivElement>(null);

  const results = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return [];
    return routes
      .map(r => {
        const place = r.cities.find(c => c.name.toLowerCase().includes(q) && !/^WP\d+$/.test(c.name));
        const nameHit = r.name.toLowerCase().includes(q);
        return nameHit || place ? { route: r, via: !nameHit && place ? place.name : undefined } : null;
      })
      .filter((x): x is { route: RouteConfig; via: string | undefined } => x !== null)
      .slice(0, 8);
  }, [query, routes]);

  useEffect(() => {
    const close = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, []);

  const choose = (id: string) => {
    onSelect(id);
    setQuery('');
    setOpen(false);
  };

  return (
    <div ref={ref} className="relative flex-1 flex items-center">
      <form
        className="flex flex-1 items-center"
        onSubmit={e => {
          e.preventDefault();
          if (results[highlight]) choose(results[highlight].route.id);
        }}
      >
        <input
          autoFocus={autoFocus}
          value={query}
          onChange={e => { setQuery(e.target.value); setOpen(true); setHighlight(0); }}
          onFocus={() => setOpen(true)}
          onKeyDown={e => {
            if (e.key === 'ArrowDown') { e.preventDefault(); setHighlight(h => Math.min(h + 1, results.length - 1)); }
            if (e.key === 'ArrowUp') { e.preventDefault(); setHighlight(h => Math.max(h - 1, 0)); }
            if (e.key === 'Escape') setOpen(false);
          }}
          placeholder={t('Routen und Orte suchen')}
          className="flex-1 min-w-0 h-10 pl-4 pr-3 rounded-l-full bg-[#121212] border border-white/15 border-r-0 text-[15px] text-white placeholder:text-white/40 outline-none focus:border-[#CCFF00]/60"
        />
        <button
          type="submit"
          title={t('Suchen')}
          className="h-10 w-16 rounded-r-full bg-white/[0.08] border border-white/15 hover:bg-white/15 flex items-center justify-center text-white transition-colors"
        >
          <Search size={20} />
        </button>
      </form>

      {open && query.trim() && (
        <div className="absolute left-0 right-16 top-full mt-1 rounded-xl bg-[#212121] border border-white/10 shadow-2xl py-2 overflow-hidden">
          {results.length === 0 ? (
            <div className="px-4 py-2 text-sm text-white/50">{t('Keine Route gefunden')}</div>
          ) : (
            results.map((r, i) => (
              <button
                key={r.route.id}
                onMouseEnter={() => setHighlight(i)}
                onClick={() => choose(r.route.id)}
                className={`w-full text-left px-4 py-2 flex items-center gap-3 text-sm ${i === highlight ? 'bg-white/10' : ''}`}
              >
                <Search size={16} className="text-white/40 shrink-0" />
                <span className="truncate text-white">{r.route.name}</span>
                {r.via && <span className="truncate text-xs text-white/40">{t('über {via}', { via: r.via })}</span>}
              </button>
            ))
          )}
        </div>
      )}
    </div>
  );
}
