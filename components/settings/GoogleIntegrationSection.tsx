'use client';

/**
 * Configurações › Integrações › Google (Synapse, responsivo).
 *
 * Somente UI: consome as rotas /api/integrations/google/{auth-url,status,
 * test,disconnect,folders} criadas pelo trabalho de servidor. Nenhum token
 * passa por aqui — a tela só recebe conta, status, pastas e histórico.
 *
 * Permissões (RBAC):
 * - integrations.google.read    → vê status/conta/pastas, sem botões de mexer;
 * - integrations.google.connect → conectar, trocar, testar, desconectar,
 *   alterar pasta;
 * - nenhuma das duas           → a seção não aparece;
 * - histórico de auditoria      → só administrador do escritório/superadmin.
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Archive,
  CheckCircle2,
  ExternalLink,
  FileText,
  FolderOpen,
  History,
  Link2,
  Loader2,
  Lock,
  RefreshCw,
  ShieldCheck,
  Unplug,
  UserRound,
} from 'lucide-react';
import { toast } from 'sonner';
import { Modal } from '@/components/Modal';
import { useAuth } from '@/lib/auth';
import {
  BTN_DANGER,
  BTN_DANGER_SOFT,
  BTN_OUTLINE,
  BTN_PRIMARY,
  BTN_SECONDARY,
} from '@/lib/button-styles';
import {
  isGoogleOAuthDiagnosticCode,
  mensagemDiagnosticoGoogle,
} from '@/lib/google/oauth-diagnostics';

const API = '/api/integrations/google';
const TOQUE = 'min-h-[44px]';

type StatusConexao = 'connected' | 'not_connected' | 'needs_reconnect' | 'error';
type TipoPasta = 'acervo' | 'backup';

interface PastaGoogle {
  id?: string;
  name?: string;
  path?: string;
  url?: string;
  isDefault?: boolean;
}

interface EventoHistorico {
  id: string;
  label: string;
  detail?: string;
  actor?: string;
  at?: string;
}

interface EstadoGoogle {
  status: StatusConexao;
  email?: string;
  name?: string;
  connectedAt?: string;
  connectedBy?: string;
  lastTestAt?: string;
  lastTestOk?: boolean;
  lastError?: string;
  quotaFreeBytes?: number;
  quotaTotalBytes?: number;
  folders: Partial<Record<TipoPasta, PastaGoogle>>;
  history: EventoHistorico[];
  /** Verdade do servidor sobre histórico (admin do escritório/superadmin). */
  isAdmin?: boolean;
}

interface PastaOpcao {
  id: string;
  name: string;
  path?: string;
  url?: string;
}

const PASTAS: { kind: TipoPasta; titulo: string; descricao: string; padrao: string }[] = [
  {
    kind: 'acervo',
    titulo: 'Acervo dos clientes',
    descricao: 'Uma pasta por cliente, com os arquivos do caso.',
    padrao: 'Meu Drive › InoveJuris › Acervo',
  },
  {
    kind: 'backup',
    titulo: 'Backup do sistema',
    descricao: 'Cópia dos dados deste escritório.',
    padrao: 'Meu Drive › InoveJuris › Backups',
  },
];

function texto(valor: unknown): string | undefined {
  return typeof valor === 'string' && valor.trim() ? valor.trim() : undefined;
}

function numero(valor: unknown): number | undefined {
  const n = typeof valor === 'string' ? Number(valor) : valor;
  return typeof n === 'number' && Number.isFinite(n) ? n : undefined;
}

function objeto(valor: unknown): Record<string, unknown> {
  return valor && typeof valor === 'object' && !Array.isArray(valor)
    ? (valor as Record<string, unknown>)
    : {};
}

/** Aceita o payload direto ou embrulhado em data/connection/status. */
function desembrulhar(payload: unknown): Record<string, unknown> {
  const raiz = objeto(payload);
  for (const chave of ['data', 'connection', 'google', 'result']) {
    const interno = objeto(raiz[chave]);
    if (Object.keys(interno).length) return { ...raiz, ...interno };
  }
  return raiz;
}

function normalizarPasta(valor: unknown): PastaGoogle | undefined {
  const p = objeto(valor);
  if (!Object.keys(p).length) return undefined;
  const id = texto(p.id) ?? texto(p.folderId) ?? texto(p.folder_id);
  const name = texto(p.name) ?? texto(p.folderName) ?? texto(p.folder_name);
  return {
    id,
    name,
    path:
      texto(p.path) ??
      texto(p.displayPath) ??
      texto(p.display_path) ??
      (name?.includes('/') ? `Meu Drive › ${name.replaceAll('/', ' › ')}` : name),
    url:
      texto(p.url) ??
      texto(p.webViewLink) ??
      texto(p.link) ??
      texto(p.driveUrl) ??
      (id ? `https://drive.google.com/drive/folders/${id}` : undefined),
    isDefault:
      p.isDefault === true ||
      p.is_default === true ||
      p.default === true ||
      name === 'InoveJuris/Acervo' ||
      name === 'InoveJuris/Backups',
  };
}

function normalizarEstado(payload: unknown): EstadoGoogle {
  const d = desembrulhar(payload);
  const bruto = (texto(d.status) ?? texto(d.state) ?? '').toLowerCase();
  const conectado =
    d.connected === true || bruto === 'connected' || bruto === 'conectado' || bruto === 'ok';
  const precisaReconectar =
    bruto === 'needs_reconnect' ||
    bruto === 'revoked' ||
    bruto === 'expired' ||
    bruto === 'precisa_reconectar';
  const status: StatusConexao = precisaReconectar
    ? 'needs_reconnect'
    : conectado
      ? 'connected'
      : bruto === 'error' || bruto === 'erro'
        ? 'error'
        : 'not_connected';

  const conta = objeto(d.account);
  const pastas = objeto(d.folders);
  const quota = objeto(d.driveStorage ?? d.storageQuota ?? d.quota);
  const historicoBruto = d.history ?? d.audit ?? d.events ?? d.auditLog;

  return {
    status,
    email:
      texto(d.email) ??
      texto(d.googleAccountEmail) ??
      texto(d.accountEmail) ??
      texto(d.google_account_email) ??
      texto(conta.email),
    name:
      texto(d.name) ??
      texto(d.googleAccountName) ??
      texto(d.accountName) ??
      texto(d.google_account_name) ??
      texto(conta.name),
    connectedAt: texto(d.connectedAt) ?? texto(d.connected_at),
    connectedBy:
      texto(d.connectedByName) ??
      texto(d.connectedBy) ??
      texto(d.connected_by_name) ??
      texto(objeto(d.connectedByUser).name) ??
      texto(d.connected_by),
    lastTestAt: texto(d.lastTestAt) ?? texto(d.last_test_at),
    lastTestOk:
      typeof d.lastTestOk === 'boolean'
        ? d.lastTestOk
        : typeof d.last_test_ok === 'boolean'
          ? d.last_test_ok
          : texto(d.lastError) ?? texto(d.last_error)
            ? false
            : undefined,
    lastError: texto(d.lastError) ?? texto(d.last_error) ?? texto(d.errorMessage),
    quotaFreeBytes:
      numero(quota.freeBytes) ?? numero(quota.free_bytes) ?? numero(d.quotaFreeBytes),
    quotaTotalBytes:
      numero(quota.totalBytes) ?? numero(quota.limitBytes) ?? numero(d.quotaTotalBytes),
    folders: {
      acervo:
        normalizarPasta(pastas.acervo) ??
        normalizarPasta(d.acervoFolder) ??
        normalizarPasta(d.acervo_folder) ??
        normalizarPasta({ id: d.acervoFolderId, name: d.acervoFolderName }),
      backup:
        normalizarPasta(pastas.backup) ??
        normalizarPasta(d.backupFolder) ??
        normalizarPasta(d.backup_folder) ??
        normalizarPasta({ id: d.backupFolderId, name: d.backupFolderName }),
    },
    isAdmin: typeof d.isAdmin === 'boolean' ? d.isAdmin : undefined,
    history: Array.isArray(historicoBruto)
      ? historicoBruto.slice(0, 20).map((item, indice) => {
          const e = objeto(item);
          return {
            id: texto(e.id) ?? String(indice),
            label:
              texto(e.label) ??
              texto(e.description) ??
              texto(e.action) ??
              texto(e.event) ??
              'Evento da conexão',
            detail: texto(e.detail) ?? texto(e.message),
            actor: texto(e.actor) ?? texto(e.by) ?? texto(e.userName) ?? texto(e.user_name),
            at: texto(e.at) ?? texto(e.createdAt) ?? texto(e.created_at),
          };
        })
      : [],
  };
}

function formatarData(valor?: string): string {
  if (!valor) return '—';
  const data = new Date(valor);
  if (Number.isNaN(data.getTime())) return valor;
  return new Intl.DateTimeFormat('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(data);
}

function formatarBytes(valor?: number): string | undefined {
  if (valor === undefined) return undefined;
  const gb = valor / 1024 ** 3;
  if (gb >= 1) return `${gb.toLocaleString('pt-BR', { maximumFractionDigits: 1 })} GB`;
  const mb = valor / 1024 ** 2;
  return `${mb.toLocaleString('pt-BR', { maximumFractionDigits: 0 })} MB`;
}

async function chamarApi(
  caminho: string,
  init?: RequestInit,
): Promise<{ ok: boolean; status: number; payload: unknown }> {
  const resposta = await fetch(`${API}${caminho}`, {
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json' },
    ...init,
  });
  const payload = await resposta.json().catch(() => null);
  return { ok: resposta.ok, status: resposta.status, payload };
}

function mensagemErro(payload: unknown, padrao: string): string {
  const d = objeto(payload);
  // Código estável manda: a tela traduz com a ação certa (chave, credencial,
  // redirect) em vez de mostrar texto livre do servidor/Google.
  if (isGoogleOAuthDiagnosticCode(d.code)) {
    return mensagemDiagnosticoGoogle(d.code);
  }
  return texto(d.error) ?? texto(d.message) ?? padrao;
}

const CARTAO =
  'relative overflow-hidden rounded-[18px] border border-[#e3e8f2] bg-white shadow-[0_10px_30px_rgba(20,35,70,0.06),0_2px_6px_rgba(20,35,70,0.04)]';
const ROTULO = 'text-[10px] font-extrabold uppercase tracking-[0.14em] text-[#9aabc2]';

function FileteGradiente() {
  return (
    <span
      aria-hidden="true"
      className="absolute inset-x-0 top-0 h-[3px] bg-gradient-to-r from-blue-600 to-cyan-500"
    />
  );
}

function PilulaStatus({ status }: { status: StatusConexao }) {
  const mapa = {
    connected: { texto: 'Conectado', classes: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
    not_connected: { texto: 'Não conectado', classes: 'bg-slate-50 text-slate-600 border-slate-200' },
    needs_reconnect: {
      texto: 'Precisa reconectar',
      classes: 'bg-amber-50 text-amber-700 border-amber-200',
    },
    error: { texto: 'Precisa reconectar', classes: 'bg-amber-50 text-amber-700 border-amber-200' },
  } as const;
  const item = mapa[status];
  return (
    <span
      className={`inline-flex shrink-0 items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-bold ${item.classes}`}
    >
      <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-current" />
      {item.texto}
    </span>
  );
}

export function GoogleIntegrationSection() {
  const { user, can, permissionsReady, organizations, activeOrganizationId } = useAuth();
  const podeVer = can('integrations.google.read') || can('integrations.google.connect');
  const podeMexer = can('integrations.google.connect');
  const organizacaoAtiva = organizations.find((o) => o.id === activeOrganizationId);
  const ehAdminLocal =
    user?.is_superadmin === true || organizacaoAtiva?.role_key === 'admin';

  const [estado, setEstado] = useState<EstadoGoogle | null>(null);
  // Histórico: quem decide é o servidor (isAdmin no /status); o critério
  // local só vale antes da primeira resposta.
  const ehAdmin = estado?.isAdmin ?? ehAdminLocal;
  const [carregando, setCarregando] = useState(true);
  const [erro, setErro] = useState<string | null>(null);
  const [semPermissao, setSemPermissao] = useState(false);
  const [acao, setAcao] = useState<string | null>(null);
  const [confirmarDesconectar, setConfirmarDesconectar] = useState(false);
  const [confirmarTrocar, setConfirmarTrocar] = useState(false);
  const [pastaEditando, setPastaEditando] = useState<TipoPasta | null>(null);
  const [opcoesPasta, setOpcoesPasta] = useState<PastaOpcao[]>([]);
  const [carregandoOpcoes, setCarregandoOpcoes] = useState(false);
  const [pastaEscolhida, setPastaEscolhida] = useState('');
  const [pastaManual, setPastaManual] = useState('');
  const [migracao, setMigracao] = useState<{
    migraveis: number;
    migrados: number;
    restantes: number;
    pulados: number;
    falhas: number;
    conferido: boolean;
  } | null>(null);
  const retornoTratado = useRef(false);

  const carregar = useCallback(async () => {
    setCarregando(true);
    setErro(null);
    try {
      const { ok, status, payload } = await chamarApi('/status');
      if (status === 403) {
        setSemPermissao(true);
        return;
      }
      if (!ok) {
        throw new Error(
          mensagemErro(
            payload,
            status === 404
              ? 'A integração com o Google ainda não está disponível neste ambiente. Tente de novo em instantes.'
              : 'Não foi possível carregar a conexão com o Google.',
          ),
        );
      }
      setEstado(normalizarEstado(payload));
    } catch (e) {
      setErro(
        e instanceof Error
          ? e.message
          : 'Não foi possível carregar a conexão com o Google. Confira a internet e tente de novo.',
      );
    } finally {
      setCarregando(false);
    }
  }, []);

  useEffect(() => {
    if (!permissionsReady && user?.is_superadmin !== true) return;
    if (!podeVer) return;
    void carregar();
  }, [carregar, podeVer, permissionsReady, user?.is_superadmin]);

  // Retorno do consentimento do Google: contrato atual
  // ?tab=integrations&google=conectado|erro[&msg=<código>]; aceita também
  // a forma antiga ?google_oauth=success|error de uma versão em cache.
  useEffect(() => {
    if (retornoTratado.current || typeof window === 'undefined') return;
    const parametros = new URLSearchParams(window.location.search);
    const retorno = parametros.get('google') ?? parametros.get('google_oauth');
    if (!retorno) return;
    retornoTratado.current = true;
    if (['conectado', 'connected', 'ok', 'sucesso', 'success'].includes(retorno)) {
      toast.success('Conta Google conectada. Teste a conexão para confirmar.');
    } else {
      // msg é código estável de diagnóstico (configuração, sessão, erro
      // seguro do Google): traduz com a providência, nunca genérico.
      toast.error(mensagemDiagnosticoGoogle(parametros.get('msg')));
    }
    parametros.delete('google');
    parametros.delete('google_oauth');
    parametros.delete('msg');
    const busca = parametros.toString();
    window.history.replaceState(
      null,
      '',
      `${window.location.pathname}${busca ? `?${busca}` : ''}`,
    );
  }, []);

  // Sem permissão nenhuma: a seção não existe para esta pessoa.
  if (!podeVer || semPermissao) return null;
  if (!permissionsReady && user?.is_superadmin !== true) return null;

  const irParaGoogle = async () => {
    setAcao('conectar');
    try {
      let resposta = await chamarApi('/auth-url');
      if (resposta.status === 405) {
        resposta = await chamarApi('/auth-url', { method: 'POST', body: '{}' });
      }
      if (!resposta.ok) {
        throw new Error(
          mensagemErro(resposta.payload, 'Não foi possível iniciar a conexão com o Google.'),
        );
      }
      const d = desembrulhar(resposta.payload);
      const url = texto(d.url) ?? texto(d.authUrl) ?? texto(d.auth_url) ?? texto(d.redirectUrl);
      if (!url || !url.startsWith('https://')) {
        throw new Error('O servidor não devolveu o endereço de conexão do Google.');
      }
      window.location.assign(url);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Não foi possível iniciar a conexão.');
      setAcao(null);
    }
  };

  const testar = async () => {
    setAcao('testar');
    try {
      const { ok, payload } = await chamarApi('/test', { method: 'POST', body: '{}' });
      if (!ok) {
        throw new Error(mensagemErro(payload, 'O teste de conexão falhou.'));
      }
      const d = desembrulhar(payload);
      toast.success(texto(d.message) ?? 'Conexão com o Google funcionando.');
      await carregar();
    } catch (e) {
      toast.error(
        e instanceof Error
          ? e.message
          : 'O teste falhou. Confira a conta conectada e tente de novo.',
      );
      await carregar();
    } finally {
      setAcao(null);
    }
  };

  // Arquivos gravados antes da conexão do escritório ficam numa árvore
  // que esta conexão não enxerga (permissão do Google é por arquivo
  // criado pelo app). Conferir só conta; migrar copia p/ a árvore
  // canônica, confere e só então atualiza o índice. Original fica.
  const migrarAcervo = async (executar: boolean) => {
    setAcao(executar ? 'migrar-acervo' : 'conferir-acervo');
    try {
      const { ok, payload } = executar
        ? await chamarApi('/migrate-acervo', {
            method: 'POST',
            body: JSON.stringify({ dry_run: false, limit: 20, trash_originals: false }),
          })
        : await chamarApi('/migrate-acervo');
      if (!ok) {
        throw new Error(
          mensagemErro(payload, 'Não foi possível conferir os arquivos antigos do Acervo.'),
        );
      }
      const d = objeto(payload);
      const resultado = {
        migraveis: numero(d.migraveis) ?? 0,
        migrados: numero(d.migrados) ?? 0,
        restantes: numero(d.restantes) ?? 0,
        pulados: Array.isArray(d.pulados) ? d.pulados.length : 0,
        falhas: Array.isArray(d.falhas) ? d.falhas.length : 0,
        conferido: true,
      };
      setMigracao(resultado);
      if (executar) {
        toast.success(
          resultado.migrados > 0
            ? `${resultado.migrados} arquivo(s) migrado(s) para a pasta do escritório.`
            : 'Nenhum arquivo precisou ser migrado.',
        );
      }
    } catch (e) {
      toast.error(
        e instanceof Error ? e.message : 'Não foi possível migrar os arquivos antigos.',
      );
    } finally {
      setAcao(null);
    }
  };

  const desconectar = async () => {
    setAcao('desconectar');
    try {
      const { ok, payload } = await chamarApi('/disconnect', {
        method: 'POST',
        body: JSON.stringify({ confirm: true }),
      });
      if (!ok) {
        throw new Error(mensagemErro(payload, 'Não foi possível desconectar a conta Google.'));
      }
      toast.success(
        objeto(payload).revogadoNoGoogle === false
          ? 'Conta Google desconectada aqui. A revogação no Google não foi confirmada; confira em myaccount.google.com/permissions.'
          : 'Conta Google desconectada e acesso revogado no Google.',
      );
      setConfirmarDesconectar(false);
      await carregar();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Não foi possível desconectar.');
    } finally {
      setAcao(null);
    }
  };

  const salvarPasta = async (kind: TipoPasta, corpo: Record<string, unknown>) => {
    setAcao(`pasta-${kind}`);
    try {
      const { ok, payload } = await chamarApi('/folders', {
        method: 'POST',
        body: JSON.stringify(corpo),
      });
      if (!ok) {
        throw new Error(mensagemErro(payload, 'Não foi possível alterar a pasta.'));
      }
      toast.success('Pasta atualizada.');
      setPastaEditando(null);
      setPastaManual('');
      setPastaEscolhida('');
      await carregar();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Não foi possível alterar a pasta.');
    } finally {
      setAcao(null);
    }
  };

  const abrirAlterarPasta = async (kind: TipoPasta) => {
    setPastaEditando(kind);
    setPastaEscolhida('');
    setPastaManual('');
    setOpcoesPasta([]);
    setCarregandoOpcoes(true);
    try {
      const { ok, payload } = await chamarApi(`/folders?kind=${kind}`);
      if (ok) {
        const d = desembrulhar(payload);
        const lista = d.options ?? d.items ?? (Array.isArray(d.folders) ? d.folders : undefined);
        if (Array.isArray(lista)) {
          setOpcoesPasta(
            lista
              .map((item): PastaOpcao | null => {
                const p = objeto(item);
                const id = texto(p.id) ?? texto(p.folderId) ?? texto(p.folder_id);
                if (!id) return null;
                return {
                  id,
                  name: texto(p.name) ?? texto(p.folderName) ?? id,
                  path: texto(p.path) ?? texto(p.displayPath),
                  url: texto(p.url) ?? texto(p.webViewLink),
                };
              })
              .filter((p): p is PastaOpcao => p !== null),
          );
        }
      }
    } catch {
      // Sem lista do servidor, o campo manual abaixo resolve.
    } finally {
      setCarregandoOpcoes(false);
    }
  };

  const conectado = estado?.status === 'connected';
  const precisaReconectar =
    estado?.status === 'needs_reconnect' || estado?.status === 'error';
  const temConta = conectado || precisaReconectar;
  const inicial = (estado?.name ?? estado?.email ?? 'G').trim().charAt(0).toUpperCase();
  const livre = formatarBytes(estado?.quotaFreeBytes);
  const total = formatarBytes(estado?.quotaTotalBytes);
  const pastaEditandoMeta = PASTAS.find((p) => p.kind === pastaEditando);

  return (
    <section aria-labelledby="google-integracao-titulo" className="space-y-4 sm:space-y-5">
      {/* Cabeçalho da seção */}
      <div className="flex flex-wrap items-start gap-3">
        <span className="grid h-11 w-11 shrink-0 place-items-center rounded-[12px] bg-gradient-to-br from-blue-600 to-cyan-500 text-white shadow-[0_8px_18px_-8px_rgba(37,99,235,.55)]">
          <Link2 className="h-5 w-5" aria-hidden="true" />
        </span>
        <div className="min-w-0 flex-1">
          <p className={ROTULO}>Integrações › Google</p>
          <h3
            id="google-integracao-titulo"
            className="mt-0.5 text-lg font-extrabold tracking-tight text-[#16263f]"
          >
            Google do escritório
          </h3>
          <p className="mt-1 max-w-2xl text-sm leading-relaxed text-[#6f83a0]">
            Uma conta Google por escritório para o Acervo, os Documentos e o Backup. Cada
            escritório conecta a sua — nada fica fixo no sistema.
          </p>
        </div>
        {estado && <PilulaStatus status={estado.status} />}
      </div>

      {!podeMexer && (
        <p className="flex items-start gap-2 rounded-[14px] border border-[#e3e8f2] bg-[#f6faff] px-3.5 py-3 text-[13px] leading-relaxed text-[#556a80]">
          <Lock className="mt-0.5 h-4 w-4 shrink-0 text-[#2563eb]" aria-hidden="true" />
          Você pode ver esta conexão, mas não mexer nela. Conectar, trocar e desconectar
          ficam com quem administra o escritório.
        </p>
      )}

      {carregando && !estado ? (
        <div className={`${CARTAO} px-4 py-10 sm:px-6`} role="status" aria-live="polite">
          <FileteGradiente />
          <div className="flex flex-col items-center gap-3 text-center">
            <Loader2 className="h-6 w-6 animate-spin text-[#2563eb]" aria-hidden="true" />
            <p className="text-sm font-semibold text-[#16263f]">Carregando a conexão…</p>
            <p className="text-[13px] text-[#6f83a0]">
              Conferindo qual conta Google está ligada a este escritório.
            </p>
          </div>
        </div>
      ) : erro && !estado ? (
        <div className={`${CARTAO} px-4 py-8 sm:px-6`} role="alert">
          <FileteGradiente />
          <div className="flex flex-col items-center gap-3 text-center">
            <span className="grid h-11 w-11 place-items-center rounded-[12px] bg-amber-50 text-amber-600">
              <AlertTriangle className="h-5 w-5" aria-hidden="true" />
            </span>
            <p className="text-sm font-bold text-[#16263f]">
              Não deu para carregar a conexão com o Google
            </p>
            <p className="max-w-md break-words text-[13px] leading-relaxed text-[#6f83a0]">
              {erro}
            </p>
            <button
              type="button"
              onClick={() => void carregar()}
              className={`${BTN_OUTLINE} ${TOQUE}`}
            >
              <RefreshCw className="h-4 w-4" aria-hidden="true" />
              Tentar de novo
            </button>
          </div>
        </div>
      ) : estado ? (
        <>
          {precisaReconectar && (
            <div
              role="alert"
              className="flex flex-col gap-3 rounded-[18px] border border-amber-200 bg-amber-50 px-4 py-4 sm:flex-row sm:items-center sm:px-5"
            >
              <span className="grid h-10 w-10 shrink-0 place-items-center rounded-[10px] bg-white text-amber-600">
                <AlertTriangle className="h-5 w-5" aria-hidden="true" />
              </span>
              <div className="min-w-0 flex-1">
                <p className="text-sm font-bold text-amber-900">
                  O Google pediu para conectar de novo
                </p>
                <p className="mt-0.5 break-words text-[13px] leading-relaxed text-amber-800">
                  {estado.lastError ??
                    'O acesso foi revogado ou expirou. Acervo, Documentos e Backup estão pausados e avisando — nenhum arquivo foi gravado em outra conta.'}
                </p>
              </div>
              {podeMexer && (
                <button
                  type="button"
                  disabled={acao !== null}
                  onClick={() => void irParaGoogle()}
                  className={`${BTN_PRIMARY} ${TOQUE} w-full shrink-0 sm:w-auto`}
                >
                  {acao === 'conectar' ? (
                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                  ) : (
                    <RefreshCw className="h-4 w-4" aria-hidden="true" />
                  )}
                  Reconectar
                </button>
              )}
            </div>
          )}

          {/* Card da conta */}
          <div className={CARTAO}>
            <FileteGradiente />
            <div className="px-4 py-4 sm:px-6 sm:py-5">
              <p className={ROTULO}>Conta conectada</p>
              <p className="mt-1 text-[13px] text-[#6f83a0]">
                É esta conta que recebe os arquivos deste escritório — e só deste escritório.
              </p>

              {temConta ? (
                <>
                  <div className="mt-4 flex flex-wrap items-center gap-3">
                    <span
                      aria-hidden="true"
                      className="grid h-12 w-12 shrink-0 place-items-center rounded-full bg-gradient-to-br from-blue-600 to-cyan-500 text-lg font-extrabold text-white"
                    >
                      {inicial}
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="break-all text-[15px] font-bold leading-snug text-[#16263f]">
                        {estado.email ?? 'Conta Google conectada'}
                      </p>
                      <p className="mt-0.5 break-words text-[13px] text-[#6f83a0]">
                        {estado.name ?? 'Conta Google do escritório'}
                      </p>
                    </div>
                    <PilulaStatus status={estado.status} />
                  </div>

                  <dl className="mt-5 grid grid-cols-1 gap-3 min-[480px]:grid-cols-3">
                    <div className="min-w-0 rounded-[14px] border border-[#eef2f8] bg-[#f9fbfe] px-3.5 py-3">
                      <dt className={ROTULO}>Conectada em</dt>
                      <dd className="mt-1 break-words text-sm font-bold text-[#16263f]">
                        {formatarData(estado.connectedAt)}
                      </dd>
                      {estado.connectedBy && (
                        <dd className="mt-0.5 break-words text-[11px] text-[#6f83a0]">
                          por {estado.connectedBy}
                        </dd>
                      )}
                    </div>
                    <div className="min-w-0 rounded-[14px] border border-[#eef2f8] bg-[#f9fbfe] px-3.5 py-3">
                      <dt className={ROTULO}>Último teste</dt>
                      <dd className="mt-1 break-words text-sm font-bold text-[#16263f]">
                        {estado.lastTestAt ? formatarData(estado.lastTestAt) : 'Ainda não testado'}
                      </dd>
                      <dd className="mt-0.5 text-[11px] text-[#6f83a0]">
                        {estado.lastTestOk === false
                          ? 'último teste falhou'
                          : estado.lastTestAt
                            ? 'tudo respondendo'
                            : 'use Testar conexão'}
                      </dd>
                    </div>
                    <div className="min-w-0 rounded-[14px] border border-[#eef2f8] bg-[#f9fbfe] px-3.5 py-3">
                      <dt className={ROTULO}>Espaço no Drive</dt>
                      <dd className="mt-1 break-words text-sm font-bold text-[#16263f]">
                        {livre ? `${livre} livres` : '—'}
                      </dd>
                      <dd className="mt-0.5 text-[11px] text-[#6f83a0]">
                        {total ? `de ${total} do plano` : 'não informado nesta conexão'}
                      </dd>
                    </div>
                  </dl>

                  <ul className="mt-4 flex flex-wrap gap-2" aria-label="O que a permissão permite">
                    {[
                      'Criar e ler arquivos do InoveJuris',
                      'Ver nome e e-mail da conta',
                      'Não lê o resto do Drive',
                    ].map((item) => (
                      <li
                        key={item}
                        className="inline-flex items-center gap-1.5 rounded-full border border-[#e3e8f2] bg-[#f6faff] px-2.5 py-1.5 text-[11px] font-semibold text-[#556a80]"
                      >
                        <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-[#2563eb]" aria-hidden="true" />
                        {item}
                      </li>
                    ))}
                  </ul>

                  {podeMexer && (
                    <div className="mt-5 flex flex-col gap-2 border-t border-[#eef2f8] pt-4 min-[480px]:flex-row min-[480px]:flex-wrap">
                      <button
                        type="button"
                        disabled={acao !== null}
                        onClick={() => void testar()}
                        className={`${BTN_PRIMARY} ${TOQUE} w-full min-[480px]:w-auto`}
                      >
                        {acao === 'testar' ? (
                          <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                        ) : (
                          <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                        )}
                        {acao === 'testar' ? 'Testando…' : 'Testar conexão'}
                      </button>
                      <button
                        type="button"
                        disabled={acao !== null}
                        onClick={() => setConfirmarTrocar(true)}
                        className={`${BTN_OUTLINE} ${TOQUE} w-full min-[480px]:w-auto`}
                      >
                        <RefreshCw className="h-4 w-4" aria-hidden="true" />
                        Trocar conta
                      </button>
                      <button
                        type="button"
                        disabled={acao !== null}
                        onClick={() => setConfirmarDesconectar(true)}
                        className={`${BTN_DANGER_SOFT} ${TOQUE} w-full px-4 text-sm min-[480px]:ml-auto min-[480px]:w-auto`}
                      >
                        <Unplug className="h-4 w-4" aria-hidden="true" />
                        Desconectar
                      </button>
                    </div>
                  )}
                </>
              ) : (
                <div className="mt-4 flex flex-col items-center gap-3 rounded-[14px] border border-dashed border-[#c9d8ef] bg-[#f6faff] px-4 py-8 text-center">
                  <span className="grid h-12 w-12 place-items-center rounded-[14px] bg-gradient-to-br from-blue-600 to-cyan-500 text-white shadow-[0_8px_18px_-8px_rgba(37,99,235,.55)]">
                    <UserRound className="h-6 w-6" aria-hidden="true" />
                  </span>
                  <p className="text-[15px] font-bold text-[#16263f]">
                    Nenhuma conta Google conectada
                  </p>
                  <p className="max-w-md text-[13px] leading-relaxed text-[#6f83a0]">
                    Conecte a conta Google deste escritório para o Acervo, os Documentos
                    gerados e o Backup gravarem no Drive dele.
                  </p>
                  {podeMexer ? (
                    <button
                      type="button"
                      disabled={acao !== null}
                      onClick={() => void irParaGoogle()}
                      className={`${BTN_PRIMARY} ${TOQUE} w-full min-[480px]:w-auto`}
                    >
                      {acao === 'conectar' ? (
                        <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                      ) : (
                        <Link2 className="h-4 w-4" aria-hidden="true" />
                      )}
                      Conectar conta Google
                    </button>
                  ) : (
                    <p className="text-[13px] font-semibold text-[#556a80]">
                      Peça para quem administra o escritório conectar a conta.
                    </p>
                  )}
                  <p className="max-w-md text-[12px] leading-relaxed text-[#9aabc2]">
                    Enquanto não conectar, essas rotinas ficam pausadas e avisam na tela. O
                    sistema nunca usa a conta de outro escritório no lugar.
                  </p>
                </div>
              )}
            </div>
          </div>

          {/* Pastas */}
          <div className={CARTAO}>
            <FileteGradiente />
            <div className="px-4 py-4 sm:px-6 sm:py-5">
              <p className={ROTULO}>Onde cada rotina grava</p>
              <p className="mt-1 text-[13px] text-[#6f83a0]">
                Tudo na conta conectada acima, em pastas próprias do escritório.
              </p>

              <ul className="mt-4 divide-y divide-[#eef2f8]">
                {PASTAS.map((meta) => {
                  const pasta = estado.folders[meta.kind];
                  const caminho = pasta?.path ?? pasta?.name ?? meta.padrao;
                  return (
                    <li key={meta.kind} className="py-4 first:pt-1 last:pb-0">
                      <div className="flex flex-wrap items-start gap-3">
                        <span className="grid h-10 w-10 shrink-0 place-items-center rounded-[10px] bg-[#edf5ff] text-[#2563eb]">
                          {meta.kind === 'acervo' ? (
                            <FolderOpen className="h-5 w-5" aria-hidden="true" />
                          ) : (
                            <Archive className="h-5 w-5" aria-hidden="true" />
                          )}
                        </span>
                        <div className="min-w-0 flex-1">
                          <p className="text-sm font-bold text-[#16263f]">{meta.titulo}</p>
                          <p className="mt-0.5 text-[13px] leading-relaxed text-[#6f83a0]">
                            {meta.descricao}
                          </p>
                          <p className="mt-1.5 break-words text-[13px] font-semibold text-[#2563eb]">
                            {temConta ? caminho : 'Aguardando conexão da conta'}
                          </p>
                          {pasta?.isDefault && temConta && (
                            <p className="mt-0.5 text-[11px] text-[#9aabc2]">Pasta padrão InoveJuris</p>
                          )}
                        </div>
                        {conectado && (
                          <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-emerald-50 px-2 py-1 text-[11px] font-bold text-emerald-700">
                            <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                            Funcionando
                          </span>
                        )}
                      </div>
                      {(pasta?.url || podeMexer) && temConta && (
                        <div className="mt-3 flex flex-col gap-2 pl-0 min-[480px]:flex-row min-[480px]:flex-wrap sm:pl-[52px]">
                          {pasta?.url && (
                            <a
                              href={pasta.url}
                              target="_blank"
                              rel="noopener noreferrer"
                              className={`${BTN_OUTLINE} ${TOQUE} w-full min-[480px]:w-auto`}
                            >
                              <ExternalLink className="h-4 w-4" aria-hidden="true" />
                              Abrir no Drive
                            </a>
                          )}
                          {podeMexer && (
                            <>
                              <button
                                type="button"
                                disabled={acao !== null}
                                onClick={() =>
                                  void salvarPasta(meta.kind, { action: 'ensure-default', kind: meta.kind })
                                }
                                className={`${BTN_OUTLINE} ${TOQUE} w-full min-[480px]:w-auto`}
                              >
                                {acao === `pasta-${meta.kind}` ? (
                                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                                ) : null}
                                Usar pasta padrão
                              </button>
                              <button
                                type="button"
                                disabled={acao !== null}
                                onClick={() => void abrirAlterarPasta(meta.kind)}
                                className={`${BTN_OUTLINE} ${TOQUE} w-full min-[480px]:w-auto`}
                              >
                                <FolderOpen className="h-4 w-4" aria-hidden="true" />
                                Alterar pasta
                              </button>
                            </>
                          )}
                        </div>
                      )}
                    </li>
                  );
                })}

                <li className="py-4">
                  <div className="flex flex-wrap items-start gap-3">
                    <span className="grid h-10 w-10 shrink-0 place-items-center rounded-[10px] bg-[#edf5ff] text-[#2563eb]">
                      <FileText className="h-5 w-5" aria-hidden="true" />
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-bold text-[#16263f]">Documentos gerados</p>
                      <p className="mt-0.5 text-[13px] leading-relaxed text-[#6f83a0]">
                        Salvos direto na pasta do cliente, por exemplo “Contrato - Nome do
                        Cliente”.
                      </p>
                      <p className="mt-1.5 break-words text-[13px] font-semibold text-[#2563eb]">
                        {temConta
                          ? (estado.folders.acervo?.path ?? PASTAS[0].padrao)
                          : 'Aguardando conexão da conta'}
                      </p>
                    </div>
                  </div>
                </li>
              </ul>

              {conectado && podeMexer && (
                <div className="mt-4 rounded-[14px] border border-[#e3e8f2] bg-[#f9fbfe] px-4 py-4">
                  <p className="text-sm font-bold text-[#16263f]">Arquivos antigos do Acervo</p>
                  <p className="mt-0.5 text-[13px] leading-relaxed text-[#6f83a0]">
                    Arquivo gravado antes desta conexão pode estar numa pasta que ela não
                    enxerga — é assim que nasce pasta duplicada no Drive. Confira quantos são
                    e migre para a pasta canônica do escritório; o original não é apagado.
                  </p>
                  {migracao?.conferido && (
                    <p className="mt-2 text-[13px] font-semibold text-[#16263f]">
                      {migracao.migrados > 0
                        ? `${migracao.migrados} migrado(s). `
                        : ''}
                      {migracao.restantes > 0
                        ? `${migracao.restantes} ainda aguardando migração.`
                        : migracao.migraveis === 0
                          ? 'Nenhum arquivo antigo aguardando migração.'
                          : 'Migração em dia.'}
                      {migracao.pulados > 0 ? ` ${migracao.pulados} pulado(s) por falta de identificação.` : ''}
                      {migracao.falhas > 0 ? ` ${migracao.falhas} com falha — tente de novo.` : ''}
                    </p>
                  )}
                  <div className="mt-3 flex flex-col gap-2 min-[480px]:flex-row min-[480px]:flex-wrap">
                    <button
                      type="button"
                      disabled={acao !== null}
                      onClick={() => void migrarAcervo(false)}
                      className={`${BTN_OUTLINE} ${TOQUE} w-full min-[480px]:w-auto`}
                    >
                      {acao === 'conferir-acervo' ? (
                        <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                      ) : null}
                      Conferir arquivos antigos
                    </button>
                    <button
                      type="button"
                      disabled={acao !== null || (migracao?.conferido === true && migracao.restantes === 0 && migracao.migraveis === 0)}
                      onClick={() => void migrarAcervo(true)}
                      className={`${BTN_PRIMARY} ${TOQUE} w-full min-[480px]:w-auto`}
                    >
                      {acao === 'migrar-acervo' ? (
                        <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                      ) : null}
                      Migrar para a pasta do escritório
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Proteção / explicação */}
          <div className={CARTAO}>
            <FileteGradiente />
            <div className="px-4 py-4 sm:px-6 sm:py-5">
              <p className={ROTULO}>Como fica protegido</p>
              <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
                {[
                  {
                    titulo: 'Acesso guardado no servidor, criptografado',
                    texto:
                      'A chave de acesso nunca aparece no navegador nem fica fixa no código. A permissão pedida ao Google é só criar e ler os arquivos do InoveJuris e ver nome e e-mail da conta.',
                  },
                  {
                    titulo: 'Sem conexão, para e avisa',
                    texto:
                      'Sem conta conectada, Acervo, Documentos e Backup ficam pausados e avisam na tela — e nunca gravam na conta de outro escritório.',
                  },
                  {
                    titulo: 'Só quem pode mexer, mexe',
                    texto:
                      'Conectar, trocar, testar e desconectar ficam restritos a quem tem essa permissão. Quem só pode ver enxerga o status, sem botões.',
                  },
                  {
                    titulo: 'Desconectar revoga no Google',
                    texto:
                      'O acesso é cancelado também lá. Os arquivos já gravados continuam no Drive do escritório.',
                  },
                ].map((item) => (
                  <div
                    key={item.titulo}
                    className="min-w-0 rounded-[14px] border border-[#eef2f8] bg-[#f9fbfe] px-3.5 py-3"
                  >
                    <p className="flex items-start gap-2 text-[13px] font-bold text-[#16263f]">
                      <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-[#2563eb]" aria-hidden="true" />
                      <span className="min-w-0 break-words">{item.titulo}</span>
                    </p>
                    <p className="mt-1.5 text-[12px] leading-relaxed text-[#6f83a0]">{item.texto}</p>
                  </div>
                ))}
              </div>
              <p className="mt-4 text-[12px] leading-relaxed text-[#9aabc2]">
                Fora desta integração: Gmail e Agenda do Google não fazem parte do InoveJuris
                hoje e não usam esta conta. Se um dia entrarem, pedem permissão separada, aqui
                nesta tela.
              </p>
            </div>
          </div>

          {/* Histórico — só administrador */}
          {ehAdmin && (
            <div className={CARTAO}>
              <FileteGradiente />
              <div className="px-4 py-4 sm:px-6 sm:py-5">
                <p className={ROTULO}>Histórico desta conexão</p>
                <p className="mt-1 text-[13px] text-[#6f83a0]">
                  Auditoria visível só para quem administra o escritório.
                </p>
                {estado.history.length ? (
                  <ul className="mt-4 space-y-3">
                    {estado.history.map((evento) => (
                      <li key={evento.id} className="flex items-start gap-3">
                        <span className="grid h-8 w-8 shrink-0 place-items-center rounded-[10px] bg-[#edf5ff] text-[#2563eb]">
                          <History className="h-4 w-4" aria-hidden="true" />
                        </span>
                        <div className="min-w-0 flex-1">
                          <p className="break-words text-[13px] font-semibold text-[#16263f]">
                            {evento.label}
                          </p>
                          {(evento.detail || evento.actor) && (
                            <p className="mt-0.5 break-words text-[12px] text-[#6f83a0]">
                              {[evento.detail, evento.actor ? `por ${evento.actor}` : null]
                                .filter(Boolean)
                                .join(' · ')}
                            </p>
                          )}
                        </div>
                        <time className="shrink-0 text-right text-[11px] font-semibold text-[#9aabc2]">
                          {formatarData(evento.at)}
                        </time>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <div className="mt-4 flex flex-col items-center gap-2 rounded-[14px] border border-dashed border-[#c9d8ef] bg-[#f6faff] px-4 py-6 text-center">
                    <History className="h-5 w-5 text-[#2563eb]" aria-hidden="true" />
                    <p className="text-[13px] font-semibold text-[#16263f]">
                      Nenhum evento registrado ainda
                    </p>
                    <p className="max-w-sm text-[12px] leading-relaxed text-[#6f83a0]">
                      Conectar, testar, trocar de conta e desconectar aparecem aqui, com quem
                      fez e quando.
                    </p>
                  </div>
                )}
              </div>
            </div>
          )}
        </>
      ) : null}

      {/* Confirmar desconectar */}
      <Modal
        isOpen={confirmarDesconectar}
        onClose={() => setConfirmarDesconectar(false)}
        title="Desconectar conta Google?"
        className="max-w-lg"
      >
        <div className="space-y-4">
          <p className="break-words text-sm leading-relaxed text-[#556a80]">
            A conta{' '}
            <strong className="break-all text-[#16263f]">
              {estado?.email ?? 'Google conectada'}
            </strong>{' '}
            será desconectada deste escritório e o acesso do InoveJuris será{' '}
            <strong className="text-[#16263f]">revogado também no Google</strong>.
          </p>
          <ul className="space-y-2 text-[13px] leading-relaxed text-[#6f83a0]">
            <li className="flex gap-2">
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[#2563eb]" aria-hidden="true" />
              Os arquivos já gravados continuam no Drive dessa conta.
            </li>
            <li className="flex gap-2">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-500" aria-hidden="true" />
              Acervo, Documentos e Backup ficam pausados até conectar uma conta de novo.
            </li>
          </ul>
          <div className="flex flex-col-reverse gap-2 pt-1 min-[480px]:flex-row min-[480px]:justify-end">
            <button
              type="button"
              disabled={acao !== null}
              onClick={() => setConfirmarDesconectar(false)}
              className={`${BTN_SECONDARY} ${TOQUE} w-full min-[480px]:w-auto`}
            >
              Cancelar
            </button>
            <button
              type="button"
              disabled={acao !== null}
              onClick={() => void desconectar()}
              className={`${BTN_DANGER} ${TOQUE} w-full min-[480px]:w-auto`}
            >
              {acao === 'desconectar' ? (
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              ) : (
                <Unplug className="h-4 w-4" aria-hidden="true" />
              )}
              Desconectar e revogar
            </button>
          </div>
        </div>
      </Modal>

      {/* Confirmar trocar conta */}
      <Modal
        isOpen={confirmarTrocar}
        onClose={() => setConfirmarTrocar(false)}
        title="Trocar conta Google?"
        className="max-w-lg"
      >
        <div className="space-y-4">
          <p className="break-words text-sm leading-relaxed text-[#556a80]">
            Você vai para a tela do Google escolher outra conta no lugar de{' '}
            <strong className="break-all text-[#16263f]">
              {estado?.email ?? 'conta atual'}
            </strong>
            . As pastas do Acervo e do Backup passam a ser as da nova conta.
          </p>
          <p className="text-[13px] leading-relaxed text-[#6f83a0]">
            Os arquivos já gravados continuam na conta antiga. Nada é apagado nem movido
            nesta troca.
          </p>
          <div className="flex flex-col-reverse gap-2 pt-1 min-[480px]:flex-row min-[480px]:justify-end">
            <button
              type="button"
              disabled={acao !== null}
              onClick={() => setConfirmarTrocar(false)}
              className={`${BTN_SECONDARY} ${TOQUE} w-full min-[480px]:w-auto`}
            >
              Cancelar
            </button>
            <button
              type="button"
              disabled={acao !== null}
              onClick={() => {
                setConfirmarTrocar(false);
                void irParaGoogle();
              }}
              className={`${BTN_PRIMARY} ${TOQUE} w-full min-[480px]:w-auto`}
            >
              <RefreshCw className="h-4 w-4" aria-hidden="true" />
              Ir para o Google
            </button>
          </div>
        </div>
      </Modal>

      {/* Alterar pasta */}
      <Modal
        isOpen={pastaEditando !== null}
        onClose={() => setPastaEditando(null)}
        title={pastaEditandoMeta ? `Alterar pasta — ${pastaEditandoMeta.titulo}` : 'Alterar pasta'}
        className="max-w-lg"
      >
        {pastaEditandoMeta && (
          <div className="space-y-4">
            <p className="text-sm leading-relaxed text-[#556a80]">
              Escolha onde {pastaEditandoMeta.kind === 'acervo' ? 'o Acervo' : 'o Backup'}{' '}
              grava na conta {estado?.email ?? 'Google conectada'}.
            </p>

            <button
              type="button"
              disabled={acao !== null}
              onClick={() =>
                void salvarPasta(pastaEditandoMeta.kind, {
                    action: 'ensure-default',
                    kind: pastaEditandoMeta.kind,
                  })
              }
              className={`${BTN_OUTLINE} ${TOQUE} w-full justify-start text-left`}
            >
              <FolderOpen className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span className="min-w-0">
                <span className="block font-bold">Usar pasta padrão InoveJuris</span>
                <span className="block break-words text-[12px] font-normal text-[#6f83a0]">
                  {pastaEditandoMeta.padrao}
                </span>
              </span>
            </button>

            <div className="border-t border-[#eef2f8] pt-4">
              <p className={ROTULO}>Ou usar outra pasta</p>
              {carregandoOpcoes ? (
                <p className="mt-3 flex items-center gap-2 text-[13px] text-[#6f83a0]" role="status">
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                  Buscando pastas da conta…
                </p>
              ) : opcoesPasta.length ? (
                <div className="mt-3 space-y-2" role="radiogroup" aria-label="Pastas da conta">
                  {opcoesPasta.map((opcao) => (
                    <label
                      key={opcao.id}
                      className={`flex min-h-[44px] cursor-pointer items-center gap-3 rounded-[14px] border px-3.5 py-2.5 transition ${
                        pastaEscolhida === opcao.id
                          ? 'border-blue-300 bg-[#edf5ff]'
                          : 'border-[#e3e8f2] bg-white hover:bg-[#f6faff]'
                      }`}
                    >
                      <input
                        type="radio"
                        name="pasta-google"
                        value={opcao.id}
                        checked={pastaEscolhida === opcao.id}
                        onChange={() => setPastaEscolhida(opcao.id)}
                        className="h-4 w-4 shrink-0 accent-blue-600"
                      />
                      <span className="min-w-0 flex-1">
                        <span className="block break-words text-sm font-semibold text-[#16263f]">
                          {opcao.name}
                        </span>
                        {opcao.path && (
                          <span className="block break-words text-[12px] text-[#6f83a0]">
                            {opcao.path}
                          </span>
                        )}
                      </span>
                    </label>
                  ))}
                </div>
              ) : (
                <div className="mt-3">
                  <label
                    htmlFor="pasta-google-manual"
                    className="block text-[13px] font-semibold text-[#16263f]"
                  >
                    Link ou código da pasta no Drive
                  </label>
                  <input
                    id="pasta-google-manual"
                    type="text"
                    value={pastaManual}
                    onChange={(e) => setPastaManual(e.target.value)}
                    placeholder="Cole o link da pasta aberta no Drive"
                    autoComplete="off"
                    className="mt-1.5 block min-h-[44px] w-full min-w-0 rounded-xl border border-[#e3e8f2] bg-white px-3 py-2.5 text-sm text-[#16263f] shadow-[0_2px_8px_rgba(20,35,70,0.04)] transition placeholder:text-[#9aabc2] focus:border-blue-400 focus:outline-none focus:ring-4 focus:ring-blue-500/10"
                  />
                  <p className="mt-1.5 text-[12px] leading-relaxed text-[#9aabc2]">
                    A pasta precisa estar na conta conectada. Se o InoveJuris não enxergar a
                    pasta, o servidor avisa e nada muda.
                  </p>
                </div>
              )}
            </div>

            <div className="flex flex-col-reverse gap-2 pt-1 min-[480px]:flex-row min-[480px]:justify-end">
              <button
                type="button"
                disabled={acao !== null}
                onClick={() => setPastaEditando(null)}
                className={`${BTN_SECONDARY} ${TOQUE} w-full min-[480px]:w-auto`}
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={
                  acao !== null ||
                  (opcoesPasta.length ? !pastaEscolhida : !pastaManual.trim())
                }
                onClick={() =>
                  void salvarPasta(pastaEditandoMeta.kind, {
                    [pastaEditandoMeta.kind === 'acervo' ? 'acervoFolderId' : 'backupFolderId']:
                      opcoesPasta.length ? pastaEscolhida : pastaManual.trim(),
                  })
                }
                className={`${BTN_PRIMARY} ${TOQUE} w-full min-[480px]:w-auto`}
              >
                {acao === `pasta-${pastaEditandoMeta.kind}` ? (
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                ) : null}
                Salvar pasta
              </button>
            </div>
          </div>
        )}
      </Modal>
    </section>
  );
}
