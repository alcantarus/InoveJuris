'use client'

import React, { useState, useEffect, useMemo } from 'react'
import Link from 'next/link'
import DashboardLayout from '../dashboard-layout'
import { BtnAcao } from '@/components/BtnAcao'
import {
  AlertTriangle,
  CalendarClock,
  Check,
  Clock,
  Eye,
  EyeOff,
  FileText,
  Landmark,
  LayoutGrid,
  List,
  LockKeyhole,
  Plus,
  RefreshCw,
  Scale,
  Search,
  StickyNote,
  Trash2,
  User,
  Users,
  X,
  type LucideIcon,
} from 'lucide-react'
import { usePrivacy } from '@/components/providers/PrivacyProvider'
import { ModuleHeader } from '@/components/ModuleHeader'
import { motion } from 'motion/react'
import { Modal } from '@/components/Modal'
import { supabase, isSupabaseConfigured } from '@/lib/supabase'
import { cn, formatDate, normalizeSearchText } from '@/lib/utils'
import { daysUntilDate, getNextDeadline, normalizeParties } from '@/lib/processes'
import {
  combineDeadlineDateTime,
  createDeadlineRecord,
  deleteDeadlineRecord,
  splitDeadlineDateTime,
  updateDeadlineRecord,
} from '@/lib/deadline-mutations'
import { StrategicCockpit } from '@/components/processos/StrategicCockpit'
import { ProcessTable } from '@/components/processos/ProcessTable'
import { BentoProcessGrid } from '@/components/processos/BentoProcessGrid'
import { useAuth } from '@/lib/auth'
import { CurrencyInput } from '@/components/CurrencyInput'

interface Process {
  id: number
  number: string
  client: string
  court: string
  type: string
  status: string
  last_update?: string
  priority: string
  lawyer_id?: number | null
  history?: any[]
  process_deadlines?: any[]
  risk_assessment?: string
  tags?: any
  case_value?: number
  internal_notes?: string
  phase?: string | null
  comarca?: string | null
  tribunal?: string | null
  distribution_date?: string | null
  source?: string | null
  parties?: any
  secret_justice?: boolean
}

const DEFAULT_PROCESSES: Process[] = [
  { id: 1, number: '0012345-67.2023.8.26.0100', client: 'João Silva', court: 'TJSP - 2ª Vara Cível', type: 'Cível', status: 'Em Andamento', last_update: 'Há 2 dias', priority: 'Média' },
  { id: 2, number: '0098765-43.2023.5.02.0001', client: 'Empresa Tech Ltda', court: 'TRT2 - 1ª Vara do Trabalho', type: 'Trabalhista', status: 'Audiência Designada', last_update: 'Há 5 horas', priority: 'Alta' },
  { id: 3, number: '123.456.789-0', client: 'Maria Oliveira', court: 'INSS', type: 'Aposentadoria', status: 'Em Análise', last_update: 'Há 1 dia', priority: 'Alta' },
]

// Padrão visual SYNAPSE das telas cadastrais: labels pequenas em caixa alta,
// inputs com foco azul suave e seções com ícone em gradiente azul → ciano.
const SYNAPSE_LABEL = 'mb-1.5 block text-[10px] font-bold uppercase tracking-[0.14em] text-slate-400'
const SYNAPSE_INPUT =
  'w-full rounded-xl border border-[#e3e8f2] bg-white px-3.5 py-2.5 text-sm text-slate-800 outline-none transition placeholder:text-slate-400 focus:border-blue-400 focus:ring-4 focus:ring-blue-500/10 disabled:cursor-not-allowed disabled:bg-slate-50'
const SYNAPSE_SECTION_ICON =
  'grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-gradient-to-br from-blue-600 to-cyan-500 text-white shadow-[0_8px_18px_-8px_rgba(37,99,235,.55)]'

function FormSection({
  title,
  icon: Icon,
  children,
}: {
  title: string
  icon: LucideIcon
  children: React.ReactNode
}) {
  return (
    <section className="rounded-2xl border border-[#e3e8f2] bg-white p-4">
      <div className="mb-3 flex items-center gap-2.5 border-b border-slate-100 pb-2.5">
        <span className={SYNAPSE_SECTION_ICON}>
          <Icon size={16} />
        </span>
        <h4 className="text-[11px] font-bold uppercase tracking-[0.14em] text-slate-600">{title}</h4>
      </div>
      <div className="space-y-4">{children}</div>
    </section>
  )
}

export default function ProcessosPage() {
  const { isVisible, toggleVisibility } = usePrivacy()
  const { user } = useAuth()
  const [mounted, setMounted] = useState(false)
  const [searchTerm, setSearchTerm] = useState('')
  const [processes, setProcesses] = useState<Process[]>([])
  const [lawyers, setLawyers] = useState<any[]>([])
  const [clients, setClients] = useState<any[]>([])
  const [products, setProducts] = useState<any[]>([])
  const [lawAreas, setLawAreas] = useState<any[]>([])
  const [isModalOpen, setIsModalOpen] = useState(false)
  const [modalMode, setModalMode] = useState<'judicial' | 'previdenciario'>('judicial')
  const [editingProcess, setEditingProcess] = useState<Process | null>(null)
  const [isConsulting, setIsConsulting] = useState(false)
  const [syncingProcessId, setSyncingProcessId] = useState<number | null>(null)
  const [clientSearch, setClientSearch] = useState('')
  const [isClientDropdownOpen, setIsClientDropdownOpen] = useState(false)
  const [displayMode, setDisplayMode] = useState<'table' | 'cards'>('table')
  const [areaFilter, setAreaFilter] = useState('')
  const [statusFilter, setStatusFilter] = useState('')
  const [responsibleFilter, setResponsibleFilter] = useState('')
  const [urgencyFilter, setUrgencyFilter] = useState<'all' | 'expired' | '7d'>('all')
  const [formData, setFormData] = useState({
    number: '',
    client: '',
    court: '',
    type: 'Cível',
    status: 'Em Andamento',
    priority: 'Média',
    risk_assessment: 'Possível',
    tags: [] as string[],
    case_value: 0,
    internal_notes: '',
    lawyer_id: null as number | null,
    phase: '',
    comarca: '',
    tribunal: '',
    distribution_date: '',
    source: 'Manual',
    parties: '',
    secret_justice: false,
    history: [] as any[],
    deadlines: [] as any[]
  })

  const fetchProcesses = async () => {
    if (!isSupabaseConfigured) {
      setMounted(true)
      return
    }

    const { data, error } = await supabase
      .from('processes')
      .select('*, process_deadlines(*)')
      .order('created_at', { ascending: false })
    
    if (error) {
      console.error('Error fetching processes:', error.message || error)
    }

    const { data: contractsData, error: contractsError } = await supabase
      .from('contracts')
      .select('processNumber, client_id')
    
    if (contractsError) {
      console.error('Error fetching contracts:', contractsError.message || contractsError)
    }

    const { data: clientsData, error: clientsError } = await supabase
      .from('clients')
      .select('id, name')
      .order('name')
    
    if (clientsError) {
      console.error('Error fetching clients:', clientsError.message || clientsError)
    }

    const { data: lawyersData, error: lawyersError } = await supabase
      .from('lawyers')
      .select('id, user_id, name, users:user_id(name)')
    
    if (lawyersError) {
      console.error('Error fetching lawyers:', lawyersError.message || lawyersError)
    } else {
      setLawyers(lawyersData || [])
    }

    // Enrich processes with real client name if linked via contract
    const enrichedProcesses = (data || []).map((p: any) => {
      const contract = (contractsData || []).find((c: any) => c.processNumber === p.number);
      const client = contract ? (clientsData || []).find((cl: any) => cl.id === contract.client_id) : null;
      return {
        ...p,
        client: client ? client.name : p.client,
        tags: Array.isArray(p.tags) 
          ? p.tags 
          : (typeof p.tags === 'string' ? (p.tags as string).split(',').map(t => t.trim()) : [])
      };
    });

    setProcesses(enrichedProcesses)
    setClients(clientsData || [])

    const { data: productsData, error: productsError } = await supabase
      .from('products')
      .select('id, name, law_area_id')
    
    if (productsError) {
      console.error('Error fetching products:', productsError.message || productsError)
    } else {
      setProducts(productsData || [])
    }

    const { data: lawAreasData, error: lawAreasError } = await supabase
      .from('law_areas')
      .select('id, name')
    
    if (lawAreasError) {
      console.error('Error fetching law areas:', lawAreasError.message || lawAreasError)
    } else {
      setLawAreas(lawAreasData || [])
    }

    setMounted(true)
  }

  const createNotification = async (title: string, message: string, type: string = 'info') => {
    if (!isSupabaseConfigured || !user?.id) return
    
    try {
      const { error } = await supabase
        .from('notifications')
        .insert([{
          title,
          message,
          type,
          user_id: user.id,
          read: false
        }])
      
      if (error) {
        console.error('Error creating notification:', error.message || error)
      }
    } catch (err) {
      console.error('Failed to create notification:', err)
    }
  }

  useEffect(() => {
    fetchProcesses()
  }, [])

  // "Próximo prazo" na carteira acompanha edições feitas em /prazos ou no detalhe.
  useEffect(() => {
    const channel = supabase
      .channel('processos-deadlines-realtime')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'process_deadlines' }, () => { fetchProcesses() })
      .subscribe()
    return () => { supabase.removeChannel(channel) }
  }, [])

  const handleOpenModal = (mode: 'judicial' | 'previdenciario' = 'judicial', process?: Process) => {
    setModalMode(mode)
    
    const previdenciarioLawArea = lawAreas.find(la => la.name === 'Previdenciário');
    const previdenciarioProducts = products.filter(p => p.law_area_id === previdenciarioLawArea?.id);
    const defaultProduct = previdenciarioProducts.length > 0 ? previdenciarioProducts[0].name : '';

    if (process) {
      setEditingProcess(process)
      setFormData({
        number: process.number || '',
        client: process.client || '',
        court: process.court || '',
        type: process.type || (mode === 'previdenciario' ? defaultProduct : 'Cível'),
        status: process.status || (mode === 'previdenciario' ? 'Em Análise' : 'Em Andamento'),
        priority: process.priority || 'Média',
        risk_assessment: process.risk_assessment || 'Possível',
        tags: Array.isArray(process.tags) 
          ? process.tags 
          : (typeof process.tags === 'string' ? (process.tags as string).split(',').map(t => t.trim()) : []),
        case_value: process.case_value || 0,
        internal_notes: process.internal_notes || '',
        lawyer_id: process.lawyer_id || null,
        phase: process.phase || '',
        comarca: process.comarca || '',
        tribunal: process.tribunal || '',
        distribution_date: process.distribution_date ? String(process.distribution_date).slice(0, 10) : '',
        source: process.source || 'Manual',
        parties: normalizeParties(process.parties).map(p => [p.name, p.role, p.type].filter(Boolean).join(' | ')).join('\n'),
        secret_justice: process.secret_justice === true,
        history: process.history || [],
        deadlines: process.process_deadlines?.map(d => ({
          ...d,
          deadline_time: d.deadline_date?.includes('T') ? d.deadline_date.split('T')[1].substring(0, 5) : undefined,
          deadline_date: d.deadline_date?.includes('T') ? d.deadline_date.split('T')[0] : d.deadline_date
        })) || []
      })
    } else {
      setEditingProcess(null)
      setFormData({
        number: '',
        client: '',
        court: mode === 'previdenciario' ? 'INSS' : '',
        type: mode === 'previdenciario' ? defaultProduct : 'Cível',
        status: mode === 'previdenciario' ? 'Em Análise' : 'Em Andamento',
        priority: 'Média',
        risk_assessment: 'Possível',
        tags: [],
        case_value: 0,
        internal_notes: '',
        lawyer_id: null,
        phase: '',
        comarca: '',
        tribunal: '',
        distribution_date: '',
        source: 'Manual',
        parties: '',
        secret_justice: false,
        history: [],
        deadlines: []
      })
    }
    setClientSearch('')
    setIsClientDropdownOpen(false)
    setIsModalOpen(true)
  }

  const handleConsult = async () => {
    if (!formData.number) {
      alert('Informe o número do processo para consultar.')
      return
    }

    setIsConsulting(true)
    try {
      const response = await fetch('/api/process-consultation', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ processNumber: formData.number })
      })

      const data = await response.json()
      if (data.success) {
        setFormData(prev => ({
          ...prev,
          court: data.court || prev.court,
          status: data.status || prev.status,
          history: data.history || prev.history
        }))
        alert('Consulta realizada com sucesso! Dados e histórico atualizados.')
      } else {
        alert(data.error || 'Erro ao consultar processo.')
      }
    } catch (error) {
      console.error('Error consulting process:', error)
      alert('Erro na comunicação com a API de consulta.')
    } finally {
      setIsConsulting(false)
    }
  }

  const handleSyncProcess = async (proc: Process) => {
    if (!proc.number) return
    
    setSyncingProcessId(proc.id)
    try {
      const response = await fetch('/api/process-sync', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          process_id: proc.id,
          process_number: proc.number
        })
      })

      const data = await response.json()
      if (data.success) {
        alert(`Processo ${proc.number} sincronizado: ${data.movements} andamento(s) atualizado(s).`)
        fetchProcesses()
      } else {
        alert(`Erro ao sincronizar processo: ${data.error || 'Erro desconhecido'}`)
      }
    } catch (error) {
      console.error('Error syncing process:', error)
      alert('Erro na comunicação com a API de sincronização. Verifique sua conexão ou tente novamente mais tarde.')
    } finally {
      setSyncingProcessId(null)
    }
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()

    if (!formData.client) {
      alert('Por favor, selecione um cliente.')
      return
    }
    
    const historyToSave = formData.history

    const processData = {
      number: formData.number,
      client: formData.client,
      court: modalMode === 'previdenciario' ? 'INSS' : formData.court,
      type: formData.type,
      status: formData.status,
      priority: formData.priority,
      risk_assessment: formData.risk_assessment,
      tags: formData.tags,
      case_value: formData.case_value,
      internal_notes: formData.internal_notes,
      lawyer_id: formData.lawyer_id || null,
      phase: formData.phase || null,
      comarca: formData.comarca || null,
      tribunal: formData.tribunal || null,
      distribution_date: formData.distribution_date || null,
      source: formData.source || 'Manual',
      secret_justice: formData.secret_justice,
      parties: formData.parties
        .split('\n')
        .map(line => line.trim())
        .filter(Boolean)
        .map(line => {
          const [name, role, type] = line.split('|').map(part => part?.trim() || '')
          return { name, role: role || 'Parte', type }
        }),
      history: historyToSave.length > 0 ? historyToSave : (editingProcess?.history || []),
      last_update: new Date().toISOString(),
      updated_by: user?.id || null
    }

    if (editingProcess) {
      const { error } = await supabase
        .from('processes')
        .update(processData)
        .eq('id', editingProcess.id)
      
      if (error) {
        console.error('Error updating process:', error)
        alert(`Erro ao atualizar processo: ${error.message || 'Erro desconhecido'}`)
      } else {
        // Sincronização não destrutiva: preserva id, vínculos, memória de
        // cálculo e histórico dos prazos que já existem.
        try {
          const original = Array.isArray(editingProcess.process_deadlines) ? editingProcess.process_deadlines : []
          const keptIds = new Set(formData.deadlines.filter(d => d.id != null).map(d => Number(d.id)))

          for (const previous of original) {
            if (keptIds.has(Number(previous.id))) continue
            const result = await deleteDeadlineRecord(
              previous.id,
              'Prazo removido na edição do processo.',
              user?.id ?? null,
              'processos'
            )
            if (result.error) throw new Error(result.error)
          }

          for (const d of formData.deadlines) {
            const deadlineAt = combineDeadlineDateTime(d.deadline_date, d.deadline_time)

            if (d.id != null) {
              const previous = original.find((o: any) => Number(o.id) === Number(d.id))
              const before = splitDeadlineDateTime(previous?.deadline_date)
              const after = splitDeadlineDateTime(deadlineAt)
              const changed = !previous
                || before.date !== after.date
                || before.time !== after.time
                || String(previous.description || '') !== String(d.description || '')
                || String(previous.status || 'Pendente') !== String(d.status || 'Pendente')

              if (!changed) continue

              const result = await updateDeadlineRecord({
                deadline: {
                  ...previous,
                  id: d.id,
                  deadlineDate: previous?.deadline_date || deadlineAt,
                  processNumber: formData.number,
                  clientName: formData.client,
                },
                deadlineDate: deadlineAt,
                description: d.description,
                status: d.status || 'Pendente',
                responsibleId: previous?.responsible_id ?? null,
                justification: d.justification || 'Alteração realizada na edição do processo.',
                userId: user?.id ?? null,
                source: 'processos',
              })
              if (result.error) throw new Error(result.error)
            } else {
              const result = await createDeadlineRecord({
                processId: editingProcess.id,
                deadlineDate: deadlineAt,
                description: d.description,
                responsibleId: d.responsible_id ?? null,
                businessDays: d.business_days ?? null,
                calculationMemory: d.calculation_memory ?? null,
                userId: user?.id ?? null,
                source: 'processos',
              })
              if (result.error) throw new Error(result.error)
            }
          }

          const updated = processes.map(p => p.id === editingProcess.id ? { ...p, ...processData } : p)
          setProcesses(updated)
          setIsModalOpen(false)
          fetchProcesses()
        } catch (deadlineError: any) {
          alert(`Erro ao sincronizar os prazos: ${deadlineError?.message || 'Erro desconhecido'}`)
        }
      }
    } else {
      (processData as any).created_by = user?.id || null
      const { data, error } = await supabase
        .from('processes')
        .insert([processData])
        .select()
      
      if (error) {
        console.error('Error creating process:', error)
        if (error.code === '23505') {
          alert('Este número de processo já está cadastrado no sistema.')
        } else {
          alert(`Erro ao criar processo: ${error.message || 'Erro desconhecido'}`)
        }
      } else {
        if (data && data.length > 0) {
          const newProcessId = data[0].id
          
          // Insert deadlines using the same transactional path as the other modules.
          if (formData.deadlines.length > 0) {
            for (const d of formData.deadlines) {
              const deadlineAt = combineDeadlineDateTime(d.deadline_date, d.deadline_time)
              const result = await createDeadlineRecord({
                processId: newProcessId,
                deadlineDate: deadlineAt,
                description: d.description,
                responsibleId: d.responsible_id ?? null,
                businessDays: d.business_days ?? null,
                calculationMemory: d.calculation_memory ?? null,
                userId: user?.id ?? null,
                source: 'processos',
              })

              if (!result.error) {
                await createNotification(
                  'Novo Prazo Cadastrado',
                  `Um novo prazo "${d.description}" foi cadastrado para o processo ${formData.number} para o dia ${formatDate(d.deadline_date)}${d.deadline_time ? ` às ${d.deadline_time}` : ''}.`,
                  'warning'
                )
              }
            }
          }
          
          setProcesses([{ ...data[0] }, ...processes])
          fetchProcesses() // Refresh to get new deadlines
        }
        setIsModalOpen(false)
      }
    }
  }

  const handleDelete = async (id: number) => {
    if (confirm('Deseja excluir este processo?')) {
      const { error } = await supabase
        .from('processes')
        .delete()
        .eq('id', id)
      
      if (error) {
        console.error('Error deleting process:', error)
        alert('Erro ao excluir processo.')
      } else {
        const updated = processes.filter(p => String(p.id) !== String(id))
        setProcesses(updated)
      }
    }
  }

  const normalizedSearchTerm = useMemo(() => normalizeSearchText(searchTerm), [searchTerm])

  const lawyerById = useMemo(() => {
    const map = new Map<number, typeof lawyers[number]>()
    for (const lawyer of lawyers) {
      if (!map.has(Number(lawyer.id))) map.set(Number(lawyer.id), lawyer)
    }
    return map
  }, [lawyers])

  const responsibleByProcess = useMemo(() => {
    const map = new Map<number, string>()
    for (const process of processes) {
      if (process.lawyer_id == null) continue
      const lawyer = lawyerById.get(Number(process.lawyer_id))
      map.set(process.id, lawyer?.name || lawyer?.users?.name || '')
    }
    return map
  }, [processes, lawyerById])

  const areaOptions = useMemo(
    () => Array.from(new Set(processes.map(p => p.type).filter(Boolean))).sort((a, b) => String(a).localeCompare(String(b), 'pt-BR')),
    [processes]
  )
  const statusOptions = useMemo(
    () => Array.from(new Set(processes.map(p => p.status).filter(Boolean))).sort((a, b) => String(a).localeCompare(String(b), 'pt-BR')),
    [processes]
  )
  const responsibleOptions = useMemo(
    () => Array.from(new Set(responsibleByProcess.values())).filter(Boolean).sort((a, b) => String(a).localeCompare(String(b), 'pt-BR')),
    [responsibleByProcess]
  )

  const filteredProcesses = useMemo(() => processes.filter(p => {
    const partyNames = normalizeParties(p.parties).map(part => part.name).join(' ')
    const responsible = responsibleByProcess.get(p.id) || ''
    const matchesSearch = !normalizedSearchTerm ||
      normalizeSearchText(p.number).includes(normalizedSearchTerm) ||
      normalizeSearchText(p.client).includes(normalizedSearchTerm) ||
      normalizeSearchText(p.court).includes(normalizedSearchTerm) ||
      normalizeSearchText(partyNames).includes(normalizedSearchTerm) ||
      normalizeSearchText(responsible).includes(normalizedSearchTerm)
    if (!matchesSearch) return false
    if (areaFilter && p.type !== areaFilter) return false
    if (statusFilter && p.status !== statusFilter) return false
    if (responsibleFilter && responsible !== responsibleFilter) return false

    if (urgencyFilter !== 'all') {
      const next = getNextDeadline(p)
      if (!next) return false
      const days = daysUntilDate(next.deadline_date)
      if (urgencyFilter === 'expired' && days >= 0) return false
      if (urgencyFilter === '7d' && (days < 0 || days > 7)) return false
    }
    return true
  }), [processes, responsibleByProcess, normalizedSearchTerm, areaFilter, statusFilter, responsibleFilter, urgencyFilter])

  // Contagens reais de prazos (a antiga getNearestDeadlineStatus era um stub).
  const { expiredCount, criticalCount } = useMemo(() => {
    let expired = 0
    let critical = 0
    for (const process of processes) {
      const next = getNextDeadline(process)
      if (!next) continue
      const days = daysUntilDate(next.deadline_date)
      if (days < 0) expired += 1
      else if (days <= 7) critical += 1
    }
    return { expiredCount: expired, criticalCount: critical }
  }, [processes])

  // Todos os hooks precisam ser registrados antes de qualquer retorno
  // condicional. Este guard era antigo, mas ficou antes dos useMemo acima
  // e fazia a quantidade de hooks mudar quando mounted passava a true.
  if (!mounted) return null

  return (
    <DashboardLayout>
      <div className="space-y-8">
        <ModuleHeader 
          icon={Scale}
          title="Processos" 
          description="Acompanhe o andamento de todas as causas."
        />
        
        {!isSupabaseConfigured && (
          <div className="p-4 bg-amber-50 border border-amber-200 rounded-xl flex items-center gap-3 text-amber-800">
            <AlertTriangle className="text-amber-500 shrink-0" size={20} />
            <p className="text-sm">
              <strong>Supabase não configurado:</strong> Configure as variáveis de ambiente 
              <code className="mx-1 bg-amber-100 px-1 rounded">NEXT_PUBLIC_SUPABASE_URL</code> e 
              <code className="mx-1 bg-amber-100 px-1 rounded">NEXT_PUBLIC_SUPABASE_ANON_KEY</code> 
              no painel do AI Studio para que os dados sejam salvos.
            </p>
          </div>
        )}

        <StrategicCockpit processes={filteredProcesses} isVisible={isVisible}>
          {expiredCount > 0 && (
            <button
              type="button"
              onClick={() => setUrgencyFilter(urgencyFilter === 'expired' ? 'all' : 'expired')}
              className={cn(
                "relative overflow-hidden rounded-2xl border bg-white p-4 text-left shadow-[0_10px_30px_rgba(20,35,70,.06)] transition-all hover:shadow-lg sm:p-5",
                urgencyFilter === 'expired' ? "border-rose-300 ring-2 ring-rose-500/15" : "border-[#e3e8f2]"
              )}
            >
              <span className="absolute left-4 right-4 top-0 h-[3px] rounded-b bg-gradient-to-r from-rose-500 to-orange-400" />
              <div className="grid h-10 w-10 place-items-center rounded-[10px] bg-rose-50 text-rose-600 sm:h-11 sm:w-11">
                <AlertTriangle size={19} />
              </div>
              <p className="mt-4 text-[10px] font-bold uppercase tracking-[0.08em] text-slate-500">Prazos vencidos</p>
              <p className="mt-1 text-2xl font-extrabold tracking-tight text-slate-900">{expiredCount}</p>
            </button>
          )}
          {criticalCount > 0 && (
            <button
              type="button"
              onClick={() => setUrgencyFilter(urgencyFilter === '7d' ? 'all' : '7d')}
              className={cn(
                "relative overflow-hidden rounded-2xl border bg-white p-4 text-left shadow-[0_10px_30px_rgba(20,35,70,.06)] transition-all hover:shadow-lg sm:p-5",
                urgencyFilter === '7d' ? "border-amber-300 ring-2 ring-amber-500/15" : "border-[#e3e8f2]"
              )}
            >
              <span className="absolute left-4 right-4 top-0 h-[3px] rounded-b bg-gradient-to-r from-amber-500 to-orange-400" />
              <div className="grid h-10 w-10 place-items-center rounded-[10px] bg-amber-50 text-amber-600 sm:h-11 sm:w-11">
                <CalendarClock size={19} />
              </div>
              <p className="mt-4 text-[10px] font-bold uppercase tracking-[0.08em] text-slate-500">Vencem em até 7 dias</p>
              <p className="mt-1 text-2xl font-extrabold tracking-tight text-slate-900">{criticalCount}</p>
            </button>
          )}
        </StrategicCockpit>

        {/* Toolbar SYNAPSE: busca, visão, ações e chips de filtro */}
        <div className="space-y-4 rounded-2xl border border-[#e3e8f2] bg-white p-4 shadow-[0_10px_30px_rgba(20,35,70,.06),0_2px_6px_rgba(20,35,70,.04)]">
          <div className="flex flex-col gap-3 lg:flex-row lg:items-center">
            <div className="relative min-w-0 flex-1">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" size={20} />
              <input
                type="text"
                placeholder="Buscar por cliente, CNJ, vara ou parte adversa..."
                className="w-full rounded-xl border border-slate-200 bg-white py-2.5 pl-10 pr-4 transition-all focus:border-blue-400 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
              />
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <div className="flex items-center rounded-xl border border-slate-200 bg-slate-50 p-1">
                <button
                  onClick={() => setDisplayMode('table')}
                  title="Visão em tabela"
                  className={cn(
                    "inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold transition-all",
                    displayMode === 'table' ? "bg-white text-blue-700 shadow-sm" : "text-slate-500 hover:text-slate-700"
                  )}
                >
                  <List size={15} /> Lista
                </button>
                <button
                  onClick={() => setDisplayMode('cards')}
                  title="Visão em cards"
                  className={cn(
                    "inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold transition-all",
                    displayMode === 'cards' ? "bg-white text-blue-700 shadow-sm" : "text-slate-500 hover:text-slate-700"
                  )}
                >
                  <LayoutGrid size={15} /> Cards
                </button>
              </div>
              <BtnAcao
                slug="processes.create"
                onClick={() => handleOpenModal('judicial')}
                className="inline-flex items-center justify-center gap-2 rounded-xl bg-blue-600 px-4 py-2.5 font-semibold text-white shadow-sm transition-colors hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50"
              >
                <Scale size={20} />
                <span className="hidden sm:inline">Novo Judicial</span>
                <span className="inline sm:hidden">Judicial</span>
              </BtnAcao>
              <BtnAcao
                slug="processes.create"
                onClick={() => handleOpenModal('previdenciario')}
                className="inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 py-2.5 font-semibold text-white shadow-sm transition-colors hover:bg-emerald-700 disabled:cursor-not-allowed disabled:opacity-50"
              >
                <FileText size={20} />
                <span className="hidden sm:inline">Novo Previdenciário</span>
                <span className="inline sm:hidden">INSS</span>
              </BtnAcao>
              <button
                onClick={() => toggleVisibility('process_all')}
                className="flex items-center gap-2 rounded-xl border border-slate-200 bg-white p-2.5 text-sm font-bold text-slate-700 shadow-sm transition-all hover:bg-[#f6faff]"
                title={isVisible('process_all') ? "Ocultar valores" : "Mostrar valores"}
              >
                {isVisible('process_all') ? <Eye size={18} className="text-blue-600" /> : <EyeOff size={18} className="text-slate-400" />}
                <span className="hidden sm:inline">{isVisible('process_all') ? "Ocultar Valores" : "Mostrar Valores"}</span>
              </button>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 border-t border-slate-100 pt-3">
            <span className="text-[10px] font-bold uppercase tracking-[0.12em] text-slate-400">Filtros</span>
            <select
              value={areaFilter}
              onChange={(e) => setAreaFilter(e.target.value)}
              className="rounded-full border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-600 outline-none transition-colors hover:border-blue-200 hover:bg-[#f6faff] focus:border-blue-400"
            >
              <option value="">Todas as áreas</option>
              {areaOptions.map(area => <option key={area} value={area}>{area}</option>)}
            </select>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="rounded-full border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-600 outline-none transition-colors hover:border-blue-200 hover:bg-[#f6faff] focus:border-blue-400"
            >
              <option value="">Todas as situações</option>
              {statusOptions.map(status => <option key={status} value={status}>{status}</option>)}
            </select>
            <select
              value={responsibleFilter}
              onChange={(e) => setResponsibleFilter(e.target.value)}
              className="rounded-full border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-600 outline-none transition-colors hover:border-blue-200 hover:bg-[#f6faff] focus:border-blue-400"
            >
              <option value="">Todos os responsáveis</option>
              {responsibleOptions.map(name => <option key={name} value={name}>{name}</option>)}
            </select>
            <div className="inline-flex items-center rounded-full border border-slate-200 bg-slate-50 p-0.5">
              {([
                { id: 'all', label: 'Todos' },
                { id: 'expired', label: `Vencidos${expiredCount > 0 ? ` · ${expiredCount}` : ''}` },
                { id: '7d', label: `7 dias${criticalCount > 0 ? ` · ${criticalCount}` : ''}` },
              ] as const).map(chip => (
                <button
                  key={chip.id}
                  type="button"
                  onClick={() => setUrgencyFilter(chip.id)}
                  className={cn(
                    "rounded-full px-3 py-1.5 text-xs font-bold transition-all",
                    urgencyFilter === chip.id ? "bg-white text-blue-700 shadow-sm" : "text-slate-500 hover:text-slate-700"
                  )}
                >
                  {chip.label}
                </button>
              ))}
            </div>
            <span className="ml-auto text-xs font-semibold text-slate-500">
              {filteredProcesses.length} {filteredProcesses.length === 1 ? 'processo' : 'processos'}
            </span>
            {(searchTerm || areaFilter || statusFilter || responsibleFilter || urgencyFilter !== 'all') && (
              <button
                type="button"
                onClick={() => {
                  setSearchTerm('')
                  setAreaFilter('')
                  setStatusFilter('')
                  setResponsibleFilter('')
                  setUrgencyFilter('all')
                }}
                className="rounded-full px-3 py-1.5 text-xs font-bold text-blue-600 transition-colors hover:bg-blue-50"
              >
                Limpar filtros
              </button>
            )}
          </div>
        </div>

        {displayMode === 'table' ? (
          <ProcessTable
            processes={filteredProcesses}
            lawyers={lawyers}
            isVisible={isVisible}
            syncingId={syncingProcessId}
            onEdit={(p) => handleOpenModal(p.court === 'INSS' ? 'previdenciario' : 'judicial', p)}
            onDelete={handleDelete}
            onSync={handleSyncProcess}
          />
        ) : (
          <BentoProcessGrid
            processes={filteredProcesses}
            onEdit={(p) => handleOpenModal(p.court === 'INSS' ? 'previdenciario' : 'judicial', p)}
            onDelete={handleDelete}
            onSync={handleSyncProcess}
            syncingId={syncingProcessId}
            lawyers={lawyers}
            isVisible={isVisible}
          />
        )}

        <Modal 
          isOpen={isModalOpen} 
          onClose={() => setIsModalOpen(false)} 
          title={editingProcess ? 'Editar Processo' : (modalMode === 'previdenciario' ? 'Novo Processo Previdenciário' : 'Novo Processo Judicial')}
        >
          <form onSubmit={handleSubmit} className="space-y-4">
            <FormSection title="Dados do processo" icon={FileText}>
              <div>
                <label className={SYNAPSE_LABEL}>
                  {modalMode === 'previdenciario' ? 'Número do Protocolo / Benefício' : 'Número do Processo'}
                </label>
                <div className="flex flex-col gap-2 sm:flex-row">
                  <input 
                    required
                    type="text" 
                    className={`${SYNAPSE_INPUT} flex-1`}
                    placeholder={modalMode === 'previdenciario' ? "000.000.000-0" : "0000000-00.0000.0.00.0000"}
                    value={formData.number}
                    onChange={e => setFormData({ ...formData, number: e.target.value })}
                  />
                  {modalMode === 'judicial' && (
                    <button
                      type="button"
                      onClick={handleConsult}
                      disabled={isConsulting}
                      className="inline-flex items-center justify-center gap-2 rounded-xl border border-[#e3e8f2] bg-[#f6faff] px-4 py-2.5 text-sm font-bold text-blue-700 transition-colors hover:bg-blue-50 disabled:opacity-50"
                    >
                      {isConsulting ? <Clock size={18} className="animate-spin" /> : <Search size={18} />}
                      Consultar
                    </button>
                  )}
                </div>
              </div>
              <div className="relative">
                <label className={SYNAPSE_LABEL}>Cliente</label>
                <div className="relative">
                  <div 
                    onClick={() => setIsClientDropdownOpen(!isClientDropdownOpen)}
                    className={`${SYNAPSE_INPUT} flex cursor-pointer items-center justify-between`}
                  >
                    <span className={formData.client ? 'text-slate-900' : 'text-slate-400'}>
                      {formData.client || 'Selecione um cliente...'}
                    </span>
                    <User size={18} className="text-slate-400" />
                  </div>

                  {isClientDropdownOpen && (
                    <div className="absolute z-50 mt-1 w-full overflow-hidden rounded-xl border border-[#e3e8f2] bg-white shadow-lg">
                      <div className="border-b border-slate-100 bg-slate-50 p-2">
                        <div className="relative">
                          <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" size={14} />
                          <input 
                            type="text"
                            placeholder="Buscar cliente..."
                            className={`${SYNAPSE_INPUT} py-1.5 pl-8 pr-4 text-sm`}
                            value={clientSearch}
                            onChange={e => setClientSearch(e.target.value)}
                            autoFocus
                          />
                        </div>
                      </div>
                      <div className="max-h-60 overflow-y-auto">
                        {(() => {
                          const normalizedClientSearch = normalizeSearchText(clientSearch)
                          const filteredModalClients = clients.filter(c =>
                            !normalizedClientSearch || normalizeSearchText(c.name).includes(normalizedClientSearch)
                          )
                          return (
                            <>
                              {filteredModalClients.map(c => (
                                <div
                                  key={c.id}
                                  onClick={() => {
                                    setFormData({ ...formData, client: c.name })
                                    setIsClientDropdownOpen(false)
                                    setClientSearch('')
                                  }}
                                  className="cursor-pointer px-4 py-2 text-sm text-slate-700 transition-colors hover:bg-blue-50 hover:text-blue-600"
                                >
                                  {c.name}
                                </div>
                              ))}
                              {filteredModalClients.length === 0 && (
                                <div className="px-4 py-3 text-center text-sm italic text-slate-500">
                                  Nenhum cliente encontrado
                                </div>
                              )}
                            </>
                          )
                        })()}
                      </div>
                    </div>
                  )}
                </div>
              </div>
            </FormSection>
            <FormSection title="Tribunal / Vara" icon={Landmark}>
              {modalMode === 'judicial' && (
                <div>
                  <label className={SYNAPSE_LABEL}>Tribunal / Vara</label>
                  <input 
                    required
                    type="text" 
                    className={SYNAPSE_INPUT}
                    value={formData.court}
                    onChange={e => setFormData({ ...formData, court: e.target.value })}
                  />
                </div>
              )}

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label className={SYNAPSE_LABEL}>Fase</label>
                  <input
                    type="text"
                    placeholder="Ex.: Instrução"
                    className={SYNAPSE_INPUT}
                    value={formData.phase}
                    onChange={e => setFormData({ ...formData, phase: e.target.value })}
                  />
                </div>
                <div>
                  <label className={SYNAPSE_LABEL}>Comarca</label>
                  <input
                    type="text"
                    placeholder="Ex.: São Paulo/SP"
                    className={SYNAPSE_INPUT}
                    value={formData.comarca}
                    onChange={e => setFormData({ ...formData, comarca: e.target.value })}
                  />
                </div>
                <div>
                  <label className={SYNAPSE_LABEL}>Tribunal</label>
                  <input
                    type="text"
                    placeholder="Ex.: TJSP"
                    className={SYNAPSE_INPUT}
                    value={formData.tribunal}
                    onChange={e => setFormData({ ...formData, tribunal: e.target.value })}
                  />
                </div>
                <div>
                  <label className={SYNAPSE_LABEL}>Distribuição</label>
                  <input
                    type="date"
                    className={SYNAPSE_INPUT}
                    value={formData.distribution_date}
                    onChange={e => setFormData({ ...formData, distribution_date: e.target.value })}
                  />
                </div>
              </div>
            </FormSection>

            <FormSection title="Advogado responsável" icon={User}>
              <div>
                <label className={SYNAPSE_LABEL}>Advogado Responsável</label>
                <select 
                  className={SYNAPSE_INPUT}
                  value={formData.lawyer_id || ''}
                  onChange={e => setFormData({ ...formData, lawyer_id: e.target.value ? Number(e.target.value) : null })}
                >
                  <option value="">Selecione um advogado...</option>
                  {lawyers.map(l => (
                    <option key={l.id} value={l.id}>{l.users?.name}</option>
                  ))}
                </select>
              </div>
            </FormSection>

            <FormSection title="Classificação" icon={Scale}>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label className={SYNAPSE_LABEL}>Tipo</label>
                  {modalMode === 'previdenciario' ? (
                    <select 
                      className={SYNAPSE_INPUT}
                      value={formData.type}
                      onChange={e => setFormData({ ...formData, type: e.target.value })}
                    >
                      {products
                        .filter(p => p.law_area_id === lawAreas.find(la => la.name === 'Previdenciário')?.id)
                        .map(p => (
                          <option key={p.id} value={p.name}>{p.name}</option>
                        ))
                      }
                      {products.filter(p => p.law_area_id === lawAreas.find(la => la.name === 'Previdenciário')?.id).length === 0 && (
                        <option disabled>Nenhum produto previdenciário cadastrado</option>
                      )}
                    </select>
                  ) : (
                    <select 
                      className={SYNAPSE_INPUT}
                      value={formData.type}
                      onChange={e => setFormData({ ...formData, type: e.target.value })}
                    >
                      <option>Cível</option>
                      <option>Trabalhista</option>
                      <option>Previdenciário (Judicial)</option>
                      <option>Família</option>
                      <option>Criminal</option>
                      <option>Tributário</option>
                      <option>Empresarial</option>
                    </select>
                  )}
                </div>
                <div>
                  <label className={SYNAPSE_LABEL}>Prioridade</label>
                  <select 
                    className={SYNAPSE_INPUT}
                    value={formData.priority}
                    onChange={e => setFormData({ ...formData, priority: e.target.value })}
                  >
                    <option>Baixa</option>
                    <option>Média</option>
                    <option>Alta</option>
                  </select>
                </div>
                <div>
                  <label className={SYNAPSE_LABEL}>Status</label>
                  {modalMode === 'previdenciario' ? (
                    <select 
                      className={SYNAPSE_INPUT}
                      value={formData.status}
                      onChange={e => setFormData({ ...formData, status: e.target.value })}
                    >
                      <option>Em Análise</option>
                      <option>Exigência</option>
                      <option>Deferido</option>
                      <option>Indeferido</option>
                      <option>Recurso Administrativo</option>
                      <option>Concluído</option>
                    </select>
                  ) : (
                    <select 
                      className={SYNAPSE_INPUT}
                      value={formData.status}
                      onChange={e => setFormData({ ...formData, status: e.target.value })}
                    >
                      <option>Em Andamento</option>
                      <option>Audiência Designada</option>
                      <option>Concluso para Sentença</option>
                      <option>Aguardando Prazo</option>
                      <option>Arquivado</option>
                      <option>Suspenso</option>
                    </select>
                  )}
                </div>
                <div>
                  <label className={SYNAPSE_LABEL}>Risco (Probabilidade)</label>
                  <select 
                    className={SYNAPSE_INPUT}
                    value={formData.risk_assessment || 'Possível'}
                    onChange={e => setFormData({ ...formData, risk_assessment: e.target.value })}
                  >
                    <option>Provável</option>
                    <option>Possível</option>
                    <option>Remoto</option>
                  </select>
                </div>
              </div>
            </FormSection>

            <FormSection title="Detalhes do processo" icon={AlertTriangle}>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label className={SYNAPSE_LABEL}>Valor da Causa (R$)</label>
                  <CurrencyInput 
                    className={SYNAPSE_INPUT}
                    value={formData.case_value || 0}
                    onChange={(val: number) => setFormData({ ...formData, case_value: val })}
                  />
                </div>
                <div>
                  <label className={SYNAPSE_LABEL}>Tags (separadas por vírgula)</label>
                  <input 
                    type="text"
                    className={SYNAPSE_INPUT}
                    placeholder="Ex: Urgente, Alvará, Recurso"
                    value={formData.tags.join(', ')}
                    onChange={e => setFormData({ ...formData, tags: e.target.value.split(',').map(tag => tag.trim()).filter(Boolean) })}
                  />
                </div>
                <div>
                  <label className={SYNAPSE_LABEL}>Fonte de Cadastro</label>
                  <select
                    className={SYNAPSE_INPUT}
                    value={formData.source}
                    onChange={e => setFormData({ ...formData, source: e.target.value })}
                  >
                    <option>Manual</option>
                    <option>DataJud</option>
                    <option>DJEN</option>
                    <option>Comunica PJe</option>
                  </select>
                </div>
                <label className="flex cursor-pointer items-center gap-2 self-end rounded-xl border border-[#e3e8f2] bg-white px-3.5 py-2.5 transition-colors hover:bg-[#f6faff]">
                  <LockKeyhole size={16} className="shrink-0 text-rose-500" />
                  <input
                    type="checkbox"
                    checked={formData.secret_justice}
                    onChange={e => setFormData({ ...formData, secret_justice: e.target.checked })}
                    className="accent-blue-600"
                  />
                  <span className="text-sm font-medium text-slate-700">Segredo de justiça</span>
                </label>
              </div>
            </FormSection>

            <FormSection title="Partes" icon={Users}>
              <div>
                <label className={SYNAPSE_LABEL}>
                  Partes <span className="text-[10px] font-medium normal-case tracking-normal text-slate-400">(uma por linha: Nome | Papel | Tipo)</span>
                </label>
                <textarea
                  className={`${SYNAPSE_INPUT} resize-none font-mono text-xs`}
                  rows={3}
                  placeholder={'Construtora Aurora Ltda | Cliente | PJ\nBanco Meridional S.A. | Parte adversa | PJ'}
                  value={formData.parties}
                  onChange={e => setFormData({ ...formData, parties: e.target.value })}
                />
              </div>
            </FormSection>

            <FormSection title="Datas" icon={CalendarClock}>
              <div>
                <div className="mb-3 flex items-center justify-between gap-2">
                  <h5 className="text-[11px] font-bold uppercase tracking-[0.12em] text-slate-500">Prazos do Processo</h5>
                  <button 
                    type="button"
                    onClick={() => setFormData({
                      ...formData,
                      deadlines: [...formData.deadlines, { deadline_date: '', description: '', status: 'Pendente' }]
                    })}
                    className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-bold text-blue-600 transition-colors hover:bg-blue-50 hover:text-blue-700"
                  >
                    <Plus size={14} /> Adicionar Prazo
                  </button>
                </div>
                
                <div className="space-y-3">
                  {formData.deadlines.map((d, index) => (
                    <div key={index} className="grid grid-cols-2 gap-3 rounded-xl border border-[#e3e8f2] bg-[#f8fbff] p-3 sm:grid-cols-12 sm:items-end">
                      <div className="sm:col-span-3">
                        <label className={SYNAPSE_LABEL}>Data</label>
                        <input 
                          type="date"
                          className={SYNAPSE_INPUT}
                          value={d.deadline_date}
                          onChange={e => {
                            const newDeadlines = [...formData.deadlines]
                            newDeadlines[index].deadline_date = e.target.value
                            setFormData({ ...formData, deadlines: newDeadlines })
                          }}
                        />
                      </div>
                      <div className="sm:col-span-2">
                        <label className={SYNAPSE_LABEL}>Hora</label>
                        <input 
                          type="time"
                          className={SYNAPSE_INPUT}
                          value={d.deadline_time || ''}
                          onChange={e => {
                            const newDeadlines = [...formData.deadlines]
                            newDeadlines[index].deadline_time = e.target.value
                            setFormData({ ...formData, deadlines: newDeadlines })
                          }}
                        />
                      </div>
                      <div className="col-span-2 sm:col-span-5">
                        <label className={SYNAPSE_LABEL}>Descrição</label>
                        <input 
                          type="text"
                          placeholder="Ex: Contestação"
                          className={SYNAPSE_INPUT}
                          value={d.description}
                          onChange={e => {
                            const newDeadlines = [...formData.deadlines]
                            newDeadlines[index].description = e.target.value
                            setFormData({ ...formData, deadlines: newDeadlines })
                          }}
                        />
                      </div>
                      <div className="col-span-2 flex justify-end sm:col-span-2">
                        <button 
                          type="button"
                          onClick={() => {
                            const newDeadlines = formData.deadlines.filter((_, i) => i !== index)
                            setFormData({ ...formData, deadlines: newDeadlines })
                          }}
                          className="rounded-lg p-2 text-rose-500 transition-colors hover:bg-rose-50"
                          title="Remover prazo"
                        >
                          <Trash2 size={16} />
                        </button>
                      </div>
                    </div>
                  ))}
                  {formData.deadlines.length === 0 && (
                    <p className="text-center text-xs italic text-slate-400">Nenhum prazo adicional definido.</p>
                  )}
                </div>
              </div>
            </FormSection>

            <FormSection title="Observações" icon={StickyNote}>
              <div>
                <label className={SYNAPSE_LABEL}>Notas Internas</label>
                <textarea 
                  className={`${SYNAPSE_INPUT} resize-none`}
                  rows={3}
                  value={formData.internal_notes || ''}
                  onChange={e => setFormData({ ...formData, internal_notes: e.target.value })}
                />
              </div>
            </FormSection>

            <div className="sticky bottom-0 z-10 -mx-4 -mb-4 flex flex-nowrap items-center justify-end gap-3 border-t border-slate-100 bg-white/95 px-4 py-3 backdrop-blur sm:-mx-6 sm:-mb-6 sm:px-6 sm:py-4">
              <button 
                type="button"
                onClick={() => setIsModalOpen(false)}
                className="inline-flex h-10 min-w-0 flex-1 items-center justify-center gap-2 rounded-xl bg-slate-100 px-4 text-sm font-semibold text-slate-600 transition-colors hover:bg-slate-200 disabled:cursor-not-allowed disabled:opacity-40 sm:min-w-[140px] sm:flex-none"
              >
                <X size={16} />
                Cancelar
              </button>
              <BtnAcao
                slug={editingProcess ? 'processes.update' : 'processes.create'}
                type="submit"
                className="inline-flex h-10 min-w-0 flex-1 items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-blue-600 to-cyan-500 px-4 text-sm font-bold text-white shadow-[0_8px_18px_-8px_rgba(37,99,235,.55)] transition-all hover:from-blue-700 hover:to-cyan-600 disabled:cursor-not-allowed disabled:opacity-40 sm:min-w-[140px] sm:flex-none"
              >
                <Check size={16} />
                {editingProcess ? 'Salvar Alterações' : 'Criar Processo'}
              </BtnAcao>
            </div>
          </form>
        </Modal>
      </div>
    </DashboardLayout>
  )
}

