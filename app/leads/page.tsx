'use client'

import React, { useState, useEffect, useMemo } from 'react'
import DashboardLayout from '../dashboard-layout'
import { ModuleHeader } from '@/components/ModuleHeader'
import { MessageSquare, Plus, Phone, Calendar, Trash2, UserPlus, Filter, Edit2, Zap, ChevronRight, Users, Target, Clock, Save, X, type LucideIcon } from 'lucide-react'
import { supabase, isSupabaseConfigured } from '@/lib/supabase'
import { cn, formatPercent } from '@/lib/utils'
import { Drawer } from '@/components/leads/Drawer'
import { BtnAcao } from '@/components/BtnAcao'

const statusColors: Record<string, string> = {
  'Em Atendimento': 'bg-amber-100 text-amber-800 border-amber-200',
  'Atendido': 'bg-emerald-100 text-emerald-800 border-emerald-200',
  'Descartado': 'bg-rose-100 text-rose-800 border-rose-200',
  'Stand-by': 'bg-sky-100 text-sky-800 border-sky-200',
}

interface Lead {
  id: string
  name: string
  whatsapp: string
  subject: string
  description: string
  status: 'Em Atendimento' | 'Atendido' | 'Descartado' | 'Stand-by'
  next_action_date?: string | null
  next_action_type?: string | null
  score?: string
  funnel_stage?: string
  ai_notes?: string | null
  history?: any[]
  indicator_id?: number | null
  prospecting_source?: string | null
}

const whatsappTemplates = [
    { label: "1. Saudação", text: "Olá {name}, tudo bem? Vi que você nos procurou sobre {subject}. Como posso ajudar agora?" },
    { label: "2. Cobrar Documentos", text: "Oi {name}, ainda estou aguardando os documentos para darmos andamento. Consegue me enviar?" },
    { label: "3. Follow-up", text: "Olá {name}, conseguiu avaliar nossa proposta? Qualquer dúvida estou à disposição!" }
];

const FUNNEL_STAGES = ['Contato', 'Qualificado', 'Proposta', 'Fechamento'];

// Shared row helpers (used by both the desktop table and the mobile cards)
const getFunnelIndex = (stage?: string) => {
  const idx = FUNNEL_STAGES.indexOf(stage || 'Contato');
  return idx === -1 ? 0 : idx;
}

const getNextActionInfo = (lead: Lead) => {
  const isOverdue = !lead.next_action_date || new Date(lead.next_action_date) <= new Date();
  return {
    isOverdue,
    label: !lead.next_action_date
      ? 'Sem Próxima Ação'
      : isOverdue ? 'Atrasado (Atenção)' : new Date(lead.next_action_date).toLocaleDateString(),
    type: lead.next_action_type || 'Agendar Reunião'
  };
}

const getLeadRowTone = (lead: Lead, expanded: boolean) => cn(
  'transition',
  expanded ? 'bg-[#f6faff]' : 'hover:bg-[#f6faff]',
  lead.score === '🔥' && !expanded ? 'bg-orange-50/30' : '',
  !expanded && lead.status === 'Em Atendimento' && getNextActionInfo(lead).isOverdue ? 'bg-rose-50/30' : ''
)

const isLeadAtrasadoOuHoje = (lead: Lead) =>
  lead.status === 'Em Atendimento' && (!lead.next_action_date || new Date(lead.next_action_date) <= new Date())

const MobileField = ({ label, children, className }: { label: string, children: React.ReactNode, className?: string }) => (
  <div className={cn('min-w-0', className)}>
    <div className="text-[10px] font-semibold text-slate-400 uppercase tracking-wide">{label}</div>
    <div className="text-sm text-slate-700 break-words min-w-0 mt-0.5">{children}</div>
  </div>
)

const KpiCard = ({ title, value, icon: Icon }: { title: string, value: string | number, icon: LucideIcon }) => (
  <div className="relative flex items-center gap-3 overflow-hidden rounded-2xl border border-[#e3e8f2] bg-white p-4 shadow-[0_10px_30px_rgba(20,35,70,.06),0_2px_6px_rgba(20,35,70,.04)] transition-shadow hover:shadow-[0_14px_34px_rgba(20,35,70,.10)] sm:gap-4 sm:p-5">
    <span className="absolute left-4 right-4 top-0 h-[3px] rounded-b bg-gradient-to-r from-blue-600 to-cyan-500" />
    <div className="grid h-10 w-10 shrink-0 place-items-center rounded-[10px] bg-gradient-to-br from-blue-600 to-cyan-500 text-white shadow-[0_8px_18px_-8px_rgba(37,99,235,.55)] sm:h-11 sm:w-11">
      <Icon size={20} />
    </div>
    <div className="min-w-0">
      <p className="truncate text-[10px] font-bold uppercase tracking-[0.08em] text-slate-500">{title}</p>
      <p className="text-xl font-extrabold leading-tight tracking-tight text-slate-900 sm:text-2xl">{value}</p>
    </div>
  </div>
)

const FUNNEL_PILLS = [
  'border-slate-200 bg-slate-50 text-slate-600',
  'border-sky-200 bg-sky-50 text-sky-700',
  'border-amber-200 bg-amber-50 text-amber-700',
  'border-emerald-200 bg-emerald-50 text-emerald-700',
]

// Padrão visual SYNAPSE das telas cadastrais: labels pequenas em caixa alta,
// inputs com foco azul suave, seções agrupadas em card e rodapé fixo de ações.
const SYNAPSE_LABEL = 'mb-1.5 block text-[10px] font-bold uppercase tracking-[0.14em] text-slate-400'
const SYNAPSE_INPUT =
  'w-full rounded-xl border border-[#e3e8f2] bg-white px-3.5 py-2.5 text-sm text-slate-800 outline-none transition placeholder:text-slate-400 focus:border-blue-400 focus:ring-4 focus:ring-blue-500/10 disabled:cursor-not-allowed disabled:bg-slate-50'
const SYNAPSE_SECTION_ICON =
  'grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-gradient-to-br from-blue-600 to-cyan-500 text-white shadow-[0_8px_18px_-8px_rgba(37,99,235,.55)]'
const SYNAPSE_PRIMARY =
  'inline-flex h-10 min-w-0 flex-1 items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-blue-600 to-cyan-500 px-4 text-sm font-bold text-white shadow-[0_8px_18px_-8px_rgba(37,99,235,.55)] transition-all hover:from-blue-700 hover:to-cyan-600 disabled:cursor-not-allowed disabled:opacity-40 sm:min-w-[140px] sm:flex-none'
const SYNAPSE_SECONDARY =
  'inline-flex h-10 min-w-0 flex-1 items-center justify-center gap-2 rounded-xl bg-slate-100 px-4 text-sm font-semibold text-slate-600 transition-colors hover:bg-slate-200 disabled:cursor-not-allowed disabled:opacity-40 sm:min-w-[140px] sm:flex-none'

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

function FunnelStage({ lead, onAdvance, mobile = false }: { lead: Lead, onAdvance: (lead: Lead, stage: string) => void, mobile?: boolean }) {
  const index = getFunnelIndex(lead.funnel_stage)
  return (
    <div className="text-sm text-slate-700">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className={cn('inline-flex min-w-0 items-center rounded-full border px-2 py-0.5 text-[10px] font-extrabold uppercase tracking-wide', FUNNEL_PILLS[index])}>
          <span className="truncate">{lead.funnel_stage || 'Contato'}</span>
        </span>
        {index < FUNNEL_STAGES.length - 1 && (
          <BtnAcao
            slug="leads.update"
            type="button"
            onClick={(e) => { e.stopPropagation(); onAdvance(lead, FUNNEL_STAGES[index + 1]) }}
            className={cn(
              "inline-flex shrink-0 items-center rounded-full border border-blue-100 bg-[#edf5ff] font-bold text-blue-700 transition-colors hover:bg-[#e3eeff] disabled:cursor-not-allowed disabled:opacity-40",
              mobile ? "min-h-[40px] px-3 py-2 text-xs" : "px-2 py-0.5 text-[10px]"
            )}
            title="Avançar Funil Rapidamente"
          >
            Avançar <ChevronRight size={12} className="ml-0.5" />
          </BtnAcao>
        )}
      </div>
      <div className="mt-2 flex items-center gap-1.5">
        {FUNNEL_STAGES.map((stage, idx) => (
          <div key={stage} className={cn("h-1.5 w-6 rounded-full sm:w-8", idx <= index ? "bg-gradient-to-r from-blue-600 to-cyan-500" : "bg-slate-200")} title={stage} />
        ))}
      </div>
    </div>
  )
}

function WhatsappTemplatesMenu({ onClose, onSelect, mobile = false }: { onClose: () => void, onSelect: (template: typeof whatsappTemplates[0]) => void, mobile?: boolean }) {
  return (
    <div className={cn(
      "z-50 bg-white rounded-xl shadow-xl border border-slate-200 overflow-hidden text-left",
      mobile ? "absolute left-4 right-4 top-16 z-50 w-auto" : "absolute top-11 right-0 w-64 sm:w-72 max-w-[calc(100vw-2rem)]"
    )}>
      <div className="p-3 bg-slate-50 border-b text-xs font-semibold text-slate-500 uppercase tracking-wider flex justify-between items-center gap-2">
        <span>Templates de Abordagem</span>
        <button onClick={(e) => { e.stopPropagation(); onClose() }} className="text-slate-400 hover:text-slate-600 min-w-[24px] min-h-[24px]">×</button>
      </div>
      {whatsappTemplates.map(t => (
        <BtnAcao
          key={t.label}
          slug="leads.update"
          type="button"
          className="w-full text-left block p-3 text-sm hover:bg-[#f6faff] border-b last:border-0 text-slate-700 hover:text-blue-700 transition disabled:opacity-40 disabled:cursor-not-allowed"
          onClick={(e) => { e.stopPropagation(); onSelect(t) }}
        >
          {t.label}
        </BtnAcao>
      ))}
    </div>
  )
}

function AgendaMenu({ onClose, onSelect, mobile = false }: { onClose: () => void, onSelect: (days: number, label: string) => void, mobile?: boolean }) {
  return (
    <div className={cn(
      "z-50 bg-white rounded-xl shadow-xl border border-slate-200 overflow-hidden text-left",
      mobile ? "absolute left-4 right-4 top-16 z-50 w-auto" : "absolute top-11 right-0 w-48 max-w-[calc(100vw-2rem)]"
    )}>
      <div className="p-3 bg-slate-50 border-b text-xs font-semibold text-slate-500 uppercase tracking-wider flex justify-between items-center gap-2">
        <span>Agendar</span>
        <button onClick={(e) => { e.stopPropagation(); onClose() }} className="text-slate-400 hover:text-slate-600 min-w-[24px] min-h-[24px]">×</button>
      </div>
      <BtnAcao slug="leads.update" type="button" onClick={(e) => { e.stopPropagation(); onSelect(0, 'Reunião Hoje') }} className="w-full text-left block p-3 text-sm hover:bg-[#f6faff] border-b text-slate-700 disabled:opacity-40 disabled:cursor-not-allowed">Para Hoje</BtnAcao>
      <BtnAcao slug="leads.update" type="button" onClick={(e) => { e.stopPropagation(); onSelect(1, 'Ligar Amanhã') }} className="w-full text-left block p-3 text-sm hover:bg-[#f6faff] border-b text-slate-700 disabled:opacity-40 disabled:cursor-not-allowed">Ligar Amanhã</BtnAcao>
      <BtnAcao slug="leads.update" type="button" onClick={(e) => { e.stopPropagation(); onSelect(2, 'Mandar Mensagem') }} className="w-full text-left block p-3 text-sm hover:bg-[#f6faff] text-slate-700 disabled:opacity-40 disabled:cursor-not-allowed">Em 2 dias</BtnAcao>
    </div>
  )
}

function LeadExpandedDetails({ lead, isAnalyzing, onEdit, onDiscard, onGenerateAi, onAdvanceFunnel }: {
  lead: Lead,
  isAnalyzing: boolean,
  onEdit: (lead: Lead) => void,
  onDiscard: (id: string, status: Lead['status']) => void,
  onGenerateAi: (lead: Lead) => void,
  onAdvanceFunnel: (lead: Lead, stage: string) => void
}) {
  return (
    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
      <div>
        <h4 className="text-sm font-semibold text-slate-900 mb-2">Assunto & Descrição</h4>
        <div className="text-sm text-slate-900 font-medium mb-1 break-words">{lead.subject}</div>
        <p className="text-sm text-slate-600 whitespace-pre-wrap leading-relaxed break-words">{lead.description}</p>
      </div>
      {lead.ai_notes ? (
        <div className="bg-white p-4 rounded-xl border border-purple-100 shadow-sm relative overflow-hidden">
          <div className="absolute top-0 left-0 w-1 h-full bg-purple-500" />
          <h4 className="text-sm font-semibold text-purple-900 mb-2 flex items-center gap-2">
            <span className="text-lg">🤖</span> Análise da IA
          </h4>
          <p className="text-sm text-slate-700 whitespace-pre-wrap leading-relaxed break-words">{lead.ai_notes}</p>
        </div>
      ) : (
        <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-sm flex flex-col items-center justify-center text-slate-400 text-sm">
          <span className="mb-3">Nenhuma análise de IA disponível.</span>
          <BtnAcao
            slug="leads.update"
            type="button"
            onClick={(e) => { e.stopPropagation(); onGenerateAi(lead) }}
            disabled={isAnalyzing}
            className="min-h-[40px] px-4 py-2 bg-purple-50 text-purple-700 rounded-lg text-sm font-medium hover:bg-purple-100 transition-colors flex items-center gap-2 disabled:opacity-40 disabled:cursor-not-allowed"
          >
            <span className="text-lg">🤖</span> {isAnalyzing ? 'Analisando...' : 'Gerar Análise agora'}
          </BtnAcao>
        </div>
      )}
      <div>
        <h4 className="text-sm font-semibold text-slate-900 mb-2">Linha do Tempo</h4>
        <div className="space-y-3 max-h-40 overflow-y-auto pr-2">
          {lead.history && lead.history.length > 0 ? lead.history.map((h, i) => (
            <div key={i} className="flex gap-3 text-sm">
              <div className="text-slate-400 text-xs mt-0.5 whitespace-nowrap">
                {new Date(h.date).toLocaleDateString()} {new Date(h.date).toLocaleTimeString([], {hour: '2-digit', minute:'2-digit'})}
              </div>
              <div className="text-slate-700 break-words min-w-0">{h.action}</div>
            </div>
          )) : (
            <div className="text-slate-400 text-sm">Nenhum histórico registrado.</div>
          )}
        </div>
      </div>
      <div className="md:col-span-2 lg:col-span-3 mt-2 flex flex-wrap gap-2 items-center justify-between pt-4 border-t border-slate-100">
        <div className="flex flex-wrap gap-2">
          <BtnAcao slug="leads.update" type="button" onClick={(e) => { e.stopPropagation(); onEdit(lead) }} className="min-h-[40px] px-4 py-2 bg-white border border-slate-200 text-slate-700 rounded-lg text-sm font-medium hover:bg-slate-100 transition shadow-sm inline-flex items-center gap-2 disabled:opacity-40 disabled:cursor-not-allowed"><Edit2 size={14} /> Editar Lead</BtnAcao>
          <BtnAcao slug="leads.update" type="button" onClick={(e) => { e.stopPropagation(); onDiscard(lead.id, 'Descartado') }} className="min-h-[40px] px-4 py-2 bg-white border border-slate-200 text-rose-600 rounded-lg text-sm font-medium hover:bg-rose-50 transition shadow-sm inline-flex items-center gap-2 disabled:opacity-40 disabled:cursor-not-allowed"><Trash2 size={14} /> Descartar</BtnAcao>
        </div>
        <div className="flex flex-wrap gap-2 items-center mt-2 md:mt-0">
          <span className="text-xs text-slate-500 font-medium mr-2 block w-full md:w-auto">Avançar Funil:</span>
          <div className="flex flex-wrap gap-2">
            {FUNNEL_STAGES.map((stage) => (
              <BtnAcao
                key={stage}
                slug="leads.update"
                type="button"
                onClick={(e) => { e.stopPropagation(); onAdvanceFunnel(lead, stage) }}
                className={cn(
                  "min-h-[40px] px-3 py-1 rounded-full text-xs font-semibold border transition disabled:opacity-40 disabled:cursor-not-allowed",
                  (lead.funnel_stage || 'Contato') === stage ? "border-blue-600 text-blue-700 bg-[#edf5ff]" : "border-slate-200 text-slate-500 hover:border-blue-200 hover:bg-[#f6faff] bg-white"
                )}
              >
                {stage}
              </BtnAcao>
            ))}
          </div>
        </div>
      </div>
    </div>
  )
}

export default function LeadsPage() {
  const [leads, setLeads] = useState<Lead[]>([])
  const [isLoading, setIsLoading] = useState(false)
  const [isDrawerOpen, setIsDrawerOpen] = useState(false)
  const [filter, setFilter] = useState<string>('Todos') // 'Atenção Hoje', 'Todos', 'Em Atendimento', etc.
  const [name, setName] = useState('')
  const [whatsapp, setWhatsapp] = useState('')
  const [subject, setSubject] = useState('')
  const [description, setDescription] = useState('')
  const [indicatorId, setIndicatorId] = useState<string>('')
  const [prospectingSource, setProspectingSource] = useState('')
  const [indicators, setIndicators] = useState<{id: number, name: string}[]>([])
  const [editingLead, setEditingLead] = useState<Lead | null>(null)
  const [insights, setInsights] = useState('')
  const [isAnalyzing, setIsAnalyzing] = useState(false)
  const [expandedLeadId, setExpandedLeadId] = useState<string | null>(null);
  const [activeWhatsappMenu, setActiveWhatsappMenu] = useState<string | null>(null);
  const [activeAgendaMenu, setActiveAgendaMenu] = useState<string | null>(null);
  const [callPromptLead, setCallPromptLead] = useState<Lead | null>(null);
  const [contractPromptLead, setContractPromptLead] = useState<Lead | null>(null);
  const [callNotes, setCallNotes] = useState('');
  const [contractCpf, setContractCpf] = useState('');
  const [contractValue, setContractValue] = useState('');
  const [isAnalyzingId, setIsAnalyzingId] = useState<string | null>(null);

  useEffect(() => {
    fetchLeads();

    // Fetch indicators
    supabase.from('indicators').select('id, name').then((res: any) => setIndicators((res.data as {id: number, name: string}[] | null) || []));
  }, [])

  const fetchLeads = async () => {
    if (!isSupabaseConfigured) return
    setIsLoading(true)
    const { data, error } = await supabase.from('leads').select('*').order('created_at', { ascending: false })
    if (!error) setLeads(data || [])
    setIsLoading(false)
  }

  const handleWhatsappChange = (value: string) => {
    // Basic mask: (XX) XXXXX-XXXX
    let v = value.replace(/\D/g, '').substring(0, 11)
    if (v.length > 6) v = `(${v.substring(0, 2)}) ${v.substring(2, 7)}-${v.substring(7)}`
    else if (v.length > 2) v = `(${v.substring(0, 2)}) ${v.substring(2)}`
    else if (v.length > 0) v = `(${v}`
    setWhatsapp(v)
  }

  const addHistory = async (leadId: string, currentHistory: any[], action: string, type: string) => {
    const newHistory = [{
        date: new Date().toISOString(),
        action,
        type
    }, ...(currentHistory || [])];
    await supabase.from('leads').update({ history: newHistory }).eq('id', leadId);
    return newHistory;
  }

  const addLead = async () => {
    if (!name) {
      alert("Por favor, preencha o nome do cliente.");
      return;
    }
    
    setIsLoading(true);
    let generatedScore = '❄️ Frio';
    let generatedNotes = description;

    // AI Analysis during creation
    if (description) {
        try {
            const response = await fetch('/api/ai/generate', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    kind: 'lead_score',
                    payload: { description },
                }),
            });
            if (!response.ok) throw new Error('Falha na análise de IA');
            const result = await response.json();
            const text = result.text || "";
            try {
                const parsed = JSON.parse(text.replace(/```json/g, '').replace(/```/g, '').trim());
                generatedScore = parsed.score || '❄️ Frio';
                generatedNotes = parsed.notes || description;
            } catch (e) {
                console.log("JSON parse failed, skipping AI structured response");
            }
        } catch (e) {
            console.error("Gemini skipped:", e);
        }
    }

    const initialHistory = [{
        date: new Date().toISOString(),
        action: 'Lead Entrou',
        type: 'system'
    }];

    const newLead = { 
      name, 
      whatsapp, 
      subject, 
      description,
      indicator_id: indicatorId ? parseInt(indicatorId) : null,
      prospecting_source: prospectingSource,
      environment: 'production',
      status: 'Em Atendimento',
      score: generatedScore,
      ai_notes: generatedNotes,
      history: initialHistory,
      next_action_type: 'Primeiro Contato',
      next_action_date: new Date().toISOString()
    };

    const { error } = await supabase.from('leads').insert([newLead]);
    setIsLoading(false);
    
    if (error) {
      console.error("Erro ao inserir lead:", error);
      alert(`Erro ao registrar lead: ${error.message}`);
    } else {
      console.log("Lead registrado com sucesso!");
      setName('');
      setWhatsapp('');
      setSubject('');
      setDescription('');
      setIndicatorId('');
      setProspectingSource('');
      setIsDrawerOpen(false)
      fetchLeads();
    }
  }

  const saveLead = async () => {
    if (!editingLead) return
    const { error } = await supabase.from('leads').update({
        name, whatsapp, subject, description,
        indicator_id: indicatorId ? parseInt(indicatorId) : null,
        prospecting_source: prospectingSource
    }).eq('id', editingLead.id)
    
    if (error) {
        alert("Erro ao editar: " + error.message)
    } else {
        setEditingLead(null)
        setName('')
        setWhatsapp('')
        setSubject('')
        setDescription('')
        setIndicatorId('')
        setProspectingSource('')
        setIsDrawerOpen(false)
        fetchLeads()
    }
  }

  const analyzeLead = async (desc: string) => {
    setIsAnalyzing(true)
    setInsights('')
    try {
        const response = await fetch('/api/ai/generate', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                kind: 'lead_insights',
                payload: { description: desc },
            }),
        })
        if (!response.ok) throw new Error('Falha na análise de IA')
        const result = await response.json()
        setInsights(result.text || "")
    } catch (e: any) {
        console.error("Gemini Error:", e)
        setInsights(`Não foi possível gerar insights: ${e.message}`)
    } finally {
        setIsAnalyzing(false)
    }
  }

  const generateAiAnalysisForLead = async (lead: Lead) => {
    if (!lead.description) {
        alert('O lead não possui descrição para ser analisada.');
        return;
    }

    setIsAnalyzingId(lead.id);

    try {
        const response = await fetch('/api/ai/generate', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                kind: 'lead_score',
                payload: { description: lead.description },
            }),
        });
        if (!response.ok) throw new Error('Falha na análise de IA');
        const result = await response.json();
        const text = result.text || "";
        
        let generatedScore = lead.score;
        let generatedNotes = lead.ai_notes;
        
        try {
            const parsed = JSON.parse(text.replace(/```json/g, '').replace(/```/g, '').trim());
            generatedScore = parsed.score || lead.score;
            generatedNotes = parsed.notes || text;
            
            await supabase.from('leads').update({
                score: generatedScore,
                ai_notes: generatedNotes
            }).eq('id', lead.id);
            
            await addHistory(lead.id, lead.history || [], 'Análise de IA gerada para o Lead', 'system');
            
            fetchLeads();
        } catch (e) {
            console.error("JSON parse failed", e);
            alert('Falha ao interpretar a resposta da IA.');
        }

    } catch (e: any) {
        console.error("Gemini Error:", e);
        alert(`Erro na IA: ${e.message}`);
    } finally {
        setIsAnalyzingId(null);
    }
  }

  const editLead = (lead: Lead) => {
    setEditingLead(lead)
    setName(lead.name)
    setWhatsapp(lead.whatsapp)
    setSubject(lead.subject)
    setDescription(lead.description)
    setIndicatorId(lead.indicator_id?.toString() || '')
    setProspectingSource(lead.prospecting_source || '')
    analyzeLead(lead.description)
    setIsDrawerOpen(true)
  }

  const updateStatus = async (id: string, status: Lead['status']) => {
    await supabase.from('leads').update({ status }).eq('id', id)
    fetchLeads()
  }

  const updateFunnelStage = async (lead: Lead, stage: string) => {
    await supabase.from('leads').update({ funnel_stage: stage }).eq('id', lead.id)
    await addHistory(lead.id, lead.history || [], `Avançou para ${stage}`, 'system');
    fetchLeads()
  }

  const handleSchedule = async (lead: Lead, days: number, label: string) => {
    const d = new Date();
    d.setDate(d.getDate() + days);
    await supabase.from('leads').update({ 
        next_action_date: d.toISOString(),
        next_action_type: label
    }).eq('id', lead.id);
    await addHistory(lead.id, lead.history || [], `Agendou: ${label}`, 'schedule');
    setActiveAgendaMenu(null);
    fetchLeads();
  }

  const handleWhatsappClick = async (lead: Lead, t: typeof whatsappTemplates[0]) => {
     await addHistory(lead.id, lead.history || [], `Enviada msg no WhatsApp (${t.label})`, 'communication');
     setActiveWhatsappMenu(null);
     const cleanPhone = lead.whatsapp.replace(/\D/g, '');
     let text = t.text.replace('{name}', lead.name).replace('{subject}', lead.subject || 'seu caso');
     window.open(`https://wa.me/55${cleanPhone}?text=${encodeURIComponent(text)}`, '_blank');
  }

  const handleCallComplete = async () => {
      if (!callPromptLead) return;
      await addHistory(callPromptLead.id, callPromptLead.history || [], `Ligou: ${callNotes || 'Sem anotações'}`, 'communication');
      setCallPromptLead(null);
      setCallNotes('');
      fetchLeads();
  }

  const finishContract = async () => {
      if (!contractPromptLead) return;
      
      const { error: clientError } = await supabase.from('clients').insert([{
        name: contractPromptLead.name,
        phone: contractPromptLead.whatsapp,
        cpf: contractCpf || null,
        status: 'Ativo',
        type: 'Pessoa Física',
      }]);

      if (clientError) {
        alert(`Erro ao criar cliente: ${clientError.message}`);
        return;
      }

      await supabase.from('leads').update({ status: 'Atendido', funnel_stage: 'Fechamento' }).eq('id', contractPromptLead.id);
      await addHistory(contractPromptLead.id, contractPromptLead.history || [], `Convertido em Cliente (Contrato Gerado)`, 'system');
      
      setContractPromptLead(null);
      setContractCpf('');
      setContractValue('');
      fetchLeads();
  }

  const convertToClient = async (lead: Lead) => {
    setContractPromptLead(lead);
  }

  const leadTiming = useMemo(() => {
    const map = new Map<string, { overdue: boolean, nextActionAt: number }>()
    for (const lead of leads) {
      map.set(lead.id, {
        overdue: isLeadAtrasadoOuHoje(lead),
        nextActionAt: lead.next_action_date ? new Date(lead.next_action_date).getTime() : 0,
      })
    }
    return map
  }, [leads])

  const counts = useMemo<Record<string, number>>(() => {
    const byStatus: Record<string, number> = {}
    let attention = 0
    for (const lead of leads) {
      byStatus[lead.status] = (byStatus[lead.status] || 0) + 1
      if (leadTiming.get(lead.id)?.overdue) attention += 1
    }
    return {
      'Requer Atenção Hoje': attention,
      'Todos': leads.length,
      'Em Atendimento': byStatus['Em Atendimento'] || 0,
      'Atendido': byStatus['Atendido'] || 0,
      'Descartado': byStatus['Descartado'] || 0,
      'Stand-by': byStatus['Stand-by'] || 0,
    }
  }, [leads, leadTiming])

  const filteredLeads = useMemo(() => leads.filter(lead => {
    if (filter === 'Todos') return true;
    if (filter === 'Requer Atenção Hoje') return leadTiming.get(lead.id)?.overdue;
    return lead.status === filter;
  }).sort((a, b) => {
      // 1. Atrasados / Hoje primeiro (se em atendimento)
      const isAtrasadoA = leadTiming.get(a.id)?.overdue;
      const isAtrasadoB = leadTiming.get(b.id)?.overdue;

      if (isAtrasadoA && !isAtrasadoB) return -1;
      if (!isAtrasadoA && isAtrasadoB) return 1;

      // 2. Depois pela data da próxima ação
      return (leadTiming.get(a.id)?.nextActionAt ?? 0) - (leadTiming.get(b.id)?.nextActionAt ?? 0);
  }), [leads, filter, leadTiming])

  const activeLeadsCount = leads.filter(l => l.status === 'Em Atendimento' || l.status === 'Stand-by').length
  const attendedLeadsCount = leads.filter(l => l.status === 'Atendido').length
  const conversionRate = leads.length > 0 ? Math.round((attendedLeadsCount / leads.length) * 100) : 0

  return (
    <DashboardLayout>
      <div className="space-y-6 pb-20">
        <div className="flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
          <div className="min-w-0">
            <ModuleHeader 
              icon={MessageSquare}
              title="Gestão de Leads" 
              description="Atendimento rápido e eficiente."
            />
          </div>
          <div className="flex flex-wrap items-center gap-2 self-start md:justify-end md:self-auto">
            <BtnAcao slug="leads.create" type="button" onClick={() => { setIsDrawerOpen(true); setEditingLead(null); }} className="inline-flex items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-blue-600 to-cyan-500 px-4 py-2.5 text-sm font-bold text-white shadow-[0_8px_18px_-8px_rgba(37,99,235,.55)] transition-all hover:from-blue-700 hover:to-cyan-600 disabled:cursor-not-allowed disabled:opacity-40">
              <Plus size={18} /> Novo Atendimento
            </BtnAcao>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3 sm:gap-4">
          <KpiCard title="Leads Ativos" value={activeLeadsCount} icon={Users} />
          <KpiCard title="Taxa de Conversão" value={formatPercent(conversionRate, true, 0)} icon={Target} />
          <KpiCard title="Tempo Médio Resposta" value="2h" icon={Clock} />
        </div>

        <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-[#e3e8f2] bg-white p-3 shadow-[0_10px_30px_rgba(20,35,70,.06),0_2px_6px_rgba(20,35,70,.04)]">
          <Filter size={16} className="shrink-0 text-slate-400" />
          <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1.5">
          {['Requer Atenção Hoje', 'Todos', 'Em Atendimento', 'Atendido', 'Descartado', 'Stand-by'].map(f => (
            <button 
              key={f} 
              onClick={() => setFilter(f)}
              className={cn(
                  "inline-flex items-center gap-2 whitespace-nowrap rounded-full px-3 py-1.5 text-xs font-bold transition-all",
                  filter === f
                    ? f === 'Requer Atenção Hoje'
                      ? "bg-rose-600 text-white shadow-[0_8px_18px_-8px_rgba(225,29,72,.55)]"
                      : "bg-gradient-to-r from-blue-600 to-cyan-500 text-white shadow-[0_8px_18px_-8px_rgba(37,99,235,.55)]"
                    : f === 'Requer Atenção Hoje'
                      ? "border border-rose-200 bg-rose-50 text-rose-700 hover:bg-rose-100"
                      : "border border-[#e3e8f2] bg-white text-slate-600 hover:border-blue-200 hover:bg-[#f6faff] hover:text-blue-700"
              )}
            >
              {f}
              <span className={cn(
                  "rounded-full px-1.5 py-0.5 text-[10px] font-extrabold",
                  filter === f ? "bg-white/25 text-white" :
                    f === 'Requer Atenção Hoje' ? "bg-rose-200 text-rose-800" :
                    "bg-slate-100 text-slate-500"
              )}>
                  {counts[f] || 0}
              </span>
            </button>
          ))}
          </div>
        </div>

        <Drawer
          isOpen={isDrawerOpen}
          onClose={() => setIsDrawerOpen(false)}
          title={editingLead ? 'Editando Atendimento' : 'Novo Atendimento'}
          footer={
            <div className="flex flex-nowrap items-center justify-end gap-3">
              <button type="button" onClick={() => setIsDrawerOpen(false)} className={SYNAPSE_SECONDARY}>
                <X size={16} />
                Cancelar
              </button>
              <BtnAcao
                slug={editingLead ? 'leads.update' : 'leads.create'}
                type="button"
                onClick={editingLead ? saveLead : addLead}
                className={SYNAPSE_PRIMARY}
              >
                {editingLead ? <Save size={16} /> : <Plus size={16} />}
                {editingLead ? 'Salvar Alterações' : 'Registrar Lead'}
              </BtnAcao>
            </div>
          }
        >
          <div className="space-y-4">
            <FormSection title="Contato" icon={Phone}>
              <div>
                <label className={SYNAPSE_LABEL} htmlFor="lead-name">Nome do cliente</label>
                <input id="lead-name" placeholder="Nome do Cliente" className={SYNAPSE_INPUT} value={name} onChange={e => setName(e.target.value)} />
              </div>
              <div>
                <label className={SYNAPSE_LABEL} htmlFor="lead-whatsapp">WhatsApp</label>
                <input id="lead-whatsapp" placeholder="(00) 00000-0000" className={SYNAPSE_INPUT} value={whatsapp} onChange={e => handleWhatsappChange(e.target.value)} />
              </div>
            </FormSection>

            <FormSection title="Caso" icon={MessageSquare}>
              <div>
                <label className={SYNAPSE_LABEL} htmlFor="lead-subject">Assunto</label>
                <input id="lead-subject" placeholder="Assunto" className={SYNAPSE_INPUT} value={subject} onChange={e => setSubject(e.target.value)} />
              </div>
              <div>
                <label className={SYNAPSE_LABEL} htmlFor="lead-description">Descrição do problema</label>
                <textarea id="lead-description" placeholder="Descrição do Problema" className={SYNAPSE_INPUT} rows={4} value={description} onChange={e => setDescription(e.target.value)} />
              </div>
            </FormSection>

            <FormSection title="Origem e vínculo" icon={Target}>
              <div>
                <label className={SYNAPSE_LABEL} htmlFor="lead-indicator">Indicador (opcional)</label>
                <select id="lead-indicator" className={SYNAPSE_INPUT} value={indicatorId} onChange={e => setIndicatorId(e.target.value)}>
                  <option value="">Selecione um Indicador (Opcional)</option>
                  {indicators.map(ind => <option key={ind.id} value={ind.id}>{ind.name}</option>)}
                </select>
              </div>
              <div>
                <label className={SYNAPSE_LABEL} htmlFor="lead-source">Fonte de prospecção</label>
                <input id="lead-source" placeholder="Fonte de Prospecção" className={SYNAPSE_INPUT} value={prospectingSource} onChange={e => setProspectingSource(e.target.value)} />
              </div>
            </FormSection>

            {insights && (
              <div className="rounded-xl border border-purple-200 bg-purple-50 p-4 text-sm text-purple-900">
                <h4 className="mb-2 font-bold">Insights do Inteligente:</h4>
                <div className="whitespace-pre-wrap">{insights}</div>
              </div>
            )}
            {isAnalyzing && <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 text-sm text-slate-500">Analisando com Inteligência Artificial...</div>}
          </div>
        </Drawer>

        <div className="overflow-hidden rounded-2xl border border-[#e3e8f2] bg-white shadow-[0_10px_30px_rgba(20,35,70,.06),0_2px_6px_rgba(20,35,70,.04)]">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#eef2f9] px-4 py-3">
            <div className="flex items-center gap-2">
              <h2 className="text-sm font-bold text-slate-800">Atendimentos</h2>
              <span className="syn-pill bg-blue-50 text-blue-600">{filteredLeads.length}</span>
            </div>
            <span className="text-[10px] font-bold uppercase tracking-[0.12em] text-slate-400">
              Ordenados por urgência
            </span>
          </div>
          <div className="syn-scroll hidden overflow-x-auto md:block">
            <table className="w-full min-w-[900px] text-left">
              <thead>
                <tr>
                  <th className="p-4 text-sm font-medium text-slate-500 w-16">Score</th>
                  <th className="p-4 text-sm font-medium text-slate-500">Lead</th>
                  <th className="p-4 text-sm font-medium text-slate-500 min-w-[200px]">Funil</th>
                  <th className="p-4 text-sm font-medium text-slate-500">Próxima Ação</th>
                  <th className="p-4 text-sm font-medium text-slate-500 text-center w-48">Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
              {filteredLeads.map(lead => (
                <React.Fragment key={lead.id}>
                <tr 
                  onClick={() => setExpandedLeadId(expandedLeadId === lead.id ? null : lead.id)}
                  className={cn("cursor-pointer", getLeadRowTone(lead, expandedLeadId === lead.id))}
                >
                  <td className="p-4">
                    <div className="flex items-center justify-center w-8 h-8 rounded-full bg-slate-100 text-lg" title={lead.score === '🔥' ? 'Lead Quente / Urgente' : ''} >
                        {lead.score || '❄️'}
                    </div>
                  </td>
                  <td className="p-4">
                    <div className="font-semibold text-slate-900">{lead.name}</div>
                    <div className="text-xs text-slate-500">{lead.whatsapp}</div>
                    <span className={cn(
                      "mt-1 inline-flex rounded-full border px-2 py-0.5 text-[10px] font-bold",
                      statusColors[lead.status] || 'bg-slate-100 text-slate-600 border-slate-200'
                    )}>
                      {lead.status}
                    </span>
                  </td>
                  <td className="p-4 text-sm text-slate-700">
                    <FunnelStage lead={lead} onAdvance={updateFunnelStage} />
                  </td>
                  <td className="p-4">
                     <div className="text-sm font-medium text-slate-900 break-words">{getNextActionInfo(lead).type}</div>
                     <div className={cn("text-xs font-semibold break-words", getNextActionInfo(lead).isOverdue ? "text-rose-500" : "text-emerald-600")}>
                         {getNextActionInfo(lead).label}
                     </div>
                  </td>
                  <td className="p-4 text-center" onClick={(e) => e.stopPropagation()}>
                    <div className="flex gap-1 justify-center relative">
                        <div className="relative">
                            <button onClick={() => { setActiveAgendaMenu(null); setActiveWhatsappMenu(activeWhatsappMenu === lead.id ? null : lead.id); }} className="rounded-lg border border-transparent p-2 text-emerald-600 transition-colors hover:border-emerald-100 hover:bg-emerald-50" title="WhatsApp Rápido"><Zap size={16} /></button>
                            {activeWhatsappMenu === lead.id && (
                                <WhatsappTemplatesMenu
                                    onClose={() => setActiveWhatsappMenu(null)}
                                    onSelect={(t) => handleWhatsappClick(lead, t)}
                                />
                            )}
                        </div>
                        <button 
                            onClick={() => { 
                                window.open(`tel:${lead.whatsapp}`, '_self');
                                setCallPromptLead(lead); 
                            }} 
                            className="rounded-lg border border-transparent p-2 text-slate-500 transition-colors hover:border-blue-100 hover:bg-[#f6faff] hover:text-blue-600" title="Marcar Ligação"
                        >
                            <Phone size={16} />
                        </button>
                        
                        <div className="relative">
                            <button onClick={() => { setActiveWhatsappMenu(null); setActiveAgendaMenu(activeAgendaMenu === lead.id ? null : lead.id); }} className="rounded-lg border border-transparent p-2 text-amber-600 transition-colors hover:border-amber-100 hover:bg-amber-50" title="Agendar">
                                <Calendar size={16} />
                            </button>
                            {activeAgendaMenu === lead.id && (
                                <AgendaMenu
                                    onClose={() => setActiveAgendaMenu(null)}
                                    onSelect={(days, label) => handleSchedule(lead, days, label)}
                                />
                            )}
                        </div>

                        <button onClick={() => convertToClient(lead)} className="rounded-lg border border-transparent p-2 text-blue-600 transition-colors hover:border-blue-100 hover:bg-[#edf5ff]" title="Avançar para Contrato"><UserPlus size={16} /></button>
                    </div>
                  </td>
                </tr>
                {expandedLeadId === lead.id && (
                    <tr className="border-y border-[#e3e8f2] bg-[#f8fbfe]">
                        <td colSpan={5} className="p-6">
                            <LeadExpandedDetails
                                lead={lead}
                                isAnalyzing={isAnalyzingId === lead.id}
                                onEdit={editLead}
                                onDiscard={updateStatus}
                                onGenerateAi={generateAiAnalysisForLead}
                                onAdvanceFunnel={updateFunnelStage}
                            />
                        </td>
                    </tr>
                )}
                </React.Fragment>
              ))}
            </tbody>
          </table>
          </div>

          {/* Mobile Card View */}
          <div className="md:hidden divide-y divide-[#e8eef5]">
            {isLoading ? (
              <div className="p-8 text-center text-sm text-slate-500">
                <div className="animate-spin w-6 h-6 border-2 border-blue-600 border-t-transparent rounded-full mx-auto mb-3" />
                Buscando leads...
              </div>
            ) : filteredLeads.length === 0 ? (
              <div className="p-8 text-center text-sm text-slate-500">Nenhum lead encontrado com este filtro.</div>
            ) : (
              filteredLeads.map(lead => {
                const nextAction = getNextActionInfo(lead)
                const expanded = expandedLeadId === lead.id
                return (
                  <div key={lead.id} className={cn("relative p-4 space-y-3", getLeadRowTone(lead, expanded))}>
                    <div className="flex items-start justify-between gap-2">
                      <MobileField label="Lead" className="flex-1">
                        <span className="font-semibold text-slate-900 break-words">{lead.name}</span>
                        <div className="text-xs text-slate-500 break-words">{lead.whatsapp}</div>
                        <span className={cn(
                          "mt-1 inline-flex px-2 py-0.5 rounded-full border text-[10px] font-medium",
                          statusColors[lead.status] || 'bg-slate-100 text-slate-600 border-slate-200'
                        )}>
                          {lead.status}
                        </span>
                      </MobileField>
                      <button
                        type="button"
                        onClick={() => setExpandedLeadId(expanded ? null : lead.id)}
                        className="min-h-[40px] px-3 flex items-center gap-1 shrink-0 text-xs font-medium text-blue-600 bg-[#edf5ff] hover:bg-[#e3eeff] rounded-lg transition-colors"
                      >
                        {expanded ? 'Ocultar' : 'Detalhes'}
                        <ChevronRight size={14} className={cn("transition-transform", expanded && "rotate-90")} />
                      </button>
                    </div>

                    <MobileField label="Score">
                      <div className="flex items-center gap-2">
                        <span className="w-8 h-8 rounded-full bg-slate-100 text-lg flex items-center justify-center shrink-0" title={lead.score === '🔥' ? 'Lead Quente / Urgente' : ''}>
                          {lead.score || '❄️'}
                        </span>
                        <span className="text-sm text-slate-500">
                          {lead.score?.includes('🔥') ? 'Quente / Urgente' : lead.score?.includes('🌤') ? 'Morno' : 'Frio'}
                        </span>
                      </div>
                    </MobileField>

                    <MobileField label="Funil">
                      <FunnelStage lead={lead} onAdvance={updateFunnelStage} mobile />
                    </MobileField>

                    <MobileField label="Próxima Ação">
                      <div className="font-medium text-slate-900 break-words">{nextAction.type}</div>
                      <div className={cn("text-xs font-semibold break-words", nextAction.isOverdue ? "text-rose-500" : "text-emerald-600")}>
                        {nextAction.label}
                      </div>
                    </MobileField>

                    <MobileField label="Ações">
                      <div className="grid grid-cols-2 gap-2">
                        <button
                          onClick={() => { setActiveAgendaMenu(null); setActiveWhatsappMenu(activeWhatsappMenu === lead.id ? null : lead.id) }}
                          className="min-h-[40px] px-2 py-2 flex items-center justify-center gap-2 text-sm font-medium text-emerald-700 bg-emerald-50 hover:bg-emerald-100 rounded-lg transition-colors"
                        >
                          <Zap size={16} className="shrink-0" /> WhatsApp
                        </button>
                        <button
                          onClick={() => { window.open(`tel:${lead.whatsapp}`, '_self'); setCallPromptLead(lead) }}
                          className="min-h-[40px] px-2 py-2 flex items-center justify-center gap-2 text-sm font-medium text-slate-600 bg-slate-50 hover:bg-slate-100 rounded-lg transition-colors"
                        >
                          <Phone size={16} className="shrink-0" /> Ligar
                        </button>
                        <button
                          onClick={() => { setActiveWhatsappMenu(null); setActiveAgendaMenu(activeAgendaMenu === lead.id ? null : lead.id) }}
                          className="min-h-[40px] px-2 py-2 flex items-center justify-center gap-2 text-sm font-medium text-slate-600 bg-slate-50 hover:bg-slate-100 rounded-lg transition-colors"
                        >
                          <Calendar size={16} className="shrink-0" /> Agendar
                        </button>
                        <button
                          onClick={() => convertToClient(lead)}
                          className="min-h-[40px] px-2 py-2 flex items-center justify-center gap-2 text-sm font-medium text-blue-600 bg-[#edf5ff] hover:bg-[#e3eeff] rounded-lg transition-colors"
                        >
                          <UserPlus size={16} className="shrink-0" /> Contrato
                        </button>
                      </div>
                    </MobileField>
                    {activeWhatsappMenu === lead.id && (
                      <WhatsappTemplatesMenu
                        mobile
                        onClose={() => setActiveWhatsappMenu(null)}
                        onSelect={(t) => handleWhatsappClick(lead, t)}
                      />
                    )}
                    {activeAgendaMenu === lead.id && (
                      <AgendaMenu
                        mobile
                        onClose={() => setActiveAgendaMenu(null)}
                        onSelect={(days, label) => handleSchedule(lead, days, label)}
                      />
                    )}

                    {expanded && (
                      <div className="rounded-xl border border-[#e3e8f2] bg-[#f8fbfe] p-4">
                        <LeadExpandedDetails
                          lead={lead}
                          isAnalyzing={isAnalyzingId === lead.id}
                          onEdit={editLead}
                          onDiscard={updateStatus}
                          onGenerateAi={generateAiAnalysisForLead}
                          onAdvanceFunnel={updateFunnelStage}
                        />
                      </div>
                    )}
                  </div>
                )
              })
            )}
          </div>
        </div>
      </div>
      
      {/* Call Prompt Modal */}
      <Drawer
        isOpen={!!callPromptLead}
        onClose={() => setCallPromptLead(null)}
        title="Feedback da Ligação"
        footer={
          <div className="flex flex-nowrap items-center justify-end gap-3">
            <button type="button" onClick={() => setCallPromptLead(null)} className={SYNAPSE_SECONDARY}>
              <X size={16} />
              Cancelar
            </button>
            <BtnAcao slug="leads.update" type="button" onClick={handleCallComplete} className={SYNAPSE_PRIMARY}>
              <Save size={16} /> Salvar Feedback
            </BtnAcao>
          </div>
        }
      >
        <div className="space-y-4">
            <h4 className="font-semibold text-slate-900">Como foi a ligação com {callPromptLead?.name}?</h4>
            <div>
                <label className={SYNAPSE_LABEL} htmlFor="call-notes">Anotações da ligação</label>
                <textarea 
                    id="call-notes"
                    className={SYNAPSE_INPUT} 
                    rows={4} 
                    placeholder="Ex: Cliente não atendeu, ligar amanhã. Ou: Demonstrou interesse, enviar proposta."
                    value={callNotes}
                    onChange={e => setCallNotes(e.target.value)}
                />
            </div>
        </div>
      </Drawer>

      {/* Contract Generate Modal */}
      <Drawer
        isOpen={!!contractPromptLead}
        onClose={() => setContractPromptLead(null)}
        title="Avançar para Contrato"
        footer={
          <div className="flex flex-nowrap items-center justify-end gap-3">
            <button type="button" onClick={() => setContractPromptLead(null)} className={SYNAPSE_SECONDARY}>
              <X size={16} />
              Cancelar
            </button>
            <BtnAcao slug="clients.create" type="button" onClick={finishContract} className={SYNAPSE_PRIMARY}>
              <UserPlus size={16} /> Gerar Cliente e Fechar Contrato
            </BtnAcao>
          </div>
        }
      >
        <div className="space-y-4">
            <div className="rounded-xl border border-blue-100 bg-[#edf5ff] p-4">
                <div className="text-sm font-semibold text-blue-900">{contractPromptLead?.name}</div>
                <div className="text-xs text-blue-700">{contractPromptLead?.whatsapp}</div>
                <div className="mt-1 text-xs text-blue-700">{contractPromptLead?.subject}</div>
            </div>

            <FormSection title="Dados do contrato" icon={UserPlus}>
              <div>
                <label className={SYNAPSE_LABEL} htmlFor="contract-cpf">CPF do cliente (opcional por enquanto)</label>
                <input 
                    id="contract-cpf"
                    placeholder="000.000.000-00" 
                    className={SYNAPSE_INPUT} 
                    value={contractCpf} 
                    onChange={e => setContractCpf(e.target.value)} 
                />
              </div>
              <div>
                <label className={SYNAPSE_LABEL} htmlFor="contract-value">Valor base dos honorários</label>
                <input 
                    id="contract-value"
                    placeholder="Ex: R$ 5.000,00" 
                    className={SYNAPSE_INPUT} 
                    value={contractValue} 
                    onChange={e => setContractValue(e.target.value)} 
                />
              </div>
            </FormSection>
        </div>
      </Drawer>

    </DashboardLayout>
  )
}

