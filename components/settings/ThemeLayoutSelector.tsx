'use client';

import {
  LAYOUT_THEMES,
  getLayoutTheme,
  type LayoutTheme,
  type LayoutThemeId,
} from './theme-layouts';
import { SettingsPill } from './SettingsPill';

interface ThemeLayoutSelectorProps {
  value: LayoutThemeId;
  onChange: (id: LayoutThemeId) => void;
}

const NAV_ITEMS = ['Painel', 'Clientes', 'Processos', 'Financeiro', 'Documentos'];
const BARS = [42, 68, 54, 82, 60, 92];

/**
 * Seletor puramente visual de layout/tema + janela-demo em miniatura.
 * Não dispara recarregamento, query ou navegação.
 */
export function ThemeLayoutSelector({ value, onChange }: ThemeLayoutSelectorProps) {
  const theme = getLayoutTheme(value);

  return (
    <div className="grid gap-4 sm:gap-6 lg:grid-cols-[minmax(0,240px)_minmax(0,1fr)] lg:items-start">
      <div>
        <label htmlFor="layout-theme" className="block text-sm font-semibold text-[#16263f]">
          Layout / Tema
        </label>
        <select
          id="layout-theme"
          value={value}
          onChange={(event) => onChange(event.target.value as LayoutThemeId)}
          className="mt-2 block min-h-[44px] w-full min-w-0 rounded-xl border border-[#e3e8f2] bg-white px-3 py-2.5 text-sm font-semibold text-[#16263f] shadow-[0_2px_8px_rgba(20,35,70,0.04)] transition md:min-h-0 focus:border-blue-400 focus:outline-none focus:ring-4 focus:ring-blue-500/10"
        >
          {LAYOUT_THEMES.map((option) => (
            <option key={option.id} value={option.id}>
              {option.name}
              {option.id === 'synapse' ? ' (padrão)' : ''}
            </option>
          ))}
        </select>

        <div className="mt-3 flex flex-wrap items-center gap-1.5">
          <SettingsPill tone="cyan">{theme.name}</SettingsPill>
          <SettingsPill tone={theme.mode === 'dark' ? 'slate' : 'blue'} dot>
            {theme.mode === 'dark' ? 'Escuro' : 'Claro'}
          </SettingsPill>
        </div>

        <p className="mt-3 text-xs leading-relaxed text-[#6f83a0]">
          A prévia ao lado é apenas demonstrativa e atualiza na hora, sem recarregar a página.
          Clique em <strong className="font-semibold text-[#556a80]">Salvar</strong> para persistir a escolha.
        </p>
      </div>

      <LayoutThemePreview theme={theme} />
    </div>
  );
}

/** Mini-shell (sidebar + topbar + card) com dados fictícios fixos. */
export function LayoutThemePreview({ theme }: { theme: LayoutTheme }) {
  const c = theme.colors;

  return (
    <div
      className="w-full overflow-hidden rounded-2xl border"
      style={{ borderColor: c.border, background: c.canvas, boxShadow: '0 12px 32px rgba(20,35,70,0.08)' }}
    >
      {/* Moldura da janela */}
      <div
        className="flex items-center gap-1.5 border-b px-3 py-2"
        style={{ borderColor: c.border, background: c.surface }}
      >
        <span className="h-2 w-2 rounded-full bg-[#f87171]" aria-hidden="true" />
        <span className="h-2 w-2 rounded-full bg-[#fbbf24]" aria-hidden="true" />
        <span className="h-2 w-2 rounded-full bg-[#34d399]" aria-hidden="true" />
        <span
          className="ml-2 truncate text-[10px] font-bold uppercase tracking-[0.12em]"
          style={{ color: c.muted }}
        >
          InoveJuris · {theme.name}
        </span>
        <span className="syn-pill ml-auto" style={{ background: c.pillBg, color: c.pillText }}>
          Prévia
        </span>
      </div>

      {/* Palco com o mini-shell em scale(0.5) */}
      <div className="relative w-full overflow-hidden" style={{ height: 236 }}>
        <div style={{ width: '200%', height: '200%', transform: 'scale(0.5)', transformOrigin: 'top left' }}>
          <div className="flex h-full w-full" style={{ background: c.canvas, color: c.text }}>
            {/* Sidebar */}
            <aside
              className="flex h-full flex-col"
              style={{ width: '22%', background: c.sidebar, borderRight: `1px solid ${c.border}` }}
            >
              <div className="flex items-center gap-3 px-5 pb-4 pt-5">
                <div
                  className="grid place-items-center rounded-xl text-[20px] font-black text-white"
                  style={{
                    width: 40,
                    height: 40,
                    backgroundImage: `linear-gradient(135deg, ${c.accent}, ${c.accent2})`,
                  }}
                >
                  IJ
                </div>
                <div className="min-w-0">
                  <div className="truncate text-[18px] font-extrabold leading-none">InoveJuris</div>
                  <div className="mt-1 text-[12px] font-medium" style={{ color: c.muted }}>
                    Legal OS
                  </div>
                </div>
              </div>

              <nav className="flex-1 space-y-1 px-3">
                {NAV_ITEMS.map((item, index) => (
                  <div
                    key={item}
                    className="flex items-center gap-3 rounded-lg px-3 py-2 text-[17px] font-semibold"
                    style={
                      index === 0
                        ? { background: c.sidebarActive, color: c.accent }
                        : { color: c.muted }
                    }
                  >
                    <span
                      className="h-2.5 w-2.5 rounded-[3px]"
                      style={{ background: index === 0 ? c.accent : c.border }}
                    />
                    {item}
                  </div>
                ))}
              </nav>

              <div className="flex items-center gap-3 px-5 pb-5">
                <div
                  className="grid place-items-center rounded-full text-[13px] font-bold"
                  style={{ width: 32, height: 32, background: c.accentSoft, color: c.accent }}
                >
                  MA
                </div>
                <div className="text-[13px]" style={{ color: c.muted }}>
                  Marina Alves
                </div>
              </div>
            </aside>

            {/* Conteúdo */}
            <div className="flex min-w-0 flex-1 flex-col">
              <header
                className="flex items-center gap-4 px-6"
                style={{ height: 62, background: c.topbar, borderBottom: `1px solid ${c.border}` }}
              >
                <div className="text-[20px] font-extrabold">Painel</div>
                <div
                  className="flex items-center gap-2 rounded-full px-4 py-2 text-[14px]"
                  style={{
                    width: 260,
                    background: c.canvas,
                    border: `1px solid ${c.border}`,
                    color: c.muted,
                  }}
                >
                  <span className="h-2 w-2 rounded-full" style={{ background: c.accent }} />
                  Buscar no sistema...
                </div>
                <div className="ml-auto flex items-center gap-3">
                  <span className="h-3 w-3 rounded-full" style={{ background: c.accent2 }} />
                  <div
                    className="grid place-items-center rounded-full text-[12px] font-bold"
                    style={{ width: 30, height: 30, background: c.accentSoft, color: c.accent }}
                  >
                    MA
                  </div>
                </div>
              </header>

              <div className="flex-1 p-6">
                <div
                  className="rounded-2xl p-6"
                  style={{
                    background: c.surface,
                    border: `1px solid ${c.border}`,
                    boxShadow: '0 8px 24px rgba(20,35,70,0.08)',
                  }}
                >
                  <div className="flex items-start justify-between">
                    <div>
                      <div
                        className="text-[13px] font-bold uppercase tracking-[0.14em]"
                        style={{ color: c.muted }}
                      >
                        Contratos ativos
                      </div>
                      <div
                        className="mt-2 text-[44px] font-black leading-none"
                        style={{ letterSpacing: '-0.04em' }}
                      >
                        128
                      </div>
                      <div className="mt-2 text-[15px] font-semibold" style={{ color: c.okText }}>
                        +12% no mês
                      </div>
                    </div>
                    <span
                      className="rounded-full font-extrabold"
                      style={{
                        padding: '6px 14px',
                        fontSize: 20,
                        background: c.okBg,
                        color: c.okText,
                      }}
                    >
                      EM DIA
                    </span>
                  </div>

                  <div className="mt-6 flex h-[92px] items-end gap-3">
                    {BARS.map((height, index) => (
                      <div
                        key={index}
                        className="flex-1 rounded-t-md"
                        style={{
                          height: `${height}%`,
                          backgroundImage: `linear-gradient(180deg, ${c.accent2}, ${c.accent})`,
                          opacity: index === BARS.length - 1 ? 1 : 0.75,
                        }}
                      />
                    ))}
                  </div>

                  <div
                    className="mt-5 flex items-center justify-between border-t pt-4 text-[14px]"
                    style={{ borderColor: c.border, color: c.muted }}
                  >
                    <span>
                      Processos ativos <strong style={{ color: c.text }}>342</strong>
                    </span>
                    <span>
                      Prazos na semana <strong style={{ color: c.text }}>18</strong>
                    </span>
                    <span style={{ color: c.accent }}>Ver relatório →</span>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
