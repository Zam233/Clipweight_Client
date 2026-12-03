import { useContext } from 'react';
import { t as i18nT } from '@/i18n';
import { useTranslation } from 'react-i18next';
import { useNavigate } from '@tanstack/react-router';
import { InsideAppShellContext } from '@/layouts/AppShellLayout';
import { PersonaGalleryPanel } from '@/features/settings/PersonaGalleryPanel';

/**
 * PersonaPage — `/persona`：人格库独立页。
 *
 * 内容全部来自 `PersonaGalleryPanel`，嵌入 `AppShellLayout` 时隐藏冗余的顶栏返回条。
 */
export function PersonaPage() {
  useTranslation();
  const navigate = useNavigate();
  const insideAppShell = useContext(InsideAppShellContext);

  return (
    <div className="h-full overflow-y-auto bg-surface">
      {!insideAppShell && (
        <div className="relative border-b border-outline-variant/25 overflow-hidden">
          <div className="relative max-w-[1160px] mx-auto px-8 pt-6 pb-3">
            <button onClick={() => navigate({ to: '/' })}
              className="text-label-sm text-on-surface-variant hover:text-primary transition-colors cursor-pointer">
              {i18nT('persona.k_5f7c1e1d')} </button>
          </div>
        </div>
      )}

      <div className="max-w-[1160px] mx-auto px-6 lg:px-8 py-7">
        <PersonaGalleryPanel />
      </div>
    </div>
  );
}
