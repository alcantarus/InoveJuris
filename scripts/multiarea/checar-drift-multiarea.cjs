#!/usr/bin/env node
// Checagem de drift da fundacao multiarea: SOMENTE METADADOS E DEFINICOES.
// Expectativas refletem o estado ATUAL pos-003 (codigos trabalho/nautico).
// Nao le dados de clientes, sessoes, credenciais ou clients.inssPassword.
// Uso: node scripts/multiarea/checar-drift-multiarea.cjs
// Requer DATABASE_URL (ambiente ou .env.local) e o pacote pg (npm ci).
// Opcional: PGSSLROOTCERT=/caminho/supabase-ca.crt para validar o certificado.
const fs = require('fs');
const path = require('path');

function carregarEnvLocal() {
  const arquivo = path.resolve(__dirname, '../../.env.local');
  if (!fs.existsSync(arquivo)) return;
  for (const linha of fs.readFileSync(arquivo, 'utf8').split(/\r?\n/)) {
    const m = linha.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/);
    if (!m || m[1] in process.env) continue;
    let v = m[2].trim();
    if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) v = v.slice(1, -1);
    process.env[m[1]] = v;
  }
}

const PROD = 'eaf29983-1998-40a4-bd07-03ea09b4adfa';
const DEMO = 'cf4c416b-f28b-4c1e-b4dc-a5f723f09ecd';
const NOVE = [
  'organization_member_area_access', 'organization_member_area_grants', 'client_area_visibility',
  'client_area_profiles', 'client_area_field_definitions', 'client_area_field_groups',
  'client_area_field_values', 'client_area_credentials', 'client_area_field_audit'
];
const DEZ = ['legal_area_catalog', ...NOVE];
const ESPERADO = {
  colunas: [
    { tabela: 'law_areas', coluna: 'is_enabled', anulavel: 'NO', default: 'true' },
    { tabela: 'law_areas', coluna: 'catalog_area_id', anulavel: 'YES', default: null },
    { tabela: 'clients', coluna: 'area_visibility_mode', anulavel: 'NO', default: "'all_areas'::text" }
  ],
  indices: [
    'clients_id_org_env_uq', 'law_areas_id_org_env_uq', 'user_organizations_id_org_uq',
    'law_areas_catalog_scope_uq', 'lac_code_uq', 'lac_name_normalized_uq', 'lac_active_order_idx',
    'omag_area_idx', 'cav_area_idx', 'cap_scope_idx', 'cad_scope_state_idx', 'cafg_profile_group_idx',
    'cafv_single_or_multi_order_uq', 'cafv_group_field_order_uq', 'cafv_field_number_idx',
    'cafv_field_date_idx', 'cafv_field_text_idx', 'cafv_text_trgm_idx', 'caf_audit_area_time_idx',
    'caf_audit_profile_time_idx', 'caf_audit_definition_time_idx'
  ],
  funcoes: [
    { nome: 'app_enforce_enabled_area_link', args: '', md5: '63e4813c15f4823f9f6cd0331b36db70', secdef: true, config: ['search_path=pg_catalog, public'], anon: false, auth: false, svc: false },
    { nome: 'legal_area_catalog_keep_identity', args: '', md5: 'bb08a361e8926c06034fb1859cb37b5b', secdef: false, config: ['search_path=pg_catalog'], anon: false, auth: false, svc: false },
    { nome: 'app_replace_client_area_fields', args: 'p_session_id uuid, p_client_id bigint, p_law_area_id bigint, p_field_payload jsonb', md5: 'ed85d71bbfab16f226ebb59b08354855', secdef: true, config: ['search_path=pg_catalog, public, extensions'], anon: false, auth: false, svc: true }
  ],
  triggers: [
    { nome: 'lac_identity_immutable_trg', tabela: 'legal_area_catalog' },
    { nome: 'omag_enabled_area_trg', tabela: 'organization_member_area_grants' },
    { nome: 'cav_enabled_area_trg', tabela: 'client_area_visibility' }
  ],
  catalogo: {
    ambiental: ['Ambiental', 10], bancario: ['Bancário', 20], civel: ['Cível', 30],
    correspondencia_juridica: ['Correspondência Jurídica', 40], familia: ['Família', 70],
    imobiliario: ['Imobiliário', 80], nautico: ['Náutico', 50], penal: ['Penal', 90],
    previdenciario: ['Previdenciário', 100], registral_notarial: ['Registral e Notarial', 110],
    trabalho: ['Trabalho', 60], transito: ['Trânsito', 120]
  },
  vinculos: {
    1: ['Previdenciário', 'production', PROD, 'previdenciario'],
    2: ['Civil', 'production', PROD, 'civel'],
    3: ['Trabalho', 'production', PROD, 'trabalho'],
    4: ['Família', 'production', PROD, 'familia'],
    5: ['Imobiliário', 'production', PROD, 'imobiliario'],
    6: ['Trânsito', 'production', PROD, 'transito'],
    14: ['Ambiental', 'production', PROD, 'ambiental'],
    15: ['Bancário', 'production', PROD, 'bancario'],
    20: ['Registral e Notarial', 'production', PROD, 'registral_notarial'],
    21: ['Correspondência Jurídica', 'production', PROD, 'correspondencia_juridica'],
    24: ['Penal', 'production', PROD, 'penal'],
    16: ['Previdenciário', 'test', DEMO, 'previdenciario'],
    17: ['Trânsito', 'test', DEMO, 'transito'],
    18: ['Bancário', 'test', DEMO, 'bancario'],
    19: ['Família', 'test', DEMO, 'familia'],
    22: ['Náutico', 'test', DEMO, 'nautico'],
    23: ['Penal', 'test', DEMO, 'penal']
  },
  contagens: {
    constraintsNove: 80, indicesDez: 33, rlsDez: 10, policiesCatalogo: 1,
    policiesNove: 0, grantsAnonAuthNove: 0, grantsSvcNove: 8,
    grantsSvcNaoSelectNove: 0, grantsPublicDez: 0
  }
};

async function main() {
  carregarEnvLocal();
  if (!process.env.DATABASE_URL) {
    console.error('DATABASE_URL ausente: defina no ambiente ou em .env.local.');
    process.exit(2);
  }
  let pg;
  try { pg = require('pg'); } catch (_) {
    console.error('Pacote pg indisponivel: rode npm ci neste checkout.');
    process.exit(2);
  }
  const opcoes = { connectionString: process.env.DATABASE_URL, connectionTimeoutMillis: 10000, application_name: 'ij_multiarea_drift' };
  if (process.env.PGSSLROOTCERT) {
    opcoes.ssl = { ca: fs.readFileSync(process.env.PGSSLROOTCERT), rejectUnauthorized: true };
  }
  const c = new pg.Client(opcoes);
  c.on('error', () => {});
  await c.connect();
  const divergencias = [];
  const falta = (msg, extra) => divergencias.push(extra === undefined ? msg : msg + ' :: ' + JSON.stringify(extra));
  try {
    await c.query('BEGIN READ ONLY');
    const amb = (await c.query(`SELECT current_database() AS banco,
      current_setting('server_version_num')::int AS versao`)).rows[0];
    if (amb.banco !== 'postgres' || amb.versao !== 170006) falta('ambiente inesperado', amb);

    const marcas = NOVE.map(() => '?').join(',');
    const t = (await c.query(`SELECT c.relname, c.relrowsecurity FROM pg_class c
      JOIN pg_namespace n ON n.oid=c.relnamespace
      WHERE n.nspname='public' AND c.relkind='r' AND c.relname = ANY($1)`, [DEZ])).rows;
    for (const nome of DEZ) {
      const r = t.find((x) => x.relname === nome);
      if (!r) falta('tabela ausente', nome);
      else if (!r.relrowsecurity) falta('RLS desligada', nome);
    }

    const idx = (await c.query(`SELECT ic.relname, i.indisvalid FROM pg_index i
      JOIN pg_class ic ON ic.oid=i.indexrelid JOIN pg_class c ON c.oid=i.indrelid
      JOIN pg_namespace n ON n.oid=c.relnamespace
      WHERE n.nspname='public' AND ic.relname = ANY($1)`, [ESPERADO.indices])).rows;
    for (const nome of ESPERADO.indices) {
      const r = idx.find((x) => x.relname === nome);
      if (!r) falta('indice ausente', nome);
      else if (!r.indisvalid) falta('indice invalido', nome);
    }

    const cols = (await c.query(`SELECT table_name, column_name, is_nullable, column_default
      FROM information_schema.columns WHERE table_schema='public'
        AND table_name IN ('law_areas','clients')
        AND column_name IN ('is_enabled','catalog_area_id','area_visibility_mode')`)).rows;
    for (const e of ESPERADO.colunas) {
      const r = cols.find((x) => x.table_name === e.tabela && x.column_name === e.coluna);
      if (!r) falta('coluna ausente', e.tabela + '.' + e.coluna);
      else if (r.is_nullable !== e.anulavel || (r.column_default || null) !== e.default) {
        falta('coluna divergente', { coluna: e.tabela + '.' + e.coluna, anulavel: r.is_nullable, default: r.column_default });
      }
    }

    const fns = (await c.query(`SELECT p.proname, pg_get_function_identity_arguments(p.oid) AS args,
        md5(p.prosrc) AS md5, p.prosecdef, p.proconfig, pg_get_userbyid(p.proowner) AS owner,
        has_function_privilege('anon', p.oid, 'EXECUTE') AS anon,
        has_function_privilege('authenticated', p.oid, 'EXECUTE') AS auth,
        has_function_privilege('service_role', p.oid, 'EXECUTE') AS svc
      FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
      WHERE n.nspname='public' AND p.proname = ANY($1)`, [ESPERADO.funcoes.map((f) => f.nome)])).rows;
    for (const e of ESPERADO.funcoes) {
      const r = fns.find((x) => x.proname === e.nome);
      if (!r) { falta('funcao ausente', e.nome); continue; }
      if (r.md5 !== e.md5) falta('definicao da funcao divergente', { funcao: e.nome, md5_vivo: r.md5, md5_esperado: e.md5 });
      if (r.args !== e.args) falta('assinatura divergente', { funcao: e.nome, args: r.args });
      if (r.prosecdef !== e.secdef) falta('security definer divergente', e.nome);
      if (JSON.stringify(r.proconfig || []) !== JSON.stringify(e.config)) falta('search_path divergente', { funcao: e.nome, proconfig: r.proconfig });
      if (r.owner !== 'postgres') falta('owner divergente', { funcao: e.nome, owner: r.owner });
      if (r.anon !== e.anon || r.auth !== e.auth || r.svc !== e.svc) {
        falta('ACL de execucao divergente', { funcao: e.nome, anon: r.anon, auth: r.auth, svc: r.svc });
      }
    }

    const trg = (await c.query(`SELECT t.tgname, c.relname AS tabela, t.tgenabled
      FROM pg_trigger t JOIN pg_class c ON c.oid=t.tgrelid
      WHERE NOT t.tgisinternal AND t.tgname = ANY($1)`, [ESPERADO.triggers.map((x) => x.nome)])).rows;
    for (const e of ESPERADO.triggers) {
      const r = trg.find((x) => x.tgname === e.nome);
      if (!r) falta('trigger ausente', e.nome);
      else {
        if (r.tabela !== e.tabela) falta('trigger em tabela errada', { trigger: e.nome, tabela: r.tabela });
        if (r.tgenabled !== 'O') falta('trigger desabilitado', e.nome);
      }
    }

    const cons = (await c.query(`SELECT conname, convalidated FROM pg_constraint
      WHERE conname IN ('law_areas_catalog_area_fk','clients_area_visibility_mode_ck','lac_deactivation_ck')`)).rows;
    for (const nome of ['law_areas_catalog_area_fk', 'clients_area_visibility_mode_ck', 'lac_deactivation_ck']) {
      const r = cons.find((x) => x.conname === nome);
      if (!r) falta('constraint ausente', nome);
      else if (!r.convalidated) falta('constraint nao validada', nome);
    }

    const cont = (await c.query(`SELECT
      (SELECT count(*)::int FROM pg_constraint con JOIN pg_class c ON c.oid=con.conrelid
        JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relname = ANY($1)) AS constraints_nove,
      (SELECT count(*)::int FROM pg_index i JOIN pg_class c ON c.oid=i.indrelid
        JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relname = ANY($2)) AS indices_dez,
      (SELECT count(*)::int FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
        WHERE n.nspname='public' AND c.relkind='r' AND c.relname = ANY($2) AND c.relrowsecurity) AS rls_dez,
      (SELECT count(*)::int FROM pg_policies WHERE schemaname='public' AND tablename='legal_area_catalog') AS policies_catalogo,
      (SELECT count(*)::int FROM pg_policies WHERE schemaname='public' AND tablename = ANY($1)) AS policies_nove,
      (SELECT count(*)::int FROM information_schema.role_table_grants
        WHERE table_schema='public' AND table_name = ANY($1) AND grantee IN ('anon','authenticated')) AS grants_anon_auth_nove,
      (SELECT count(*)::int FROM information_schema.role_table_grants
        WHERE table_schema='public' AND table_name = ANY($1) AND grantee='service_role') AS grants_svc_nove,
      (SELECT count(*)::int FROM information_schema.role_table_grants
        WHERE table_schema='public' AND table_name = ANY($1) AND grantee='service_role' AND privilege_type<>'SELECT') AS grants_svc_nao_select_nove,
      (SELECT count(*)::int FROM information_schema.role_table_grants
        WHERE table_schema='public' AND table_name = ANY($2) AND grantee='PUBLIC') AS grants_public_dez`, [NOVE, DEZ])).rows[0];
    const pares = {
      constraintsNove: 'constraints_nove', indicesDez: 'indices_dez', rlsDez: 'rls_dez',
      policiesCatalogo: 'policies_catalogo', policiesNove: 'policies_nove',
      grantsAnonAuthNove: 'grants_anon_auth_nove', grantsSvcNove: 'grants_svc_nove',
      grantsSvcNaoSelectNove: 'grants_svc_nao_select_nove', grantsPublicDez: 'grants_public_dez'
    };
    for (const [chave, coluna] of Object.entries(pares)) {
      if (Number(cont[coluna]) !== ESPERADO.contagens[chave]) {
        falta('contagem divergente', { metrica: chave, vivo: Number(cont[coluna]), esperado: ESPERADO.contagens[chave] });
      }
    }

    const aclCat = (await c.query(`SELECT grantee, string_agg(privilege_type, ',' ORDER BY privilege_type) AS privilegios
      FROM information_schema.role_table_grants
      WHERE table_schema='public' AND table_name='legal_area_catalog' AND grantee IN ('anon','authenticated','service_role')
      GROUP BY grantee ORDER BY grantee`)).rows;
    const aclMapa = {};
    for (const r of aclCat) aclMapa[r.grantee] = r.privilegios;
    if (aclMapa.authenticated !== 'SELECT' || aclMapa.service_role !== 'SELECT' || aclMapa.anon !== undefined) {
      falta('ACL do catalogo divergente', aclMapa);
    }

    const cat = (await c.query(`SELECT code, name, display_order, state FROM public.legal_area_catalog ORDER BY code`)).rows;
    if (cat.length !== 12) falta('catalogo com quantidade divergente', cat.length);
    for (const [code, [nome, ordem]] of Object.entries(ESPERADO.catalogo)) {
      const r = cat.find((x) => x.code === code);
      if (!r) falta('item do catalogo ausente', code);
      else if (r.name !== nome || Number(r.display_order) !== ordem || r.state !== 'active') {
        falta('item do catalogo divergente', { code, name: r.name, ordem: Number(r.display_order), state: r.state });
      }
    }
    const fora = cat.filter((x) => !(x.code in ESPERADO.catalogo)).map((x) => x.code);
    if (fora.length) falta('itens fora da fotografia', fora);

    const vin = (await c.query(`SELECT la.id::text AS id, la.name, la.environment, la.organization_id::text AS org, c.code
      FROM public.law_areas la JOIN public.legal_area_catalog c ON c.id = la.catalog_area_id ORDER BY la.id`)).rows;
    if (vin.length !== 17) falta('vinculos com quantidade divergente', vin.length);
    for (const [id, [nome, env, org, code]] of Object.entries(ESPERADO.vinculos)) {
      const r = vin.find((x) => x.id === id);
      if (!r) falta('area sem vinculo', id);
      else if (r.name !== nome || r.environment !== env || r.org !== org || r.code !== code) {
        falta('vinculo divergente', { id, name: r.name, environment: r.environment, code: r.code });
      }
    }

    await c.query('ROLLBACK');
  } finally {
    await c.end();
  }
  const resumo = {
    ok: divergencias.length === 0,
    banco: 'postgres (17.6)',
    verificacoes: { objetos: DEZ.length, indices: ESPERADO.indices.length, funcoes: ESPERADO.funcoes.length, triggers: ESPERADO.triggers.length, catalogo: 12, vinculos: 17 },
    divergencias
  };
  console.log(JSON.stringify(resumo, null, 2));
  if (!resumo.ok) process.exitCode = 1;
}

main().catch((e) => { console.error('FALHA_DRIFT', e.code || '', e.message); process.exitCode = 1; });
