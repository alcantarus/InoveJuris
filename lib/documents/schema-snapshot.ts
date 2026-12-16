// Snapshot das colunas reais do banco (information_schema.columns), gerado em
// 15/12/2026 a partir do ambiente de producao.
//
// Regenerar quando o schema mudar:
//   select table_name, json_agg(column_name order by ordinal_position)
//   from information_schema.columns
//   where table_schema = 'public'
//     and table_name in ('clients','processes','contracts','products','law_areas','lawyers','users')
//   group by table_name;
//
// O teste tests/documents/catalog.test.ts falha se o catalogo apontar para uma
// coluna que nao exista aqui. Isso impede prometer campo que o banco nao tem.

export const SCHEMA_COLUMNS: Record<string, readonly string[]> = {
  clients: [
    'id', 'name', 'email', 'phone', 'address', 'addressNumber', 'addressComplement',
    'neighborhood', 'city', 'uf', 'cep', 'status', 'type', 'document', 'inssPassword',
    'civilStatus', 'nationality', 'profession', 'birthDate', 'pisNisNit', 'contractSigned',
    'proxySigned', 'isMinor', 'legalRepresentative', 'created_by', 'updated_by', 'created_at',
    'environment', 'lgpd_consent', 'lgpd_consent_date', 'lgpd_source', 'tags',
    'last_contact_at', 'next_follow_up_at', 'organization_id', 'area_visibility_mode',
  ],
  contracts: [
    'id', 'client_id', 'product_id', 'product', 'lawArea', 'status', 'launchDate', 'contractDate',
    'processNumber', 'contractValue', 'paymentMethod', 'installmentsCount', 'isProBono',
    'isFinanced', 'contractSigned', 'proxySigned', 'inssProtocol', 'gpsGenerated', 'gpsPaid',
    'inssDeferred', 'childbirthDate', 'indicator_id', 'commissionPercent', 'commissionValue',
    'commissionPaid', 'amountReceivable', 'amountReceived', 'observations', 'environment',
    'created_by', 'updated_by', 'created_at', 'lawyer_id', 'base_comissao', 'gps_forecast_date',
    'gps_payment_date', 'gps_value', 'has_gps_control', 'rn_birth_date', 'rn_name', 'rn_sex',
    'gps_paid_value', 'gps_generated_status', 'organization_id', 'inssNB',
  ],
  law_areas: [
    'id', 'name', 'created_by', 'updated_by', 'created_at', 'environment',
    'organization_id', 'catalog_area_id', 'is_enabled',
  ],
  lawyers: [
    'id', 'user_id', 'oab_number', 'specialty', 'color_code', 'is_partner', 'environment',
    'created_at', 'updated_at', 'name', 'organization_id', 'uf_oab',
  ],
  processes: [
    'id', 'number', 'court', 'priority', 'client', 'type', 'status', 'last_update',
    'deadline_date', 'history', 'created_by', 'updated_by', 'created_at', 'environment',
    'lawyer_id', 'kanban_column_id', 'kanban_order', 'client_id', 'organization_id',
    'case_value', 'internal_notes', 'risk_assessment', 'tags', 'phase', 'comarca',
    'tribunal', 'distribution_date', 'source', 'parties', 'secret_justice',
  ],
  products: [
    'id', 'name', 'law_area_id', 'created_by', 'updated_by', 'created_at', 'environment',
    'organization_id',
  ],
  users: [
    'id', 'name', 'email', 'password', 'expiration_date', 'created_by', 'updated_by',
    'created_at', 'environment', 'is_superadmin', 'auth_id', 'organization_id',
    'mfa_required', 'mfa_enabled', 'mfa_secret', 'mfa_confirmed_at',
    'max_concurrent_sessions', 'is_shared_account',
  ],
}
