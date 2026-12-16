import { redirect } from 'next/navigation'
// Indicadores viraram a aba Indicadores de Parceiros. O portal público do
// indicador (/portal/indicador/[token]) não é tocado por este redirect.
export default function IndicadoresRedirect() { redirect('/clientes?papel=indicador') }
