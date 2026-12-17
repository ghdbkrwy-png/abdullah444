(() => {
      const SVG_NS = 'http://www.w3.org/2000/svg';

      // ---------- DOM Elements ----------
      const askForm = document.getElementById('ask-form');
      const topicInput = document.getElementById('topic-input');
      const imageInput = document.getElementById('image-input');
      const imagePreviewBar = document.getElementById('image-preview-bar');
      const imagePreviewThumb = document.getElementById('image-preview-thumb');
      const imagePreviewName = document.getElementById('image-preview-name');
      const removeImageBtn = document.getElementById('remove-image-btn');
      const micBtn = document.getElementById('mic-btn');
      const submitBtn = document.getElementById('submit-btn');
      const submitIcon = document.getElementById('submit-icon');
      const submitSpinner = document.getElementById('submit-spinner');

      const petBadge = document.getElementById('pet-badge');
      const playBtn = document.getElementById('play-btn');
      const playIcon = document.getElementById('play-icon');
      const muteBtn = document.getElementById('mute-btn');
      const muteIcon = document.getElementById('mute-icon');
      const downloadBtn = document.getElementById('download-btn');
      const resetBtn = document.getElementById('reset-btn');

      const statusBanner = document.getElementById('status-banner');
      const statusText = document.getElementById('status-text');
      const statusClose = document.getElementById('status-close');

      const emptyStateEl = document.getElementById('empty-state');
      const loadingStateEl = document.getElementById('loading-state');
      const svgWrapper = document.getElementById('svg-wrapper');
      const aiSvg = document.getElementById('ai-svg');
      const svgLayer = document.getElementById('svg-layer');
      const svgDefs = document.getElementById('svg-defs');
      const penCursor = document.getElementById('pen-cursor');

      const captionBox = document.getElementById('caption-box');
      const captionText = document.getElementById('caption-text');
      const speakingDot = document.getElementById('speaking-dot');
      const metaRow = document.getElementById('meta-row');
      const stepCounterEl = document.getElementById('step-counter');
      const continueBtn = document.getElementById('continue-btn');

      // ---------- State ----------
      let currentLesson = null;
      let currentStepIndex = 0;
      let isPlaying = false;
      let isMuted = false;
      let playbackSessionId = 0;
      let attachedImage = null;
      let audioCtx = null;
      let currentAudioSource = null;
      let ttsCache = new Map();
      let markerCounter = 0;
      let clipCounter = 0;

      // ---------- Status Toast ----------
      function showStatus(msg, type = 'info') {
        statusBanner.classList.remove(
          'hidden',
          'bg-rose-50', 'border-rose-200', 'text-rose-800',
          'bg-amber-50', 'border-amber-200', 'text-amber-800',
          'bg-[#f3f0fa]', 'border-[#dcd7ea]', 'text-[#382d49]'
        );
        if (type === 'error') {
          statusBanner.classList.add('bg-rose-50', 'border-rose-200', 'text-rose-800');
        } else if (type === 'warn') {
          statusBanner.classList.add('bg-amber-50', 'border-amber-200', 'text-amber-800');
        } else {
          statusBanner.classList.add('bg-[#f3f0fa]', 'border-[#dcd7ea]', 'text-[#382d49]');
        }
        statusText.textContent = msg;
      }

      function hideStatus() {
        statusBanner.classList.add('hidden');
      }
      statusClose.addEventListener('click', hideStatus);

      // ---------- WebAudio Engine (Exclusively /api/tts — Zero Browser Speech Fallback) ----------
      function ensureAudioContext() {
        if (!audioCtx) {
          const AC = window.AudioContext || window.webkitAudioContext;
          if (AC) audioCtx = new AC();
        }
        if (audioCtx && audioCtx.state === 'suspended') {
          audioCtx.resume().catch(() => {});
        }
      }

      function setSpeakingVisual(active) {
        petBadge.classList.toggle('pet-speaking', active);
        speakingDot.classList.toggle('opacity-100', active);
        speakingDot.classList.toggle('animate-pulse', active);
        speakingDot.classList.toggle('opacity-40', !active);
      }

      function stopCurrentAudio() {
        if (currentAudioSource) {
          try {
            currentAudioSource.onended = null;
            currentAudioSource.stop();
          } catch (_) {}
          currentAudioSource = null;
        }
        setSpeakingVisual(false);
      }

      async function decodeAudioPayload(base64, mimeType) {
        if (!audioCtx || !base64) return null;
        const binStr = atob(base64);
        const len = binStr.length;
        const bytes = new Uint8Array(len);
        for (let i = 0; i < len; i++) {
          bytes[i] = binStr.charCodeAt(i);
        }

        const isWavHeader = len >= 4 && bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46;
        if (isWavHeader || /wav|mp3|ogg|mpeg/i.test(mimeType || '')) {
          try {
            return await audioCtx.decodeAudioData(bytes.buffer.slice(0));
          } catch (_) {}
        }

        const rateMatch = /rate=(\d+)/i.exec(mimeType || '');
        const sampleRate = rateMatch ? parseInt(rateMatch[1], 10) : 24000;
        const int16 = new Int16Array(bytes.buffer, 0, Math.floor(bytes.byteLength / 2));
        const float32 = new Float32Array(int16.length);
        for (let i = 0; i < int16.length; i++) {
          float32[i] = int16[i] / 32768;
        }
        const buffer = audioCtx.createBuffer(1, float32.length, sampleRate);
        buffer.copyToChannel(float32, 0);
        return buffer;
      }

      function sleep(ms) {
        return new Promise((r) => setTimeout(r, ms));
      }

      async function fetchTtsBuffer(text, sessionId) {
        if (!text) return null;
        const maxAttempts = 3;
        for (let attempt = 1; attempt <= maxAttempts; attempt++) {
          if (sessionId !== playbackSessionId) return null;
          try {
            const res = await fetch('/api/tts', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ text })
            });
            if (res.ok) {
              const data = await res.json();
              if (sessionId !== playbackSessionId) return null;
              if (data && data.audioBase64) {
                ensureAudioContext();
                const decoded = await decodeAudioPayload(data.audioBase64, data.mimeType);
                if (decoded) return decoded;
              }
            } else if (res.status === 429 || res.status === 503 || res.status >= 500) {
              if (attempt < maxAttempts) {
                await sleep(attempt * 1200);
                continue;
              }
            } else {
              break;
            }
          } catch (_) {
            if (attempt < maxAttempts) {
              await sleep(attempt * 1000);
              continue;
            }
          }
        }
        return null;
      }

      function getStepAudioPromise(index, sessionId) {
        if (ttsCache.has(index)) return ttsCache.get(index);
        const step = currentLesson?.steps?.[index];
        if (!step) return Promise.resolve(null);
        const p = fetchTtsBuffer(step.speech, sessionId).then((buf) => {
          if (!buf) ttsCache.delete(index);
          return buf;
        });
        ttsCache.set(index, p);
        return p;
      }

      async function playStepAudio(index, sessionId) {
        const step = currentLesson?.steps?.[index];
        if (!step || !step.speech) return true;
        if (isMuted) {
          const estMs = Math.max(2600, Math.min(7500, step.speech.length * 55));
          await sleep(estMs);
          return true;
        }

        const buffer = await getStepAudioPromise(index, sessionId);
        if (sessionId !== playbackSessionId || !isPlaying) return true;

        if (!buffer || !audioCtx) {
          showStatus('خطأ في توليد الصوت يرجى إعادة المحاولة لاحقاً', 'error');
          setSpeakingVisual(false);
          await sleep(600);
          return false;
        }

        // Prefetch next step sequentially after current finishes downloading
        if (index + 1 < currentLesson.steps.length && !ttsCache.has(index + 1)) {
          getStepAudioPromise(index + 1, sessionId);
        }

        await new Promise((resolve) => {
          if (sessionId !== playbackSessionId || !isPlaying) return resolve();
          const source = audioCtx.createBufferSource();
          source.buffer = buffer;
          source.connect(audioCtx.destination);
          currentAudioSource = source;
          setSpeakingVisual(true);
          source.onended = () => {
            if (currentAudioSource === source) currentAudioSource = null;
            setSpeakingVisual(false);
            resolve();
          };
          source.start(0);
        });
        return true;
      }

      // ---------- Live Hand-Drawn SVG Board Renderer (600x960 Portrait) ----------
      function clearBoard() {
        svgLayer.innerHTML = '';
        // Preserve soft sketch filter in defs
        const filter = document.getElementById('sketch-soft');
        svgDefs.innerHTML = '';
        if (filter) svgDefs.appendChild(filter);
        hidePenCursor();
      }

      function movePenCursor(x, y) {
        penCursor.setAttribute('transform', `translate(${x}, ${y})`);
        penCursor.style.display = 'block';
      }

      function hidePenCursor() {
        penCursor.style.display = 'none';
      }

      function getArrowMarker(color) {
        const id = 'arrow-' + (++markerCounter);
        const marker = document.createElementNS(SVG_NS, 'marker');
        marker.setAttribute('id', id);
        marker.setAttribute('viewBox', '0 0 10 10');
        marker.setAttribute('refX', '8');
        marker.setAttribute('refY', '5');
        marker.setAttribute('markerWidth', '5.8');
        marker.setAttribute('markerHeight', '5.8');
        marker.setAttribute('orient', 'auto-start-reverse');
        const path = document.createElementNS(SVG_NS, 'path');
        path.setAttribute('d', 'M 1 1.5 L 8.5 5 L 1 8.5');
        path.setAttribute('fill', 'none');
        path.setAttribute('stroke', color || '#382d49');
        path.setAttribute('stroke-width', '2.2');
        path.setAttribute('stroke-linecap', 'round');
        path.setAttribute('stroke-linejoin', 'round');
        marker.appendChild(path);
        svgDefs.appendChild(marker);
        return `url(#${id})`;
      }

      function rafTween(durationMs, sessionId, onProgress) {
        return new Promise((resolve) => {
          const start = performance.now();
          function frame(now) {
            if (sessionId !== playbackSessionId) return resolve(false);
            const t = Math.min(1, (now - start) / Math.max(1, durationMs));
            const eased = t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
            onProgress(eased);
            if (t < 1) requestAnimationFrame(frame);
            else resolve(true);
          }
          requestAnimationFrame(frame);
        });
      }

      function pauseMs(ms, sessionId) {
        return new Promise((resolve) => {
          const t = setTimeout(() => resolve(sessionId === playbackSessionId), ms);
          if (sessionId !== playbackSessionId) {
            clearTimeout(t);
            resolve(false);
          }
        });
      }

      function createSvgText(text, x, y, size, color, bold, dir, align) {
        const txt = document.createElementNS(SVG_NS, 'text');
        txt.setAttribute('x', x);
        txt.setAttribute('y', y);
        txt.setAttribute('font-size', Math.max(16, Number(size || 24)));
        txt.setAttribute('fill', color || '#382d49');
        txt.setAttribute('font-weight', bold === false ? '500' : '700');
        const resolvedDir = dir === 'ltr' ? 'ltr' : 'rtl';
        txt.setAttribute('direction', resolvedDir);
        txt.setAttribute('unicode-bidi', 'plaintext');
        if (resolvedDir === 'ltr' && /^[A-Za-z0-9\s+\-*/=()._]+$/.test(String(text || ''))) {
          txt.setAttribute('class', 'math-font');
        }
        let anchor = 'middle';
        if (align === 'left') anchor = resolvedDir === 'rtl' ? 'end' : 'start';
        else if (align === 'right') anchor = resolvedDir === 'rtl' ? 'start' : 'end';
        txt.setAttribute('text-anchor', anchor);
        txt.textContent = text || '';
        return txt;
      }

      function buildActionElement(action) {
        if (!action || !action.type) return null;

        if (action.type === 'box') {
          const rect = document.createElementNS(SVG_NS, 'rect');
          rect.setAttribute('x', Number(action.x ?? 80));
          rect.setAttribute('y', Number(action.y ?? 120));
          rect.setAttribute('width', Number(action.w ?? 160));
          rect.setAttribute('height', Number(action.h ?? 54));
          rect.setAttribute('rx', Number(action.radius ?? 14));
          rect.setAttribute('fill', action.color || '#ffffff');
          rect.setAttribute('stroke', action.stroke || '#382d49');
          rect.setAttribute('stroke-width', Number(action.width || 2.6));
          return rect;
        }

        if (action.type === 'circle') {
          const c = document.createElementNS(SVG_NS, 'circle');
          c.setAttribute('cx', Number(action.x ?? 300));
          c.setAttribute('cy', Number(action.y ?? 300));
          c.setAttribute('r', Number(action.r ?? 44));
          c.setAttribute('fill', action.color || '#f3f0fa');
          c.setAttribute('stroke', action.stroke || '#382d49');
          c.setAttribute('stroke-width', Number(action.width || 2.6));
          return c;
        }

        if (action.type === 'line' || action.type === 'arrow') {
          const line = document.createElementNS(SVG_NS, 'line');
          const color = action.color || '#382d49';
          line.setAttribute('x1', Number(action.x1 ?? 100));
          line.setAttribute('y1', Number(action.y1 ?? 100));
          line.setAttribute('x2', Number(action.x2 ?? 300));
          line.setAttribute('y2', Number(action.y2 ?? 100));
          line.setAttribute('stroke', color);
          line.setAttribute('stroke-width', Number(action.width || 3));
          line.setAttribute('stroke-linecap', 'round');
          return line;
        }

        if (action.type === 'text') {
          return createSvgText(
            action.text,
            Number(action.x ?? 300),
            Number(action.y ?? 100),
            action.size || 25,
            action.color || '#382d49',
            action.bold,
            action.dir,
            action.align
          );
        }

        return null;
      }

      // Compute table layout matching the clean hand-drawn notebook aesthetic
      function expandTableActions(action) {
        const headers = Array.isArray(action.headers) ? action.headers : [];
        const rows = Array.isArray(action.rows) ? action.rows : [];
        const numCols = Math.max(headers.length, rows[0]?.length || 0);
        if (numCols === 0) return [];

        const x = Number(action.x ?? 70);
        const y = Number(action.y ?? 300);
        const w = Number(action.w ?? 460);
        const rowH = Number(action.rowHeight ?? 48);
        const totalRows = (headers.length ? 1 : 0) + rows.length;
        const h = totalRows * rowH;

        const ratios = Array.isArray(action.colRatios) && action.colRatios.length === numCols
          ? action.colRatios
          : Array(numCols).fill(1 / numCols);
        const sumR = ratios.reduce((a, b) => a + b, 0) || 1;
        const colWidths = ratios.map((r) => (r / sumR) * w);

        // Build RTL column X boundaries (col 0 on the right, matching Arabic reading!)
        const colStarts = [];
        let cursorRight = x + w;
        for (let c = 0; c < numCols; c++) {
          cursorRight -= colWidths[c];
          colStarts.push(cursorRight);
        }

        const sub = [];
        // Outer rounded frame
        sub.push({ type: 'box', x, y, w, h, color: '#ffffff', stroke: '#382d49', width: 2.6, radius: 12 });

        // Horizontal row lines
        for (let r = 1; r < totalRows; r++) {
          const ly = y + r * rowH;
          sub.push({ type: 'line', x1: x, y1: ly, x2: x + w, y2: ly, color: '#382d49', width: r === 1 && headers.length ? 2.6 : 1.9 });
        }

        // Vertical column dividers
        for (let c = 0; c < numCols - 1; c++) {
          const lx = colStarts[c];
          sub.push({ type: 'line', x1: lx, y1: y, x2: lx, y2: y + h, color: '#382d49', width: 2.1 });
        }

        let rowOffset = 0;
        if (headers.length) {
          for (let c = 0; c < numCols; c++) {
            const cx = colStarts[c] + colWidths[c] / 2;
            sub.push({
              type: 'text',
              x: cx,
              y: y + rowH * 0.65,
              text: headers[c] || '',
              size: 22,
              color: '#382d49',
              bold: true,
              dir: 'rtl',
              align: 'center'
            });
          }
          rowOffset = 1;
        }

        rows.forEach((row, rIdx) => {
          const cy = y + (rIdx + rowOffset) * rowH + rowH * 0.65;
          for (let c = 0; c < numCols; c++) {
            const cx = colStarts[c] + colWidths[c] / 2;
            sub.push({
              type: 'text',
              x: cx,
              y: cy,
              text: (row && row[c]) || '',
              size: 20,
              color: '#382d49',
              bold: false,
              dir: 'rtl',
              align: 'center'
            });
          }
        });

        return sub;
      }

      function renderActionInstant(action) {
        if (!action || !action.type) return;
        if (action.type === 'clear') {
          clearBoard();
          return;
        }
        if (action.type === 'table') {
          expandTableActions(action).forEach(renderActionInstant);
          return;
        }
        const el = buildActionElement(action);
        if (!el) return;
        if (action.type === 'arrow') {
          el.setAttribute('marker-end', getArrowMarker(action.color || '#382d49'));
        }
        svgLayer.appendChild(el);
      }

      async function animateAction(action, sessionId) {
        if (!action || !action.type) return true;
        if (sessionId !== playbackSessionId) return false;

        if (action.type === 'clear') {
          clearBoard();
          return await pauseMs(100, sessionId);
        }

        if (action.type === 'table') {
          const parts = expandTableActions(action);
          for (const part of parts) {
            if (sessionId !== playbackSessionId) return false;
            const ok = await animateAction(part, sessionId);
            if (!ok) return false;
          }
          return true;
        }

        const el = buildActionElement(action);
        if (!el) return true;

        if (action.type === 'line' || action.type === 'arrow') {
          const x1 = Number(action.x1 ?? 100);
          const y1 = Number(action.y1 ?? 100);
          const x2 = Number(action.x2 ?? 300);
          const y2 = Number(action.y2 ?? 100);
          const len = Math.max(1, Math.hypot(x2 - x1, y2 - y1));
          el.style.strokeDasharray = `${len}`;
          el.style.strokeDashoffset = `${len}`;
          svgLayer.appendChild(el);

          const duration = Math.max(240, Math.min(620, len * 1.45));
          const ok = await rafTween(duration, sessionId, (p) => {
            el.style.strokeDashoffset = `${len * (1 - p)}`;
            movePenCursor(x1 + (x2 - x1) * p, y1 + (y2 - y1) * p);
          });
          el.style.strokeDasharray = '';
          el.style.strokeDashoffset = '';
          if (action.type === 'arrow') {
            el.setAttribute('marker-end', getArrowMarker(action.color || '#382d49'));
          }
          if (!ok) return false;
          return await pauseMs(45, sessionId);
        }

        if (action.type === 'box') {
          const x = Number(action.x ?? 80);
          const y = Number(action.y ?? 120);
          const w = Number(action.w ?? 160);
          const h = Number(action.h ?? 54);
          const perim = Math.max(1, 2 * (w + h));
          el.style.strokeDasharray = `${perim}`;
          el.style.strokeDashoffset = `${perim}`;
          el.setAttribute('fill-opacity', '0');
          svgLayer.appendChild(el);

          const ok = await rafTween(390, sessionId, (p) => {
            el.style.strokeDashoffset = `${perim * (1 - p)}`;
            const d = p * perim;
            let cx = x, cy = y;
            if (d <= w) { cx = x + d; cy = y; }
            else if (d <= w + h) { cx = x + w; cy = y + (d - w); }
            else if (d <= 2 * w + h) { cx = x + w - (d - w - h); cy = y + h; }
            else { cx = x; cy = y + h - (d - 2 * w - h); }
            movePenCursor(cx, cy);
          });
          el.style.strokeDasharray = '';
          el.style.strokeDashoffset = '';
          if (!ok) return false;
          await rafTween(160, sessionId, (p) => el.setAttribute('fill-opacity', `${p}`));
          el.removeAttribute('fill-opacity');
          return await pauseMs(40, sessionId);
        }

        if (action.type === 'circle') {
          const cx = Number(action.x ?? 300);
          const cy = Number(action.y ?? 300);
          const r = Number(action.r ?? 44);
          const circ = Math.max(1, 2 * Math.PI * r);
          el.style.strokeDasharray = `${circ}`;
          el.style.strokeDashoffset = `${circ}`;
          el.setAttribute('fill-opacity', '0');
          svgLayer.appendChild(el);

          const ok = await rafTween(400, sessionId, (p) => {
            el.style.strokeDashoffset = `${circ * (1 - p)}`;
            const angle = p * Math.PI * 2 - Math.PI / 2;
            movePenCursor(cx + r * Math.cos(angle), cy + r * Math.sin(angle));
          });
          el.style.strokeDasharray = '';
          el.style.strokeDashoffset = '';
          if (!ok) return false;
          await rafTween(150, sessionId, (p) => el.setAttribute('fill-opacity', `${p}`));
          el.removeAttribute('fill-opacity');
          return await pauseMs(40, sessionId);
        }

        if (action.type === 'text') {
          const clipId = 'write-clip-' + (++clipCounter);
          const clipPath = document.createElementNS(SVG_NS, 'clipPath');
          clipPath.setAttribute('id', clipId);
          const clipRect = document.createElementNS(SVG_NS, 'rect');
          clipPath.appendChild(clipRect);
          svgDefs.appendChild(clipPath);

          el.setAttribute('clip-path', `url(#${clipId})`);
          svgLayer.appendChild(el);

          let bbox;
          try { bbox = el.getBBox(); }
          catch (_) { bbox = { x: Number(action.x ?? 200) - 160, y: Number(action.y ?? 100) - 30, width: 320, height: 42 }; }

          const pad = 10;
          const bx = bbox.x - pad;
          const by = bbox.y - pad;
          const bw = Math.max(16, bbox.width + pad * 2);
          const bh = Math.max(24, bbox.height + pad * 2);
          const isRtl = action.dir !== 'ltr';

          clipRect.setAttribute('y', by);
          clipRect.setAttribute('height', bh);
          clipRect.setAttribute('width', '0');
          clipRect.setAttribute('x', isRtl ? bx + bw : bx);

          const textLen = (action.text || '').length;
          const duration = Math.max(300, Math.min(1350, textLen * 36));
          const midY = by + bh * 0.6;

          const ok = await rafTween(duration, sessionId, (p) => {
            const wNow = bw * p;
            if (isRtl) {
              const rx = bx + bw - wNow;
              clipRect.setAttribute('x', rx);
              clipRect.setAttribute('width', wNow);
              movePenCursor(rx + 3, midY);
            } else {
              clipRect.setAttribute('x', bx);
              clipRect.setAttribute('width', wNow);
              movePenCursor(bx + wNow - 3, midY);
            }
          });

          el.removeAttribute('clip-path');
          clipPath.remove();
          if (!ok) return false;
          return await pauseMs(75, sessionId);
        }

        return true;
      }

      function renderInstantUpToStep(targetIndex) {
        if (!currentLesson?.steps?.length) return;
        clearBoard();
        for (let i = 0; i <= targetIndex; i++) {
          const step = currentLesson.steps[i];
          if (!step || !Array.isArray(step.actions)) continue;
          step.actions.forEach(renderActionInstant);
        }
        captionText.textContent = currentLesson.steps[targetIndex]?.speech || '';
        updateControlsUI();
      }

      async function animateCurrentStep(stepIndex, sessionId) {
        const step = currentLesson?.steps?.[stepIndex];
        if (!step) return;
        captionText.textContent = step.speech || '';
        updateControlsUI();

        const actions = Array.isArray(step.actions) ? step.actions : [];
        for (const act of actions) {
          if (sessionId !== playbackSessionId) return;
          const ok = await animateAction(act, sessionId);
          if (!ok) return;
        }
        hidePenCursor();
      }

      function updateControlsUI() {
        const hasLesson = Boolean(currentLesson?.steps?.length);
        const total = currentLesson?.steps?.length || 0;

        emptyStateEl.classList.toggle('hidden', hasLesson || !loadingStateEl.classList.contains('hidden'));
        svgWrapper.classList.toggle('hidden', !hasLesson);
        captionBox.classList.toggle('hidden', !hasLesson);
        metaRow.classList.toggle('hidden', !hasLesson);

        playBtn.disabled = !hasLesson;
        downloadBtn.disabled = !hasLesson;

        if (hasLesson) {
          stepCounterEl.textContent = `${currentStepIndex + 1} / ${total}`;
        }

        if (isPlaying) {
          playIcon.innerHTML = '<rect x="6" y="5" width="4" height="14" rx="1"/><rect x="14" y="5" width="4" height="14" rx="1"/>';
        } else {
          playIcon.innerHTML = '<path d="M8 5v14l11-7z"/>';
        }
      }

      async function playFromStep(startIndex) {
        if (!currentLesson?.steps?.length) return;
        playbackSessionId++;
        const sessionId = playbackSessionId;
        stopCurrentAudio();
        isPlaying = true;
        currentStepIndex = startIndex;
        updateControlsUI();

        if (startIndex > 0) renderInstantUpToStep(startIndex - 1);
        else clearBoard();

        for (let i = startIndex; i < currentLesson.steps.length; i++) {
          if (sessionId !== playbackSessionId || !isPlaying) break;
          currentStepIndex = i;
          const drawPromise = animateCurrentStep(i, sessionId);
          const audioPromise = playStepAudio(i, sessionId);
          const [, audioOk] = await Promise.all([drawPromise, audioPromise]);
          if (sessionId !== playbackSessionId || !isPlaying) break;
          if (audioOk === false) {
            isPlaying = false;
            updateControlsUI();
            break;
          }
        }

        if (sessionId === playbackSessionId) {
          hidePenCursor();
          isPlaying = false;
          updateControlsUI();
        }
      }

      function pausePlayback() {
        playbackSessionId++;
        isPlaying = false;
        hidePenCursor();
        stopCurrentAudio();
        updateControlsUI();
      }

      function loadLesson(lesson) {
        pausePlayback();
        ttsCache = new Map();
        currentLesson = lesson;
        currentStepIndex = 0;
        loadingStateEl.classList.add('hidden');
        emptyStateEl.classList.add('hidden');
        playFromStep(0);
      }

      // ---------- Top Controls ----------
      playBtn.addEventListener('click', () => {
        ensureAudioContext();
        if (isPlaying) {
          pausePlayback();
        } else {
          const total = currentLesson?.steps?.length || 0;
          const idx = currentStepIndex >= total - 1 ? 0 : currentStepIndex;
          playFromStep(idx);
        }
      });

      muteBtn.addEventListener('click', () => {
        isMuted = !isMuted;
        if (isMuted) {
          stopCurrentAudio();
          muteIcon.innerHTML = '<polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><line x1="23" y1="9" x2="17" y2="15"/><line x1="17" y1="9" x2="23" y2="15"/>';
        } else {
          muteIcon.innerHTML = '<polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><path d="M15.54 8.46a5 5 0 0 1 0 7.07"/><path d="M19.07 4.93a10 10 0 0 1 0 14.14"/>';
        }
      });

      downloadBtn.addEventListener('click', () => {
        if (!currentLesson) return;
        const clone = aiSvg.cloneNode(true);
        const cursor = clone.querySelector('#pen-cursor');
        if (cursor) cursor.remove();
        clone.setAttribute('xmlns', SVG_NS);
        clone.setAttribute('width', '1200');
        clone.setAttribute('height', '1920');

        const svgStr = new XMLSerializer().serializeToString(clone);
        const svgBlob = new Blob([svgStr], { type: 'image/svg+xml;charset=utf-8' });
        const url = URL.createObjectURL(svgBlob);
        const img = new Image();
        img.onload = () => {
          const c = document.createElement('canvas');
          c.width = 1200;
          c.height = 1920;
          const ctx = c.getContext('2d');
          ctx.fillStyle = '#f6f6fb';
          ctx.fillRect(0, 0, c.width, c.height);
          // Draw subtle dot grid on exported PNG
          ctx.fillStyle = '#dcd7ea';
          for (let gx = 22; gx < c.width; gx += 44) {
            for (let gy = 22; gy < c.height; gy += 44) {
              ctx.beginPath();
              ctx.arc(gx, gy, 2.2, 0, Math.PI * 2);
              ctx.fill();
            }
          }
          ctx.drawImage(img, 0, 0, c.width, c.height);
          URL.revokeObjectURL(url);
          const a = document.createElement('a');
          a.download = `WIU-AI-${Date.now()}.png`;
          a.href = c.toDataURL('image/png');
          a.click();
        };
        img.src = url;
      });

      resetBtn.addEventListener('click', () => {
        pausePlayback();
        hideStatus();
        currentLesson = null;
        currentStepIndex = 0;
        ttsCache = new Map();
        clearBoard();
        loadingStateEl.classList.add('hidden');
        updateControlsUI();
      });

      continueBtn.addEventListener('click', () => {
        ensureAudioContext();
        if (!currentLesson?.steps?.length) return;
        const nextIdx = currentStepIndex + 1;
        if (nextIdx < currentLesson.steps.length) {
          playFromStep(nextIdx);
        } else {
          topicInput.focus();
        }
      });

      // ---------- Image Upload & Paste ----------
      function handleImageFile(file) {
        if (!file || !file.type.startsWith('image/')) return;
        const reader = new FileReader();
        reader.onload = () => {
          const result = String(reader.result || '');
          const commaIdx = result.indexOf(',');
          const base64 = commaIdx >= 0 ? result.slice(commaIdx + 1) : result;
          attachedImage = {
            base64,
            mimeType: file.type || 'image/jpeg',
            name: file.name || 'صورة مرفقة'
          };
          imagePreviewThumb.src = result;
          imagePreviewName.textContent = attachedImage.name;
          imagePreviewBar.classList.remove('hidden');
          imagePreviewBar.classList.add('flex');
        };
        reader.readAsDataURL(file);
      }

      imageInput.addEventListener('change', (e) => {
        const file = e.target.files?.[0];
        if (file) handleImageFile(file);
        imageInput.value = '';
      });

      document.addEventListener('paste', (e) => {
        const items = e.clipboardData?.items || [];
        for (const item of items) {
          if (item.type.startsWith('image/')) {
            const file = item.getAsFile();
            if (file) handleImageFile(file);
            break;
          }
        }
      });

      removeImageBtn.addEventListener('click', () => {
        attachedImage = null;
        imagePreviewThumb.src = '';
        imagePreviewBar.classList.add('hidden');
        imagePreviewBar.classList.remove('flex');
      });

      // ---------- Voice Input (SpeechRecognition) ----------
      const SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition;
      let recognition = null;
      let isRecording = false;

      if (SpeechRec) {
        recognition = new SpeechRec();
        recognition.lang = 'ar-SY';
        recognition.interimResults = false;
        recognition.maxAlternatives = 1;

        recognition.onresult = (e) => {
          const transcript = e.results?.[0]?.[0]?.transcript || '';
          if (transcript) topicInput.value = transcript;
        };
        recognition.onerror = () => {
          isRecording = false;
          micBtn.classList.remove('mic-recording');
        };
        recognition.onend = () => {
          isRecording = false;
          micBtn.classList.remove('mic-recording');
        };
      }

      micBtn.addEventListener('click', () => {
        ensureAudioContext();
        if (!recognition) {
          showStatus('متصفحك لا يدعم الإدخال الصوتي المباشر، يمكنك الكتابة في الخانة.', 'warn');
          return;
        }
        if (isRecording) {
          recognition.stop();
          isRecording = false;
          micBtn.classList.remove('mic-recording');
        } else {
          pausePlayback();
          try {
            recognition.start();
            isRecording = true;
            micBtn.classList.add('mic-recording');
          } catch (_) {}
        }
      });

      // ---------- Submit Question to /api/board ----------
      function setLoading(loading) {
        submitBtn.disabled = loading;
        submitIcon.classList.toggle('hidden', loading);
        submitSpinner.classList.toggle('hidden', !loading);
        if (loading) {
          emptyStateEl.classList.add('hidden');
          svgWrapper.classList.add('hidden');
          loadingStateEl.classList.remove('hidden');
        } else {
          loadingStateEl.classList.add('hidden');
        }
      }

      askForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        ensureAudioContext();
        hideStatus();

        const query = topicInput.value.trim();
        if (!query && !attachedImage) {
          showStatus('اكتب سؤالك أو أرفق صورة لنبدأ الشرح.', 'warn');
          topicInput.focus();
          return;
        }

        pausePlayback();
        setLoading(true);

        const parts = [];
        if (query) {
          parts.push({ text: query });
        } else {
          parts.push({ text: 'اشرح ما في هذه الصورة بعمق ووضوح خطوة بخطوة على السبورة العمودية مع استخدام الجداول والأسهم عند الحاجة.' });
        }
        if (attachedImage) {
          parts.push({
            inlineData: {
              mimeType: attachedImage.mimeType,
              data: attachedImage.base64
            }
          });
        }

        try {
          const res = await fetch('/api/board', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ parts })
          });

          const data = await res.json().catch(() => ({}));
          if (!res.ok || !Array.isArray(data.steps) || data.steps.length === 0) {
            throw new Error(data.error || 'تعذر الاتصال بخادم الشرح');
          }

          topicInput.value = '';
          if (attachedImage) removeImageBtn.click();
          loadLesson(data);
        } catch (_) {
          updateControlsUI();
          showStatus('تعذر توليد الشرح حالياً، يرجى المحاولة مرة أخرى.', 'error');
        } finally {
          setLoading(false);
          if (!currentLesson) emptyStateEl.classList.remove('hidden');
        }
      });
    })();
