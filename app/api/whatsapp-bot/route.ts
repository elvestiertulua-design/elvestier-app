import { NextResponse } from 'next/server'
import { getBotConfig } from '@/lib/botDb'
import { processWhatsAppMessage } from '@/lib/whatsappBot'

export const dynamic = 'force-dynamic'

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url)
  const linea = searchParams.get('linea') || 'linea1'
  const config = await getBotConfig()
  return NextResponse.json({
    ok: true,
    service: 'El Vestier WhatsApp Bot Webhook',
    enabled: config.enabled,
    linea,
    linea1: { name: config.linea1Name, enabled: config.linea1Enabled },
    linea2: { name: config.linea2Name, enabled: config.linea2Enabled },
  })
}

export async function POST(request: Request) {
  try {
    const { searchParams } = new URL(request.url)
    const keyFromUrl = searchParams.get('key') || request.headers.get('x-bot-key') || ''
    const lineaFromUrl = searchParams.get('linea') || 'linea1'

    let body: any = {}
    const contentType = request.headers.get('content-type') || ''
    if (contentType.includes('application/x-www-form-urlencoded')) {
      const formData = await request.formData()
      formData.forEach((val, k) => {
        body[k] = val
      })
    } else {
      body = await request.json().catch(() => ({}))
    }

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
      return NextResponse.json({
        ok: true,
        ...result,
      })
    }

    // Validate secret key if configured
    if (config.secretKey && keyFromUrl !== config.secretKey) {
      return NextResponse.json(
        { error: 'Clave de seguridad incorrecta', replies: [] },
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
        return NextResponse.json({ replies: [] })
      }

      const replyObj: Record<string, any> = { message: result.reply }
      if (result.delaySeconds > 0 && !body.query.isTestMessage) {
        replyObj.delay = result.delaySeconds
      }

      return NextResponse.json({
        replies: [replyObj],
      })
    }

    // 3. WhatsAuto / Generic webhook format: { sender, message, app_name }
    if (body && (body.message !== undefined || body.sender !== undefined)) {
      const result = await processWhatsAppMessage({
        sender: String(body.sender || 'Cliente'),
        message: String(body.message || ''),
        linea: body.linea || lineaFromUrl,
        isGroup: Boolean(body.isGroup),
        isTest: false,
        persistState: true,
      })

      return NextResponse.json({
        reply: result.reply || '',
        replies: result.reply ? [{ message: result.reply }] : [],
      })
    }

    return NextResponse.json({ replies: [] })
  } catch (error) {
    console.error('Error in /api/whatsapp-bot:', error)
    return NextResponse.json({ replies: [] }, { status: 200 })
  }
}
