import { getDbData } from '@/lib/cloudDb'
import { formatEntregaCompleta, formatDateTime } from '@/lib/dateUtils'
import { BotConfig, BotSession, getBotConfig, getBotState, saveBotState } from '@/lib/botDb'

export interface IncomingBotMessage {
  sender: string
  phone?: string
  message: string
  linea?: string // 'linea1' | 'linea2' | custom
  isGroup?: boolean
  isTest?: boolean
  persistState?: boolean
}

export interface BotProcessResult {
  reply: string | null
  intent: string
  paused: boolean
  matchedReceiptsCount: number
  usedAi: boolean
  delaySeconds: number
}

function normalizeText(str: string): string {
  return (str || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim()
}

function extractDigits(str: string): string {
  return (str || '').replace(/\D/g, '')
}

function last10Digits(str: string): string {
  const digits = extractDigits(str)
  if (digits.length >= 10) return digits.slice(-10)
  return digits
}

export function makeSenderKey(sender: string, linea = 'linea1'): string {
  const digits = extractDigits(sender)
  const lineTag = normalizeText(linea || 'linea1').replace(/[^a-z0-9]/g, '') || 'linea1'
  if (digits.length >= 10) {
    return `${lineTag}:phone:${digits.slice(-10)}`
  }
  const norm = normalizeText(sender).replace(/\s+/g, '_')
  return `${lineTag}:name:${norm || 'anonimo'}`
}

function extractReceiptNumber(message: string): string | null {
  const cleaned = message.trim()

  // Explicit mention: "#4085", "recibo 4085", "orden 4085", "numero 4085", "no. 4085"
  const explicit = cleaned.match(/(?:#|recibo|orden|factura|numero|nro|no\.?)\s*[:#-]?\s*(\d{2,6})\b/i)
  if (explicit) return explicit[1]

  // Purely a 2-6 digit number (e.g., customer just types "4087")
  const standalone = cleaned.match(/^#?(\d{2,6})$/)
  if (standalone) return standalone[1]

  return null
}

function extractPhoneFromMessage(message: string): string | null {
  // Look for Colombian mobile numbers (10 digits starting with 3, optionally preceded by 57)
  const matches = message.match(/(?:\+?57[\s-]?)?(3\d{2}[\s-]?\d{3}[\s-]?\d{4})\b/)
  if (matches) {
    return last10Digits(matches[1])
  }
  return null
}

function getEstadoEmoji(estado?: string): string {
  switch (estado) {
    case 'Terminado':
      return '✅ *Terminado (¡Listo para recoger!)*'
    case 'En elaboración':
      return '🧵 *En elaboración*'
    case 'Entregado':
      return '📦 *Entregado*'
    default:
      return '⏳ *Pendiente*'
  }
}

function formatReceiptSummary(r: any): string {
  const num = r.numeroRecibo || r.id || '-'
  const cliente = r.cliente || r.clienteNombre || 'Cliente'
  const estadoTxt = getEstadoEmoji(r.estado)

  const prendasList = Array.isArray(r.prendas) && r.prendas.length > 0
    ? r.prendas
        .slice(0, 5)
        .map((p: any) => `   • ${p.cantidad || 1}x ${p.descripcion || 'Arreglo'}`)
        .join('\n') + (r.prendas.length > 5 ? `\n   • ...y ${r.prendas.length - 5} prenda(s) más` : '')
    : `   • ${r.detallePrendas || r.descripcion || 'Arreglos varios'}`

  const entregaTxt = r.fechaEntrega ? formatEntregaCompleta(r.fechaEntrega) : 'Por definir'
  const total = Number(r.valorPagar || r.granTotal || 0)
  const abono = Number(r.abono || 0)
  const saldo = r.saldo != null ? Number(r.saldo) : Math.max(0, total - abono)

  let pagoTxt = ''
  if (r.tipoPago === 'Cancelado' || saldo <= 0) {
    pagoTxt = `Cancelado ✅ (Total: $${total.toLocaleString('es-CO')})`
  } else if (r.tipoPago === 'Abono' || abono > 0) {
    pagoTxt = `Abono: $${abono.toLocaleString('es-CO')} | *Saldo pendiente: $${saldo.toLocaleString('es-CO')}*`
  } else {
    pagoTxt = `*Saldo pendiente: $${saldo.toLocaleString('es-CO')}*`
  }

  let lines = [
    `🧾 *Recibo #${num}* — ${cliente}`,
    `📌 *Estado:* ${estadoTxt}`,
    `👗 *Prendas:*\n${prendasList}`,
    `📅 *Entrega estimada:* ${entregaTxt}`,
    `💰 *Pago:* ${pagoTxt}`,
  ]

  if (r.estado === 'Entregado' && r.fechaEntregado) {
    lines.push(`✔️ *Entregado el:* ${formatDateTime(r.fechaEntregado)}${r.quienRecogio ? ` (Recogió: ${r.quienRecogio})` : ''}`)
  }

  return lines.join('\n')
}

function searchReceipts(recibos: any[], opts: { receiptNum?: string | null; phone?: string | null; nameQuery?: string | null }) {
  if (!Array.isArray(recibos) || recibos.length === 0) return []

  // 1. Exact receipt number match
  if (opts.receiptNum) {
    const target = opts.receiptNum.trim()
    const exact = recibos.filter((r) => String(r.numeroRecibo || '').trim() === target)
    if (exact.length > 0) return exact.slice(0, 3)
  }

  // 2. Phone number match (last 10 digits)
  if (opts.phone && opts.phone.length >= 10) {
    const targetPhone = last10Digits(opts.phone)
    const phoneMatches = recibos.filter((r) => {
      const rPhone = last10Digits(String(r.telefono || ''))
      return rPhone.length === 10 && rPhone === targetPhone
    })
    if (phoneMatches.length > 0) {
      const active = phoneMatches.filter((r) => r.estado !== 'Entregado')
      return (active.length > 0 ? active : phoneMatches).slice(0, 3)
    }
  }

  // 3. Name match (require at least 4 chars or 2 words to avoid false positives)
  if (opts.nameQuery) {
    const qNorm = normalizeText(opts.nameQuery)
    const tokens = qNorm.split(/\s+/).filter((t) => t.length >= 3)
    if (tokens.length >= 2 || (tokens.length === 1 && tokens[0].length >= 5)) {
      const nameMatches = recibos.filter((r) => {
        const cName = normalizeText(String(r.cliente || r.clienteNombre || ''))
        if (!cName) return false
        return tokens.every((tk) => cName.includes(tk))
      })
      if (nameMatches.length > 0) {
        const active = nameMatches.filter((r) => r.estado !== 'Entregado')
        return (active.length > 0 ? active : nameMatches).slice(0, 3)
      }
    }
  }

  return []
}

async function callGeminiAI(
  config: BotConfig,
  userMessage: string,
  sender: string,
  history: BotSession['history'],
  matchedReceipts: any[]
): Promise<{ text: string; wantsHandoff: boolean } | null> {
  const apiKey = (config.geminiApiKey || process.env.GEMINI_API_KEY || '').trim()
  if (!config.aiEnabled || !apiKey) return null

  const receiptsContext =
    matchedReceipts.length > 0
      ? `PEDIDOS REALES ENCONTRADOS EN LA BASE DE DATOS PARA ESTE CLIENTE:\n${matchedReceipts.map(formatReceiptSummary).join('\n\n')}`
      : 'No se encontraron pedidos activos asociados automáticamente a este chat (si el cliente pregunta por su pedido, pídele amablemente su número de recibo o su número de celular registrado).'

  const systemPrompt = `${config.aiSystemInstructions}

INFORMACIÓN OFICIAL DEL NEGOCIO:
- Nombre: ${config.businessName}
- Dirección: ${config.address}${config.mapsUrl ? `\n- Mapa: ${config.mapsUrl}` : ''}
- Teléfono / WhatsApp: ${config.phone}
- Horarios: ${config.schedule}
- Métodos de pago: ${config.paymentMethods}
- Servicios y referencia de precios:
${config.servicesInfo}

${receiptsContext}

REGLAS IMPORTANTES:
1. Usa formato compatible con WhatsApp (*negrita* con un asterisco, listas con viñetas).
2. Sé concisa, amable y ve al grano (máximo 120 palabras).
3. Si el cliente pide hablar con una persona/asesora, tiene un reclamo, o requiere una cotización exacta que necesita revisión presencial o por foto de una asesora, responde amablemente indicando que una asesora lo atenderá pronto y agrega EXACTAMENTE la etiqueta [TRANSFERIR_ASESORA] al final de tu respuesta.
4. Si el cliente pregunta algo que no está en la información oficial, no inventes datos; ofrece conectarlo con una asesora.`

  const recentHistory = (history || []).slice(-6).map((h) => ({
    role: h.role === 'bot' ? 'model' : 'user',
    parts: [{ text: h.text }],
  }))

  const contents = [
    ...recentHistory,
    {
      role: 'user',
      parts: [{ text: `Cliente (${sender}): ${userMessage}` }],
    },
  ]

  const models = ['gemini-2.5-flash', 'gemini-2.0-flash']

  for (const model of models) {
    try {
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(apiKey)}`
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: systemPrompt }] },
          contents,
          generationConfig: {
            temperature: 0.4,
            maxOutputTokens: 350,
          },
        }),
        signal: AbortSignal.timeout(7000),
      })

      if (!res.ok) {
        console.warn(`Gemini model ${model} returned ${res.status}`)
        continue
      }

      const data = await res.json()
      const rawText: string | undefined = data?.candidates?.[0]?.content?.parts?.[0]?.text
      if (rawText && rawText.trim()) {
        const wantsHandoff = rawText.includes('[TRANSFERIR_ASESORA]')
        const cleanText = rawText.replace(/\[TRANSFERIR_ASESORA\]/g, '').trim()
        return { text: cleanText, wantsHandoff }
      }
    } catch (err) {
      console.error(`Gemini call failed for ${model}:`, err)
    }
  }

  return null
}

function buildScheduleAndLocationReply(config: BotConfig): string {
  const parts = [
    `📍 *Ubicación y Horarios — ${config.businessName}*`,
    ``,
    `🏠 *Dirección:*\n${config.address}`,
  ]
  if (config.mapsUrl) {
    parts.push(`🗺️ *Cómo llegar:* ${config.mapsUrl}`)
  }
  parts.push(``)
  parts.push(`🕐 *Horarios de atención:*\n${config.schedule}`)
  parts.push(``)
  parts.push(`📞 *Teléfono:* ${config.phone}`)
  parts.push(``)
  parts.push(`_Responde *MENU* para ver más opciones o *5* para hablar con una asesora._`)
  return parts.join('\n')
}

function buildServicesReply(config: BotConfig): string {
  return [
    `🧵 *Servicios de ${config.businessName}*`,
    ``,
    config.servicesInfo,
    ``,
    `_Si deseas cotizar una prenda específica, responde *5* para hablar con una asesora o envíanos una foto._`,
  ].join('\n')
}

function buildPaymentsReply(config: BotConfig): string {
  return [
    `💳 *Métodos de Pago — ${config.businessName}*`,
    ``,
    config.paymentMethods,
    ``,
    `_Si realizas transferencia por Nequi, por favor envíanos el comprobante por este mismo chat para registrarlo en tu recibo._ ✅`,
  ].join('\n')
}

export async function processWhatsAppMessage(input: IncomingBotMessage): Promise<BotProcessResult> {
  const config = await getBotConfig()
  const sender = (input.sender || 'Cliente').trim()
  const rawMessage = (input.message || '').trim()
  const norm = normalizeText(rawMessage)
  const lineaRaw = normalizeText(input.linea || 'linea1').replace(/[^a-z0-9]/g, '') || 'linea1'
  const isLinea2 = lineaRaw === 'linea2' || lineaRaw === 'celular2' || lineaRaw === '2'
  const lineaId = isLinea2 ? 'linea2' : 'linea1'
  const lineaLabel = isLinea2 ? (config.linea2Name || 'Línea 2') : (config.linea1Name || 'Línea 1')

  // Ignore empty messages or groups if configured
  if (!rawMessage) {
    return { reply: null, intent: 'empty', paused: false, matchedReceiptsCount: 0, usedAi: false, delaySeconds: 0 }
  }

  if (input.isGroup && config.ignoreGroups) {
    return { reply: null, intent: 'ignored_group', paused: false, matchedReceiptsCount: 0, usedAi: false, delaySeconds: 0 }
  }

  // If bot is globally disabled or this specific line is disabled (except simulator test explicitly allowed to preview)
  if (!input.isTest) {
    if (!config.enabled) {
      return { reply: null, intent: 'bot_disabled', paused: false, matchedReceiptsCount: 0, usedAi: false, delaySeconds: 0 }
    }
    if (lineaId === 'linea1' && config.linea1Enabled === false) {
      return { reply: null, intent: 'linea1_disabled', paused: false, matchedReceiptsCount: 0, usedAi: false, delaySeconds: 0 }
    }
    if (lineaId === 'linea2' && config.linea2Enabled === false) {
      return { reply: null, intent: 'linea2_disabled', paused: false, matchedReceiptsCount: 0, usedAi: false, delaySeconds: 0 }
    }
  }

  const state = await getBotState()
  const senderKey = makeSenderKey(input.phone || sender, lineaId)
  const now = Date.now()

  const existingSession: BotSession = state.sessions[senderKey] || {
    senderKey,
    senderDisplay: sender,
    linea: lineaLabel,
    pausedUntil: null,
    awaitingReceiptQuery: false,
    lastInteraction: 0,
    lastMessage: '',
    lastReply: '',
    history: [],
  }

  // Check if client explicitly wants to wake up the menu
  const wantsMenuReset = /^(menu|inicio|volver|opciones|bot|0)$/.test(norm)

  // Check if session is currently paused for human advisor
  if (existingSession.pausedUntil && now < existingSession.pausedUntil && !wantsMenuReset) {
    return {
      reply: null,
      intent: 'paused_for_human',
      paused: true,
      matchedReceiptsCount: 0,
      usedAi: false,
      delaySeconds: 0,
    }
  }

  // Unpause if reset requested or pause expired
  if (wantsMenuReset || (existingSession.pausedUntil && now >= existingSession.pausedUntil)) {
    existingSession.pausedUntil = null
  }

  let reply: string | null = null
  let intent = 'fallback'
  let paused = false
  let matchedReceiptsCount = 0
  let usedAi = false

  // Helper to fetch receipts lazily only when needed
  let cachedRecibos: any[] | null = null
  const loadRecibos = async (): Promise<any[]> => {
    if (cachedRecibos === null) {
      try {
        const db = await getDbData()
        cachedRecibos = db.recibos || []
      } catch (e) {
        console.error('Bot failed reading recibos:', e)
        cachedRecibos = []
      }
    }
    return cachedRecibos || []
  }

  const receiptNumInMsg = extractReceiptNumber(rawMessage)
  const phoneInMsg = extractPhoneFromMessage(rawMessage)
  const explicitPhone = input.phone && last10Digits(input.phone).length === 10 ? last10Digits(input.phone) : null
  const senderPhone = explicitPhone || (last10Digits(sender).length === 10 ? last10Digits(sender) : null)

  const isGreeting =
    /^(hola|buen(os|as)\s*(dias|tardes|noches)?|buenas|saludos|hey|oli|holi|que\s*tal|como\s*estan)\b[!?.]*$/i.test(norm) ||
    wantsMenuReset

  const isHandoffRequest =
    norm === '5' ||
    /\b(asesora|asesor|humano|persona|hablar con alguien|administradora|duena|reclamo|queja|garantia|urgente|llamar|comunicarme)\b/.test(norm)

  const isScheduleIntent =
    norm === '2' ||
    /\b(horario|horarios|hora|abren|abierto|abierta|cierran|cerrado|sabado|domingo|ubicacion|direccion|donde\s*quedan|donde\s*estan|mapa|local|tienda)\b/.test(norm)

  const isPaymentIntent =
    norm === '4' ||
    /\b(nequi|daviplata|pago|pagos|pagar|transferencia|bancolombia|cuenta|efectivo|tarjeta|medios\s*de\s*pago|metodos\s*de\s*pago)\b/.test(norm)

  const isServicesIntent =
    norm === '3' ||
    /\b(servicios|lista\s*de\s*precios|que\s*hacen|que\s*arreglos|trabajan|hacen\s*ruedos|cambian\s*cierres)\b/.test(norm)

  const isOrderStatusIntent =
    norm === '1' ||
    Boolean(receiptNumInMsg) ||
    Boolean(phoneInMsg) ||
    /\b(pedido|pedidos|recibo|orden|prenda|prendas|ropa|vestido|pantalon|jean|blusa|camisa|ya\s*esta\s*list|esta\s*list|cuando\s*(me\s*)?entregan|fecha\s*de\s*entrega|cuanto\s*debo|saldo|estado\s*de\s*mi)\b/.test(norm)

  const isThanksOrBye =
    /^(muchas\s*)?(gracias|mil\s*gracias|ok\s*gracias|listo\s*gracias|perfecto\s*gracias|vale\s*gracias|chao|adios|hasta\s*luego|feliz\s*(dia|tarde|noche))[!?.🙏😊👍]*$/i.test(norm)

  // --- DECISION ENGINE ---

  if (isHandoffRequest) {
    intent = 'human_handoff'
    reply = config.handoffMessage
    existingSession.pausedUntil = now + Math.max(0.5, config.pauseHoursOnHandoff || 4) * 3600 * 1000
    existingSession.awaitingReceiptQuery = false
    paused = true
  } else if (wantsMenuReset || isGreeting) {
    intent = 'welcome_menu'
    reply = config.welcomeMessage
    existingSession.awaitingReceiptQuery = false
  } else if (isThanksOrBye) {
    intent = 'thanks'
    reply = `¡Con mucho gusto! 😊 En *${config.businessName}* siempre estamos para servirte. ¡Que tengas un excelente día! 👗🧵✨`
    existingSession.awaitingReceiptQuery = false
  } else if (receiptNumInMsg || phoneInMsg || norm === '1' || existingSession.awaitingReceiptQuery || (isOrderStatusIntent && !config.aiEnabled)) {
    const recibos = await loadRecibos()
    const nameCandidate = existingSession.awaitingReceiptQuery && !receiptNumInMsg && !phoneInMsg ? rawMessage : (!senderPhone ? sender : null)

    const found = searchReceipts(recibos, {
      receiptNum: receiptNumInMsg,
      phone: phoneInMsg || senderPhone,
      nameQuery: nameCandidate,
    })

    matchedReceiptsCount = found.length

    if (found.length > 0) {
      intent = 'order_status_found'
      existingSession.awaitingReceiptQuery = false
      const header =
        found.length === 1
          ? `¡Aquí tienes el estado actualizado de tu pedido! 📦✨`
          : `Encontré *${found.length} pedidos recientes* asociados a tu consulta 📦✨:`

      const details = found.map(formatReceiptSummary).join('\n\n━━━━━━━━━━━━━━\n\n')
      reply = `${header}\n\n${details}\n\n_¿Necesitas algo más? Escribe *MENU* para ver las opciones o *5* para hablar con una asesora._`
    } else if (receiptNumInMsg || phoneInMsg || existingSession.awaitingReceiptQuery) {
      // Customer tried to look up a specific number/name and we didn't find it
      if (existingSession.awaitingReceiptQuery && (isScheduleIntent || isPaymentIntent || isServicesIntent)) {
        existingSession.awaitingReceiptQuery = false
        if (isScheduleIntent) {
          intent = 'schedule_location'
          reply = buildScheduleAndLocationReply(config)
        } else if (isPaymentIntent) {
          intent = 'payments'
          reply = buildPaymentsReply(config)
        } else {
          intent = 'services'
          reply = buildServicesReply(config)
        }
      } else {
        intent = 'order_status_not_found'
        existingSession.awaitingReceiptQuery = true
        const searchedVal = receiptNumInMsg ? `el recibo *#${receiptNumInMsg}*` : phoneInMsg ? `el teléfono *${phoneInMsg}*` : `*"${rawMessage}"*`
        reply = `No encontré ningún pedido con ${searchedVal} en el sistema 🔍.\n\nPor favor verifica e intenta enviarme:\n• Tu *número de recibo* (ej: \`4085\`)\n• O tu *número de celular registrado* (ej: \`3163464571\`)\n\n_Si prefieres que una asesora lo revise manualmente, responde *5*._`
      }
    } else {
      intent = 'order_status_prompt'
      existingSession.awaitingReceiptQuery = true
      reply = `¡Con mucho gusto reviso tu pedido! 📦✨\n\nPor favor respóndeme con tu *número de recibo* (ej: \`4085\`) o tu *número de celular registrado* (ej: \`3163464571\`) para consultarlo al instante.`
    }
  } else if (isScheduleIntent && !config.aiEnabled) {
    intent = 'schedule_location'
    reply = buildScheduleAndLocationReply(config)
  } else if (isPaymentIntent && !config.aiEnabled) {
    intent = 'payments'
    reply = buildPaymentsReply(config)
  } else if (isServicesIntent && !config.aiEnabled) {
    intent = 'services'
    reply = buildServicesReply(config)
  } else if (norm === '2') {
    intent = 'schedule_location'
    reply = buildScheduleAndLocationReply(config)
  } else if (norm === '3') {
    intent = 'services'
    reply = buildServicesReply(config)
  } else if (norm === '4') {
    intent = 'payments'
    reply = buildPaymentsReply(config)
  } else {
    // Open-ended question: Try Gemini AI first if enabled
    if (config.aiEnabled) {
      const recibos = await loadRecibos()
      const autoReceipts = searchReceipts(recibos, {
        receiptNum: receiptNumInMsg,
        phone: phoneInMsg || senderPhone,
        nameQuery: !senderPhone ? sender : null,
      })
      matchedReceiptsCount = autoReceipts.length

      const aiRes = await callGeminiAI(config, rawMessage, sender, existingSession.history, autoReceipts)
      if (aiRes) {
        intent = aiRes.wantsHandoff ? 'ai_handoff' : 'ai_reply'
        reply = aiRes.text
        usedAi = true
        if (aiRes.wantsHandoff) {
          existingSession.pausedUntil = now + Math.max(0.5, config.pauseHoursOnHandoff || 4) * 3600 * 1000
          paused = true
        }
      }
    }

    // Fallback if AI is disabled or didn't respond
    if (!reply) {
      if (isScheduleIntent) {
        intent = 'schedule_location'
        reply = buildScheduleAndLocationReply(config)
      } else if (isPaymentIntent) {
        intent = 'payments'
        reply = buildPaymentsReply(config)
      } else if (isServicesIntent) {
        intent = 'services'
        reply = buildServicesReply(config)
      } else if (isOrderStatusIntent) {
        intent = 'order_status_prompt'
        existingSession.awaitingReceiptQuery = true
        reply = `¡Con mucho gusto reviso tu pedido! 📦✨\n\nPor favor envíame tu *número de recibo* (ej: \`4085\`) o tu *número de celular registrado* para consultarlo al instante.`
      } else {
        intent = 'fallback_menu'
        reply = `¡Gracias por escribirnos a *${config.businessName}*! 😊\n\nPara ayudarte más rápido, responde con el número de la opción que necesitas:\n\n*1.* 📦 Consultar mi pedido\n*2.* 🕐 Horarios y ubicación\n*3.* 🧵 Servicios y arreglos\n*4.* 💳 Métodos de pago\n*5.* 👩‍💼 Hablar con una asesora`
      }
    }
  }

  // Persist session and logs unless explicitly disabled
  if (input.persistState !== false) {
    existingSession.senderDisplay = sender
    existingSession.linea = lineaLabel
    existingSession.lastInteraction = now
    existingSession.lastMessage = rawMessage
    existingSession.lastReply = reply || ''
    existingSession.history = [
      ...(existingSession.history || []).slice(-10),
      { role: 'user' as const, text: rawMessage, ts: now },
      ...(reply ? [{ role: 'bot' as const, text: reply, ts: now }] : []),
    ]

    state.sessions[senderKey] = existingSession
    state.logs.unshift({
      id: `${now}_${Math.random().toString(36).slice(2, 7)}`,
      timestamp: now,
      linea: lineaLabel,
      sender: input.isTest ? `[Simulador] ${sender}` : sender,
      message: rawMessage,
      reply: reply || '(Sin respuesta / Pausado)',
      intent,
      paused,
    })

    await saveBotState(state)
  }

  return {
    reply,
    intent,
    paused,
    matchedReceiptsCount,
    usedAi,
    delaySeconds: config.replyDelaySeconds || 2,
  }
}
