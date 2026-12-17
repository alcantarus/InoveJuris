'use client'

import React, { useState, useEffect, useRef, useMemo } from 'react'
import DashboardLayout from '../dashboard-layout'
import { ModuleHeader } from '@/components/ModuleHeader'
import { KPICard } from '@/components/ui/KPICard'
import { FileText, Upload, X, Download, ShieldAlert, BookOpen, Trash2, Search, CheckCircle2, Check, User, FileCheck, ArrowRight, Wrench, ChevronUp, ChevronDown, Users, FolderOpen, Tag } from 'lucide-react'
import PizZip from 'pizzip'
import Docxtemplater from 'docxtemplater'
import { supabase } from '@/lib/supabase'
import { VariablesDictionary } from '@/components/documents/VariablesDictionary'
import { BatchGenerate } from '@/components/documents/BatchGenerate'
import { TemplateStudio } from '@/components/documents/TemplateStudio'
import { GeneratedDocumentsPanel } from '@/components/documents/GeneratedDocumentsPanel'
import { removeAccents, normalizeSearchText, cn } from '@/lib/utils'
import {
  removeStorageFile,
  storagePathFromUrl,
  storageUrl,
  uploadStorageFile,
} from '@/lib/storage-client'
import { motion, AnimatePresence } from 'motion/react'
import { BtnAcao } from '@/components/BtnAcao'
import {
  BTN_CHIP,
  BTN_CHIP_ACTIVE,
  BTN_DANGER,
  BTN_DANGER_SOFT,
  BTN_ICON_DANGER,
  BTN_OUTLINE,
  BTN_PRIMARY,
  BTN_PRIMARY_FOOTER,
  BTN_SECONDARY,
  BTN_SECONDARY_SM,
} from '@/lib/button-styles'
import { useCan } from '@/lib/use-permission'
import { isMinorRow, MINOR_REDACTED_NAME } from '@/lib/parceiros/privacy'
import { safeErrorLabel } from '@/lib/safe-log'
import { removeDocumentTemplate } from '@/lib/documents/api-client'

// Padrão visual SYNAPSE das telas cadastrais: labels pequenas em caixa alta,
// inputs com foco azul suave e rodapé de ações fixo com gradiente azul → ciano.
const SYNAPSE_LABEL = 'mb-1.5 block text-[10px] font-bold uppercase tracking-[0.14em] text-slate-400'
const SYNAPSE_INPUT =
  'min-h-[44px] md:min-h-0 w-full rounded-xl border border-[#e3e8f2] bg-white px-3.5 py-2.5 text-base text-slate-800 sm:text-sm outline-none transition placeholder:text-slate-400 focus:border-blue-400 focus:ring-4 focus:ring-blue-500/10 disabled:cursor-not-allowed disabled:bg-slate-50'
const SYNAPSE_FOOTER =
  'sticky bottom-0 z-10 -mx-4 -mb-4 flex flex-wrap items-center justify-end gap-3 border-t border-slate-100 bg-white/95 px-4 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-3 backdrop-blur sm:-mx-6 sm:-mb-6 sm:px-6 sm:py-3'

// Função de Limpeza de Tags (String-based State Machine)
const cleanDuplicateTags = (xmlContent: string): string => {
  try {
    let xml = xmlContent;
    
    // 1. Remove noise tags that Word inserts
    xml = xml.replace(/<w:(proofErr|rsid[^>]*|lang|gramE|spellE|noBreakHyphen|softHyphen|lastRenderedPageBreak|bookmark[^>]*|commentRange[^>]*)[^>]*\/>/g, "");
    xml = xml.replace(/<w:(proofErr|rsid[^>]*|lang|gramE|spellE|bookmark[^>]*|commentRange[^>]*)>/g, "");
    xml = xml.replace(/<\/w:(proofErr|rsid[^>]*|lang|gramE|spellE|bookmark[^>]*|commentRange[^>]*)>/g, "");

    // 2. Merge split braces by removing XML tags between them
    // This safely turns [</w:t><w:t>[ into [[
    let previousXml = "";
    while (previousXml !== xml) {
        previousXml = xml;
        xml = xml.replace(/\[((?:<[^>]+>|\s)+)\[/g, '[[');
        xml = xml.replace(/\]((?:<[^>]+>|\s)+)\]/g, ']]');
    }

    // 3. Normalize multiple braces to exactly two (fixes [[[[ -> [[)
    xml = xml.replace(/\[\[+/g, "[[");
    xml = xml.replace(/\]\]+/g, "]]");

    return xml;
  } catch (e) {
    console.error("Erro na limpeza de tags:", e);
    return xmlContent;
  }
}

export default function DocumentosPage() {
  const canGenerate = useCan('doc_generation.create')
  const canSeeMinor = useCan('clients.minor.read')
  const canManageTemplates = useCan('doc_templates.read')
  const canCreateTemplate = useCan('doc_templates.create')
  const canSeeTemplates = canManageTemplates || canCreateTemplate
  const [activeTab, setActiveTab] = useState<'gestao' | 'geracao'>('geracao')
  const hasSetInitialTab = useRef(false)
  const [isDictionaryOpen, setIsDictionaryOpen] = useState(false)
  const [showRepairTool, setShowRepairTool] = useState(false)
  // Fluxo antigo: oculto por padrão, atrás de seção marcada como legado.
  const [showLegacy, setShowLegacy] = useState(false)
  const [historyRefresh, setHistoryRefresh] = useState(0)
  const shownTab = canGenerate ? activeTab : 'gestao'

  useEffect(() => {
    if (!hasSetInitialTab.current) {
      if (!canGenerate && canSeeTemplates) {
        setTimeout(() => setActiveTab('gestao'), 0)
      }
      hasSetInitialTab.current = true
    }
  }, [canGenerate, canSeeTemplates])
  const [file, setFile] = useState<File | null>(null)
  const [tags, setTags] = useState<string[]>([])
  const [mapping, setMapping] = useState<Record<string, string>>({})
  const [selectedTemplateId, setSelectedTemplateId] = useState<string | null>(null)
  const [selectedClientId, setSelectedClientId] = useState<string | null>(null)
  const [selectedClient2Id, setSelectedClient2Id] = useState<string | null>(null)
  const [templates, setTemplates] = useState<any[]>([])
  const [clients, setClients] = useState<any[]>([])
  const [selectedCategory, setSelectedCategory] = useState<string>('Todos')

  const availableVariables = [
    { path: 'name', label: 'Nome do Cliente' },
    { path: 'email', label: 'E-mail' },
    { path: 'phone', label: 'Telefone' },
    { path: 'address', label: 'Endereço' },
    { path: 'addressNumber', label: 'Número' },
    { path: 'addressComplement', label: 'Complemento' },
    { path: 'neighborhood', label: 'Bairro' },
    { path: 'city', label: 'Cidade' },
    { path: 'uf', label: 'UF' },
    { path: 'cep', label: 'CEP' },
    { path: 'document', label: 'CPF/CNPJ' },
    { path: 'birthDate', label: 'Data de Nascimento' },
    { path: 'profession', label: 'Profissão' },
    { path: 'civilStatus', label: 'Estado Civil' },
    { path: 'pisNisNit', label: 'PIS/NIS/NIT' },
    { path: 'legalRepresentative', label: 'Representante Legal' },
  ]

  const [repairFile, setRepairFile] = useState<File | null>(null)
  const [isRepairing, setIsRepairing] = useState(false)

  const handleRepairUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!file) return

    setRepairFile(file)
    setIsRepairing(true)

    try {
        const arrayBuffer = await file.arrayBuffer()
        const zip = new PizZip(arrayBuffer)
        
        // Itera sobre TODOS os arquivos XML do documento (documento, cabeçalhos, rodapés)
        const filesToClean = Object.keys(zip.files).filter(path => 
            path.endsWith('.xml') && path.startsWith('word/')
        );

        let fixedCount = 0;

        if (filesToClean.length > 0) {
            filesToClean.forEach(filePath => {
                const docXml = zip.file(filePath)?.asText();
                if (docXml) {
                    const cleanedXml = cleanDuplicateTags(docXml);
                    if (cleanedXml !== docXml) {
                        fixedCount++;
                        zip.file(filePath, cleanedXml);
                    }
                }
            });
        }

        if (fixedCount > 0) {
            const out = zip.generate({ 
                type: 'blob', 
                mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' 
            })
            
            // Download automático
            const url = URL.createObjectURL(out)
            const a = document.createElement('a')
            a.href = url
            a.download = `CORRIGIDO_${file.name}`
            document.body.appendChild(a)
            a.click()
            document.body.removeChild(a)
            URL.revokeObjectURL(url)
            
            alert(`Sucesso! Encontramos e corrigimos erros em ${fixedCount} locais do arquivo. O download do arquivo corrigido iniciará automaticamente.\n\nPor favor, use este novo arquivo para gerar seus documentos.`)
        } else {
            alert('Não encontramos erros de tags duplicadas neste arquivo. Ele parece estar correto!')
        }

    } catch (error) {
        console.error('Erro ao reparar arquivo:', error)
        alert('Ocorreu um erro ao tentar reparar o arquivo. Verifique se é um .docx válido.')
    } finally {
        setIsRepairing(false)
        setRepairFile(null)
    }
  }

  const handleDeleteTemplate = async (templateId: string, templateName?: string) => {
    const nome = templateName || 'este modelo'
    if (!confirm(`Arquivar/apagar o modelo "${nome}"? Se ele já foi publicado ou gerou documento, será arquivado e o histórico fica preservado. Só rascunho nunca publicado é apagado de verdade.`)) return
    try {
      const result = await removeDocumentTemplate(templateId)
      setTemplates(prev => prev.filter(t => t.id !== templateId))
      if (selectedTemplateId === templateId) setSelectedTemplateId(null)
      alert(result.message)
    } catch (error) {
      alert(error instanceof Error ? error.message : 'Erro ao arquivar/apagar modelo. Tente novamente.')
    }
  }

  const handleGenerate = async () => {
    if (selectedTemplateId && selectedClientId) {
      await generateDocument(selectedTemplateId, selectedClientId, selectedClient2Id)
    } else {
      alert('Selecione um modelo e um cliente principal!')
    }
  }

  const fetchData = async () => {
    const { data: templatesData } = await supabase.from('document_templates').select('*')
    const { data: clientsData } = await supabase.from('clients').select('id, name, document, "isMinor", "birthDate"')
    return { templatesData, clientsData }
  }

  useEffect(() => {
    const loadData = async () => {
      const { templatesData, clientsData } = await fetchData()
      setTemplates(templatesData || [])
      setClients(clientsData || [])
    }
    loadData()
  }, [])

  const [templateName, setTemplateName] = useState('')
  const [templateCategory, setTemplateCategory] = useState('Contratos')
  const [isSaving, setIsSaving] = useState(false)
  const [isGenerating, setIsGenerating] = useState(false)
  const [templateSearch, setTemplateSearch] = useState('')
  const [clientSearch, setClientSearch] = useState('')
  const [client2Search, setClient2Search] = useState('')
  const [savedTemplateSearch, setSavedTemplateSearch] = useState('')
  const [savedTemplateCategory, setSavedTemplateCategory] = useState('Todos')

  const normalizedTemplateSearch = useMemo(() => normalizeSearchText(templateSearch), [templateSearch])
  const normalizedClientSearch = useMemo(() => normalizeSearchText(clientSearch), [clientSearch])
  const normalizedClient2Search = useMemo(() => normalizeSearchText(client2Search), [client2Search])

  const templatesWithNames = useMemo(
    () => templates.map(template => ({ template, name: normalizeSearchText(template.name) })),
    [templates]
  )
  const clientsWithNames = useMemo(
    () => clients.map(client => ({ client, name: normalizeSearchText(client.name) })),
    [clients]
  )

  const filteredTemplates = useMemo(
    () => templatesWithNames
      .filter(({ template, name }) =>
        (selectedCategory === 'Todos' || (template.category || 'Geral') === selectedCategory) &&
        (!normalizedTemplateSearch || name.includes(normalizedTemplateSearch))
      )
      .map(entry => entry.template),
    [templatesWithNames, selectedCategory, normalizedTemplateSearch]
  )

  const templateCategories = useMemo(
    () => Array.from(new Set(templates.map(t => t.category || 'Geral'))),
    [templates]
  )

  const normalizedSavedTemplateSearch = useMemo(
    () => normalizeSearchText(savedTemplateSearch),
    [savedTemplateSearch]
  )

  const filteredSavedTemplates = useMemo(
    () => templatesWithNames
      .filter(({ template, name }) =>
        (savedTemplateCategory === 'Todos' || (template.category || 'Geral') === savedTemplateCategory) &&
        (!normalizedSavedTemplateSearch || name.includes(normalizedSavedTemplateSearch))
      )
      .map(entry => entry.template),
    [templatesWithNames, savedTemplateCategory, normalizedSavedTemplateSearch]
  )

  const selectedTemplate = useMemo(
    () => templates.find(t => t.id === selectedTemplateId) || null,
    [templates, selectedTemplateId]
  )

  const filteredClients = useMemo(
    () => clientsWithNames
      .filter(({ client, name }) =>
        (!normalizedClientSearch || name.includes(normalizedClientSearch)) &&
        // A2: busca não casa nome de menor sem clients.minor.read.
        (canSeeMinor || !normalizedClientSearch || !isMinorRow(client))
      )
      .map(entry => entry.client),
    [clientsWithNames, normalizedClientSearch, canSeeMinor]
  )

  const filteredSecondaryClients = useMemo(
    () => clientsWithNames
      .filter(({ client, name }) =>
        client.id !== selectedClientId &&
        (!normalizedClient2Search || name.includes(normalizedClient2Search)) &&
        (canSeeMinor || !normalizedClient2Search || !isMinorRow(client))
      )
      .map(entry => entry.client),
    [clientsWithNames, selectedClientId, normalizedClient2Search, canSeeMinor]
  )

  const handleFileUpload = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const uploadedFile = event.target.files?.[0]
    if (uploadedFile) {
      setFile(uploadedFile)
      setTemplateName(uploadedFile.name.replace('.docx', ''))
      
      const reader = new FileReader()
      reader.onload = (e) => {
        try {
            const content = e.target?.result as ArrayBuffer
            const zip = new PizZip(content)
            
            // --- SANITIZAÇÃO DO XML ANTES DE EXTRAIR AS TAGS ---
            const filesToClean = Object.keys(zip.files).filter(path => 
                path.endsWith('.xml') && path.startsWith('word/')
            );
            
            if (filesToClean.length > 0) {
                filesToClean.forEach(filePath => {
                    const docXml = zip.file(filePath)?.asText();
                    if (docXml) {
                        const cleanedXml = cleanDuplicateTags(docXml);
                        if (cleanedXml !== docXml) {
                            zip.file(filePath, cleanedXml);
                        }
                    }
                });
            }
            // ---------------------------------------------------

            const doc = new Docxtemplater(zip, { paragraphLoop: true, linebreaks: true })
            
            // Extract tags
            const text = doc.getFullText()
            
            // Check for double brackets [[ ]]
            const bracketRegex = /\[\[([^\]]+)\]\]/g
            const bracketMatches = Array.from(text.matchAll(bracketRegex), m => m[1].trim())
            
            const uniqueTags = Array.from(new Set(bracketMatches))

            if (uniqueTags.length === 0) {
                const singleBracketRegex = /\[([^\]]+)\]/g
                const singleMatches = Array.from(text.matchAll(singleBracketRegex))
                if (singleMatches.length > 0) {
                    // Aviso mais suave, sem bloquear ou assustar
                    console.warn('Possíveis colchetes simples detectados.')
                }
            }

            setTags(uniqueTags)
        } catch (error) {
            console.error("Erro ao processar arquivo:", error);
            alert("Erro ao processar o arquivo. Verifique se o documento possui tags válidas.");
        }
      }
      reader.readAsArrayBuffer(uploadedFile)
    }
  }

  const handleMappingChange = (tag: string, value: string) => {
    setMapping(prev => ({ ...prev, [tag]: value }))
  }

  const handleSaveTemplate = async () => {
    if (!file) return
    setIsSaving(true)
    
    try {
      // 1. Upload feito no servidor com service role
      const fileName = `${Date.now()}_${file.name}`
      const { path } = await uploadStorageFile('templates', file, {
        path: fileName,
      })

      // 2. Save template to DB
      const { data: template, error: templateError } = await supabase
        .from('document_templates')
        .insert({ 
          name: templateName, 
          category: templateCategory, 
          file_url: path
        })
        .select()
        .single()

      if (templateError) {
        console.error('Erro no Banco de Dados:', templateError)
        throw new Error(`Erro ao salvar no Banco de Dados: ${templateError.message}`)
      }

      // 3. Save variables mapping if any
      if (tags.length > 0) {
        const variables = Object.entries(mapping).map(([tag, path]) => ({
          template_id: template.id,
          variable_tag: tag,
          data_source_path: path,
          data_type: 'String'
        }))
        
        if (variables.length > 0) {
          const { error: varError } = await supabase
            .from('template_variables')
            .insert(variables)

          if (varError) throw varError
        }
      }

      alert('Modelo salvo com sucesso!')
      
      // Refresh list
      const { templatesData } = await fetchData()
      setTemplates(templatesData || [])
      
      // Reset form
      setFile(null)
      setTags([])
      setMapping({})
      setTemplateName('')
      setTemplateCategory('Contratos')
      
    } catch (error: any) {
      console.error('Error saving template:', error)
      if (error.message?.includes('Bucket not found') || error.error === 'Bucket not found') {
        alert('Erro: O bucket "templates" não foi encontrado no Supabase.\n\nPor favor, crie um bucket público chamado "templates" no painel do Supabase Storage.')
      } else {
        alert(`Erro ao salvar modelo: ${error.message || 'Erro desconhecido'}`)
      }
    } finally {
      setIsSaving(false)
    }
  }

  const generateDocument = async (templateId: string, clientId: string, client2Id?: string | null) => {
    // A2: geração legada no navegador também exige clients.minor.read
    // quando envolve menor — conferido antes de buscar o cadastro completo.
    const envolvidos = clients.filter(c => String(c.id) === String(clientId) || (client2Id && String(c.id) === String(client2Id)))
    if (!canSeeMinor && envolvidos.some(c => isMinorRow(c))) {
      alert('Este documento envolve cadastro de menor de idade. É necessária a permissão de ver cadastro de menor (clients.minor.read) para gerar.')
      return
    }
    setIsGenerating(true)
    try {
      
      // 1. Fetch template and variables
      const { data: template, error: templateError } = await supabase
        .from('document_templates')
        .select('*')
        .eq('id', templateId)
        .single()
      
      if (templateError) throw new Error(`Erro ao buscar modelo: ${templateError.message}`)
      if (!template) throw new Error('Modelo não encontrado')

      const { data: vars, error: varsError } = await supabase
        .from('template_variables')
        .select('*')
        .eq('template_id', templateId)

      if (varsError) throw new Error(`Erro ao buscar variáveis: ${varsError.message}`)

      if (!vars || vars.length === 0) {
        alert('AVISO: Este modelo não possui variáveis configuradas no sistema.\n\nO documento será gerado sem substituições. Se você espera ver dados preenchidos, verifique se fez o upload do modelo corretamente com as tags [[ ]] e se elas foram detectadas.')
      }

      // 2. Fetch client data
      const { data: client, error: clientError } = await supabase
        .from('clients')
        .select('*')
        .eq('id', clientId)
        .single()

      if (clientError) throw new Error(`Erro ao buscar cliente: ${clientError.message}`)
      if (!client) throw new Error('Cliente não encontrado')

      // Fetch second client if selected
      let client2 = null
      if (client2Id) {
        const { data: c2, error: c2Error } = await supabase
          .from('clients')
          .select('*')
          .eq('id', client2Id)
          .single()

        if (c2Error) throw new Error(`Erro ao buscar segundo cliente: ${c2Error.message}`)
        client2 = c2
      }

      // Rechecagem com o cadastro buscado (a lista da tela pode estar
      // desatualizada): menor sem clients.minor.read não gera.
      if (!canSeeMinor && (isMinorRow(client) || isMinorRow(client2))) {
        throw new Error('Este documento envolve cadastro de menor de idade. É necessária a permissão de ver cadastro de menor (clients.minor.read) para gerar.')
      }

      // 3. Prepare data
      const templateContext: any = {
        clients: client,
        client2: client2,
        // Adicione outros contextos aqui se necessário (ex: process, contract)
      }
      
      const templateData: Record<string, string> = {}
      
      if (vars && vars.length > 0) {
        vars.forEach((v: { data_source_path: string; variable_tag: string }) => {
          // A tag no banco é salva SEM os colchetes, ex: "clients.name" ou "nome"
          // O docxtemplater espera a chave exatamente como está dentro do [[ ]] no Word.
          
          if (v.data_source_path) {
            // data_source_path é o caminho no objeto de dados, ex: "clients.name"
            const pathParts = v.data_source_path.split('.')
            
            let value = undefined
            try {
              // Tenta resolver o valor navegando no objeto templateContext
              value = pathParts.reduce((obj: any, key: string) => obj?.[key], templateContext)
            } catch (e) {
              console.warn(`Erro ao acessar caminho ${v.data_source_path}:`, e)
            }
            
            // Se o valor for encontrado, atribui. Se não, string vazia.
            templateData[v.variable_tag] = value !== undefined && value !== null ? String(value) : ''
          } else {
             templateData[v.variable_tag] = ''
          }
        })
      }
      

      // 4. Generate doc
      const response = await fetch(storageUrl(template.file_url, 'templates'))
      if (!response.ok) throw new Error(`Erro ao baixar arquivo do template: ${response.statusText}`)
      
      const arrayBuffer = await response.arrayBuffer()
      
      
      let doc;
      try {
        // Carrega o zip
        const zip = new PizZip(arrayBuffer)
        let delimiters = { start: '[[', end: ']]' };

        // --- SANITIZAÇÃO DO XML (SOLUÇÃO DEFINITIVA - STRING STATE MACHINE) ---
        try {
            // Itera sobre TODOS os arquivos XML do documento (documento, cabeçalhos, rodapés)
            const filesToClean = Object.keys(zip.files).filter(path => 
                path.endsWith('.xml') && path.startsWith('word/')
            );

            if (filesToClean.length > 0) {
                
                filesToClean.forEach(filePath => {
                    const docXml = zip.file(filePath)?.asText();
                    if (docXml) {
                        const cleanedXml = cleanDuplicateTags(docXml);
                        if (cleanedXml !== docXml) {
                            zip.file(filePath, cleanedXml);
                        }
                    }
                });
            }
        } catch (e) {
            console.warn("Falha na limpeza do XML:", e);
        }
        // ---------------------------------------------

        // Inicializa o Docxtemplater
        doc = new Docxtemplater(zip, { 
          paragraphLoop: true, 
          linebreaks: true,
          delimiters
        })
        
        // Define os dados e renderiza
        doc.setData(templateData)
        doc.render()
      } catch (error: any) {
        // Log profundo para debug no console do navegador
        console.error('Erro ao processar o modelo:', safeErrorLabel(error));
        if (error.properties && error.properties.errors) {
        }

        // Tratamento para MultiError (erros de sintaxe de tags)
        const errors = error?.properties?.errors || error?.errors;
        
        if (Array.isArray(errors) && errors.length > 0) {
           const messages = errors.map((e: any) => {
             return `- ${e.properties?.explanation || e.message || 'Erro desconhecido na tag'}`;
           }).join('\n');
           
           throw new Error(`Não foi possível corrigir automaticamente o modelo. Erros encontrados:\n${messages}\n\nPor favor, revise as variáveis no Word.`);
        }
        
        throw new Error(`Erro ao processar o modelo: ${error.message}`);
      }
      
      const out = doc.getZip().generate({ 
        type: 'blob', 
        mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' 
      })
      
      // Download
      const url = URL.createObjectURL(out)
      const a = document.createElement('a')
      a.href = url
      const safeClientName = client.name ? client.name.replace(/[^a-z0-9]/gi, '_') : 'Cliente'
      a.download = `Documento_${safeClientName}.docx`
      document.body.appendChild(a)
      a.click()
      document.body.removeChild(a)
      URL.revokeObjectURL(url)
      

    } catch (error: any) {
      console.error('Erro na geração do documento:', error)
      alert(`Falha ao gerar documento: ${error.message}`)
    } finally {
      setIsGenerating(false)
    }
  }

  return (
    <DashboardLayout>
      <div className="space-y-4 sm:space-y-6">
        <ModuleHeader
          icon={FileText}
          title="Gestão de Documentos"
          description="Crie, gerencie e automatize seus documentos jurídicos."
        />

        <div className="grid grid-cols-2 gap-2 [&>*]:min-w-0 sm:gap-3 lg:grid-cols-4">
          <KPICard title="Modelos salvos" value={templates.length} icon={FileText} color="blue" />
          <KPICard title="Clientes cadastrados" value={clients.length} icon={Users} color="emerald" />
          <KPICard title="Categorias de modelos" value={templateCategories.length} icon={FolderOpen} color="amber" />
          <KPICard title="Variáveis detectadas" value={tags.length} icon={Tag} color="slate" />
        </div>
        <p className="-mt-3 text-xs text-slate-400">
          Os números acima são do cadastro geral de modelos e clientes. A geração oficial é o lote abaixo, com registro no histórico.
        </p>

        <div className="ij-tabbar -mx-1 flex max-w-full items-center gap-2 overflow-x-auto px-1 pb-1 sm:mx-0 sm:flex-wrap sm:overflow-visible sm:px-0 sm:pb-0">
          {canGenerate && (
            <button
              onClick={() => setActiveTab('geracao')}
              className={cn(
                'inline-flex min-h-11 items-center justify-center gap-2 rounded-full border px-4 py-2 text-sm font-semibold shrink-0 whitespace-nowrap transition-all sm:min-h-0',
                shownTab === 'geracao'
                  ? 'border-[#cfe2ff] bg-[#e3eeff] text-[#2563eb] shadow-sm'
                  : 'border-slate-200 bg-white text-slate-600 hover:border-blue-200 hover:text-blue-600'
              )}
            >
              <FileText size={16} />
              Geração de Documentos
            </button>
          )}
          {canSeeTemplates && (
            <button
              onClick={() => setActiveTab('gestao')}
              className={cn(
                'inline-flex min-h-11 items-center justify-center gap-2 rounded-full border px-4 py-2 text-sm font-semibold shrink-0 whitespace-nowrap transition-all sm:min-h-0',
                shownTab === 'gestao'
                  ? 'border-[#cfe2ff] bg-[#e3eeff] text-[#2563eb] shadow-sm'
                  : 'border-slate-200 bg-white text-slate-600 hover:border-blue-200 hover:text-blue-600'
              )}
            >
              <BookOpen size={16} />
              Gestão de Modelos
            </button>
          )}
          <button
            onClick={() => setShowLegacy(!showLegacy)}
            aria-pressed={showLegacy}
            className={cn(
              'inline-flex min-h-11 items-center justify-center gap-2 rounded-full border border-dashed px-4 py-2 text-sm font-semibold shrink-0 whitespace-nowrap transition-all sm:ml-auto sm:min-h-0',
              showLegacy
                ? 'border-amber-300 bg-amber-50 text-amber-700'
                : 'border-slate-300 bg-white text-slate-400 hover:text-slate-600'
            )}
          >
            <Wrench size={16} />
            Legado (temporário)
          </button>
        </div>

        {showLegacy && (
          <div className="rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800" role="alert">
            <strong>Você está vendo o fluxo antigo.</strong> Ele gera documentos sem o registro e as conferências do caminho oficial e será removido. Prefira “Geração de Documentos” (lote) e “Gestão de Modelos”.
          </div>
        )}

        {!canGenerate && !canSeeTemplates ? (
          <div className="rounded-2xl border border-slate-200 bg-white p-3.5 text-center shadow-sm sm:p-12">
            <div className="mx-auto mb-4 grid h-16 w-16 place-items-center rounded-full bg-rose-50 text-rose-500">
              <ShieldAlert size={30} />
            </div>
            <h2 className="text-xl font-bold text-slate-900">Acesso Restrito</h2>
            <p className="mt-2 text-slate-500">Você não tem permissão para acessar as funcionalidades deste módulo.</p>
          </div>
        ) : shownTab === 'gestao' ? (
          <div className="space-y-4 sm:space-y-6">
            <TemplateStudio />
            {showLegacy && (<>
            {/* Repair Tool Collapsible */}
            <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
                <button
                    onClick={() => setShowRepairTool(!showRepairTool)}
                    className="flex w-full items-center justify-between p-4 text-left transition-colors hover:bg-[#f6faff]"
                >
                    <div className="flex items-center gap-3">
                        <div className="grid h-10 w-10 shrink-0 place-items-center rounded-[10px] bg-amber-50 text-amber-600">
                            <Wrench size={18} />
                        </div>
                        <div>
                            <p className="text-[10px] font-bold uppercase tracking-[0.12em] text-slate-400">Utilitário</p>
                            <h3 className="font-semibold text-slate-900">Ferramenta de Reparo</h3>
                            <p className="text-xs text-slate-500">Corrigir erros de tags duplicadas em arquivos Word</p>
                        </div>
                    </div>
                    {showRepairTool ? <ChevronUp className="text-slate-400" /> : <ChevronDown className="text-slate-400" />}
                </button>
                
                <AnimatePresence>
                    {showRepairTool && (
                        <motion.div
                            initial={{ height: 0 }}
                            animate={{ height: 'auto' }}
                            exit={{ height: 0 }}
                            className="overflow-hidden"
                        >
                            <div className="border-t border-slate-100 bg-white p-3.5 sm:p-6">
                                <div className="max-w-2xl mx-auto text-center">
                                    <p className="text-slate-600 mb-4 sm:mb-6 text-sm">
                                        Se você está recebendo erros de &quot;Duplicate Tags&quot; ou &quot;Multi Error&quot;, faça o upload do arquivo aqui para limpá-lo automaticamente.
                                    </p>

                                    <div className="border-2 border-dashed border-slate-300 rounded-xl p-3.5 hover:bg-slate-50 sm:p-8 transition-colors cursor-pointer relative">
                                        <input 
                                            type="file" 
                                            accept=".docx" 
                                            onChange={handleRepairUpload} 
                                            className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
                                            disabled={isRepairing}
                                        />
                                        <div className="flex flex-col items-center">
                                            {isRepairing ? (
                                                <div className="animate-spin rounded-full h-10 w-10 border-b-2 border-blue-600 mb-4"></div>
                                            ) : (
                                                <Upload className="w-10 h-10 text-slate-400 mb-4" />
                                            )}
                                            <span className="text-lg font-medium text-slate-700">
                                                {isRepairing ? 'Reparando...' : 'Selecionar arquivo com erro'}
                                            </span>
                                        </div>
                                    </div>
                                </div>
                            </div>
                        </motion.div>
                    )}
                </AnimatePresence>
            </div>

            {canCreateTemplate ? (
            <div className="rounded-2xl border border-slate-200 bg-white p-3.5 shadow-sm sm:p-6">
              <div className="mb-3.5 sm:mb-5 flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <div className="grid h-10 w-10 shrink-0 place-items-center rounded-[10px] bg-gradient-to-br from-blue-600 to-cyan-500 text-white shadow-sm">
                    <Upload size={18} />
                  </div>
                  <div>
                    <p className="text-[10px] font-bold uppercase tracking-[0.12em] text-slate-400">Modelos</p>
                    <h2 className="text-lg font-bold text-slate-900">Upload de Modelo</h2>
                  </div>
                </div>
                <button
                  onClick={() => setIsDictionaryOpen(true)}
                  className={`${BTN_OUTLINE} min-h-[44px] md:min-h-0`}
                >
                  <BookOpen size={16} />
                  Dicionário de Variáveis
                </button>
              </div>
              <div className="relative rounded-2xl border-2 border-dashed border-slate-200 bg-slate-50/40 p-3.5 text-center transition-colors hover:border-blue-300 hover:bg-[#f6faff] sm:p-10">
                {file ? (
                  <div className="space-y-4 sm:space-y-6">
                    <div className="flex flex-wrap items-center justify-center gap-4">
                      <div className="grid h-12 w-12 shrink-0 place-items-center rounded-xl bg-[#e3eeff] text-[#2563eb]">
                        <FileText size={26} />
                      </div>
                      <div className="min-w-0 max-w-full text-left">
                        <p className="truncate font-semibold text-slate-900" title={file.name}>{file.name}</p>
                        <p className="text-sm text-slate-500">{(file.size / 1024).toFixed(1)} KB</p>
                      </div>
                      <span className="rounded-full bg-emerald-50 px-2.5 py-1 text-[10px] font-bold text-emerald-600">Pronto</span>
                      <button
                        onClick={() => {
                          setFile(null)
                          setTags([])
                          setMapping({})
                        }}
                        className={`${BTN_ICON_DANGER} grid h-11 w-11 shrink-0 place-items-center md:h-auto md:w-auto`}
                        title="Remover arquivo"
                      >
                        <X size={20} />
                      </button>
                    </div>

                    <div className="mx-auto grid max-w-2xl grid-cols-1 gap-4 text-left md:grid-cols-2">
                      <div>
                        <label className={SYNAPSE_LABEL}>Nome do Modelo <span className="text-rose-500">*</span></label>
                        <input
                          type="text"
                          value={templateName}
                          onChange={(e) => setTemplateName(e.target.value)}
                          className={SYNAPSE_INPUT}
                          placeholder="Ex: Contrato de Honorários"
                        />
                      </div>
                      <div>
                        <label className={SYNAPSE_LABEL}>Categoria</label>
                        <select
                          value={templateCategory}
                          onChange={(e) => setTemplateCategory(e.target.value)}
                          className={SYNAPSE_INPUT}
                        >
                          <option value="Contratos">Contratos</option>
                          <option value="Procurações">Procurações</option>
                          <option value="Petições">Petições</option>
                          <option value="Outros">Outros</option>
                        </select>
                      </div>
                    </div>
                  </div>
                ) : (
                  <>
                    <Upload className="mx-auto text-slate-400 mb-4" size={48} />
                    <h3 className="text-lg font-bold text-slate-900">Arraste seus modelos .docx aqui</h3>
                    <p className="text-slate-500 mt-2">Ou clique para selecionar arquivos do seu computador.</p>
                    <input 
                      type="file" 
                      accept=".docx" 
                      onChange={handleFileUpload} 
                      className="hidden" 
                      id="file-upload-input"
                    />
                    <label 
                      htmlFor="file-upload-input"
                      className={cn(BTN_PRIMARY, 'min-h-[44px] md:min-h-0', 'mt-4 sm:mt-6 cursor-pointer')}
                    >
                      Selecionar Arquivo
                    </label>
                  </>
                )}
              </div>
            </div>
            ) : (
              <div className="rounded-2xl border border-dashed border-slate-200 bg-white p-3.5 text-sm text-slate-500 sm:p-6">
                Você pode consultar os modelos salvos, mas não tem permissão para enviar novos modelos.
              </div>
            )}

            {file && (
              <div className="rounded-2xl border border-slate-200 bg-white p-3.5 shadow-sm sm:p-6">
                <div className="mb-4 sm:mb-6 flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <div className="grid h-10 w-10 shrink-0 place-items-center rounded-[10px] bg-gradient-to-br from-blue-600 to-cyan-500 text-white shadow-sm">
                      <FileCheck size={18} />
                    </div>
                    <div>
                      <p className="text-[10px] font-bold uppercase tracking-[0.12em] text-slate-400">Configuração</p>
                      <h2 className="text-lg font-bold text-slate-900">Configuração do Modelo</h2>
                    </div>
                  </div>
                  <span className="rounded-full bg-slate-100 px-2.5 py-1 text-[10px] font-bold text-slate-600">
                    {tags.length} {tags.length === 1 ? 'variável' : 'variáveis'}
                  </span>
                </div>

                {tags.length > 0 ? (
                  <div className="grid grid-cols-1 gap-4 sm:gap-8 md:grid-cols-2">
                    <div className="space-y-4">
                      <h3 className="flex items-center gap-2 text-[10px] font-bold uppercase tracking-[0.1em] text-slate-400">
                        <span className="rounded-full bg-[#e3eeff] px-2 py-0.5 text-[10px] font-bold text-[#2563eb]">{tags.length}</span>
                        Variáveis detectadas
                      </h3>
                      <div className="syn-scroll max-h-96 space-y-3 overflow-y-auto pr-2">
                        {tags.map(tag => (
                          <div key={tag} className="flex flex-col gap-2 rounded-xl border border-slate-100 bg-slate-50 p-3 transition-colors hover:border-blue-200 hover:bg-[#f6faff] sm:flex-row sm:items-center sm:gap-4">
                            <span className="ij-break w-full font-mono sm:truncate text-sm font-medium text-[#2563eb] sm:w-1/3" title={tag}>
                              {`[[${tag}]]`}
                            </span>
                            <select
                              className={`${SYNAPSE_INPUT} min-w-0 flex-1`}
                              value={mapping[tag] || ''}
                              onChange={(e) => handleMappingChange(tag, e.target.value)}
                            >
                              <option value="">Mapear campo (opcional)...</option>
                              <optgroup label="Cliente Principal">
                                {availableVariables.map(v => (
                                  <option key={`clients.${v.path}`} value={`clients.${v.path}`}>{v.label}</option>
                                ))}
                              </optgroup>
                              <optgroup label="Segundo Cliente">
                                {availableVariables.map(v => (
                                  <option key={`client2.${v.path}`} value={`client2.${v.path}`}>{v.label} (2º Cliente)</option>
                                ))}
                              </optgroup>
                            </select>
                          </div>
                        ))}
                      </div>
                    </div>
                    <div className="flex h-full flex-col items-center justify-center rounded-xl border border-slate-100 bg-slate-50 p-3.5 text-center sm:p-6">
                      <BookOpen className="mb-3 text-[#2563eb]" size={32} />
                      <h3 className="mb-2 font-semibold text-slate-700">Dicionário de Variáveis</h3>
                      <p className="mb-4 text-sm text-slate-500">
                        Use o dicionário para copiar as variáveis corretas e colar no seu documento Word antes de fazer o upload.
                      </p>
                      <button
                        onClick={() => setIsDictionaryOpen(true)}
                        className={`${BTN_OUTLINE} min-h-[44px] md:min-h-0`}
                      >
                        Abrir Dicionário
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="rounded-xl border border-slate-100 bg-slate-50 py-6 sm:py-12 text-center">
                    <p className="mb-2 text-slate-500">Nenhuma variável detectada neste modelo.</p>
                    <p className="text-sm text-slate-400">
                      Você pode salvar o modelo mesmo assim, ou editar o arquivo Word adicionando variáveis como <code>{'[[nome]]'}</code> e fazer o upload novamente.
                    </p>
                  </div>
                )}

                <div className={SYNAPSE_FOOTER}>
                  <button
                    type="button"
                    onClick={() => {
                      setFile(null)
                      setTags([])
                      setMapping({})
                    }}
                    disabled={isSaving}
                    className={`${BTN_SECONDARY} min-h-[44px] md:min-h-0`}
                  >
                    <X size={16} />
                    Cancelar
                  </button>
                  <BtnAcao
                    slug="doc_templates.create"
                    type="button"
                    onClick={handleSaveTemplate}
                    disabled={isSaving || !templateName}
                    className={`${BTN_PRIMARY_FOOTER} min-h-[44px] md:min-h-0`}
                  >
                    {isSaving ? (
                      <span className="animate-pulse">Salvando...</span>
                    ) : (
                      <>
                        <Check size={16} />
                        Salvar
                      </>
                    )}
                  </BtnAcao>
                </div>
              </div>
            )}
            {/* Lista de Modelos Existentes */}
            <div className="rounded-2xl border border-slate-200 bg-white shadow-sm">
              <div className="flex flex-col gap-3 border-b border-slate-100 p-3.5 sm:p-5 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex items-center gap-3">
                  <div className="grid h-10 w-10 shrink-0 place-items-center rounded-[10px] bg-gradient-to-br from-blue-600 to-cyan-500 text-white shadow-sm">
                    <FolderOpen size={18} />
                  </div>
                  <div>
                    <p className="text-[10px] font-bold uppercase tracking-[0.12em] text-slate-400">Biblioteca</p>
                    <h2 className="flex items-center gap-2 text-lg font-bold text-slate-900">
                      Modelos Salvos
                      <span className="rounded-full bg-[#e3eeff] px-2 py-0.5 text-[10px] font-bold text-[#2563eb]">{templates.length}</span>
                    </h2>
                  </div>
                </div>
              </div>
              <div className="space-y-4 p-3.5 sm:p-5">
                <div className="flex flex-col gap-3 lg:flex-row lg:items-center">
                  <div className="relative min-w-0 flex-1">
                    <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" size={18} />
                    <input
                      type="text"
                      placeholder="Buscar modelo salvo..."
                      value={savedTemplateSearch}
                      onChange={(e) => setSavedTemplateSearch(e.target.value)}
                      className={cn(SYNAPSE_INPUT, 'bg-slate-50 py-2 pl-10 pr-4 focus:bg-white')}
                    />
                  </div>
                  <div className="syn-scroll ij-tabbar flex max-w-full gap-2 overflow-x-auto pb-1 [&>*]:shrink-0">
                    {['Todos', ...templateCategories].map(cat => (
                      <button
                        key={cat}
                        onClick={() => setSavedTemplateCategory(cat)}
                        className={(savedTemplateCategory === cat ? BTN_CHIP_ACTIVE : BTN_CHIP) + ' min-h-[44px] md:min-h-0'}
                      >
                        {cat}
                      </button>
                    ))}
                  </div>
                </div>

                {filteredSavedTemplates.length === 0 ? (
                  <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50/60 px-4 sm:px-6 py-5 sm:py-10 text-center">
                    <div className="mx-auto mb-3 grid h-12 w-12 place-items-center rounded-full bg-white text-slate-400 shadow-sm">
                      <FileText size={22} />
                    </div>
                    <p className="font-semibold text-slate-700">
                      {templates.length === 0 ? 'Nenhum modelo salvo ainda.' : 'Nenhum modelo encontrado com os filtros atuais.'}
                    </p>
                    <p className="mt-1 text-sm text-slate-500">
                      {templates.length === 0 ? 'Envie um arquivo .docx acima para começar.' : 'Ajuste a busca ou selecione outra categoria.'}
                    </p>
                  </div>
                ) : (
                  <div className="grid grid-cols-1 gap-3 sm:gap-4 sm:grid-cols-2 xl:grid-cols-3">
                    {filteredSavedTemplates.map(template => (
                      <div key={template.id} className="group relative flex flex-col rounded-2xl border border-slate-200 bg-white p-3.5 transition-all sm:p-4 hover:border-blue-200 hover:bg-[#f8fbff] hover:shadow-md">
                        <div className="flex items-start justify-between gap-3">
                          <div className="flex min-w-0 items-center gap-3">
                            <div className="grid h-10 w-10 shrink-0 place-items-center rounded-xl border border-slate-100 bg-white text-[#2563eb]">
                              <FileText size={20} />
                            </div>
                            <div className="min-w-0">
                              <p className="text-[9.5px] font-bold uppercase tracking-[0.1em] text-slate-400">Modelo</p>
                              <h3 className="truncate font-semibold text-slate-900" title={template.name}>{template.name}</h3>
                            </div>
                          </div>
                          <BtnAcao
                            slug="doc_templates.delete"
                            type="button"
                            onClick={() => handleDeleteTemplate(template.id, template.name)}
                            className={cn(BTN_ICON_DANGER, 'grid h-11 w-11 place-items-center md:h-auto md:w-auto', 'shrink-0 lg:opacity-0 lg:group-hover:opacity-100')}
                            title="Arquivar/apagar modelo"
                          >
                            <Trash2 size={16} />
                          </BtnAcao>
                        </div>
                        <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3">
                          <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2.5 py-1 text-[10px] font-bold text-slate-600">
                            <Tag size={11} />
                            {template.category || 'Geral'}
                          </span>
                          <span className="text-[11px] text-slate-400">Adicionado em {new Date(template.created_at).toLocaleDateString()}</span>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
            </>)}
          </div>

        ) : (
          <div className="space-y-4 sm:space-y-6">
            <BatchGenerate onBatchFinished={() => setHistoryRefresh((value) => value + 1)} />
            <GeneratedDocumentsPanel refreshKey={historyRefresh} />
            {showLegacy && (
          <div className="grid min-w-0 grid-cols-1 gap-4 sm:gap-6 lg:grid-cols-3 lg:gap-8">
            {/* Left Column: Selection Steps */}
            <div className="min-w-0 space-y-4 sm:space-y-8 lg:col-span-2">
              
              {/* Step 1: Template */}
              <div className="rounded-2xl border border-slate-200 bg-white p-3.5 shadow-sm sm:p-6">
                <div className="mb-3.5 sm:mb-5 flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <div className={cn('grid h-9 w-9 place-items-center rounded-full text-sm font-bold', selectedTemplateId ? 'bg-emerald-100 text-emerald-700' : 'bg-[#e3eeff] text-[#2563eb]')}>
                      {selectedTemplateId ? <CheckCircle2 size={18} /> : '1'}
                    </div>
                    <div>
                      <p className="text-[10px] font-bold uppercase tracking-[0.12em] text-slate-400">Etapa 1</p>
                      <h2 className="text-lg font-bold text-slate-900">Selecione o Modelo</h2>
                    </div>
                  </div>
                  <span className="rounded-full bg-slate-100 px-2.5 py-1 text-[10px] font-bold text-slate-600">
                    {filteredTemplates.length} disponíveis
                  </span>
                </div>

                {/* Toolbar: filtros + busca */}
                <div className="mb-4 flex flex-col gap-3">
                  <div className="syn-scroll ij-tabbar flex max-w-full gap-2 overflow-x-auto pb-1 [&>*]:shrink-0">
                    {['Todos', ...templateCategories].map(cat => (
                      <button
                        key={cat}
                        onClick={() => setSelectedCategory(cat)}
                        className={(selectedCategory === cat ? BTN_CHIP_ACTIVE : BTN_CHIP) + ' min-h-[44px] md:min-h-0'}
                      >
                        {cat}
                      </button>
                    ))}
                  </div>

                  <div className="relative">
                    <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" size={18} />
                    <input
                      type="text"
                      placeholder="Buscar modelo..."
                      value={templateSearch}
                      onChange={(e) => setTemplateSearch(e.target.value)}
                      className={cn(SYNAPSE_INPUT, 'bg-slate-50 py-2 pl-10 pr-4 focus:bg-white')}
                    />
                  </div>
                </div>

                <div className="syn-scroll grid max-h-[300px] grid-cols-1 gap-2.5 overflow-y-auto pr-2 sm:gap-3 sm:grid-cols-2">
                  {filteredTemplates.map(t => (
                    <button
                      key={t.id}
                      onClick={() => setSelectedTemplateId(t.id)}
                      className={cn(
                        'flex items-start gap-3 rounded-xl border p-4 text-left transition-all',
                        selectedTemplateId === t.id
                          ? 'border-blue-300 bg-[#f3f8ff] ring-1 ring-blue-200'
                          : 'border-slate-200 bg-white hover:border-blue-200 hover:bg-[#f8fbff]'
                      )}
                    >
                      <div className={cn('grid h-9 w-9 shrink-0 place-items-center rounded-lg', selectedTemplateId === t.id ? 'bg-[#e3eeff] text-[#2563eb]' : 'border border-slate-100 bg-white text-slate-500')}>
                        <FileText size={18} />
                      </div>
                      <div className="min-w-0">
                        <h3 className={cn('truncate font-semibold', selectedTemplateId === t.id ? 'text-[#1d4ed8]' : 'text-slate-700')}>{t.name}</h3>
                        <p className="mt-1 text-xs text-slate-500">{t.category || 'Geral'}</p>
                      </div>
                    </button>
                  ))}
                  {filteredTemplates.length === 0 && (
                    <div className="col-span-full rounded-xl border border-dashed border-slate-200 bg-slate-50 px-4 sm:px-6 py-5 sm:py-8 text-center text-sm text-slate-500">
                      {templates.length === 0
                        ? 'Nenhum modelo disponível. Faça o upload na aba "Gestão de Modelos".'
                        : 'Nenhum modelo encontrado com os filtros atuais.'}
                    </div>
                  )}
                </div>

                {selectedTemplate && (
                  <div className="mt-4 sm:mt-5 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
                    <div className="flex items-center justify-between gap-3 border-b border-slate-100 p-4">
                      <div className="min-w-0">
                        <p className="text-[10px] font-bold uppercase tracking-[0.12em] text-slate-400">Detalhe do modelo</p>
                        <h3 className="truncate font-bold text-slate-900">{selectedTemplate.name}</h3>
                      </div>
                      <span className="shrink-0 rounded-full bg-[#e3eeff] px-2.5 py-1 text-[10px] font-bold text-[#2563eb]">
                        {selectedTemplate.category || 'Geral'}
                      </span>
                    </div>
                    <div className="grid grid-cols-2 gap-3 p-3.5 sm:gap-4 sm:p-4 lg:grid-cols-4">
                      <div>
                        <p className="text-[9.5px] font-bold uppercase tracking-[0.1em] text-slate-400">Modelo</p>
                        <p className="mt-1 truncate text-[13px] text-slate-800">{selectedTemplate.name}</p>
                      </div>
                      <div>
                        <p className="text-[9.5px] font-bold uppercase tracking-[0.1em] text-slate-400">Categoria</p>
                        <p className="ij-break mt-1 text-[13px] text-slate-800">{selectedTemplate.category || 'Geral'}</p>
                      </div>
                      <div>
                        <p className="text-[9.5px] font-bold uppercase tracking-[0.1em] text-slate-400">Adicionado em</p>
                        <p className="mt-1 text-[13px] text-slate-800">{new Date(selectedTemplate.created_at).toLocaleDateString()}</p>
                      </div>
                      <div>
                        <p className="text-[9.5px] font-bold uppercase tracking-[0.1em] text-slate-400">Identificador</p>
                        <p className="mt-1 text-[13px] text-slate-800">#{selectedTemplate.id}</p>
                      </div>
                    </div>
                    <div className="flex flex-wrap gap-2 border-t border-slate-100 p-4">
                      <BtnAcao
                        slug="doc_templates.delete"
                        type="button"
                        onClick={() => handleDeleteTemplate(selectedTemplate.id, selectedTemplate.name)}
                        className={`${BTN_DANGER_SOFT} min-h-[44px] md:min-h-0`}
                      >
                        <Trash2 size={13} /> Excluir
                      </BtnAcao>
                      <button
                        type="button"
                        onClick={() => setSelectedTemplateId(null)}
                        className={`${BTN_SECONDARY_SM} min-h-[44px] md:min-h-0`}
                      >
                        <X size={13} /> Fechar
                      </button>
                    </div>
                  </div>
                )}
              </div>

              {/* Step 2: Client */}
              <div className={cn('rounded-2xl border border-slate-200 bg-white p-3.5 shadow-sm transition-opacity duration-300 sm:p-6', !selectedTemplateId && 'pointer-events-none opacity-50')}>
                <div className="mb-3.5 sm:mb-5 flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <div className={cn('grid h-9 w-9 place-items-center rounded-full text-sm font-bold', selectedClientId ? 'bg-emerald-100 text-emerald-700' : 'bg-[#e3eeff] text-[#2563eb]')}>
                      {selectedClientId ? <CheckCircle2 size={18} /> : '2'}
                    </div>
                    <div>
                      <p className="text-[10px] font-bold uppercase tracking-[0.12em] text-slate-400">Etapa 2</p>
                      <h2 className="text-lg font-bold text-slate-900">Selecione o Cliente Principal</h2>
                    </div>
                  </div>
                  <span className="rounded-full bg-slate-100 px-2.5 py-1 text-[10px] font-bold text-slate-600">
                    {filteredClients.length} clientes
                  </span>
                </div>

                <div className="relative mb-4">
                  <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" size={18} />
                  <input
                    type="text"
                    placeholder="Buscar cliente..."
                    value={clientSearch}
                    onChange={(e) => setClientSearch(e.target.value)}
                    className={cn(SYNAPSE_INPUT, 'bg-slate-50 py-2 pl-10 pr-4 focus:bg-white')}
                  />
                </div>

                <div className="syn-scroll grid max-h-[300px] grid-cols-1 gap-2.5 overflow-y-auto pr-2 sm:gap-3 sm:grid-cols-2">
                  {filteredClients.map(c => (
                    <button
                      key={c.id}
                      onClick={() => setSelectedClientId(c.id)}
                      className={cn(
                        'flex items-center gap-3 rounded-xl border p-4 text-left transition-all',
                        selectedClientId === c.id
                          ? 'border-blue-300 bg-[#f3f8ff] ring-1 ring-blue-200'
                          : 'border-slate-200 bg-white hover:border-blue-200 hover:bg-[#f8fbff]'
                      )}
                    >
                      <div className={cn('grid h-10 w-10 shrink-0 place-items-center rounded-full', selectedClientId === c.id ? 'bg-[#e3eeff] text-[#2563eb]' : 'bg-slate-100 text-slate-500')}>
                        <User size={20} />
                      </div>
                      <div className="min-w-0">
                        <h3 className={cn('truncate font-semibold', selectedClientId === c.id ? 'text-[#1d4ed8]' : 'text-slate-700')}>{!canSeeMinor && isMinorRow(c) ? MINOR_REDACTED_NAME : c.name}</h3>
                        <p className="truncate text-xs text-slate-500">{!canSeeMinor && isMinorRow(c) ? 'Cadastro protegido' : (c.document || 'Sem documento')}</p>
                      </div>
                    </button>
                  ))}
                  {clients.length === 0 && (
                    <div className="col-span-full rounded-xl border border-dashed border-slate-200 bg-slate-50 px-4 sm:px-6 py-5 sm:py-8 text-center text-sm text-slate-500">
                      Nenhum cliente cadastrado.
                    </div>
                  )}
                </div>
              </div>

              {/* Step 3: Second Client (Optional) */}
              <div className={cn('rounded-2xl border border-slate-200 bg-white p-3.5 shadow-sm transition-opacity duration-300 sm:p-6', !selectedClientId && 'pointer-events-none opacity-50')}>
                <div className="mb-3.5 sm:mb-5 flex flex-wrap items-start justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <div className={cn('grid h-9 w-9 place-items-center rounded-full text-sm font-bold', selectedClient2Id ? 'bg-emerald-100 text-emerald-700' : 'bg-slate-100 text-slate-500')}>
                      {selectedClient2Id ? <CheckCircle2 size={18} /> : '3'}
                    </div>
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="text-[10px] font-bold uppercase tracking-[0.12em] text-slate-400">Etapa 3</p>
                        <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[9px] font-bold uppercase tracking-wide text-slate-500">Opcional</span>
                      </div>
                      <h2 className="text-lg font-bold text-slate-900">Segundo Cliente</h2>
                      <p className="text-sm text-slate-500">Ex: Responsável legal, fiador, cônjuge.</p>
                    </div>
                  </div>
                  {selectedClient2Id && (
                    <button
                      onClick={() => setSelectedClient2Id(null)}
                      className={`${BTN_SECONDARY_SM} min-h-[44px] md:min-h-0`}
                    >
                      <X size={12} /> Remover
                    </button>
                  )}
                </div>

                <div className="relative mb-4">
                  <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" size={18} />
                  <input
                    type="text"
                    placeholder="Buscar segundo cliente..."
                    value={client2Search}
                    onChange={(e) => setClient2Search(e.target.value)}
                    className={cn(SYNAPSE_INPUT, 'bg-slate-50 py-2 pl-10 pr-4 focus:bg-white')}
                  />
                </div>

                <div className="syn-scroll grid max-h-[300px] grid-cols-1 gap-2.5 overflow-y-auto pr-2 sm:gap-3 sm:grid-cols-2">
                  {filteredSecondaryClients.map(c => (
                    <button
                      key={c.id}
                      onClick={() => setSelectedClient2Id(c.id)}
                      className={cn(
                        'flex items-center gap-3 rounded-xl border p-4 text-left transition-all',
                        selectedClient2Id === c.id
                          ? 'border-blue-300 bg-[#f3f8ff] ring-1 ring-blue-200'
                          : 'border-slate-200 bg-white hover:border-blue-200 hover:bg-[#f8fbff]'
                      )}
                    >
                      <div className={cn('grid h-10 w-10 shrink-0 place-items-center rounded-full', selectedClient2Id === c.id ? 'bg-[#e3eeff] text-[#2563eb]' : 'bg-slate-100 text-slate-500')}>
                        <User size={20} />
                      </div>
                      <div className="min-w-0">
                        <h3 className={cn('truncate font-semibold', selectedClient2Id === c.id ? 'text-[#1d4ed8]' : 'text-slate-700')}>{!canSeeMinor && isMinorRow(c) ? MINOR_REDACTED_NAME : c.name}</h3>
                        <p className="truncate text-xs text-slate-500">{!canSeeMinor && isMinorRow(c) ? 'Cadastro protegido' : (c.document || 'Sem documento')}</p>
                      </div>
                    </button>
                  ))}
                </div>
              </div>

            </div>

            {/* Right Column: Summary & Action */}
            <div className="lg:col-span-1">
              <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm lg:sticky lg:top-8">
                <div className="bg-gradient-to-r from-blue-600 to-cyan-500 p-3.5 sm:p-5 text-white">
                  <div className="mb-3 grid h-10 w-10 place-items-center rounded-xl bg-white/15">
                    <FileCheck size={20} />
                  </div>
                  <h2 className="text-lg font-bold">Resumo da Geração</h2>
                  <p className="mt-1 text-sm text-blue-50/90">
                    Revise as informações antes de gerar o documento final.
                  </p>
                </div>

                <div className="space-y-4 sm:space-y-5 p-3.5 sm:p-5">
                  <div className="relative">
                    <div className="absolute left-4 top-8 bottom-[-20px] w-px bg-slate-200"></div>
                    <div className="relative z-10 flex gap-4">
                      <div className={cn('grid h-8 w-8 shrink-0 place-items-center rounded-full border-2', selectedTemplateId ? 'border-emerald-400 bg-emerald-500 text-white' : 'border-slate-200 bg-slate-100 text-slate-500')}>
                        <FileText size={14} />
                      </div>
                      <div className="min-w-0">
                        <p className="mb-1 text-[9.5px] font-bold uppercase tracking-[0.1em] text-slate-400">Modelo</p>
                        {selectedTemplateId ? (
                          <p className="truncate font-medium text-slate-800">{templates.find(t => t.id === selectedTemplateId)?.name}</p>
                        ) : (
                          <p className="italic text-slate-400">Aguardando seleção...</p>
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="relative">
                    <div className={cn('absolute left-4 top-8 bottom-[-20px] w-px', selectedClient2Id ? 'bg-slate-200' : 'bg-transparent')}></div>
                    <div className="relative z-10 flex gap-4">
                      <div className={cn('grid h-8 w-8 shrink-0 place-items-center rounded-full border-2', selectedClientId ? 'border-emerald-400 bg-emerald-500 text-white' : 'border-slate-200 bg-slate-100 text-slate-500')}>
                        <User size={14} />
                      </div>
                      <div className="min-w-0">
                        <p className="mb-1 text-[9.5px] font-bold uppercase tracking-[0.1em] text-slate-400">Cliente Principal</p>
                        {selectedClientId ? (
                          <p className="truncate font-medium text-slate-800">{clients.find(c => c.id === selectedClientId)?.name}</p>
                        ) : (
                          <p className="italic text-slate-400">Aguardando seleção...</p>
                        )}
                      </div>
                    </div>
                  </div>

                  {selectedClient2Id && (
                    <div className="relative z-10 flex gap-4">
                      <div className="grid h-8 w-8 shrink-0 place-items-center rounded-full border-2 border-emerald-400 bg-emerald-500 text-white">
                        <User size={14} />
                      </div>
                      <div className="min-w-0">
                        <p className="mb-1 text-[9.5px] font-bold uppercase tracking-[0.1em] text-slate-400">Segundo Cliente</p>
                        <p className="truncate font-medium text-slate-800">{clients.find(c => c.id === selectedClient2Id)?.name}</p>
                      </div>
                    </div>
                  )}
                </div>

                <div className="border-t border-slate-100 p-3.5 sm:p-5">
                  <BtnAcao
                    slug="doc_generation.create"
                    onClick={handleGenerate}
                    disabled={isGenerating || !selectedTemplateId || !selectedClientId}
                    className={cn(BTN_PRIMARY, 'min-h-[44px] md:min-h-0', 'w-full')}
                  >
                    {isGenerating ? (
                      <>
                        <div className="h-5 w-5 animate-spin rounded-full border-b-2 border-white"></div>
                        Processando...
                      </>
                    ) : (
                      <>
                        Gerar Documento
                        <ArrowRight size={20} />
                      </>
                    )}
                  </BtnAcao>
                  {(!selectedTemplateId || !selectedClientId) && (
                    <p className="mt-4 text-center text-xs text-slate-500">
                      Complete os passos ao lado para liberar a geração.
                    </p>
                  )}
                </div>
              </div>
            </div>
          </div>
            )}
          </div>
        )}
      </div>
      <VariablesDictionary isOpen={isDictionaryOpen} onClose={() => setIsDictionaryOpen(false)} />
    </DashboardLayout>
  )
}
