import { NextResponse } from 'next/server'
import { getBotConfig, saveBotConfig, getBotState, saveBotState } from '@/lib/botDb'

export const dynamic = 'force-dynamic'

export async function GET() {
  try {
    const [config, state] = await Promise.all([getBotConfig(), getBotState()])
    const sessionsList = Object.values(state.sessions || {}).sort(
      (a, b) => (b.lastInteraction || 0) - (a.lastInteraction || 0)
    )
    return NextResponse.json({
      config,
      sessions: sessionsList,
      logs: state.logs || [],
    })
  } catch (error) {
    console.error('GET /api/bot-config error:', error)
    return NextResponse.json({ error: 'Error al cargar configuración del bot' }, { status: 500 })
  }
}

export async function PUT(request: Request) {
  try {
    const body = await request.json()
    const saved = await saveBotConfig(body)
    return NextResponse.json({ success: true, config: saved })
  } catch (error) {
    console.error('PUT /api/bot-config error:', error)
    return NextResponse.json({ error: 'Error al guardar configuración del bot' }, { status: 500 })
  }
}

export async function POST(request: Request) {
  try {
    const body = await request.json()
    const state = await getBotState()
    const now = Date.now()

    if (body.action === 'RESUME_CHAT' && body.senderKey) {
      if (state.sessions[body.senderKey]) {
        state.sessions[body.senderKey].pausedUntil = null
        state.sessions[body.senderKey].awaitingReceiptQuery = false
      }
      await saveBotState(state)
      return NextResponse.json({ success: true })
    }

    if (body.action === 'PAUSE_CHAT' && body.senderKey) {
      const hours = Number(body.hours) || 4
      if (state.sessions[body.senderKey]) {
        state.sessions[body.senderKey].pausedUntil = now + hours * 3600 * 1000
      }
      await saveBotState(state)
      return NextResponse.json({ success: true })
    }

    if (body.action === 'DELETE_SESSION' && body.senderKey) {
      delete state.sessions[body.senderKey]
      await saveBotState(state)
      return NextResponse.json({ success: true })
    }

    if (body.action === 'CLEAR_LOGS') {
      state.logs = []
      await saveBotState(state)
      return NextResponse.json({ success: true })
    }

    return NextResponse.json({ error: 'Acción no reconocida' }, { status: 400 })
  } catch (error) {
    console.error('POST /api/bot-config error:', error)
    return NextResponse.json({ error: 'Error al actualizar estado del bot' }, { status: 500 })
  }
}
