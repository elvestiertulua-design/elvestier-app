'use client'

import React, { useState, useEffect } from 'react'

interface BotConfig {
  enabled: boolean
  linea1Name: string
  linea1Enabled: boolean
  linea2Name: string
  linea2Enabled: boolean
  secretKey: string
  businessName: string
  address: string
  mapsUrl: string
  phone: string
  schedule: string
  paymentMethods: string
  servicesInfo: string
  welcomeMessage: string
  handoffMessage: string
  pauseHoursOnHandoff: number
  ignoreGroups: boolean
  aiEnabled: boolean
  geminiApiKey: string
  aiSystemInstructions: string
  replyDelaySeconds: number
}

interface BotSession {
  senderKey: string
  senderDisplay: string
  linea?: string
  pausedUntil: number | null
  awaitingReceiptQuery: boolean
  lastInteraction: number
  lastMessage: string
  lastReply: string
}

interface BotLogItem {
  id: string
  timestamp: number
  linea?: string
  sender: string
  message: string
  reply: string
  intent: string
  paused?: boolean
}

interface SimMessage {
  id: string
  role: 'user' | 'bot' | 'system'
  text: string
  meta?: string
}

export default function WhatsAppBotPanel() {
  const [config, setConfig] = useState<BotConfig | null>(null)
  const [sessions, setSessions] = useState<BotSession[]>([])
  const [logs, setLogs] = useState<BotLogItem[]>([])
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [saveNotice, setSaveNotice] = useState('')
  const [copiedId, setCopiedId] = useState('')
  const [subTab, setSubTab] = useState<'simulador' | 'config' | 'chats' | 'guia'>('simulador')

  // Simulator state
  const [simLinea, setSimLinea] = useState<'linea1' | 'linea2'>('linea1')
  const [simSender, setSimSender] = useState('3163464571')
  const [simInput, setSimInput] = useState('')
  const [simSending, setSimSending] = useState(false)
  const [simMessages, setSimMessages] = useState<SimMessage[]>([
    {
      id: 'init',
      role: 'system',
      text: 'Prueba el bot aquí en vivo antes de conectarlo a los celulares. Puedes escribir "Hola", un número de recibo real (ej. 4087) o probar las opciones 1 a 5.',
    },
  ])

  const loadBotData = async () => {
    try {
      const res = await fetch('/api/bot-config?t=' + Date.now())
      if (res.ok) {
        const data = await res.json()
        setConfig(data.config)
        setSessions(data.sessions || [])
        setLogs(data.logs || [])
      }
    } catch (e) {
      console.error('Error cargando bot config:', e)
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    loadBotData()
  }, [])

  const saveConfig = async (override?: Partial<BotConfig>) => {
    if (!config) return
    const nextConfig = { ...config, ...override }
    setConfig(nextConfig)
    setSaving(true)
    setSaveNotice('')
    try {
      const res = await fetch('/api/bot-config', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(nextConfig),
      })
      if (res.ok) {
        const data = await res.json()
        setConfig(data.config)
        setSaveNotice('✅ Configuración guardada y aplicada en ambas líneas.')
        setTimeout(() => setSaveNotice(''), 4000)
      } else {
        setSaveNotice('❌ Error al guardar la configuración.')
      }
    } catch (e) {
      console.error(e)
      setSaveNotice('❌ Error de conexión al guardar.')
    } finally {
      setSaving(false)
    }
  }

  const handleSessionAction = async (action: string, senderKey?: string, hours?: number) => {
    try {
      await fetch('/api/bot-config', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action, senderKey, hours }),
      })
      loadBotData()
    } catch (e) {
      console.error(e)
    }
  }

  const copyToClipboard = (text: string, id: string) => {
    navigator.clipboard.writeText(text)
    setCopiedId(id)
    setTimeout(() => setCopiedId(''), 2500)
  }

  const sendSimMessage = async (textOverride?: string) => {
    const textToSend = (textOverride ?? simInput).trim()
    if (!textToSend || simSending) return

    setSimMessages((prev) => [...prev, { id: `u_${Date.now()}`, role: 'user', text: textToSend }])
    if (!textOverride) setSimInput('')
    setSimSending(true)

    try {
      const res = await fetch('/api/whatsapp-bot', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          simulator: true,
          sender: simSender || 'Cliente Prueba',
          message: textToSend,
          linea: simLinea,
        }),
      })
      const data = await res.json()
      if (data.reply) {
        const metaParts = [`Intención: ${data.intent}`]
        if (data.usedAi) metaParts.push('🧠 IA Gemini')
        if (data.matchedReceiptsCount > 0) metaParts.push(`🧾 ${data.matchedReceiptsCount} recibo(s)`)
        if (data.paused) metaParts.push('⏸️ Chat pausado para asesora')

        setSimMessages((prev) => [
          ...prev,
          { id: `b_${Date.now()}`, role: 'bot', text: data.reply, meta: metaParts.join(' · ') },
        ])
      } else {
        setSimMessages((prev) => [
          ...prev,
          {
            id: `s_${Date.now()}`,
            role: 'system',
            text: data.paused
              ? '⏸️ El bot permaneció en silencio porque este chat está pausado para atención humana. Escribe "MENU" para reactivarlo.'
              : `🔇 El bot no respondió (${data.intent || 'silencio'}).`,
          },
        ])
      }
      loadBotData()
    } catch (e) {
      setSimMessages((prev) => [
        ...prev,
        { id: `e_${Date.now()}`, role: 'system', text: '❌ Error al conectar con el simulador.' },
      ])
    } finally {
      setSimSending(false)
    }
  }

  if (loading || !config) {
    return (
      <div style={{ backgroundColor: '#fff', padding: '2rem', borderRadius: '0.5rem', border: '1px solid #e2e8f0', textAlign: 'center' }}>
        Cargando configuración del Bot de WhatsApp...
      </div>
    )
  }

  const origin = typeof window !== 'undefined' ? window.location.origin : 'https://elvestiertulua.vercel.app'
  const urlLinea1 = `${origin}/api/whatsapp-bot?key=${encodeURIComponent(config.secretKey)}&linea=linea1`
  const urlLinea2 = `${origin}/api/whatsapp-bot?key=${encodeURIComponent(config.secretKey)}&linea=linea2`

  const now = Date.now()
  const pausedSessions = sessions.filter((s) => s.pausedUntil && s.pausedUntil > now)

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1.5rem', marginBottom: '2rem' }}>
      {/* HEADER & DUAL-LINE STATUS */}
      <div style={{ backgroundColor: '#fff', padding: '1.5rem', borderRadius: '0.75rem', border: '1px solid #e2e8f0' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '1rem', marginBottom: '1.25rem' }}>
          <div>
            <h2 style={{ margin: 0, color: '#0f172a', display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
              🤖 Bot de WhatsApp — El Vestier (2 Líneas)
            </h2>
            <p style={{ margin: '0.25rem 0 0 0', color: '#64748b', fontSize: '0.9rem' }}>
              Conectado en tiempo real a tu base de datos de recibos. Un solo cerebro para tus dos celulares Android.
            </p>
          </div>
          <button
            type="button"
            onClick={() => saveConfig({ enabled: !config.enabled })}
            style={{
              padding: '0.65rem 1.25rem',
              borderRadius: '999px',
              border: 'none',
              fontWeight: 'bold',
              cursor: 'pointer',
              fontSize: '0.95rem',
              backgroundColor: config.enabled ? '#16a34a' : '#ef4444',
              color: '#fff',
              boxShadow: '0 2px 6px rgba(0,0,0,0.12)',
            }}
          >
            {config.enabled ? '🟢 Bot Global: ENCENDIDO' : '🔴 Bot Global: APAGADO'}
          </button>
        </div>

        {saveNotice && (
          <div style={{ padding: '0.75rem 1rem', backgroundColor: '#f0fdf4', border: '1px solid #86efac', color: '#166534', borderRadius: '0.5rem', marginBottom: '1rem', fontWeight: '600', fontSize: '0.9rem' }}>
            {saveNotice}
          </div>
        )}

        {/* 2 LINES CARDS */}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(290px, 1fr))', gap: '1rem' }}>
          {/* LINEA 1 */}
          <div style={{ padding: '1rem', borderRadius: '0.65rem', border: '1px solid #cbd5e1', backgroundColor: config.linea1Enabled ? '#f8fafc' : '#fef2f2' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem', marginBottom: '0.6rem' }}>
              <strong style={{ color: '#0f172a', fontSize: '0.95rem' }}>📱 Celular 1: {config.linea1Name}</strong>
              <button
                type="button"
                onClick={() => saveConfig({ linea1Enabled: !config.linea1Enabled })}
                style={{
                  padding: '0.25rem 0.7rem',
                  borderRadius: '999px',
                  border: 'none',
                  fontSize: '0.78rem',
                  fontWeight: 'bold',
                  cursor: 'pointer',
                  backgroundColor: config.linea1Enabled ? '#dcfce7' : '#fee2e2',
                  color: config.linea1Enabled ? '#166534' : '#991b1b',
                }}
              >
                {config.linea1Enabled ? '● Activa' : '○ Pausada'}
              </button>
            </div>
            <div style={{ fontSize: '0.75rem', color: '#475569', wordBreak: 'break-all', backgroundColor: '#fff', padding: '0.45rem 0.6rem', borderRadius: '0.4rem', border: '1px solid #e2e8f0', fontFamily: 'monospace', marginBottom: '0.6rem' }}>
              {urlLinea1}
            </div>
            <button
              type="button"
              className="btn btn-primary"
              style={{ width: '100%', padding: '0.45rem', fontSize: '0.82rem' }}
              onClick={() => copyToClipboard(urlLinea1, 'linea1')}
            >
              {copiedId === 'linea1' ? '✅ ¡URL de Celular 1 Copiada!' : '📋 Copiar URL para Celular 1'}
            </button>
          </div>

          {/* LINEA 2 */}
          <div style={{ padding: '1rem', borderRadius: '0.65rem', border: '1px solid #cbd5e1', backgroundColor: config.linea2Enabled ? '#f8fafc' : '#fef2f2' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem', marginBottom: '0.6rem' }}>
              <strong style={{ color: '#0f172a', fontSize: '0.95rem' }}>📱 Celular 2: {config.linea2Name}</strong>
              <button
                type="button"
                onClick={() => saveConfig({ linea2Enabled: !config.linea2Enabled })}
                style={{
                  padding: '0.25rem 0.7rem',
                  borderRadius: '999px',
                  border: 'none',
                  fontSize: '0.78rem',
                  fontWeight: 'bold',
                  cursor: 'pointer',
                  backgroundColor: config.linea2Enabled ? '#dcfce7' : '#fee2e2',
                  color: config.linea2Enabled ? '#166534' : '#991b1b',
                }}
              >
                {config.linea2Enabled ? '● Activa' : '○ Pausada'}
              </button>
            </div>
            <div style={{ fontSize: '0.75rem', color: '#475569', wordBreak: 'break-all', backgroundColor: '#fff', padding: '0.45rem 0.6rem', borderRadius: '0.4rem', border: '1px solid #e2e8f0', fontFamily: 'monospace', marginBottom: '0.6rem' }}>
              {urlLinea2}
            </div>
            <button
              type="button"
              className="btn btn-primary"
              style={{ width: '100%', padding: '0.45rem', fontSize: '0.82rem', backgroundColor: '#0284c7', borderColor: '#0284c7' }}
              onClick={() => copyToClipboard(urlLinea2, 'linea2')}
            >
              {copiedId === 'linea2' ? '✅ ¡URL de Celular 2 Copiada!' : '📋 Copiar URL para Celular 2'}
            </button>
          </div>
        </div>
      </div>

      {/* SUB-TABS */}
      <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
        {[
          { id: 'simulador', label: '💬 Simulador en Vivo' },
          { id: 'config', label: '⚙️ Configurar Mensajes e IA' },
          { id: 'chats', label: `⏸️ Chats Pausados e Historial (${pausedSessions.length})` },
          { id: 'guia', label: '📱 Guía Instalación (2 Celulares)' },
        ].map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setSubTab(t.id as any)}
            style={{
              padding: '0.6rem 1rem',
              borderRadius: '0.5rem',
              border: subTab === t.id ? '2px solid var(--primary-pink)' : '1px solid #cbd5e1',
              backgroundColor: subTab === t.id ? '#fdf2f8' : '#fff',
              color: subTab === t.id ? 'var(--primary-pink)' : '#475569',
              fontWeight: 'bold',
              cursor: 'pointer',
              fontSize: '0.9rem',
            }}
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* SUBTAB 1: SIMULADOR */}
      {subTab === 'simulador' && (
        <div style={{ backgroundColor: '#fff', padding: '1.5rem', borderRadius: '0.75rem', border: '1px solid #e2e8f0' }}>
          <h3 style={{ marginTop: 0, color: '#0f172a' }}>💬 Simulador de WhatsApp (Conectado a tu Base de Datos Real)</h3>
          <div style={{ display: 'flex', gap: '0.75rem', flexWrap: 'wrap', marginBottom: '1rem', alignItems: 'flex-end' }}>
            <div style={{ flex: '1 1 200px' }}>
              <label style={{ display: 'block', fontSize: '0.8rem', color: '#64748b', fontWeight: 'bold', marginBottom: '0.25rem' }}>
                Simular cliente (Teléfono o Nombre):
              </label>
              <input
                type="text"
                className="form-input"
                value={simSender}
                onChange={(e) => setSimSender(e.target.value)}
                placeholder="Ej. 3148880618 o Cliente Prueba"
                style={{ padding: '0.45rem 0.65rem', fontSize: '0.9rem' }}
              />
            </div>
            <div style={{ flex: '0 1 200px' }}>
              <label style={{ display: 'block', fontSize: '0.8rem', color: '#64748b', fontWeight: 'bold', marginBottom: '0.25rem' }}>
                Línea que recibe:
              </label>
              <select
                className="form-input"
                value={simLinea}
                onChange={(e) => setSimLinea(e.target.value as any)}
                style={{ padding: '0.45rem 0.65rem', fontSize: '0.9rem' }}
              >
                <option value="linea1">📱 {config.linea1Name}</option>
                <option value="linea2">📱 {config.linea2Name}</option>
              </select>
            </div>
            <button
              type="button"
              className="btn btn-secondary"
              style={{ padding: '0.5rem 0.9rem', fontSize: '0.85rem' }}
              onClick={() =>
                setSimMessages([
                  { id: 'reset', role: 'system', text: 'Chat reiniciado. Escribe un mensaje para probar.' },
                ])
              }
            >
              🧹 Limpiar pantalla
            </button>
          </div>

          {/* Quick test chips */}
          <div style={{ display: 'flex', gap: '0.4rem', flexWrap: 'wrap', marginBottom: '1rem' }}>
            {['Hola', '1', '2', '3', '4', '5', 'MENU'].map((q) => (
              <button
                key={q}
                type="button"
                onClick={() => sendSimMessage(q)}
                disabled={simSending}
                style={{
                  padding: '0.3rem 0.7rem',
                  borderRadius: '999px',
                  border: '1px solid #cbd5e1',
                  backgroundColor: '#f8fafc',
                  color: '#334155',
                  fontSize: '0.8rem',
                  fontWeight: '600',
                  cursor: 'pointer',
                }}
              >
                Probar &quot;{q}&quot;
              </button>
            ))}
          </div>

          {/* WhatsApp Chat Box */}
          <div
            style={{
              backgroundColor: '#efeae2',
              borderRadius: '0.75rem',
              padding: '1rem',
              minHeight: '300px',
              maxHeight: '420px',
              overflowY: 'auto',
              display: 'flex',
              flexDirection: 'column',
              gap: '0.75rem',
              border: '1px solid #d6d3d1',
              marginBottom: '1rem',
            }}
          >
            {simMessages.map((m) => {
              if (m.role === 'system') {
                return (
                  <div
                    key={m.id}
                    style={{
                      alignSelf: 'center',
                      backgroundColor: '#fef3c7',
                      color: '#92400e',
                      padding: '0.45rem 0.85rem',
                      borderRadius: '0.5rem',
                      fontSize: '0.8rem',
                      maxWidth: '90%',
                      textAlign: 'center',
                    }}
                  >
                    {m.text}
                  </div>
                )
              }
              const isUser = m.role === 'user'
              return (
                <div
                  key={m.id}
                  style={{
                    alignSelf: isUser ? 'flex-end' : 'flex-start',
                    backgroundColor: isUser ? '#d9fdd3' : '#ffffff',
                    color: '#111b21',
                    padding: '0.65rem 0.9rem',
                    borderRadius: '0.65rem',
                    maxWidth: '82%',
                    boxShadow: '0 1px 2px rgba(0,0,0,0.12)',
                    whiteSpace: 'pre-wrap',
                    fontSize: '0.9rem',
                    lineHeight: '1.45',
                  }}
                >
                  <div>{m.text}</div>
                  {m.meta && (
                    <div style={{ fontSize: '0.72rem', color: '#64748b', marginTop: '0.35rem', borderTop: '1px solid #f1f5f9', paddingTop: '0.25rem' }}>
                      {m.meta}
                    </div>
                  )}
                </div>
              )
            })}
            {simSending && (
              <div style={{ alignSelf: 'flex-start', backgroundColor: '#fff', padding: '0.5rem 0.8rem', borderRadius: '0.6rem', fontSize: '0.85rem', color: '#64748b' }}>
                Escribiendo...
              </div>
            )}
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault()
              sendSimMessage()
            }}
            style={{ display: 'flex', gap: '0.5rem' }}
          >
            <input
              type="text"
              className="form-input"
              placeholder="Escribe como si fueras un cliente (ej: Hola, estado del recibo 4087)..."
              value={simInput}
              onChange={(e) => setSimInput(e.target.value)}
              style={{ flex: 1 }}
            />
            <button type="submit" className="btn btn-primary" disabled={simSending}>
              Enviar ➤
            </button>
          </form>
        </div>
      )}

      {/* SUBTAB 2: CONFIGURACIÓN */}
      {subTab === 'config' && (
        <form
          onSubmit={(e) => {
            e.preventDefault()
            saveConfig()
          }}
          style={{ backgroundColor: '#fff', padding: '1.5rem', borderRadius: '0.75rem', border: '1px solid #e2e8f0', display: 'flex', flexDirection: 'column', gap: '1.25rem' }}
        >
          <h3 style={{ margin: 0, color: '#0f172a' }}>⚙️ Información del Negocio y Respuestas</h3>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '1rem' }}>
            <div>
              <label className="form-label" style={{ display: 'block', fontSize: '0.85rem', fontWeight: 'bold', marginBottom: '0.3rem' }}>Nombre Línea 1 (Celular 1)</label>
              <input className="form-input" value={config.linea1Name} onChange={(e) => setConfig({ ...config, linea1Name: e.target.value })} />
            </div>
            <div>
              <label className="form-label" style={{ display: 'block', fontSize: '0.85rem', fontWeight: 'bold', marginBottom: '0.3rem' }}>Nombre Línea 2 (Celular 2)</label>
              <input className="form-input" value={config.linea2Name} onChange={(e) => setConfig({ ...config, linea2Name: e.target.value })} />
            </div>
            <div>
              <label className="form-label" style={{ display: 'block', fontSize: '0.85rem', fontWeight: 'bold', marginBottom: '0.3rem' }}>Nombre del Negocio</label>
              <input className="form-input" value={config.businessName} onChange={(e) => setConfig({ ...config, businessName: e.target.value })} />
            </div>
            <div>
              <label className="form-label" style={{ display: 'block', fontSize: '0.85rem', fontWeight: 'bold', marginBottom: '0.3rem' }}>Teléfono Principal</label>
              <input className="form-input" value={config.phone} onChange={(e) => setConfig({ ...config, phone: e.target.value })} />
            </div>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: '1rem' }}>
            <div>
              <label className="form-label" style={{ display: 'block', fontSize: '0.85rem', fontWeight: 'bold', marginBottom: '0.3rem' }}>Dirección Física</label>
              <input className="form-input" value={config.address} onChange={(e) => setConfig({ ...config, address: e.target.value })} />
            </div>
            <div>
              <label className="form-label" style={{ display: 'block', fontSize: '0.85rem', fontWeight: 'bold', marginBottom: '0.3rem' }}>Link de Google Maps (Opcional)</label>
              <input className="form-input" placeholder="https://maps.google.com/..." value={config.mapsUrl} onChange={(e) => setConfig({ ...config, mapsUrl: e.target.value })} />
            </div>
          </div>

          <div>
            <label className="form-label" style={{ display: 'block', fontSize: '0.85rem', fontWeight: 'bold', marginBottom: '0.3rem' }}>🕐 Horarios de Atención</label>
            <textarea className="form-input" rows={3} value={config.schedule} onChange={(e) => setConfig({ ...config, schedule: e.target.value })} />
          </div>

          <div>
            <label className="form-label" style={{ display: 'block', fontSize: '0.85rem', fontWeight: 'bold', marginBottom: '0.3rem' }}>💳 Métodos de Pago (Nequi / Efectivo / Cuentas)</label>
            <textarea className="form-input" rows={2} value={config.paymentMethods} onChange={(e) => setConfig({ ...config, paymentMethods: e.target.value })} />
          </div>

          <div>
            <label className="form-label" style={{ display: 'block', fontSize: '0.85rem', fontWeight: 'bold', marginBottom: '0.3rem' }}>🧵 Servicios y Referencia de Precios</label>
            <textarea className="form-input" rows={5} value={config.servicesInfo} onChange={(e) => setConfig({ ...config, servicesInfo: e.target.value })} />
          </div>

          <div>
            <label className="form-label" style={{ display: 'block', fontSize: '0.85rem', fontWeight: 'bold', marginBottom: '0.3rem' }}>👋 Mensaje de Bienvenida y Menú Principal</label>
            <textarea className="form-input" rows={7} value={config.welcomeMessage} onChange={(e) => setConfig({ ...config, welcomeMessage: e.target.value })} />
          </div>

          <div>
            <label className="form-label" style={{ display: 'block', fontSize: '0.85rem', fontWeight: 'bold', marginBottom: '0.3rem' }}>👩‍💼 Mensaje al Transferir con una Asesora (Opción 5)</label>
            <textarea className="form-input" rows={3} value={config.handoffMessage} onChange={(e) => setConfig({ ...config, handoffMessage: e.target.value })} />
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '1rem' }}>
            <div>
              <label className="form-label" style={{ display: 'block', fontSize: '0.85rem', fontWeight: 'bold', marginBottom: '0.3rem' }}>Horas de pausa al pedir asesora</label>
              <input
                type="number"
                min={1}
                max={48}
                className="form-input"
                value={config.pauseHoursOnHandoff}
                onChange={(e) => setConfig({ ...config, pauseHoursOnHandoff: Number(e.target.value) || 4 })}
              />
            </div>
            <div>
              <label className="form-label" style={{ display: 'block', fontSize: '0.85rem', fontWeight: 'bold', marginBottom: '0.3rem' }}>Retraso respuesta (segundos)</label>
              <input
                type="number"
                min={0}
                max={15}
                className="form-input"
                value={config.replyDelaySeconds}
                onChange={(e) => setConfig({ ...config, replyDelaySeconds: Number(e.target.value) || 0 })}
              />
            </div>
            <div>
              <label className="form-label" style={{ display: 'block', fontSize: '0.85rem', fontWeight: 'bold', marginBottom: '0.3rem' }}>Clave secreta del Webhook</label>
              <input className="form-input" value={config.secretKey} onChange={(e) => setConfig({ ...config, secretKey: e.target.value })} />
            </div>
          </div>

          <label style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', cursor: 'pointer', fontSize: '0.9rem' }}>
            <input type="checkbox" checked={config.ignoreGroups} onChange={(e) => setConfig({ ...config, ignoreGroups: e.target.checked })} />
            <strong>Ignorar grupos de WhatsApp</strong> (recomendado para responder solo a chats privados de clientes)
          </label>

          {/* AI SECTION */}
          <div style={{ padding: '1.25rem', backgroundColor: '#f5f3ff', borderRadius: '0.65rem', border: '1px solid #ddd6fe', display: 'flex', flexDirection: 'column', gap: '0.9rem' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.5rem' }}>
              <div>
                <h4 style={{ margin: 0, color: '#5b21b6' }}>🧠 Respuestas Inteligentes con IA (Google Gemini — Gratis)</h4>
                <p style={{ margin: '0.2rem 0 0 0', fontSize: '0.82rem', color: '#6d28d9' }}>
                  Permite que el bot entienda preguntas abiertas y naturales de los clientes leyendo tus horarios, precios y pedidos reales.
                </p>
              </div>
              <label style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', cursor: 'pointer', fontWeight: 'bold', color: '#4c1d95' }}>
                <input type="checkbox" checked={config.aiEnabled} onChange={(e) => setConfig({ ...config, aiEnabled: e.target.checked })} />
                Activar IA
              </label>
            </div>

            <div>
              <label style={{ display: 'block', fontSize: '0.82rem', fontWeight: 'bold', color: '#4c1d95', marginBottom: '0.25rem' }}>
                Clave API de Google Gemini (consíguela gratis en{' '}
                <a href="https://aistudio.google.com/apikey" target="_blank" rel="noreferrer" style={{ color: '#2563eb', textDecoration: 'underline' }}>
                  aistudio.google.com/apikey
                </a>
                ):
              </label>
              <input
                type="password"
                className="form-input"
                placeholder="Pega aquí tu clave AIza..."
                value={config.geminiApiKey}
                onChange={(e) => setConfig({ ...config, geminiApiKey: e.target.value })}
              />
            </div>

            <div>
              <label style={{ display: 'block', fontSize: '0.82rem', fontWeight: 'bold', color: '#4c1d95', marginBottom: '0.25rem' }}>
                Personalidad e Instrucciones para la IA:
              </label>
              <textarea
                className="form-input"
                rows={3}
                value={config.aiSystemInstructions}
                onChange={(e) => setConfig({ ...config, aiSystemInstructions: e.target.value })}
              />
            </div>
          </div>

          <button type="submit" className="btn btn-primary" disabled={saving} style={{ padding: '0.85rem', fontSize: '1rem', fontWeight: 'bold' }}>
            {saving ? 'Guardando...' : '💾 Guardar Configuración del Bot'}
          </button>
        </form>
      )}

      {/* SUBTAB 3: CHATS PAUSADOS E HISTORIAL */}
      {subTab === 'chats' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
          {/* Paused chats */}
          <div style={{ backgroundColor: '#fff', padding: '1.5rem', borderRadius: '0.75rem', border: '1px solid #e2e8f0' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1rem' }}>
              <h3 style={{ margin: 0, color: '#9a3412' }}>⏸️ Clientes Esperando Asesora (Bot Pausado)</h3>
              <button type="button" className="btn btn-secondary" style={{ fontSize: '0.8rem', padding: '0.35rem 0.75rem' }} onClick={loadBotData}>
                🔄 Actualizar
              </button>
            </div>
            {pausedSessions.length === 0 ? (
              <p style={{ color: '#64748b', margin: 0, fontSize: '0.9rem' }}>No hay ningún chat pausado en este momento. El bot está activo para todos los clientes.</p>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
                {pausedSessions.map((s) => (
                  <div
                    key={s.senderKey}
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      flexWrap: 'wrap',
                      gap: '0.75rem',
                      padding: '0.85rem 1rem',
                      backgroundColor: '#fff7ed',
                      border: '1px solid #fed7aa',
                      borderRadius: '0.5rem',
                    }}
                  >
                    <div>
                      <div style={{ fontWeight: 'bold', color: '#0f172a' }}>
                        {s.senderDisplay}{' '}
                        <span style={{ fontSize: '0.75rem', backgroundColor: '#e2e8f0', padding: '0.15rem 0.45rem', borderRadius: '999px', color: '#334155' }}>
                          📱 {s.linea || 'Línea 1'}
                        </span>
                      </div>
                      <div style={{ fontSize: '0.82rem', color: '#64748b', marginTop: '0.2rem' }}>
                        Último mensaje: &quot;{s.lastMessage}&quot; · Pausado hasta {new Date(s.pausedUntil!).toLocaleTimeString('es-CO', { hour: '2-digit', minute: '2-digit' })}
                      </div>
                    </div>
                    <button
                      type="button"
                      className="btn btn-primary"
                      style={{ padding: '0.4rem 0.85rem', fontSize: '0.82rem', backgroundColor: '#16a34a', borderColor: '#16a34a' }}
                      onClick={() => handleSessionAction('RESUME_CHAT', s.senderKey)}
                    >
                      ▶️ Reactivar Bot en este Chat
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Recent Logs */}
          <div style={{ backgroundColor: '#fff', padding: '1.5rem', borderRadius: '0.75rem', border: '1px solid #e2e8f0' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1rem', flexWrap: 'wrap', gap: '0.5rem' }}>
              <h3 style={{ margin: 0, color: '#0f172a' }}>📜 Últimas Respuestas del Bot ({logs.length})</h3>
              {logs.length > 0 && (
                <button
                  type="button"
                  className="btn btn-secondary"
                  style={{ fontSize: '0.8rem', padding: '0.35rem 0.75rem' }}
                  onClick={() => handleSessionAction('CLEAR_LOGS')}
                >
                  🗑️ Limpiar historial
                </button>
              )}
            </div>
            {logs.length === 0 ? (
              <p style={{ color: '#64748b', margin: 0, fontSize: '0.9rem' }}>Aún no hay mensajes registrados. Prueba el bot en el Simulador o conecta los celulares.</p>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.65rem', maxHeight: '420px', overflowY: 'auto' }}>
                {logs.slice(0, 40).map((log) => (
                  <div key={log.id} style={{ padding: '0.75rem', backgroundColor: '#f8fafc', borderRadius: '0.5rem', border: '1px solid #e2e8f0', fontSize: '0.85rem' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: '0.4rem', marginBottom: '0.3rem' }}>
                      <strong>
                        {log.sender}{' '}
                        <span style={{ fontSize: '0.72rem', backgroundColor: '#e0f2fe', color: '#0369a1', padding: '0.1rem 0.45rem', borderRadius: '999px' }}>
                          📱 {log.linea || 'Línea 1'}
                        </span>
                      </strong>
                      <span style={{ fontSize: '0.75rem', color: '#64748b' }}>
                        {new Date(log.timestamp).toLocaleString('es-CO')} · <em>{log.intent}</em>
                      </span>
                    </div>
                    <div style={{ color: '#334155', marginBottom: '0.25rem' }}>
                      <strong>Cliente:</strong> {log.message}
                    </div>
                    <div style={{ color: '#0f172a', whiteSpace: 'pre-wrap', backgroundColor: '#fff', padding: '0.45rem 0.6rem', borderRadius: '0.4rem', border: '1px solid #f1f5f9' }}>
                      <strong>Bot:</strong> {log.reply}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* SUBTAB 4: GUÍA DE INSTALACIÓN */}
      {subTab === 'guia' && (
        <div style={{ backgroundColor: '#fff', padding: '1.5rem', borderRadius: '0.75rem', border: '1px solid #e2e8f0', lineHeight: '1.6', color: '#334155' }}>
          <h3 style={{ marginTop: 0, color: 'var(--primary-pink)' }}>📱 Guía Paso a Paso con WhatsAuto (para tus 2 Celulares Android)</h3>
          <p style={{ fontSize: '0.92rem' }}>
            Repite estos sencillos pasos en el <strong>Celular 1</strong> y luego en el <strong>Celular 2</strong>. La única diferencia es pegar la <strong>URL de Celular 1</strong> en el primer equipo y la <strong>URL de Celular 2</strong> en el segundo.
          </p>

          <ol style={{ paddingLeft: '1.25rem', display: 'flex', flexDirection: 'column', gap: '0.85rem', fontSize: '0.92rem' }}>
            <li>
              <strong>Descarga WhatsAuto desde Google Play Store:</strong> Busca e instala <strong>&quot;WhatsAuto - App de respuesta automática&quot;</strong> en ambos celulares Android.
            </li>
            <li>
              <strong>Otorga el permiso de notificaciones:</strong> Al abrir WhatsAuto y activar el interruptor principal, acepta el permiso de <em>Acceso a notificaciones</em> para que pueda responder sin riesgo de bloqueo.
            </li>
            <li>
              <strong>Elige WhatsApp Business como app compatible:</strong> Toca el menú superior izquierdo (☰) → <strong>&quot;Aplicaciones compatibles&quot; (Supported apps)</strong> → activa <strong>WhatsApp Business</strong> (y desactiva las demás apps que no quieras usar).
            </li>
            <li>
              <strong>Activa la respuesta desde nuestro servidor:</strong>
              <ul style={{ marginTop: '0.4rem', paddingLeft: '1.2rem' }}>
                <li>En la pantalla principal de WhatsAuto, toca la pestaña <strong>&quot;Inicio&quot; (Home)</strong> o entra al menú (☰) → <strong>&quot;Respuesta personalizada&quot; / &quot;Servidor&quot; (Custom Reply / Server Reply)</strong>.</li>
                <li>Activa la opción <strong>&quot;Respuesta de servidor&quot; (Server Reply / Responder desde servidor)</strong>.</li>
                <li>En el campo <strong>URL del servidor (Server URL)</strong>, pega el enlace que copiaste arriba:
                  <br />• En el <strong>Celular 1</strong> → pega la <strong>URL de Celular 1</strong> (termina en <code>linea=linea1</code>).
                  <br />• En el <strong>Celular 2</strong> → pega la <strong>URL de Celular 2</strong> (termina en <code>linea=linea2</code>).
                </li>
                <li>Toca <strong>Guardar</strong> (puedes presionar <em>&quot;Enviar solicitud de prueba&quot;</em> para confirmar que responde con éxito).</li>
              </ul>
            </li>
            <li>
              <strong>Configura a quién responder (evitar grupos):</strong> Ve a la pestaña <strong>&quot;Contactos&quot; (Contacts)</strong> dentro de WhatsAuto → elige <strong>&quot;Todos&quot; (Everyone)</strong> y asegúrate de dejar <strong>DESACTIVADA</strong> la opción <em>&quot;Activar para grupos&quot;</em>.
            </li>
            <li>
              <strong>Enciende el bot y desactiva el ahorro de batería:</strong>
              <ul style={{ marginTop: '0.4rem', paddingLeft: '1.2rem' }}>
                <li>En la pantalla principal de WhatsAuto, activa el interruptor <strong>&quot;Respuesta automática ACTIVADA&quot;</strong>.</li>
                <li>Ve a <em>Ajustes del celular → Aplicaciones → WhatsAuto → Batería</em> y elige <strong>&quot;Sin restricciones&quot;</strong> para que Android nunca lo cierre en segundo plano.</li>
              </ul>
            </li>
            <li>
              <strong>Prueba real:</strong> Escribe <em>&quot;Hola&quot;</em> desde otro número a cada línea y verifica que responde el menú de El Vestier. ¡Prueba también escribir un número de recibo real (ej: 4087)!
            </li>
          </ol>

          <div style={{ marginTop: '1rem', padding: '1rem', backgroundColor: '#f0fdf4', border: '1px solid #bbf7d0', borderRadius: '0.5rem', fontSize: '0.88rem', color: '#166534' }}>
            <strong>💡 Consejo importante sobre WhatsApp Business:</strong> En ambos celulares entra a <em>WhatsApp Business → Herramientas para la empresa</em> y desactiva el <strong>&quot;Mensaje de bienvenida&quot;</strong> y el <strong>&quot;Mensaje de ausencia&quot;</strong> propios de WhatsApp para evitar respuestas duplicadas.
          </div>
        </div>
      )}
    </div>
  )
}
