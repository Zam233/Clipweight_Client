import { memo, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Layers, Clock, X, MoreVertical, FolderOpen, Check, Trash2, Copy, Film } from 'lucide-react';
import { asText } from '@/lib/render';

/* ── shared project card type ──────────────────────────── */
export interface ProjectCardData {
  id: string;
  name: string;
  type: string;
  duration: string;
  tracks: number;
  edited: string;
  /** 原始 ISO 时间戳——排序必须用它，不能解析 `edited` 的本地化文案 */
  updatedAt?: string;
  grad: [string, string];
  featured?: boolean;
  folder?: string;
  tags?: string[];
  thumbnail?: string;
}

/* ── shared ProjectCard (Studio Editorial 16:9) ────────── */
export const ProjectCard = memo(function ProjectCard({
  proj,
  onOpen,
  onDelete,
  onRename,
  onSetFolder,
  onAddTag,
  onRemoveTag,
  onDuplicate,
  onRefreshThumbnail,
  onArchive,
  folders,
  mode = 'full',
}: {
  proj: ProjectCardData;
  onOpen: () => void;
  onDelete: () => void;
  onRename?: (name: string) => void;
  onSetFolder?: (folder: string) => void;
  onAddTag?: (tag: string) => void;
  onRemoveTag?: (tag: string) => void;
  onDuplicate?: () => void;
  onRefreshThumbnail?: () => void;
  /** P8: 导出项目归档 zip */
  onArchive?: () => void;
  folders?: string[];
  mode?: 'simple' | 'full';
}) {
  const { t } = useTranslation();
  const [menuOpen, setMenuOpen] = useState(false);
  const [renaming, setRenaming] = useState(false);
  const [renameDraft, setRenameDraft] = useState(asText(proj.name));
  const [imgFailed, setImgFailed] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  /* close menu on outside click / Escape */
  useEffect(() => {
    if (!menuOpen) return;
    const handler = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) setMenuOpen(false);
    };
    const keyHandler = (e: KeyboardEvent) => { if (e.key === 'Escape') setMenuOpen(false); };
    document.addEventListener('mousedown', handler, true);
    document.addEventListener('keydown', keyHandler);
    return () => { document.removeEventListener('mousedown', handler, true); document.removeEventListener('keydown', keyHandler); };
  }, [menuOpen]);

  const commitRename = () => {
    const trimmed = renameDraft.trim();
    if (trimmed && trimmed !== asText(proj.name)) onRename?.(trimmed);
    setRenaming(false);
  };

  const hasCover = Boolean(proj.thumbnail && !imgFailed);

  return (
    <div
      role="button"
      tabIndex={0}
      onClick={onOpen}
      onKeyDown={(event) => {
        if (event.currentTarget === event.target && (event.key === 'Enter' || event.key === ' ')) {
          event.preventDefault();
          onOpen();
        }
      }}
      className="relative flex flex-col text-left group bg-surface-container border border-outline-variant/25 rounded-cw-md overflow-hidden
        hover:border-primary/50 hover:shadow-lg hover:shadow-black/15 dark:hover:shadow-black/40
        transition-all duration-short4 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
    >
      {/* top-right quick actions */}
      {confirmDelete ? (
        <div className="absolute top-2 right-2 z-20 flex items-center gap-1" onClick={(e) => e.stopPropagation()}>
          <button
            type="button"
            onClick={() => { void onDelete(); setConfirmDelete(false); }}
            className="px-2 py-1 rounded-cw-xs bg-error text-on-error text-caption font-medium cursor-pointer hover:bg-error/90"
          >
            <Trash2 className="w-3 h-3" />
          </button>
          <button
            type="button"
            onClick={() => setConfirmDelete(false)}
            className="px-2 py-1 rounded-cw-xs bg-black/65 text-white/90 text-caption cursor-pointer hover:bg-black/80"
          >
            {t('common.cancel')}
          </button>
        </div>
      ) : (
        <div
          className="absolute top-2 right-2 z-20 flex items-center gap-1 opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition-opacity"
          onClick={(e) => e.stopPropagation()}
        >
          {mode === 'simple' && onDuplicate && (
            <button
              type="button"
              onClick={() => onDuplicate()}
              className="p-1.5 rounded-cw-xs bg-black/55 text-white/80 hover:text-white hover:bg-black/75 transition-colors cursor-pointer backdrop-blur-xs"
              title={t('common.duplicate')}
              aria-label={`${t('common.duplicate')} ${asText(proj.name)}`}
            >
              <Copy className="w-3.5 h-3.5" />
            </button>
          )}
          <button
            type="button"
            onClick={() => setConfirmDelete(true)}
            className="p-1.5 rounded-cw-xs bg-black/55 text-white/80 hover:text-error hover:bg-black/75 transition-colors cursor-pointer backdrop-blur-xs"
            title={t('home.deleteProject')}
            aria-label={`${t('home.deleteProject')} ${asText(proj.name)}`}
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* kebab menu button — full mode only */}
      {mode === 'full' && (
        <div ref={menuRef} className="absolute top-2 left-2 z-20">
          <button
            type="button"
            onClick={(e) => { e.stopPropagation(); setMenuOpen((o) => !o); }}
            className="p-1.5 rounded-cw-xs bg-black/55 text-white/80 opacity-0
              group-hover:opacity-100 focus:opacity-100 hover:bg-black/75 transition-all cursor-pointer backdrop-blur-xs"
            title={t('home.moreActions')}
            aria-label={t('home.moreActions')}
          >
            <MoreVertical className="w-3.5 h-3.5" />
          </button>

          {menuOpen && (
            <div
              className="absolute left-0 top-full mt-1 w-44 bg-surface-container-high border border-outline-variant/40
                rounded-cw-sm shadow-xl overflow-hidden text-caption text-on-surface"
              onClick={(e) => e.stopPropagation()}
            >
              <MenuItem label={t('common.rename')} onClick={() => { setRenaming(true); setRenameDraft(asText(proj.name)); setMenuOpen(false); }} />
              {folders && folders.length > 0 && (
                <MenuItem label={t('home.moveToFolder')} icon={<FolderOpen className="w-3 h-3" />}>
                  {folders.map((f) => (
                    <button key={f} onClick={() => { onSetFolder?.(f); setMenuOpen(false); }}
                      className={`block w-full text-left px-3 py-1.5 text-caption hover:bg-primary/10 transition-colors cursor-pointer ${f === proj.folder ? 'text-primary font-medium' : ''}`}>
                      {asText(f)}
                    </button>
                  ))}
                  <button onClick={() => {
                    const name = window.prompt(t('home.newFolderPrompt'));
                    if (name?.trim()) { onSetFolder?.(name.trim()); }
                    setMenuOpen(false);
                  }}
                    className="block w-full text-left px-3 py-1.5 text-caption text-primary hover:bg-primary/10 transition-colors cursor-pointer border-t border-outline-variant/20">
                    {t('home.newFolderEllipsis')}
                  </button>
                </MenuItem>
              )}
              <MenuItem label={t('home.addTag')} onClick={() => {
                const tag = window.prompt(t('home.addTagPrompt'));
                if (tag?.trim()) onAddTag?.(tag.trim());
                setMenuOpen(false);
              }} />
              <MenuItem label={t('home.refreshThumbnail')} onClick={() => { onRefreshThumbnail?.(); setMenuOpen(false); }} />
              <MenuItem label={t('common.duplicate')} onClick={() => { onDuplicate?.(); setMenuOpen(false); }} />
              {onArchive && (
                <MenuItem label={t('home.exportArchive')} onClick={() => { onArchive(); setMenuOpen(false); }} />
              )}
              <div className="border-t border-outline-variant/20" />
              <MenuItem label={t('common.delete')} danger onClick={() => { onDelete(); setMenuOpen(false); }} />
            </div>
          )}
        </div>
      )}

      {/* Studio Editorial 16:9 thumbnail area (no sprocket holes) */}
      <div
        className="relative aspect-video w-full overflow-hidden bg-surface-container-high"
        style={{
          background: hasCover
            ? undefined
            : `linear-gradient(135deg, ${proj.grad[0]}26 0%, ${proj.grad[1]}1C 100%)`,
        }}
      >
        {hasCover ? (
          <img
            src={proj.thumbnail}
            alt={asText(proj.name)}
            onError={() => setImgFailed(true)}
            className="absolute inset-0 w-full h-full object-cover transition-transform duration-medium2 group-hover:scale-[1.03]"
          />
        ) : (
          <div className="absolute inset-0 flex items-center justify-center">
            <Film className="w-7 h-7 text-on-surface-variant/25 group-hover:text-primary/50 transition-colors" />
          </div>
        )}

        {/* subtle bottom scrim for legibility */}
        <div className="absolute inset-x-0 bottom-0 h-14 bg-gradient-to-t from-black/55 to-transparent pointer-events-none" />

        {/* center play badge on hover */}
        <div className="absolute inset-0 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity duration-short3">
          <span className="w-10 h-10 rounded-full flex items-center justify-center bg-black/55 border border-white/25 backdrop-blur-xs">
            <svg className="w-4 h-4 text-white ml-0.5" fill="currentColor" viewBox="0 0 24 24"><path d="M8 5v14l11-7z" /></svg>
          </span>
        </div>

        {/* top-left category pill (simple mode) */}
        {mode === 'simple' && proj.type && proj.type !== '—' && (
          <span className="absolute top-2 left-2 inline-flex items-center gap-1.5 px-2 py-0.5 rounded-cw-full bg-black/50 text-white/90 text-[10px] font-medium backdrop-blur-xs max-w-[65%] truncate">
            <i className="w-1.5 h-1.5 rounded-full shrink-0" style={{ background: proj.grad[0] }} />
            <span className="truncate">{asText(proj.type)}</span>
          </span>
        )}

        {/* bottom-right tabular duration badge */}
        <span className="absolute bottom-2 right-2 font-mono tabular-nums text-[10px] bg-black/65 text-white/95 px-1.5 py-0.5 rounded-cw-xs">
          {proj.duration}
        </span>
      </div>

      {/* info area */}
      <div className="p-3.5 flex-1 flex flex-col justify-between">
        {renaming ? (
          <div className="flex items-center gap-1" onClick={(e) => e.stopPropagation()}>
            <input
              autoFocus
              value={renameDraft}
              onChange={(e) => setRenameDraft(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter') commitRename(); if (e.key === 'Escape') setRenaming(false); }}
              onBlur={commitRename}
              className="flex-1 min-w-0 px-1.5 py-0.5 text-body-sm font-semibold bg-surface border border-primary rounded-cw-xs
                text-on-surface outline-none focus:ring-1 focus:ring-primary"
            />
            <button
              type="button"
              onClick={commitRename}
              className="p-0.5 text-primary hover:text-on-primary hover:bg-primary rounded-cw-xs transition-colors cursor-pointer"
            >
              <Check className="w-3.5 h-3.5" />
            </button>
          </div>
        ) : (
          <p className="text-body-sm font-semibold text-on-surface truncate group-hover:text-primary transition-colors">
            {asText(proj.name)}
          </p>
        )}

        <div className="flex items-center gap-3 mt-1.5 text-caption text-on-surface-variant font-mono tabular-nums">
          <span className="truncate font-sans">{asText(proj.type)}</span>
          <span className="flex items-center gap-1 shrink-0">
            <Layers className="w-3 h-3" />
            {t('home.tracksCount', { count: proj.tracks })}
          </span>
          <span className="flex items-center gap-1 ml-auto shrink-0">
            <Clock className="w-3 h-3" />
            {proj.edited}
          </span>
        </div>

        {proj.tags && proj.tags.length > 0 && (
          <div className="flex flex-wrap gap-1 mt-2">
            {proj.tags.map((tag) => (
              <span key={tag} className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-cw-full text-caption bg-primary/10 text-primary border border-primary/20">
                {asText(tag)}
                {onRemoveTag && (
                  <button onClick={(e) => { e.stopPropagation(); onRemoveTag(tag); }}
                    className="ml-0.5 hover:text-error cursor-pointer">
                    <X className="w-2.5 h-2.5" />
                  </button>
                )}
              </span>
            ))}
          </div>
        )}
      </div>
    </div>
  );
});

/* ── menu helpers ──────────────────────────────────────── */
function MenuItem({ label, icon, danger, onClick, children }: {
  label: string;
  icon?: React.ReactNode;
  danger?: boolean;
  onClick?: () => void;
  children?: React.ReactNode;
}) {
  if (children) {
    return (
      <div className="group/nested">
        <div className={`flex items-center gap-2 px-3 py-1.5 text-caption ${danger ? 'text-error' : 'text-on-surface'} hover:bg-surface-container transition-colors cursor-pointer`}>
          {icon}
          <span className="flex-1">{label}</span>
          <span className="text-on-surface-variant/50 text-[10px]">▸</span>
        </div>
        <div className="hidden group-hover/nested:block bg-surface-container-high border border-outline-variant/20 rounded-cw-xs shadow-lg ml-2">
          {children}
        </div>
      </div>
    );
  }
  return (
    <button type="button" onClick={onClick}
      className={`flex items-center gap-2 w-full px-3 py-1.5 text-caption text-left ${danger ? 'text-error' : 'text-on-surface'} hover:bg-surface-container transition-colors cursor-pointer`}>
      {icon}
      <span>{label}</span>
    </button>
  );
}
