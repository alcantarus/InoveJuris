import { redirect } from 'next/navigation'

// Rota aposentada na contenção de segurança da Fase 0 (16/12/2026).
// Era uma tela órfã (nenhum link, fora do menu e das permissões) com CRUD
// próprio de clientes: listava com select('*') — trazendo a senha do Meu INSS
// (clients.inssPassword) para o navegador — e ainda editava esse campo fora do
// Cofre auditado. O cadastro oficial é Parceiros, na rota histórica /clientes.
// A rota /clientes-v2 continua existindo só como redirecionamento, para não
// quebrar favorito/link antigo.
export default function ClientesV2Redirect() {
  redirect('/clientes')
}
