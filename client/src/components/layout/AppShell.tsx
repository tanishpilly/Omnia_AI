import React, { useState } from 'react';
import {
  Activity,
  AlignLeft,
  Clock,
  Cpu,
  Film,
  Image as ImageIcon,
  Layers,
  LayoutDashboard,
  Menu,
  MessageSquare,
  Mic,
  RefreshCw,
  Route,
  Sparkles,
  X,
} from 'lucide-react';
import type { HealthResponse, PageId } from '../../types/omnia';
import { Badge, StatusDot } from '../ui/Badge';

export const NAV_ITEMS: { id: PageId; label: string; group: string; icon: React.ReactNode; badge?: string }[] = [
  { id: 'dashboard', label: 'Dashboard', group: 'Workspace', icon: <LayoutDashboard className="h-4 w-4" /> },
  { id: 'chat', label: 'AI Chat', group: 'Workspace', icon: <MessageSquare className="h-4 w-4" /> },
  { id: 'arena', label: 'Model Arena', group: 'Intelligence', icon: <Layers className="h-4 w-4" />, badge: 'Jury' },
  { id: 'smartroute', label: 'SmartRoute', group: 'Intelligence', icon: <Route className="h-4 w-4" /> },
  { id: 'summarise', label: 'Summarisation', group: 'Intelligence', icon: <AlignLeft className="h-4 w-4" /> },
  { id: 'audio', label: 'Audio Studio', group: 'Multimodal', icon: <Mic className="h-4 w-4" /> },
  { id: 'image', label: 'Image Studio', group: 'Multimodal', icon: <ImageIcon className="h-4 w-4" /> },
  { id: 'video', label: 'Video Studio', group: 'Multimodal', icon: <Film className="h-4 w-4" /> },
  { id: 'providers', label: 'Provider Hub', group: 'System', icon: <Cpu className="h-4 w-4" /> },
  { id: 'history', label: 'History', group: 'System', icon: <Clock className="h-4 w-4" /> },
];

const GROUPS = ['Workspace', 'Intelligence', 'Multimodal', 'System'];

interface AppShellProps {
  activePage: PageId;
  onNavigate: (page: PageId) => void;
  health: HealthResponse | null;
  configuredCount: number;
  totalProviders: number;
  historyCount: number;
  onRefresh: () => void;
  refreshing: boolean;
  backendError: string | null;
  children: React.ReactNode;
}

export function AppShell({
  activePage,
  onNavigate,
  health,
  configuredCount,
  totalProviders,
  historyCount,
  onRefresh,
  refreshing,
  backendError,
  children,
}: AppShellProps) {
  const [mobileOpen, setMobileOpen] = useState(false);

  const activeMeta = NAV_ITEMS.find((item) => item.id === activePage) || NAV_ITEMS[0];

  const handleNav = (id: PageId) => {
    onNavigate(id);
    setMobileOpen(false);
  };

  const SidebarContent = (
    <div className="flex h-full flex-col">
      {/* Brand */}
      <div className="flex items-center justify-between border-b border-white/[0.07] px-5 py-5">
        <button
          type="button"
          onClick={() => handleNav('dashboard')}
          className="flex items-center gap-3 text-left"
        >
          <div className="relative flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-cyan-400 via-indigo-500 to-violet-500 shadow-lg shadow-cyan-500/25">
            <Sparkles className="h-5 w-5 text-white" />
          </div>
          <div>
            <div className="text-sm font-bold tracking-wider text-white">OMNIA AI</div>
            <div className="text-[10px] font-medium tracking-wide text-cyan-300/80">UNIFIED PORTAL</div>
          </div>
        </button>
        <button
          type="button"
          onClick={() => setMobileOpen(false)}
          className="rounded-lg p-1.5 text-slate-400 hover:bg-white/10 hover:text-white lg:hidden"
        >
          <X className="h-5 w-5" />
        </button>
      </div>

      {/* Navigation */}
      <nav className="flex-1 space-y-5 overflow-y-auto px-3 py-4">
        {GROUPS.map((group) => (
          <div key={group}>
            <div className="mb-1.5 px-3 text-[10px] font-semibold uppercase tracking-[0.14em] text-slate-500">
              {group}
            </div>
            <div className="space-y-0.5">
              {NAV_ITEMS.filter((item) => item.group === group).map((item) => {
                const isActive = activePage === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => handleNav(item.id)}
                    className={`group flex w-full items-center justify-between rounded-xl px-3 py-2 text-sm font-medium transition-all ${
                      isActive
                        ? 'bg-gradient-to-r from-cyan-500/20 to-violet-500/15 text-white border border-cyan-400/25 shadow-sm shadow-cyan-500/10'
                        : 'text-slate-400 border border-transparent hover:bg-white/[0.05] hover:text-slate-100'
                    }`}
                  >
                    <span className="flex items-center gap-2.5">
                      <span className={isActive ? 'text-cyan-300' : 'text-slate-500 group-hover:text-cyan-300'}>
                        {item.icon}
                      </span>
                      {item.label}
                    </span>
                    {item.badge && <Badge tone="purple">{item.badge}</Badge>}
                    {item.id === 'history' && historyCount > 0 && (
                      <span className="rounded-full bg-white/[0.08] px-2 py-0.5 text-[10px] text-slate-300">
                        {historyCount}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        ))}
      </nav>

      {/* Footer system status */}
      <div className="border-t border-white/[0.07] p-4">
        <div className="rounded-xl border border-white/[0.07] bg-obsidian-900/80 p-3">
          <div className="flex items-center justify-between">
            <span className="flex items-center gap-2 text-xs font-medium text-slate-200">
              <StatusDot active={!backendError && Boolean(health)} />
              {backendError ? 'API Offline' : 'API Connected'}
            </span>
            <span className="font-mono text-[10px] text-slate-400">
              {configuredCount}/{totalProviders || 12} keys
            </span>
          </div>
          <p className="mt-1.5 text-[11px] leading-snug text-slate-400">
            Keys remain server-side in <code className="text-cyan-300">.env</code>. Unconfigured providers degrade cleanly.
          </p>
        </div>
      </div>
    </div>
  );

  return (
    <div className="flex min-h-screen">
      {/* Desktop Sidebar */}
      <aside className="hidden w-64 shrink-0 border-r border-white/[0.07] bg-obsidian-900/70 backdrop-blur-xl lg:block">
        <div className="sticky top-0 h-screen">{SidebarContent}</div>
      </aside>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div className="fixed inset-0 bg-black/70 backdrop-blur-sm" onClick={() => setMobileOpen(false)} />
          <aside className="relative z-10 w-64 border-r border-white/10 bg-obsidian-900">{SidebarContent}</aside>
        </div>
      )}

      {/* Main Content */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex items-center justify-between border-b border-white/[0.07] bg-obsidian-950/75 px-4 py-3 backdrop-blur-xl sm:px-6 lg:px-8">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              className="rounded-lg border border-white/10 p-2 text-slate-300 hover:bg-white/10 lg:hidden"
              aria-label="Open menu"
            >
              <Menu className="h-4 w-4" />
            </button>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-base font-semibold text-white">{activeMeta.label}</h1>
                {activeMeta.badge && <Badge tone="purple">{activeMeta.badge}</Badge>}
              </div>
              <p className="hidden text-xs text-slate-400 sm:block">
                One Intelligence. Every Model. Every Modality.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2.5">
            <div className="hidden items-center gap-2 rounded-full border border-white/[0.08] bg-white/[0.03] px-3 py-1 text-xs text-slate-300 md:flex">
              <Activity className="h-3.5 w-3.5 text-cyan-400" />
              <span>
                {configuredCount} configured
              </span>
            </div>
            <button
              type="button"
              onClick={onRefresh}
              disabled={refreshing}
              className="inline-flex items-center gap-1.5 rounded-xl border border-white/10 bg-white/[0.04] px-3 py-1.5 text-xs font-medium text-slate-200 transition hover:border-omnia-cyan/40 hover:bg-white/[0.08]"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} />
              <span className="hidden sm:inline">Refresh</span>
            </button>
          </div>
        </header>

        <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-6 sm:px-6 lg:px-8">
          {backendError && (
            <div className="mb-5 rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-sm text-amber-200">
              <strong>Backend unreachable:</strong> {backendError}. Ensure the Express server is running on port 3001.
            </div>
          )}
          {children}
        </main>
      </div>
    </div>
  );
}
