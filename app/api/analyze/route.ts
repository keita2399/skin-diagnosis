import { NextRequest, NextResponse } from 'next/server'
import { ai, GEMINI_MODEL } from '@/lib/gemini'
import { DiagnosisResultSchema } from '@/lib/schemas'
import { buildDiagnosisPrompt } from '@/lib/prompt-builder'
import type { DiagnosisAnswers } from '@/components/diagnosis-screen'
import { logUsage } from '@/lib/logUsage'
import type { Part } from '@google/genai'

export async function POST(request: NextRequest) {
  try {
    const body = await request.json()
    const { image, answers } = body as { image?: string; answers: DiagnosisAnswers }

    if (!answers) {
      return NextResponse.json({ error: '問診情報が必要です' }, { status: 400 })
    }

    const prompt = buildDiagnosisPrompt(answers, !!image)
    const parts: Part[] = []

    if (image) {
      const base64Data = image.replace(/^data:image\/\w+;base64,/, '')
      const mimeType = image.match(/^data:(image\/\w+);base64,/)?.[1] ?? 'image/jpeg'
      parts.push({
        inlineData: { data: base64Data, mimeType },
      })
    }

    parts.push({ text: prompt })

    const result = await ai.models.generateContent({
      model: GEMINI_MODEL,
      contents: [{ role: 'user', parts }],
      config: { responseMimeType: 'application/json' },
    })

    const responseText = result.text ?? ''

    logUsage({
      project: 'skin-diagnosis',
      model: GEMINI_MODEL,
      inputTokens: result.usageMetadata?.promptTokenCount ?? 0,
      outputTokens: result.usageMetadata?.candidatesTokenCount ?? 0,
    })

    let parsed: unknown
    try {
      parsed = JSON.parse(responseText)
    } catch {
      console.error('JSON parse error:', responseText)
      return NextResponse.json({ error: 'AI応答の解析に失敗しました' }, { status: 500 })
    }

    const validated = DiagnosisResultSchema.safeParse(parsed)
    if (!validated.success) {
      console.error('Validation error:', validated.error)
      return NextResponse.json({ error: '診断結果の形式が不正です' }, { status: 500 })
    }

    return NextResponse.json(validated.data)
  } catch (error) {
    console.error('Analysis error:', error)
    return NextResponse.json({ error: '診断処理中にエラーが発生しました' }, { status: 500 })
  }
}
