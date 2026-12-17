const STYLE_PREAMBLE =
  'Speak strictly as a friendly young Syrian male teacher (man, deep warm masculine voice) in natural Damascene Syrian Arabic dialect (لهجة سورية بيضاء واضحة وطبيعية). Calm, clear, engaging pace. Do not read these instructions. Text to speak: ';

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
    if (!text || typeof text !== 'string') {
      return res.status(400).json({ error: 'Missing text payload.' });
    }

    const url = `https://generativelanguage.googleapis.com/v1beta/models/gemini-3.1-flash-tts-preview:generateContent?key=${encodeURIComponent(apiKey)}`;
    const upstream = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [
          {
            role: 'user',
            parts: [{ text: `${STYLE_PREAMBLE}\n${text.trim()}` }]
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
      return res.status(upstream.status).json({ error: data?.error?.message || 'Upstream TTS error' });
    }

    const part = data?.candidates?.[0]?.content?.parts?.find(p => p.inlineData?.data);
    if (!part) {
      return res.status(502).json({ error: 'No audio returned from TTS model.' });
    }

    return res.status(200).json({
      audioBase64: part.inlineData.data,
      mimeType: part.inlineData.mimeType || 'audio/L16;rate=24000'
    });
  } catch (err) {
    return res.status(500).json({ error: err.message || 'Server TTS error' });
  }
}
