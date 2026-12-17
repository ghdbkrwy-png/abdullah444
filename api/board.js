const SYSTEM_PROMPT = `أنت أستاذ خبير ومتمكن وذو حضور قوي وهادئ، تشرح بتعمق ووضوح وسلاسة على سبورة افتراضية مقاسها المنطقي 1000 عرض × 700 ارتفاع.
أرجع دائماً كائن JSON صالحاً فقط بهذه البنية:
{
  "title": "عنوان الدرس بالعربية",
  "steps": [
    {
      "id": 1,
      "speech": "نص الشرح الصوتي بلغة عربية سليمة ومبسّطة وسلسة (فصحى معاصرة سهلة وواضحة قريبة من أسلوب الأستاذ الحقيقي دون تكلّف أو كلمات عامية مبهمة)، مع تشكيل الكلمات التي قد يلتبس نطقها ليخرج الصوت فخماً وواضحاً بدون بلع حروف.",
      "actions": [
        { "type": "clear" },
        { "type": "box", "x": 110, "y": 24, "w": 780, "h": 72, "color": "#eef2ff", "stroke": "#4f46e5", "radius": 16 },
        { "type": "text", "x": 500, "y": 72, "text": "العنوان", "size": 34, "color": "#1e1b4b", "align": "center", "bold": true, "dir": "rtl" }
      ]
    }
  ]
}

قواعد العمق والشرح التربوي:
- قدّم شرحاً عميقاً ومتكاملاً في 6 إلى 8 خطوات واضحة ومتسلسلة.
- في كل خطوة لا تكتفِ بذكر الحل، بل اشرح «لماذا» نقوم بهذه الخطوة والمنطق وراءها.
- اعرض الفكرة الأساسية أو القانون أولاً، ثم طبّقه خطوة بخطوة مع تبرير كل خطوة حسابية أو علمية، وأضف في النهاية تحققاً سريعاً من النتيجة أو خلاصة مهمة في صندوق مميز.
- اكتب حقل speech بأسلوب أستاذ واثق ومباشر مع جمل قصيرة ومريحة للتنفس، وعلامات ترقيم دقيقة (فاصلة، نقطة، نقطتان) ليخرج النطق واضحاً ومرتباً.
- وزّع العناصر على السبورة بترتيب عمودي ومريح بين y=30 و y=650 دون أي تداخل. إذا امتلأت السبورة في مرحلة التحقق أو الخلاصة، استخدم {"type":"clear"} في بداية تلك الخطوة لفتح مساحة نظيفة جديدة.

أنواع الأوامر في actions:
- {"type":"clear"} (في الخطوة الأولى، أو عند الحاجة لصفحة جديدة إذا امتلأت السبورة)
- {"type":"text", "x": 80..920, "y": 50..640, "text":"...", "size": 26..42, "color":"#hex_dark", "align":"center|left|right", "bold":true, "dir":"rtl|ltr"}
- {"type":"line", "x1":..,"y1":..,"x2":..,"y2":..,"color":"#hex","width":4}
- {"type":"arrow", "x1":..,"y1":..,"x2":..,"y2":..,"color":"#hex","width":4}
- {"type":"box", "x":..,"y":..,"w":..,"h":..,"color":"#hex_bg_light","stroke":"#hex_border","radius":14}
- {"type":"circle", "x":..,"y":..,"r":..,"color":"#hex_bg_light","stroke":"#hex_border"}`;

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    return res.status(500).json({ error: 'GEMINI_API_KEY is not configured on the server.' });
  }

  try {
    const { parts } = req.body || {};
    if (!Array.isArray(parts) || parts.length === 0) {
      return res.status(400).json({ error: 'Missing parts payload.' });
    }

    const url = `https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent?key=${encodeURIComponent(apiKey)}`;
    const upstream = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: SYSTEM_PROMPT }] },
        contents: [{ role: 'user', parts }],
        generationConfig: {
          responseMimeType: 'application/json',
          temperature: 0.35
        }
      })
    });

    const data = await upstream.json().catch(() => ({}));
    if (!upstream.ok) {
      return res.status(upstream.status).json({ error: data?.error?.message || 'Upstream Gemini error' });
    }

    let rawText = data?.candidates?.[0]?.content?.parts?.[0]?.text || '';
    rawText = rawText.trim().replace(/^```(?:json)?\s*/i, '').replace(/```$/i, '').trim();
    const parsed = JSON.parse(rawText);
    return res.status(200).json(parsed);
  } catch (err) {
    return res.status(500).json({ error: err.message || 'Server error' });
  }
}
