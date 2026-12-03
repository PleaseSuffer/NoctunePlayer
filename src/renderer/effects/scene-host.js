(() => {
    'use strict';
    let current = null, candidate = null, dormant = null, epoch = 0, last = 0, time = 0, queued = false, wasPaused = false;
    let spectrum = new Uint8Array(0), sampleRate = 44100, playing = false;
    window.addEventListener('theme-view-changed', () => {
        endDrag(true);
        for (const entry of [current, candidate]) if (entry) entry.dirty = true;
    });
    // Background-only drag snapshots keep sandboxed scenes away from player DOM.
    let pointer = { x: 0, y: 0, active: false };
    let drag = { active: false, sequence: 0, x: 0, y: 0, cancelled: false };
    let dragPointer = null, dragStartX = 0, dragStartY = 0;
    const pointerState = entry => ({ ...pointer, ...(entry.metadata.capabilities.pointerDrag === true && drag.sequence ? { drag: { ...drag } } : {}) });
    const pointerDirty = () => { for (const entry of [current, candidate]) if (entry) entry.dirty = true; };
    const dragAvailable = () => [current, candidate].some(entry => entry?.metadata.capabilities.pointerDrag === true);
    function endDrag(cancelled = false) {
        if (!drag.sequence) return;
        if (drag.sequence) drag = { ...drag, active: false, cancelled };
        dragPointer = null; document.body.classList.remove('scene-pointer-dragging'); pointerDirty();
    }
    function dragPosition(event) {
        if (Number.isFinite(event.clientX) && Number.isFinite(event.clientY)) drag = { ...drag, x: event.clientX - dragStartX, y: event.clientY - dragStartY };
    }
    window.addEventListener('pointermove', event => {
        if (event.pointerType === 'touch') return;
        pointer = { x: Math.max(-1, Math.min(1, event.clientX / Math.max(1, innerWidth) * 2 - 1)), y: Math.max(-1, Math.min(1, event.clientY / Math.max(1, innerHeight) * 2 - 1)), active: true };
        if (drag.active && event.pointerId === dragPointer) {
            if (event.buttons === 0 || !dragAvailable()) endDrag(true);
            else { dragPosition(event); pointerDirty(); }
        }
    }, { passive: true });
    window.addEventListener('pointerdown', event => {
        if (event.pointerType === 'touch' || event.button !== 0 || !dragAvailable()) return;
        const blocked = 'button,input,select,textarea,a,label,[role="button"],[role="slider"],[role="listbox"],[contenteditable],[draggable="true"],.sidebar,.header,#track-title,#track-artist,#status-text,.cover-waveform-stack,.custom-controls,#mini-player,.modal,#settings-overlay,#playback-queue,.notification-toast';
        if (event.target?.closest?.(blocked)) return;
        if (!Number.isFinite(event.clientX) || !Number.isFinite(event.clientY)) return;
        dragStartX = event.clientX; dragStartY = event.clientY; dragPointer = event.pointerId;
        drag = { active: true, sequence: drag.sequence + 1, x: 0, y: 0, cancelled: false };
        document.body.classList.add('scene-pointer-dragging'); pointerDirty(); event.preventDefault();
    });
    window.addEventListener('pointerup', event => {
        if (drag.active && event.pointerId === dragPointer && event.button === 0) { dragPosition(event); endDrag(); }
    });
    window.addEventListener('pointercancel', event => { if (drag.active && event.pointerId === dragPointer) endDrag(true); });
    const clearPointer = () => { pointer = { x: 0, y: 0, active: false }; endDrag(true); };
    document.addEventListener('pointerleave', clearPointer);
    window.addEventListener('blur', clearPointer);
    document.addEventListener('settings-opened', () => endDrag(true));
    document.addEventListener('visibilitychange', () => { if (document.hidden) clearPointer(); });
    const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
    let config, diagnosticsEnabled = false;
    function refreshConfig() {
        config = {
            motion: appStorage.getItem('setting_scene_motion') !== '0',
            visualizer: appStorage.getItem('setting_scene_visualizer_enabled') !== '0',
            intensity: Math.max(.1, Math.min(3, Number(appStorage.getItem('setting_scene_intensity')) || 1)),
        };
        for (const entry of [current, candidate]) if (entry) { entry.settings = preferences(entry.metadata); entry.dirty = true; }
    }
    const listeners = new Set();
    function preferences(metadata, incoming) {
        let all; try { all=JSON.parse(appStorage.getItem('setting_scene_preferences') || '{}'); } catch (_) {}
        const stored = incoming ?? all?.[metadata.apiVersion === 2 ? metadata.packageId : metadata.id] ?? all?.[metadata.id];
        const defaults=metadata.parameters || {};
        const bounded=(value,fallback,max)=>Number.isFinite(value)?Math.max(0,Math.min(max,value)):fallback;
        const result = { frequencyMix: bounded(stored?.frequencyMix,defaults.frequencyMix ?? .6,1), glowIntensity: bounded(stored?.glowIntensity,defaults.glowIntensity ?? 1,3) };
        for (const [key,p] of Object.entries(metadata.parameterSchema || {})) {
            const value=stored?.[key];
            result[key]=p.type==='slider' ? window.sceneParameterValues.normalizeSlider(value,p)
                : p.type==='toggle' ? (typeof value==='boolean' ? value : p.default) : p.options.some(o=>o.value===value) ? value : p.default;
        }
        return result;
    }
    const encode = text => { const bytes = new TextEncoder().encode(text); if (bytes.toBase64) return bytes.toBase64(); let result = ''; for (let i = 0; i < bytes.length; i += 8192) result += String.fromCharCode(...bytes.subarray(i, i + 8192)); return btoa(result); };
    const bootstrap = function () {
        const encoded = document.getElementById('scene-data').textContent;
        const payload = JSON.parse(new TextDecoder().decode(Uint8Array.fromBase64 ? Uint8Array.fromBase64(encoded) : Uint8Array.from(atob(encoded), c => c.charCodeAt(0))));
        const reply = (type, extra = {}) => parent.postMessage({ sceneChannel: payload.channel, type, ...extra }, '*');
        const workerBootstrap = function () {
            let api, scene;
            const draw = frame => {
                const start = performance.now(); api.begin(frame); scene.render(api, frame);
                postMessage({ type: 'frame', runtime: 'worker', renderMs: performance.now() - start });
            };
            self.onmessage = async ({ data }) => {
                try {
                    if (data.type === 'init') {
                        const decodeStart = performance.now();
                        const images = Object.create(null);
                        await Promise.all(Object.entries(data.assets).map(async ([id, source]) => {
                            const encoded = source.slice(source.indexOf(',') + 1);
                            const bytes = Uint8Array.fromBase64 ? Uint8Array.fromBase64(encoded) : Uint8Array.from(atob(encoded), c => c.charCodeAt(0));
                            images[id] = await createImageBitmap(new Blob([bytes], { type: 'image/png' }));
                        }));
                        const decodeMs = performance.now() - decodeStart;
                        scene = window.__noctuneScene;
                        if (!scene) throw new Error((globalThis.noctuneI18n?.t("effects.sceneHost.noctunesceneDefineMissing", {}) ?? "Отсутствует NoctuneScene.define"));
                        api = NoctuneScene.create(data.canvas, data.manifest, images, data.apiVersion, 'worker');
                        if (scene.init) await scene.init(api);
                        if (api.apiVersion === 2) for (const event of ['resize','parameters','audio','reset']) if (typeof scene[event] === 'function') api.on(event, value => scene[event](api, value));
                        draw(data.initialFrame); postMessage({ type: 'ready', runtime: 'worker', decodeMs });
                    } else if (data.type === 'frame') draw(data.frame);
                    else if (data.type === 'dispose') { try { if (api?.apiVersion === 2) scene?.dispose?.(api); } finally { api?.dispose?.(); self.close(); } }
                } catch (error) { postMessage({ type: 'error', message: String(error.message).slice(0, 240) }); }
            };
        };
        async function startWorker() {
            const canvas = document.querySelector('canvas');
            if (payload.manifest.runtimeRequirements?.dom) { reply('fallback', { reason: 'runtimeRequirements.dom' }); return false; }
            if (!canvas.transferControlToOffscreen || typeof Worker !== 'function') { reply('fallback', { reason: 'Worker/OffscreenCanvas unavailable' }); return false; }
            const source = 'globalThis.window=globalThis;\n' + payload.sdk + '\n' + payload.script + '\n(' + workerBootstrap.toString() + ')();';
            const url = URL.createObjectURL(new Blob([source], { type: 'text/javascript' }));
            let worker;
            try {
                worker = new Worker(url);
                await new Promise((resolve, reject) => {
                    let ready = false;
                    const timeout = setTimeout(() => reject(new Error('Worker startup timeout')), 8000);
                    worker.onerror = event => {
                        event.preventDefault(); // Startup incompatibility falls back without bubbling to the scene error handler.
                        if (!ready) { clearTimeout(timeout); reject(new Error(event.message)); }
                        else reply('error', { message: String(event.message).slice(0, 240) });
                    };
                    worker.onmessage = ({ data }) => {
                        if (data.type === 'error' && !ready) { clearTimeout(timeout); reject(new Error(data.message)); return; }
                        if (data.type === 'ready') { ready = true; clearTimeout(timeout); resolve(); }
                        // Ready must precede first-frame promotion in the host.
                        if (ready) reply(data.type, data);
                    };
                    const offscreen = canvas.transferControlToOffscreen();
                    worker.postMessage({ type: 'init', canvas: offscreen, manifest: payload.manifest, apiVersion: payload.apiVersion, assets: payload.assets, initialFrame: payload.initialFrame }, [offscreen]);
                });
                window.addEventListener('message', event => {
                    if (event.source !== parent || event.data?.sceneChannel !== payload.channel || event.data.type !== 'frame') return;
                    const frame = event.data.frame, buffer = frame.audio.spectrum.buffer;
                    worker.postMessage({ type: 'frame', frame }, buffer ? [buffer] : []);
                });
                window.addEventListener('pagehide', () => { worker.postMessage({type:'dispose'}); setTimeout(()=>worker.terminate(),100); }, { once: true });
                reply('ready', { runtime: 'worker' }); reply('frame', { runtime: 'worker' });
                return true;
            } catch (error) {
                reply('fallback', { reason: String(error.message).slice(0,240) });
                worker?.terminate();
                canvas.replaceWith(document.createElement('canvas'));
                return false;
            } finally { URL.revokeObjectURL(url); }
        }
        const runScript = text => new Promise((resolve, reject) => {
            const script = document.createElement('script'); script.src = 'data:text/javascript;base64,' + btoa(unescape(encodeURIComponent(text)));
            script.onload = resolve; script.onerror = () => reject(new Error((globalThis.noctuneI18n?.t("effects.sceneHost.couldNotLoadScript", {}) ?? "Не удалось загрузить скрипт"))); document.head.append(script);
        });
        window.addEventListener('error', e => reply('error', { message: String(e.message).slice(0, 240) }));
        window.addEventListener('unhandledrejection', e => reply('error', { message: String(e.reason?.message || e.reason || (globalThis.noctuneI18n?.t("effects.sceneHost.themeScriptError", {}) ?? "Ошибка скрипта темы")).slice(0, 240) }));
        (async () => {
            reply('stage', { stage: (globalThis.noctuneI18n?.t("effects.sceneHost.startingASeparateRenderingWorker", {}) ?? "запуск отдельного потока отрисовки") });
            if (await startWorker()) return;
            const images = Object.create(null);
            const decodeStart = performance.now();
            reply('stage', { stage: (globalThis.noctuneI18n?.t("effects.sceneHost.loadingPngLayers", {}) ?? "загрузка PNG-слоёв") });
            await Promise.all(Object.entries(payload.assets).map(async ([id, src]) => {
                const img = new Image(); img.decoding = 'sync';
                await new Promise((resolve, reject) => {
                    img.onload = resolve; img.onerror = () => reject(new Error((globalThis.noctuneI18n?.t("effects.sceneHost.couldNotLoadPngLayer", {}) ?? "Не удалось загрузить PNG-слой: ") + id));
                    img.src = src;
                });
                images[id] = img;
            }));
            const decodeMs = performance.now() - decodeStart;
            reply('stage', { stage: (globalThis.noctuneI18n?.t("effects.sceneHost.loadingSdk", {}) ?? "загрузка SDK") }); await runScript(payload.sdk);
            reply('stage', { stage: (globalThis.noctuneI18n?.t("effects.sceneHost.loadingSceneScript", {}) ?? "загрузка скрипта сцены") }); await runScript(payload.script);
            const scene = window.__noctuneScene;
            if (!scene) throw new Error((globalThis.noctuneI18n?.t("effects.sceneHost.noctunesceneDefineMissing", {}) ?? "Отсутствует NoctuneScene.define"));
            const api = NoctuneScene.create(document.querySelector('canvas'), payload.manifest, images, payload.apiVersion, 'iframe');
            reply('stage', { stage: (globalThis.noctuneI18n?.t("effects.sceneHost.initializingScene", {}) ?? "инициализация сцены") });
            if (scene.init) await scene.init(api);
            if (api.apiVersion === 2) for (const event of ['resize','parameters','audio','reset']) if (typeof scene[event] === 'function') api.on(event, value => scene[event](api, value));
            window.addEventListener('pagehide', () => { try { if(api.apiVersion===2)scene.dispose?.(api); } finally { api.dispose?.(); } }, {once:true});
            window.addEventListener('message', e => {
                if (e.source !== parent || e.data?.sceneChannel !== payload.channel || e.data.type !== 'frame') return;
                try { const start = performance.now(); api.begin(e.data.frame); scene.render(api, e.data.frame); reply('frame', { runtime: 'iframe', renderMs: performance.now() - start }); }
                catch (error) { reply('error', { message: String(error.message).slice(0, 240) }); }
            });
            // The first frame must not depend on rAF in a hidden candidate iframe.
            // Chromium may throttle such frames until they become visible.
            api.begin(payload.initialFrame); scene.render(api, payload.initialFrame);
            reply('ready', { runtime: 'iframe', decodeMs }); reply('frame', { runtime: 'iframe' });
        })().catch(error => reply('error', { message: String(error.message).slice(0, 240) }));
    };
    function html(pkg, channel, initialFrame) {
        const data = encode(JSON.stringify({ ...pkg, channel, initialFrame }));
        return `<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline' data:; worker-src blob:; img-src data:; style-src 'unsafe-inline'; connect-src 'none'; frame-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'"><style>html,body{margin:0;width:100%;height:100%;overflow:hidden;background:${pkg.manifest.palette.background}}canvas{width:100%;height:100%;display:block}</style></head><body><canvas></canvas><script id="scene-data" type="application/octet-stream">${data}</script><script>(${bootstrap.toString()})();<\/script></body></html>`;
    }
    function emit() { listeners.forEach(fn => fn(current?.metadata || null)); document.dispatchEvent(new Event('settings-sections-changed')); }
    function colors() {
        const inherit = current && appStorage.getItem('setting_scene_colors') !== '0';
        let gradient;
        try { gradient = JSON.parse(appStorage.getItem('setting_viz_grad') || 'null'); } catch (_) { /* use defaults */ }
        if (!Array.isArray(gradient) || gradient.length !== 3 || !gradient.every(c => /^#[\da-f]{6}$/i.test(c))) gradient = null;
        const palette = inherit ? current.metadata.palette : { accent: appStorage.getItem('setting_accent_color') || '#4a90e2', gradient: gradient || ['#bb86fc', '#4a90e2', '#03dac6'] };
        window.backgroundSettings?.palette(palette);
    }
    function destroy(entry) { if (!entry) return; clearTimeout(entry.timer); entry.frame.remove(); if (entry.reject) { entry.reject(new Error((globalThis.noctuneI18n?.t("effects.sceneHost.themeSelectionCanceled", {}) ?? "Выбор темы отменён"))); entry.reject = null; } }
    function deactivate(persist = true) {
        endDrag(true);
        const wasActive = !!current;
        dormant = persist ? null : current?.metadata || dormant;
        epoch++; destroy(candidate); candidate = null; destroy(current); current = null;
        document.body.classList.remove('scene-active');
        if (persist) { appStorage.removeItem('setting_scene_theme'); appStorage.setItem('setting_scene_enabled', '0'); }
        last = 0; spectrum = new Uint8Array(0); playing = false; colors(); window.imageEffects?.refreshVisibility(); emit();
        if (persist && wasActive && window.bgImageEnabled) window.backgroundSettings?.enable(true);
    }
    function schedule() { if (!queued) { queued = true; window.requestEffectsFrame(tick); } }
    function safeArea() {
        if (document.body.classList.contains('theme-view-only')) return null;
        const element=document.getElementById('mini-player'), rect=element?.getBoundingClientRect();
        return rect && rect.width>0 && rect.height>0 ? {x:rect.x,y:rect.y,width:rect.width,height:rect.height} : null;
    }
    function playbackState() {
        const live = typeof isRadioMode !== 'undefined' && !!isRadioMode;
        const media = live ? (typeof radioAudioElement !== 'undefined' ? radioAudioElement : null)
            : (typeof localAudioElement !== 'undefined' ? localAudioElement : null);
        const number = value => Number.isFinite(value) && value >= 0 ? value : null;
        const title = media && typeof trackTitle !== 'undefined' ? String(trackTitle?.textContent || '').trim().slice(0, 512) : '';
        const artist = media && typeof trackArtist !== 'undefined' ? String(trackArtist?.textContent || '').trim().slice(0, 512) : '';
        return { position: !live && media ? number(media.currentTime) : null,
            duration: !live && media ? number(media.duration) : null,
            playing: !!media && !media.paused && !media.ended, live,
            ...(title ? { title, artist } : {}) };
    }
    let appearanceCache, appearanceReadAt = -Infinity, appearanceCanvas;
    function appearanceState(now = performance.now()) {
        // Poll while a scene is active: this also catches styles supplied by custom
        // themes/stylesheets, without observing every mutation in the player UI.
        if (appearanceCache && now - appearanceReadAt < 200) return appearanceCache;
        appearanceReadAt = now;
        const baseMode = document.body.getAttribute?.('data-theme') === 'dark' ? 'dark' : 'light';
        const defaults = baseMode === 'dark' ? ['#121212', '#e0e0e0', '#bb86fc'] : ['#f4f7f6', '#333333', '#4a90e2'];
        const style = typeof getComputedStyle === 'function' ? getComputedStyle(document.body) : null;
        const values = ['--bg-color', '--text-color', '--accent-color'].map((key, i) => style?.getPropertyValue(key).trim() || defaults[i]);
        const key = JSON.stringify([baseMode, ...values]);
        if (appearanceCache?._key === key) return appearanceCache;
        if (style && !appearanceCanvas) {
            const canvas = document.createElement('canvas'); canvas.width = canvas.height = 1;
            appearanceCanvas = canvas.getContext('2d', { willReadFrequently: true });
        }
        const colors = values.map((value, i) => {
            if (!appearanceCanvas) return defaults[i];
            const c = appearanceCanvas;
            c.clearRect(0, 0, 1, 1); c.fillStyle = defaults[i]; c.fillRect(0, 0, 1, 1);
            c.fillStyle = value; c.fillRect(0, 0, 1, 1);
            return '#' + Array.from(c.getImageData(0, 0, 1, 1).data).slice(0, 3).map(v => v.toString(16).padStart(2, '0')).join('');
        });
        const linear = [1, 3, 5].map(i => parseInt(colors[0].slice(i, i + 2), 16) / 255).map(v => v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4);
        appearanceCache = { mode: linear[0] * .2126 + linear[1] * .7152 + linear[2] * .0722 < .179 ? 'dark' : 'light', baseMode, background: colors[0], foreground: colors[1], accent: colors[2] };
        Object.defineProperty(appearanceCache, '_key', { value: key });
        return appearanceCache;
    }
    function tick(now) {
        queued = false; if (!current && !candidate) return;
        schedule();
        const paused = window._rafSuspended || document.hidden;
        const hostGap = last ? now - last : 0;
        // A blocked/hidden host cannot deliver the Worker's completed frame.
        // Give queued replies a chance to arrive before judging the scene;
        // a truly stuck scene still times out while the host is responsive.
        if (paused || wasPaused || hostGap > 1000) {
            for (const entry of [current, candidate]) if (entry?.busy) entry.sentAt = now;
        }
        wasPaused = !!paused;
        const dt = last && !paused ? Math.min((now - last) / 1000, .08) : 0; last = now;
        if (paused) return;
        const motion = config.motion && !reducedMotion.matches;
        if (motion) time += dt;
        const overlay = !document.body.classList.contains('theme-view-only') && (document.getElementById('lyrics-modal')?.style.display === 'flex' || document.getElementById('settings-overlay')?.classList.contains('open'));
        const playback = playbackState();
        const appearance = appearanceState(now);
        const appearanceKey = JSON.stringify(appearance);
        // Static scenes still receive clock/transport changes, at most once per media second.
        const playbackKey = JSON.stringify({ ...playback, position: playback.position === null ? null : Math.floor(playback.position) });
        for (const entry of [current, candidate]) {
            if (!entry?.ready) continue;
            if (entry.busy) {
                if (diagnosticsEnabled) entry.skipped = (entry.skipped || 0) + 1;
                if (now - entry.sentAt > 5000) failure(entry, (globalThis.noctuneI18n?.t("effects.sceneHost.themeStoppedResponding", {}) ?? "Тема перестала отвечать"));
                continue;
            }
            // A changing canvas invalidates backdrop-filter surfaces too. Leave GPU
            // headroom for the UI while a costly scene runs behind transparent panels.
            const fps = window.effectsPerformance?.effectiveFps ?? window.effectsPerformance?.fps ?? 60;
            if (entry.renderAverage > 5) entry.panelLimited = true;
            else if (entry.renderAverage < 3) entry.panelLimited = false;
            entry.frameLimit = overlay && entry.panelLimited ? Math.min(fps || 60, 30) : fps;
            const interval = entry.frameLimit ? 1000 / entry.frameLimit : 0;
            if (entry.lastDraw && now - entry.lastDraw < interval - .5) continue;
            const viewport = `${innerWidth}:${innerHeight}:${devicePixelRatio}`;
            const animated = motion && entry.metadata.capabilities.motion;
            const reactive = playing && config.visualizer && entry.metadata.capabilities.visualizer !== 'none';
            if (reactive) entry.settleUntil = now + 2000;
            if (!animated && !reactive && now >= (entry.settleUntil || 0) && !entry.dirty && entry.viewport === viewport && entry.staticFrame && entry.playbackKey === playbackKey && entry.appearanceKey === appearanceKey) continue;
            entry.busy = true; entry.sentAt = now;
            const frameDt = entry.lastDraw ? Math.min((now - entry.lastDraw) / 1000, .08) : dt;
            entry.lastDraw = now; entry.viewport = viewport; entry.staticFrame = !animated && !reactive; entry.dirty = false;
            entry.frames = (entry.frames || 0) + 1;
            entry.playbackKey = playbackKey;
            entry.appearanceKey = appearanceKey;
            const settings = entry.settings;
            const audio = { spectrum, sampleRate, playing, frequencyMix: settings.frequencyMix, enabled: entry.metadata.capabilities.visualizer !== 'none' && config.visualizer, intensity: config.intensity };
            entry.frame.contentWindow.postMessage({ sceneChannel: entry.channel, type: 'frame', frame: { width: innerWidth, height: innerHeight, dpr: devicePixelRatio, time, dt: frameDt, motion: animated, reducedMotion: reducedMotion.matches, safeArea: safeArea(), pointer: pointerState(entry), playback, appearance, parameters: settings, lighting: {intensity:settings.glowIntensity}, audio } }, '*');
        }
    }
    function failure(entry, message) {
        if (entry === candidate) {
            candidate = null;
            if (!current && appStorage.getItem('setting_scene_theme') === entry.metadata.id) appStorage.removeItem('setting_scene_theme');
            if (entry.reject) { const error = new Error(message); error.sceneNotified = true; entry.reject(error); entry.reject = null; }
            destroy(entry);
        }
        else if (entry === current) deactivate();
        const details = (globalThis.noctuneI18n?.t("effects.sceneHost.themeStage", {p0: (entry.metadata.name), p1: (entry.metadata.id), p2: (entry.stage || 'загрузка iframe'), p3: (message)}) ?? "Тема: {p0} ({p1})\nЭтап: {p2}\n{p3}".replace(/\{(p\d+)\}/g, (_, k) => ({p0: (entry.metadata.name), p1: (entry.metadata.id), p2: (entry.stage || 'загрузка iframe'), p3: (message)})[k] ?? "{"+k+"}"));
        if (typeof showNotification === 'function') showNotification(message, 'warning', null, null, { copyText: details });
    }
    window.addEventListener('message', event => {
        const entry = [current, candidate].find(e => e && event.source === e.frame.contentWindow && event.data?.sceneChannel === e.channel);
        if (!entry) return;
        if (event.data.type === 'fallback') { entry.fallbackReason = String(event.data.reason).slice(0,240); return; }
        if (event.data.type === 'stage') { entry.stage = String(event.data.stage).slice(0, 120); return; }
        if (event.data.type === 'error') { failure(entry, (globalThis.noctuneI18n?.t("effects.sceneHost.interactiveThemeError", {}) ?? "Ошибка интерактивной темы: ") + String(event.data.message).slice(0, 240)); return; }
        if (event.data.type === 'ready') { entry.ready = true; if(Number.isFinite(event.data.decodeMs))entry.decodeMs=event.data.decodeMs; schedule(); }
        if (event.data.type === 'frame') {
            entry.runtime = event.data.runtime || entry.runtime;
            if (Number.isFinite(event.data.renderMs)) {
                entry.renderMs = event.data.renderMs;
                entry.renderAverage = entry.renderAverage == null ? entry.renderMs : entry.renderAverage * .9 + entry.renderMs * .1;
                if (diagnosticsEnabled) {
                    (entry.samples ||= []).push(entry.renderMs); if (entry.samples.length > 240) entry.samples.shift();
                    entry.roundTripMs = Math.max(0, performance.now() - (entry.sentAt || performance.now()));
                    (entry.completions ||= []).push(performance.now()); if(entry.completions.length>240)entry.completions.shift();
                }
            }
            entry.busy = false;
            if (entry === candidate) {
                if (entry.guard && !entry.guard()) { destroy(entry); candidate = null; return; }
                if (entry.metadata.capabilities.pointerDrag !== true) endDrag(true);
                clearTimeout(entry.timer); destroy(current); current = entry; candidate = null; current.frame.style.opacity = '1';
                document.body.classList.add('scene-active'); document.getElementById('custom-bg-video')?.pause();
                appStorage.setItem('setting_scene_theme', entry.metadata.id);
                appStorage.setItem('setting_scene_enabled', '1');
                appStorage.setItem('setting_bg_image_enabled', '0'); window.backgroundSettings?.enable(false);
                colors(); window.imageEffects?.refreshVisibility(); emit(); entry.resolve(entry.metadata); entry.reject = null;
            }
        }
    });
    window.sceneThemes = {
        get performance() {
            if(!current)return null;
            const samples=[...(current.samples||[])].sort((a,b)=>a-b), completions=current.completions||[];
            return { runtime: current.runtime, fallbackReason: current.fallbackReason || null, decodeMs: current.decodeMs ?? null, renderMs: current.renderMs, frameLimit: current.frameLimit, frames: current.frames || 0,
                ...(diagnosticsEnabled ? { p50: samples[Math.floor(samples.length*.5)] ?? null, p95: samples[Math.min(samples.length-1,Math.floor(samples.length*.95))] ?? null,
                    roundTripMs: current.roundTripMs ?? null, skipped: current.skipped || 0, effectiveFps: completions.length>1 ? (completions.length-1)*1000/(completions.at(-1)-completions[0]) : null } : {}) };
        },
        diagnostics(enabled=true) { diagnosticsEnabled=!!enabled; for(const entry of [current,candidate])if(entry){entry.samples=[];entry.completions=[];entry.skipped=0;} },
        get parameters() { return current ? {...current.settings} : null; },
        setParameter(key, value) {
            if (!current || !Object.hasOwn(current.metadata.parameterSchema || {}, key)) return;
            let stored;try{stored=JSON.parse(appStorage.getItem('setting_scene_preferences')||'{}');}catch(_){}
            if(!stored || typeof stored!=='object' || Array.isArray(stored))stored={};
            const id=current.metadata.packageId;
            stored[id]=preferences(current.metadata,{...preferences(current.metadata),[key]:value});
            appStorage.setItem('setting_scene_preferences',JSON.stringify(stored));this.preferencesChanged();
        },
        get active() { return !!current; },
        get metadata() { return current?.metadata || null; },
        audio(data, rate, isPlaying) {
            if (!current && !candidate) return;
            if (!data || !isPlaying) { if (spectrum.length) spectrum = new Uint8Array(0); playing = false; return; }
            // Keep the original FFT length: changing it changes the Hz/bin mapping.
            // postMessage snapshots synchronously; reuse the analyser's buffer between frames.
            spectrum = data; sampleRate = rate; playing = !!isPlaying;
        },
        async activate(metadata, guard) {
            const request = ++epoch; destroy(candidate); candidate = null;
            const pkg = await noctune.sceneThemes.read(metadata.id);
            if (request !== epoch || guard && !guard()) throw new Error((globalThis.noctuneI18n?.t("effects.sceneHost.themeSelectionCanceled", {}) ?? "Выбор темы отменён"));
            const manifest = window.AddonLocalization ? window.AddonLocalization.manifest(pkg.manifest, window.noctuneI18n?.locale || 'ru') : pkg.manifest;
            metadata = { ...metadata, ...manifest, id: metadata.id, packageId: pkg.manifest.id, apiVersion: pkg.apiVersion, preview: metadata.preview };
            return new Promise((resolve, reject) => {
                const frame = document.createElement('iframe'); frame.className = 'scene-frame'; frame.setAttribute('sandbox', 'allow-scripts');
                frame.setAttribute('aria-hidden', 'true'); frame.tabIndex = -1; frame.style.opacity = '0';
                const channel = Array.from(crypto.getRandomValues(new Uint8Array(16)), b => b.toString(16).padStart(2, '0')).join('');
                const entry = { frame, channel, metadata, resolve, reject, guard, ready: false, busy: false };
                candidate = entry;
                refreshConfig();
                frame.srcdoc = html(pkg, channel, { width: innerWidth, height: innerHeight, dpr: devicePixelRatio, time, dt: 0, motion: false, reducedMotion: reducedMotion.matches, safeArea: safeArea(), pointer: pointerState(entry), playback: playbackState(), appearance: appearanceState(), parameters: entry.settings, lighting:{intensity:entry.settings.glowIntensity}, audio: { spectrum: [], sampleRate, playing: false, enabled: false, intensity: 1 } });
                document.body.prepend(frame);
                entry.timer = setTimeout(() => { if (entry === candidate) failure(entry, (globalThis.noctuneI18n?.t("effects.sceneHost.couldNotStartTheme", {}) ?? "Не удалось запустить тему: ") + (entry.stage || (globalThis.noctuneI18n?.t("effects.sceneHost.loadingIframe", {}) ?? "загрузка iframe")) + (globalThis.noctuneI18n?.t("effects.sceneHost.timeoutDetail", {}) ?? " (тайм-аут 15 с)")); }, 15000);
                schedule();
            });
        },
        deactivate, applyPalette: colors,
        async resumeSaved() {
            const id = appStorage.getItem('setting_scene_theme'), request = epoch;
            if (!id || current || appStorage.getItem('setting_scene_enabled') !== '1') return;
            try {
                const metadata = dormant?.id === id ? dormant : (await noctune.sceneThemes.list()).themes.find(t => t.id === id);
                if (request !== epoch || appStorage.getItem('setting_scene_enabled') !== '1' || appStorage.getItem('setting_scene_theme') !== id) return;
                if (metadata) await this.activate(metadata);
                else { appStorage.removeItem('setting_scene_theme'); emit(); }
            } catch (error) { if (error.message !== (globalThis.noctuneI18n?.t("effects.sceneHost.themeSelectionCanceled", {}) ?? "Выбор темы отменён") && !error.sceneNotified) showNotification(error.message, 'warning', null, null, { copyText: error.stack || error.message }); }
        },
        onChange(fn) { listeners.add(fn); return () => listeners.delete(fn); },
        preferencesChanged() { refreshConfig(); colors(); emit(); },
    };
})();
