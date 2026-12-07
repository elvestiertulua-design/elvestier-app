import { NextResponse } from 'next/server'
import { getBotConfig } from '@/lib/botDb'
import { processWhatsAppMessage } from '@/lib/whatsappBot'

export const dynamic = 'force-dynamic'

// WhatsAuto decodifica la respuesta como Latin-1 si no se declara el charset,
// lo que daña tildes y emojis. Siempre declaramos UTF-8 de forma explícita.
function jsonUtf8(data: unknown, init?: { status?: number }) {
  return new NextResponse(JSON.stringify(data), {
    status: init?.status ?? 200,
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
  })
}

function isGroupFromPayload(body: any): boolean {
  if (body?.isGroup === true || body?.isGroup === 'true') return true
  const groupName = body?.group_name ? String(body.group_name).trim() : ''
  if (groupName && groupName.toLowerCase() !== 'null' && groupName.toLowerCase() !== 'undefined') {
    return true
  }
  return false
}

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url)
  const linea = searchParams.get('linea') || 'linea1'
  const keyFromUrl = searchParams.get('key') || ''
  const messageFromQuery = searchParams.get('message')
  const senderFromQuery = searchParams.get('sender') || 'Cliente'
  const config = await getBotConfig()

  // Optional support if WhatsAuto is tested or configured via GET
  if (messageFromQuery !== null) {
    if (config.secretKey && keyFromUrl !== config.secretKey) {
      return jsonUtf8({ error: 'Clave de seguridad incorrecta', reply: '' }, { status: 401 })
    }
    const result = await processWhatsAppMessage({
      sender: senderFromQuery,
      phone: searchParams.get('phone') || undefined,
      message: messageFromQuery,
      linea,
      isGroup: Boolean(searchParams.get('group_name')?.trim()),
      isTest: false,
      persistState: true,
    })
    return jsonUtf8({
      reply: result.reply || '',
      replies: result.reply ? [{ message: result.reply }] : [],
    })
  }

  return jsonUtf8({
    ok: true,
    service: 'El Vestier WhatsApp Bot Webhook',
    reply: '✅ Conexión exitosa con el Bot de El Vestier',
    enabled: config.enabled,
    linea,
    linea1: { name: config.linea1Name, enabled: config.linea1Enabled },
    linea2: { name: config.linea2Name, enabled: config.linea2Enabled },
  })
}

async function parseIncomingBody(request: Request): Promise<any> {
  const contentType = (request.headers.get('content-type') || '').toLowerCase()

  if (contentType.includes('application/x-www-form-urlencoded') || contentType.includes('multipart/form-data')) {
    try {
      const formData = await request.formData()
      const obj: Record<string, any> = {}
      formData.forEach((val, k) => {
        obj[k] = typeof val === 'string' ? val : String(val)
      })
      return obj
    } catch {
      // Fallback to raw text below
    }
  }

  const rawText = await request.text().catch(() => '')
  if (!rawText || !rawText.trim()) return {}

  try {
    return JSON.parse(rawText)
  } catch {
    // Fallback: parse as URL-encoded key=value pairs (WhatsAuto sometimes sends form-encoded without strict header)
    try {
      const params = new URLSearchParams(rawText)
      const obj: Record<string, any> = {}
      params.forEach((val, k) => {
        obj[k] = val
      })
      return obj
    } catch {
      return {}
    }
  }
}

export async function POST(request: Request) {
  try {
    const { searchParams } = new URL(request.url)
    const keyFromUrl = searchParams.get('key') || request.headers.get('x-bot-key') || ''
    const lineaFromUrl = searchParams.get('linea') || 'linea1'

    const body = await parseIncomingBody(request)
    const config = await getBotConfig()

    // 1. Simulator request from /admin panel
    if (body?.simulator === true) {
      const result = await processWhatsAppMessage({
        sender: body.sender || '3163464571',
        message: body.message || '',
        linea: body.linea || lineaFromUrl,
        isGroup: false,
        isTest: true,
        persistState: true,
      })
      return jsonUtf8({
        ok: true,
        ...result,
      })
    }

    // Validate secret key if configured
    if (config.secretKey && keyFromUrl !== config.secretKey) {
      return jsonUtf8(
        { error: 'Clave de seguridad incorrecta', reply: '', replies: [] },
        { status: 401 }
      )
    }

    // 2. AutoResponder for WA format: { query: { sender, message, isGroup, isTestMessage } }
    if (body && body.query && typeof body.query === 'object') {
      const result = await processWhatsAppMessage({
        sender: String(body.query.sender || ''),
        message: String(body.query.message || ''),
        linea: lineaFromUrl,
        isGroup: Boolean(body.query.isGroup),
        isTest: Boolean(body.query.isTestMessage),
        persistState: !body.query.isTestMessage,
      })

      if (!result.reply) {
        return jsonUtf8({ replies: [] })
      }

      const replyObj: Record<string, any> = { message: result.reply }
      if (result.delaySeconds > 0 && !body.query.isTestMessage) {
        replyObj.delay = result.delaySeconds
      }

      return jsonUtf8({
        replies: [replyObj],
      })
    }

    // 3. WhatsAuto format: { app, sender, phone, message, group_name }
    if (body && (body.message !== undefined || body.sender !== undefined || body.app !== undefined)) {
      const rawSender = String(body.sender || body.phone || 'Cliente')
      const rawPhone = body.phone ? String(body.phone) : undefined
      const rawMsg = String(body.message || '')
      const isWhatsAutoTest =
        rawSender.toLowerCase() === 'whatsauto' ||
        String(body.app || '').toLowerCase() === 'whatsauto'

      const result = await processWhatsAppMessage({
        sender: rawSender,
        phone: rawPhone,
        message: rawMsg,
        linea: body.linea || lineaFromUrl,
        isGroup: isGroupFromPayload(body),
        isTest: isWhatsAutoTest,
        persistState: !isWhatsAutoTest,
      })

      return jsonUtf8({
        reply: result.reply || '',
        replies: result.reply ? [{ message: result.reply }] : [],
      })
    }

    return jsonUtf8({ reply: '', replies: [] })
  } catch (error) {
    console.error('Error in /api/whatsapp-bot:', error)
    return jsonUtf8({ reply: '', replies: [] }, { status: 200 })
  }
}
