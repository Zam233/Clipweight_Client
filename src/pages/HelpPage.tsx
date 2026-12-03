import { useContext, useState } from 'react';
import { t as i18nT } from '@/i18n';
import { useNavigate } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import { StandardLayout } from '@/layouts/StandardLayout';
import { InsideAppShellContext } from '@/layouts/AppShellLayout';
import {
  ArrowLeft, Keyboard, MousePointer2, Film, Bot, Layers,
  BookOpen, Zap, Search,
} from 'lucide-react';

/* ── shortcut data ─────────────────────────────────────── */
const SHORTCUT_GROUPS: { title: string; icon: typeof Keyboard; items: { keys: string[]; action: string }[] }[] = [
  {
    get title() { return i18nT('shortcuts.catTransport'); }, icon: Film,
    items: [
      { get keys() { return [i18nT('residual.keySpace')]; }, get action() { return i18nT('shortcuts.playPause'); } },
      { keys: ['←'], get action() { return i18nT('shortcuts.stepBack'); } },
      { keys: ['→'], get action() { return i18nT('shortcuts.stepForward'); } },
      { keys: ['Home'], get action() { return i18nT('shortcuts.seekStart'); } },
      { keys: ['End'], get action() { return i18nT('shortcuts.seekEnd'); } },
    ],
  },
  {
    get title() { return i18nT('shortcuts.catEdit'); }, icon: Layers,
    items: [
      { keys: ['S'], get action() { return i18nT('shortcuts.split'); } },
      { keys: ['Del'], get action() { return i18nT('shortcuts.delete'); } },
      { keys: ['M'], get action() { return i18nT('shortcuts.addMarker'); } },
      { get keys() { return ['Shift', i18nT('residual.keyClick')]; }, get action() { return i18nT('help.k_ea7867a6'); } },
      { keys: ['V'], get action() { return i18nT('shortcuts.toolSelect'); } },
      { keys: ['B'], get action() { return i18nT('shortcuts.toolRazor'); } },
    ],
  },
  {
    get title() { return i18nT('shortcuts.catView'); }, icon: MousePointer2,
    items: [
      { get keys() { return ['Ctrl', i18nT('residual.keyWheel')]; }, get action() { return i18nT('help.k_0f8c7916'); } },
      { keys: ['+'], get action() { return i18nT('shortcuts.zoomIn'); } },
      { keys: ['-'], get action() { return i18nT('shortcuts.zoomOut'); } },
      { get keys() { return ['Shift', i18nT('residual.keyWheel')]; }, get action() { return i18nT('help.k_3e379a93'); } },
      { get keys() { return [i18nT('residual.keyMiddleDrag')]; }, get action() { return i18nT('help.k_19ee75fe'); } },
    ],
  },
  {
    get title() { return i18nT('shortcuts.catGeneral'); }, icon: Zap,
    items: [
      { keys: ['Ctrl', 'Z'], get action() { return i18nT('shortcuts.undo'); } },
      { keys: ['Ctrl', 'Shift', 'Z'], get action() { return i18nT('shortcuts.redo'); } },
      { keys: ['Ctrl', '/'], get action() { return i18nT('shortcuts.cheatSheet'); } },
    ],
  },
];

const CONCEPTS = [
  { get term() { return i18nT('help.k_616e2604'); }, get def() { return i18nT('help.k_3044ad4f'); }, color: '#A855F7' },
  { get term() { return i18nT('help.k_aa061b33'); }, get def() { return i18nT('help.k_0234189b'); }, color: '#4F8CFF' },
  { get term() { return i18nT('help.k_75612bfa'); }, get def() { return i18nT('help.k_3ec9a272'); }, color: '#34D399' },
  { get term() { return i18nT('help.k_4dcdee63'); }, get def() { return i18nT('help.k_eddd2f34'); }, color: '#FBBF24' },
];

/**
 * HelpPage — the editor's field manual: searchable shortcut reference,
 * workflow walkthrough, and core concepts. Doubles as the Ctrl+/ cheat sheet.
 */
export function HelpPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const insideAppShell = useContext(InsideAppShellContext);
  const [query, setQuery] = useState('');

  const filteredGroups = SHORTCUT_GROUPS.map((g) => ({
    ...g,
    items: g.items.filter(
      (it) =>
        it.action.toLowerCase().includes(query.toLowerCase()) ||
        it.keys.some((k) => k.toLowerCase().includes(query.toLowerCase())),
    ),
  })).filter((g) => g.items.length > 0);

  return (
    <StandardLayout title={t('help.title')}>
      {!insideAppShell && (
        <button onClick={() => navigate({ to: '/' })}
          className="flex items-center gap-1.5 text-label-sm text-on-surface-variant hover:text-primary transition-colors mb-6 cursor-pointer">
          <ArrowLeft className="w-3.5 h-3.5" /> {t('common.backWorkspace')}
        </button>
      )}

      <div className="max-w-[1000px] grid grid-cols-12 gap-8">
        {/* ── shortcuts ── */}
        <section className="col-span-12 lg:col-span-7">
          <div className="flex items-center justify-between mb-4">
            <h2 className="flex items-center gap-2 text-title font-semibold text-on-surface">
              <Keyboard className="w-5 h-5 text-primary" /> {t('help.shortcutsTitle')}
            </h2>
            <div className="flex items-center gap-2 bg-surface-container rounded-cw-sm px-3 py-1.5 border border-outline-variant/30 focus-within:border-primary transition-colors">
              <Search className="w-3.5 h-3.5 text-on-surface-variant shrink-0" />
              <input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={t('help.searchShortcuts')}
                className="bg-transparent outline-none text-body-sm text-on-surface placeholder:text-on-surface-variant/50 w-36"
              />
            </div>
          </div>

          <div className="space-y-5">
            {filteredGroups.map((group) => (
              <div key={group.title}>
                <h3 className="flex items-center gap-2 text-label font-medium text-on-surface-variant uppercase tracking-wide mb-2.5">
                  <group.icon className="w-3.5 h-3.5" /> {group.title}
                </h3>
                <div className="bg-surface-container border border-outline-variant/30 rounded-cw-md divide-y divide-outline-variant/20 overflow-hidden">
                  {group.items.map((item) => (
                    <div key={item.action}
                      className="flex items-center justify-between px-4 py-2.5 hover:bg-primary/5 transition-colors duration-short3">
                      <span className="text-body-sm text-on-surface">{item.action}</span>
                      <span className="flex items-center gap-1">
                        {item.keys.map((k, i) => (
                          <span key={i} className="flex items-center gap-1">
                            {i > 0 && <span className="text-caption text-on-surface-variant/50">+</span>}
                            <Kbd>{k}</Kbd>
                          </span>
                        ))}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            ))}
            {filteredGroups.length === 0 && (
              <p className="text-body-sm text-on-surface-variant py-8 text-center">{i18nT('help.k_864a22b4')}{query}{i18nT('help.k_cb18f9b0')}</p>
            )}
          </div>
        </section>

        {/* ── concepts + workflow ── */}
        <section className="col-span-12 lg:col-span-5 space-y-8">
          <div>
            <h2 className="flex items-center gap-2 text-title font-semibold text-on-surface mb-4">
              <BookOpen className="w-5 h-5 text-primary" /> {i18nT('help.conceptsTitle')} </h2>
            <div className="space-y-3">
              {CONCEPTS.map((c) => (
                <div key={c.term}
                  className="relative bg-surface-container border border-outline-variant/30 rounded-cw-md p-4 pl-5 overflow-hidden
                    hover:border-outline/60 transition-colors duration-short3 group">
                  <span className="absolute left-0 top-0 bottom-0 w-1 transition-all duration-short3 group-hover:w-1.5"
                    style={{ background: c.color }} />
                  <p className="text-body-sm font-semibold text-on-surface">{c.term}</p>
                  <p className="text-label-sm text-on-surface-variant leading-relaxed mt-1">{c.def}</p>
                </div>
              ))}
            </div>
          </div>

          <div>
            <h2 className="flex items-center gap-2 text-title font-semibold text-on-surface mb-4">
              <Bot className="w-5 h-5 text-primary" /> {i18nT('help.k_793cea59')} </h2>
            <ol className="relative space-y-4 before:absolute before:left-[13px] before:top-2 before:bottom-2 before:w-px before:bg-outline-variant/40">
              {[
                { t: i18nT('help.k_80c6c8b6'), d: i18nT('help.k_4eba712c') },
                { t: i18nT('create.wf1Title'), d: i18nT('help.k_ba8a2447') },
                { t: i18nT('help.k_1b05d606'), d: i18nT('help.k_5f9db060') },
                { t: i18nT('help.k_67761f77'), d: i18nT('help.k_86bedf03') },
                { t: i18nT('create.wf4Title'), d: i18nT('help.k_58bde289') },
              ].map((step, i) => (
                <li key={step.t} className="relative flex gap-3.5">
                  <span className="relative z-10 w-7 h-7 rounded-cw-full bg-primary-container text-on-primary-container flex items-center justify-center text-label font-mono font-semibold shrink-0">
                    {i + 1}
                  </span>
                  <div className="pt-0.5">
                    <p className="text-body-sm font-medium text-on-surface">{step.t}</p>
                    <p className="text-label-sm text-on-surface-variant leading-relaxed mt-0.5">{step.d}</p>
                  </div>
                </li>
              ))}
            </ol>
          </div>
        </section>
      </div>
    </StandardLayout>
  );
}

function Kbd({ children }: { children: React.ReactNode }) {
  useTranslation();
  return (
    <kbd className="inline-flex items-center justify-center min-w-[26px] h-[24px] px-1.5
      bg-surface-container-high border border-outline-variant/50 border-b-2 rounded-cw-xs
      font-mono text-label-sm text-on-surface shadow-sm">
      {children}
    </kbd>
  );
}
