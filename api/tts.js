const STYLE_DIRECTION =
  'Calm, warm, authoritative young Syrian male teacher speaking natural Damascene Syrian Arabic (لهجة سورية بيضاء واضحة وراكزة). Clear pronunciation, confident engaging cadence, brief natural pauses between ideas.';

const MODELS = ['gemini-3.8-flash-lite-tts', 'gemini-3.8-flash-tts'];

async function callGeminiTts(model, apiKey, text) {
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(apiKey)}`;
  const upstream = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      contents: [
        {
          role: 'user',
          parts: [
            {
              text: text.trim(),
              speechMetadata: { style: STYLE_DIRECTION }
            }
          ]
        }
      ],
      generationConfig: {
        responseModalities: ['AUDIO'],
        speechConfig: {
          voiceConfig: {
            prebuiltVoiceConfig: { voiceName: 'Charon' }
          }
        }
      }
    })
  });

  const data = await upstream.json().catch(() => ({}));
  if (!upstream.ok) {
    const err = new Error(data?.error?.message || `Upstream TTS error (${upstream.status})`);
    err.status = upstream.status;
    throw err;
  }

  const part = data?.candidates?.[0]?.content?.parts?.find((p) => p.inlineData?.data);
  if (!part) {
    const err = new Error('No audio returned from Gemini TTS model.');
    err.status = 502;
    throw err;
  }

  return {
    audioBase64: part.inlineData.data,
    mimeType: part.inlineData.mimeType || 'audio/wav'
  };
}

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    return res.status(500).json({ error: 'GEMINI_API_KEY is not configured on the server.' });
  }

  try {
    const { text } = req.body || {};
    if (!text || typeof text !== 'string' || !text.trim()) {
      return res.status(400).json({ error: 'Missing text payload.' });
    }

    let lastErr = null;
    for (const model of MODELS) {
      try {
        const audio = await callGeminiTts(model, apiKey, text);
        return res.status(200).json(audio);
      } catch (err) {
        lastErr = err;
        // Retry with secondary model on rate limit / overload / server error
        if (err.status === 429 || err.status === 503 || err.status >= 500) {
          continue;
        }
        break;
      }
    }

    return res.status(lastErr?.status || 500).json({
      error: lastErr?.message || 'TTS generation failed.'
    });
  } catch (err) {
    return res.status(500).json({ error: err.message || 'Server TTS error' });
  }
}
