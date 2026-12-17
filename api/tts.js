import { MsEdgeTTS, OUTPUT_FORMAT } from 'msedge-tts';

// أقوى الأصوات الرجالية العربية في المحرك (بدّل الاسم بسطر واحد إذا أردت التجربة):
// 'ar-SA-HamedNeural'  (حامد - أفخم وأوضح صوت أستاذ/راوي عربي)
// 'ar-EG-ShakirNeural' (شاكر - قوي وواثق جداً)
// 'ar-JO-TaimNeural'   (تيم - واضح وسلس)
// 'ar-IQ-BasselNeural' (باسل - عميق وله هيبة)
const VOICE_NAME = 'ar-SA-HamedNeural';

function escapeXml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  let tts = null;
  try {
    const { text } = req.body || {};
    if (!text || typeof text !== 'string' || !text.trim()) {
      return res.status(400).json({ error: 'Missing text payload.' });
    }

    const cleanText = escapeXml(text.trim().slice(0, 1500));
    tts = new MsEdgeTTS();
    await tts.setMetadata(
      VOICE_NAME,
      OUTPUT_FORMAT.AUDIO_24KHZ_96KBITRATE_MONO_MP3
    );

    const { audioStream } = tts.toStream(cleanText, {
      rate: '+2%',
      pitch: '+0Hz'
    });

    const chunks = [];
    const audioBuffer = await new Promise((resolve, reject) => {
      const timeout = setTimeout(() => {
        reject(new Error('TTS timeout'));
      }, 20000);

      audioStream.on('data', (chunk) => {
        chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
      });

      audioStream.on('end', () => {
        clearTimeout(timeout);
        resolve(Buffer.concat(chunks));
      });

      audioStream.on('close', () => {
        clearTimeout(timeout);
        if (chunks.length > 0) {
          resolve(Buffer.concat(chunks));
        } else {
          reject(new Error('Empty audio stream'));
        }
      });

      audioStream.on('error', (err) => {
        clearTimeout(timeout);
        reject(err);
      });
    });

    if (!audioBuffer || audioBuffer.length === 0) {
      return res.status(502).json({ error: 'No audio returned from TTS.' });
    }

    return res.status(200).json({
      audioBase64: audioBuffer.toString('base64'),
      mimeType: 'audio/mpeg'
    });
  } catch (err) {
    return res.status(500).json({ error: err.message || 'Server TTS error' });
  } finally {
    try {
      if (tts && typeof tts.close === 'function') {
        tts.close();
      }
    } catch (_) {}
  }
}
