/* Shared app logic: theme, rendering from SITE data, GSAP transitions/scroll motion, KaTeX, sim helpers. */
(() => {
    const D = document.documentElement;
    const keys = Object.keys(SITE.domains);
    const REDUCED = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const $ = (s, r = document) => r.querySelector(s);
    const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
    const list = (key) => SITE.projects.filter((p) => p.domain === key);

    /* ---------- helpers used by simulations & nav ---------- */
    const TAU = Math.PI * 2;
    const rgba = (c, a) => (c ? `rgba(${c[0]},${c[1]},${c[2]},${a})` : `rgba(255,255,255,${a})`);
    const randn = () => Math.sqrt(-2 * Math.log(1 - Math.random())) * Math.cos(TAU * Math.random());
    const KW = Object.assign(window.KW || (window.KW = {}), { REDUCED, mouse: { cx: -1e4, cy: -1e4 }, col: {} });
    KW.refresh = () => {
        const rgb = (n) => getComputedStyle(D).getPropertyValue(n).trim().split(",").map(Number);
        KW.col = { a: rgb("--a"), pal: keys.map((k) => rgb("--rgb-" + k)), light: false };
    };
    KW.local = (c) => { const r = c.getBoundingClientRect(); return { x: KW.mouse.cx - r.left, y: KW.mouse.cy - r.top }; };
    KW.tag = (t, c) => {
        let el = c && c.closest ? c.closest(".snap-section, .hero")?.querySelector(".sim-tag") : null;
        if (!el) el = $(".sim-tag");
        if (el && el.textContent !== t) el.textContent = t;
    };
    KW.onClick = (c, fn) => {
        const sec = (c && c.closest) ? (c.closest(".snap-section, .hero") || c.parentElement) : null;
        const handler = (e) => {
            if (e.target.closest && e.target.closest("a, button, input, select, textarea, [role='button']")) return;
            if (sec && !sec.contains(e.target)) return;
            fn(e);
        };
        window.addEventListener("click", handler);
        const oldDispose = c.__dispose;
        c.__dispose = () => {
            window.removeEventListener("click", handler);
            if (oldDispose) oldDispose();
        };
    };
    KW.fit = (c, cb) => { // size canvas to its parent, call cb(w,h,dpr) now and on every resize
        const p = c.parentElement;
        if (!p) return;
        const f = () => {
            const dpr = Math.min(devicePixelRatio || 1, 2);
            const w = p.clientWidth || 300;
            const h = Math.max(p.clientHeight || 150, 1);
            c.width = Math.round(w * dpr);
            c.height = Math.round(h * dpr);
            cb(w, h, dpr);
        };
        f();
        const ro = new ResizeObserver(f);
        ro.observe(p);
        const oldDispose = c.__dispose;
        c.__dispose = () => {
            try { ro.disconnect(); } catch (e) {}
            if (oldDispose) oldDispose();
        };
    };
    KW.loop = (c, step) => { // rAF loop that pauses off-screen / hidden tab and cleans up when disconnected
        let last = performance.now(), visible = true, frames = 0, dead = false;
        const io = new IntersectionObserver((e) => (visible = e[0].isIntersecting));
        io.observe(c);
        const oldDispose = c.__dispose;
        c.__dispose = () => {
            dead = true;
            try { io.disconnect(); } catch (e) {}
            if (oldDispose) oldDispose();
        };
        const tick = (now) => {
            if (dead) return;
            if (!c.isConnected) { if (c.__dispose) c.__dispose(); return; }
            const dt = Math.min((now - last) / 1000, 0.012); last = now;
            if (visible && !document.hidden) { step(now / 1000, dt); frames++; }
            if (!dead && !(REDUCED && frames > 200)) requestAnimationFrame(tick);
        };
        requestAnimationFrame(tick);
    };
    KW.loadModule = (name) => (window.GFX ? window.GFX.loadModule(name) : Promise.resolve(null));

    addEventListener("pointermove", (e) => { KW.mouse.cx = e.clientX; KW.mouse.cy = e.clientY; }, { passive: true });
    D.addEventListener("mouseleave", () => { KW.mouse.cx = KW.mouse.cy = -1e4; });

    /* ---------- sound synthesiser (Web Audio API) ---------- */
    const SOUND = (() => {
        let ctx = null;
        // Stay muted until a user gesture unlocks audio; restore preference only after unlock
        let enabled = false;
        let preferredUnmuted = false;
        try {
            preferredUnmuted = localStorage.getItem("kw_audio_muted") === "false";
        } catch (e) {}

        let unlocked = false;
        const notifyUnlock = () => window.dispatchEvent(new Event("audiounlock"));

        // Shared master bus, analyser node, and zero-allocation energy sampler
        let analyser = null;
        let masterBus = null;
        let freqBins = null;
        let energyTimer = null;
        let smoothedEnergy = 0;
        window.__AUDIO_ENERGY__ = 0;

        const getMasterBus = () => {
            if (!ctx) return null;
            if (!masterBus) {
                try {
                    const gain = ctx.createGain();
                    gain.gain.value = 1.0;
                    const node = ctx.createAnalyser();
                    node.fftSize = 64;
                    node.smoothingTimeConstant = 0.82;
                    gain.connect(node);
                    node.connect(ctx.destination);
                    masterBus = gain;
                    analyser = node;
                    freqBins = new Uint8Array(node.frequencyBinCount);
                } catch (e) {
                    masterBus = ctx.destination;
                    analyser = null;
                }
            }
            return masterBus;
        };

        const stopEnergyLoop = () => {
            if (energyTimer !== null) {
                clearInterval(energyTimer);
                energyTimer = null;
            }
            smoothedEnergy = 0;
            window.__AUDIO_ENERGY__ = 0;
        };

        const sampleEnergy = () => {
            if (!enabled || !ctx || ctx.state !== "running") {
                stopEnergyLoop();
                return;
            }
            if (!analyser || !freqBins) {
                window.__AUDIO_ENERGY__ = 0;
                return;
            }
            analyser.getByteFrequencyData(freqBins);
            // Low-band RMS energy over the lower 12 bins (0..1 normalised)
            const count = Math.min(12, freqBins.length);
            let sumSq = 0;
            for (let i = 0; i < count; i++) {
                const norm = freqBins[i] / 255;
                sumSq += norm * norm;
            }
            const rms = count > 0 ? Math.sqrt(sumSq / count) : 0;
            smoothedEnergy = smoothedEnergy * 0.72 + rms * 0.28;
            window.__AUDIO_ENERGY__ = Math.max(0, Math.min(1, smoothedEnergy));
        };

        const syncEnergyLoop = () => {
            if (enabled && ctx && ctx.state === "running") {
                if (energyTimer === null) {
                    getMasterBus();
                    sampleEnergy();
                    energyTimer = setInterval(sampleEnergy, 33);
                }
            } else {
                stopEnergyLoop();
            }
        };

        const markUnlocked = () => {
            unlocked = true;
            if (preferredUnmuted && !enabled) {
                enabled = true;
            }
            syncEnergyLoop();
            notifyUnlock();
        };

        const init = () => {
            if (!ctx) {
                const AC = window.AudioContext || window.webkitAudioContext;
                if (AC) {
                    try {
                        ctx = new AC();
                        ctx.onstatechange = () => {
                            if (ctx.state === "running") {
                                markUnlocked();
                            } else {
                                syncEnergyLoop();
                            }
                        };
                    } catch (e) {}
                }
            }
            if (ctx && ctx.state === "suspended") {
                ctx.resume().then(markUnlocked).catch(() => {});
            } else if (ctx && ctx.state === "running") {
                markUnlocked();
            }
        };

        // Capture-phase gesture listeners guarantee wakeup across all interactions
        ["pointerdown", "touchstart", "touchend", "click", "keydown", "wheel"].forEach((ev) => {
            window.addEventListener(ev, init, { passive: true, capture: true });
        });

        // Resume audio on visibility change / window focus if returning to tab
        document.addEventListener("visibilitychange", () => {
            if (!document.hidden && enabled && ctx && ctx.state === "suspended") init();
        });
        window.addEventListener("focus", () => {
            if (enabled && ctx && ctx.state === "suspended") init();
        });

        let noiseBuf = null;
        const noise = () => {
            if (!ctx) init();
            if (!ctx) return null;
            const sr = ctx.sampleRate || 44100;
            if (!noiseBuf || noiseBuf.sampleRate !== sr) {
                try {
                    noiseBuf = ctx.createBuffer(1, sr, sr);
                    const d = noiseBuf.getChannelData(0);
                    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
                } catch (e) {
                    noiseBuf = null;
                }
            }
            return noiseBuf;
        };

        const withContext = (cb) => {
            if (!enabled) return;
            init();
            if (!ctx) return;
            const run = () => {
                try {
                    const t0 = Math.max(ctx.currentTime || 0, 0) + 0.005;
                    cb(t0);
                } catch (e) {}
            };
            if (ctx.state === "running") {
                run();
            } else {
                ctx.resume().then(() => {
                    markUnlocked();
                    run();
                }).catch(() => {});
            }
        };

        let ambient = null;
        const ensureAmbient = () => {
            if (ambient || !ctx) return;
            try {
                const createBank = () => {
                    const oscs = [];
                    const filter = ctx.createBiquadFilter();
                    filter.type = "lowpass";
                    const gain = ctx.createGain();
                    gain.gain.value = 0.0;
                    filter.connect(gain);
                    gain.connect(getMasterBus());

                    for (let h = 0; h < 3; h++) {
                        const o = ctx.createOscillator();
                        o.type = h === 0 ? "sine" : "triangle";
                        const og = ctx.createGain();
                        og.gain.value = 0.07 / (h + 1);
                        o.connect(og);
                        og.connect(filter);
                        o.start();
                        oscs.push({ osc: o, gain: og });
                    }
                    return { oscs, filter, gain };
                };

                const bankA = createBank();
                const bankB = createBank();
                ambient = { bankA, bankB, active: false };
            } catch (e) {
                ambient = null;
            }
        };

        const updateBankAudio = (bank, audioCfg, targetGain, t0) => {
            if (!bank || !audioCfg) return;
            const root = audioCfg.rootFreq || 110.0;
            const ratios = audioCfg.harmonicRatios || [1.0, 1.5, 2.0];
            const cutoff = audioCfg.filterCutoff || 480;
            const q = audioCfg.q || 3.0;

            for (let h = 0; h < bank.oscs.length; h++) {
                const ratio = ratios[h] || (h + 1);
                const freq = Math.max(25, Math.min(3200, root * ratio));
                bank.oscs[h].osc.frequency.setTargetAtTime(freq, t0, 0.04);
            }
            bank.filter.frequency.setTargetAtTime(cutoff, t0, 0.05);
            bank.filter.Q.setTargetAtTime(q, t0, 0.05);
            // Equal-power cross-fade curve sqrt(gain) prevents middle volume dip
            const curve = Math.sqrt(Math.max(0.0, Math.min(1.0, targetGain)));
            const masterVol = enabled ? curve * 0.038 : 0.0;
            bank.gain.gain.setTargetAtTime(masterVol, t0, 0.04);
        };

        const playTone = (freqStart, freqEnd, type, duration, volume) => {
            withContext((t0) => {
                const osc = ctx.createOscillator();
                const gain = ctx.createGain();
                const safeVol = Math.max(volume || 0.16, 0.01);
                const d = Math.max(duration || 0.07, 0.04);
                const tEnd = t0 + d;
                osc.type = type || "sine";
                osc.frequency.setValueAtTime(freqStart, t0);
                if (freqEnd && freqEnd !== freqStart) {
                    osc.frequency.exponentialRampToValueAtTime(Math.max(freqEnd, 20), tEnd);
                }
                gain.gain.setValueAtTime(safeVol, t0);
                gain.gain.exponentialRampToValueAtTime(0.0001, tEnd);
                osc.connect(gain);
                gain.connect(getMasterBus());
                osc.start(t0);
                osc.stop(tEnd + 0.02);
                osc.onended = () => {
                    try { osc.disconnect(); gain.disconnect(); } catch (e) {}
                };
            });
        };

        // Live wormhole transit audio state
        let wormholeVoice = null;

        return {
            isEnabled: () => enabled,
            isMuted: () => !enabled,
            getContext: () => ctx,
            getEnergy: () => window.__AUDIO_ENERGY__ || 0,
            toggle: () => {
                if (!enabled) {
                    enabled = true;
                    preferredUnmuted = true;
                    try { localStorage.setItem("kw_audio_muted", "false"); } catch (e) {}
                    init();
                    playTone(520, 880, "triangle", 0.12, 0.24);
                    syncEnergyLoop();
                } else {
                    playTone(660, 330, "sine", 0.09, 0.18);
                    enabled = false;
                    preferredUnmuted = false;
                    try { localStorage.setItem("kw_audio_muted", "true"); } catch (e) {}
                    syncEnergyLoop();
                }
                notifyUnlock();
                return enabled;
            },
            hover: () => {
                playTone(1350, 1750, "sine", 0.048, 0.15);
            },
            click: () => {
                playTone(680, 340, "triangle", 0.075, 0.24);
            },
            theme: () => {
                playTone(523, 659, "triangle", 0.08, 0.20);
                setTimeout(() => playTone(659, 1046, "triangle", 0.11, 0.22), 55);
            },
            copy: () => {
                playTone(587, 587, "sine", 0.09, 0.22);
                setTimeout(() => playTone(880, 880, "sine", 0.13, 0.24), 75);
            },
            warp: (pan = 0) => {
                withContext((t0) => {
                    const masterOut = getMasterBus();
                    let bus = masterOut;
                    if (ctx.createStereoPanner) {
                        try {
                            const p = ctx.createStereoPanner();
                            p.pan.setValueAtTime(Math.max(-1, Math.min(1, pan)), t0);
                            p.pan.linearRampToValueAtTime(0, t0 + 0.7);
                            p.connect(masterOut);
                            bus = p;
                        } catch (e) { bus = masterOut; }
                    }

                    // 1. Resonant sub-bass launch pulse (deep space thud transitioning to smooth glide)
                    const sub = ctx.createOscillator();
                    const subGain = ctx.createGain();
                    sub.type = "sine";
                    sub.frequency.setValueAtTime(80, t0);
                    sub.frequency.exponentialRampToValueAtTime(45, t0 + 0.28);
                    sub.frequency.exponentialRampToValueAtTime(32, t0 + 0.85);
                    subGain.gain.setValueAtTime(0.0001, t0);
                    subGain.gain.linearRampToValueAtTime(0.22, t0 + 0.05);
                    subGain.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.90);
                    sub.connect(subGain);
                    subGain.connect(bus);
                    sub.start(t0);
                    sub.stop(t0 + 0.92);
                    sub.onended = () => {
                        try { sub.disconnect(); subGain.disconnect(); } catch (e) {}
                    };

                    // 2. High-Q resonant Doppler air column (coherent harmonic whistle, not harsh hiss)
                    const nb = noise();
                    if (nb) {
                        const src = ctx.createBufferSource();
                        const bp = ctx.createBiquadFilter();
                        const bpGain = ctx.createGain();
                        src.buffer = nb;
                        bp.type = "bandpass";
                        bp.Q.value = 3.6; // narrow resonance gives a musical wind / atmospheric tunnel tone
                        bp.frequency.setValueAtTime(260, t0);
                        bp.frequency.exponentialRampToValueAtTime(1450, t0 + 0.38); // matches Doppler peak
                        bp.frequency.exponentialRampToValueAtTime(320, t0 + 0.85);
                        bpGain.gain.setValueAtTime(0.0001, t0);
                        bpGain.gain.linearRampToValueAtTime(0.12, t0 + 0.25);
                        bpGain.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.90);
                        src.connect(bp);
                        bp.connect(bpGain);
                        bpGain.connect(bus);
                        src.start(t0);
                        src.stop(t0 + 0.92);
                        src.onended = () => {
                            try { src.disconnect(); bp.disconnect(); bpGain.disconnect(); } catch (e) {}
                        };
                    }

                    // 3. Harmonic slipstream carrier (warm dual-detuned sine layer that blends into the ambient drone)
                    const o1 = ctx.createOscillator();
                    const o2 = ctx.createOscillator();
                    const og = ctx.createGain();
                    o1.type = "sine";
                    o2.type = "sine";
                    o1.frequency.setValueAtTime(110, t0);
                    o2.frequency.setValueAtTime(112.5, t0);
                    o1.frequency.exponentialRampToValueAtTime(330, t0 + 0.35);
                    o2.frequency.exponentialRampToValueAtTime(332, t0 + 0.35);
                    o1.frequency.exponentialRampToValueAtTime(110, t0 + 0.85);
                    o2.frequency.exponentialRampToValueAtTime(110, t0 + 0.85);
                    og.gain.setValueAtTime(0.0001, t0);
                    og.gain.linearRampToValueAtTime(0.10, t0 + 0.20);
                    og.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.90);
                    o1.connect(og);
                    o2.connect(og);
                    og.connect(bus);
                    o1.start(t0);
                    o2.start(t0);
                    o1.stop(t0 + 0.92);
                    o2.stop(t0 + 0.92);
                    o1.onended = () => {
                        try { o1.disconnect(); o2.disconnect(); og.disconnect(); if (bus !== masterOut) bus.disconnect(); } catch (e) {}
                    };
                });
            },
            // Continuous live wormhole transit Doppler synthesizer tracking THREAD_STAGE.trans
            updateWormhole: (u, speed = 1.0, pan = 0.0) => {
                if (!enabled) {
                    if (wormholeVoice) {
                        try {
                            const t0 = (ctx && ctx.currentTime) || 0;
                            wormholeVoice.gain.gain.setTargetAtTime(0.0, t0, 0.03);
                        } catch (e) {}
                    }
                    return;
                }
                withContext((t0) => {
                    if (!wormholeVoice) {
                        try {
                            const nb = noise();
                            if (!nb) return;
                            const src = ctx.createBufferSource();
                            src.buffer = nb;
                            src.loop = true;
                            const filter = ctx.createBiquadFilter();
                            filter.type = "bandpass";
                            filter.Q.value = 2.4;
                            const gain = ctx.createGain();
                            gain.gain.value = 0.0001;

                            const sub = ctx.createOscillator();
                            sub.type = "sine";
                            sub.frequency.value = 55.0;
                            const subGain = ctx.createGain();
                            subGain.gain.value = 0.0001;

                            src.connect(filter);
                            filter.connect(gain);
                            sub.connect(subGain);

                            const masterOut = getMasterBus();
                            let panner = null;
                            if (ctx.createStereoPanner) {
                                try {
                                    panner = ctx.createStereoPanner();
                                    gain.connect(panner);
                                    subGain.connect(panner);
                                    panner.connect(masterOut);
                                } catch (e) {
                                    gain.connect(masterOut);
                                    subGain.connect(masterOut);
                                }
                            } else {
                                gain.connect(masterOut);
                                subGain.connect(masterOut);
                            }

                            src.start(t0);
                            sub.start(t0);
                            wormholeVoice = { src, filter, gain, sub, subGain, panner };
                        } catch (e) {
                            wormholeVoice = null;
                            return;
                        }
                    }

                    // Bell envelope peaking at mid-wormhole u = 0.5
                    const bell = Math.sin(Math.max(0.0, Math.min(1.0, u)) * Math.PI);
                    const sp = Math.max(0.2, Math.min(3.5, speed));
                    // Doppler frequency: 320 Hz base rising to 2800 Hz at peak speed
                    const targetFreq = Math.min(3800, 320 + Math.pow(bell, 1.4) * 2200 * (0.6 + 0.4 * sp));
                    const targetVol = bell * 0.16 * Math.min(1.5, 0.7 + 0.3 * sp);
                    // Sub-bass thud near arrival (u > 0.8)
                    const arrivalThud = Math.pow(Math.max(0.0, Math.min(1.0, (u - 0.75) / 0.25)), 2) * (1.0 - Math.max(0.0, Math.min(1.0, (u - 0.98) / 0.02)));

                    wormholeVoice.filter.frequency.setTargetAtTime(targetFreq, t0, 0.03);
                    wormholeVoice.gain.gain.setTargetAtTime(targetVol, t0, 0.03);
                    wormholeVoice.sub.frequency.setTargetAtTime(65.0 - 25.0 * bell, t0, 0.04);
                    wormholeVoice.subGain.gain.setTargetAtTime(arrivalThud * 0.18, t0, 0.03);
                    if (wormholeVoice.panner) {
                        wormholeVoice.panner.pan.setTargetAtTime(Math.max(-1, Math.min(1, pan)), t0, 0.04);
                    }

                    // Clean shutdown when transition finishes
                    if (u >= 0.999 || u <= 0.001) {
                        const voice = wormholeVoice;
                        wormholeVoice = null;
                        voice.gain.gain.setTargetAtTime(0.0001, t0 + 0.04, 0.02);
                        voice.subGain.gain.setTargetAtTime(0.0001, t0 + 0.04, 0.02);
                        setTimeout(() => {
                            try {
                                voice.src.stop();
                                voice.sub.stop();
                                voice.src.disconnect();
                                voice.filter.disconnect();
                                voice.gain.disconnect();
                                voice.sub.disconnect();
                                voice.subGain.disconnect();
                                if (voice.panner) voice.panner.disconnect();
                            } catch (e) {}
                        }, 120);
                    }
                });
            },
            setDimensionAmbient: () => {
                // Keep idle state silent so enabling audio never produces a continuous speaker hum
                if (ambient && ctx) {
                    const t0 = ctx.currentTime || 0;
                    ambient.bankA.gain.gain.setTargetAtTime(0.0, t0, 0.04);
                    ambient.bankB.gain.gain.setTargetAtTime(0.0, t0, 0.04);
                }
            }
        };
    })();

    window.SOUND = KW.SOUND = KW.audio = SOUND;

    const tags = (a) => a.map((t) => `<span class="tag">${t}</span>`).join("");
    const pad = (n) => String(n + 1).padStart(2, "0");

    const projectPage = (p) => {
        const d = SITE.domains[p.domain], sib = list(p.domain), i = sib.indexOf(p);
        const nb = [sib[i - 1], sib[i + 1]].filter(Boolean);
        const comp = {
            "mobius-surfaces": "fourier-spectral",
            "fourier-spectral": "mobius-surfaces",
            "nbody-leapfrog": "split-step-schrodinger",
            "split-step-schrodinger": "nbody-leapfrog",
            "regularised-regression": "spectral-clustering",
            "spectral-clustering": "regularised-regression",
            "options-pricing": "stat-arb",
            "stat-arb": "options-pricing",
            "ku-lang": "math",
            "8bit-computer": "math"
        };
        const mathSim = comp[p.id] || "math";
        const archSim = p.domain === "cs" ? "8bit-computer" : "cs";
        const isOptions = p.id === "options-pricing" || p.id === 6;
        const isStatArb = p.id === "stat-arb" || p.id === 7;
        const miniDemo = isOptions ? `
                <div class="kw-mini-demo glass" data-demo="bs" data-reveal>
                    <div class="kw-mini-demo-head">
                        <span class="kw-mini-demo-title">Black–Scholes Call &amp; Delta</span>
                        <span class="kw-mini-demo-meta">K = 100 · r = 0.05 · T = 1.0y</span>
                    </div>
                    <div class="kw-mini-demo-controls">
                        <label>S <input type="number" step="1" min="1" max="500" value="100" data-field="spot"></label>
                        <label>σ <input type="number" step="0.01" min="0.01" max="2" value="0.20" data-field="vol"></label>
                        <span class="kw-mini-demo-out" data-out>Call 10.45 · Δ 0.637</span>
                    </div>
                </div>` : isStatArb ? `
                <div class="kw-mini-demo glass" data-demo="ou" data-reveal>
                    <div class="kw-mini-demo-head">
                        <span class="kw-mini-demo-title">Ornstein–Uhlenbeck Z-Score</span>
                        <span class="kw-mini-demo-meta">θ = 0.50 · σ_eq = 1.00</span>
                    </div>
                    <div class="kw-mini-demo-controls">
                        <label>X <input type="number" step="0.1" min="-10" max="10" value="1.80" data-field="spread"></label>
                        <label>μ <input type="number" step="0.1" min="-10" max="10" value="0.00" data-field="mean"></label>
                        <span class="kw-mini-demo-out" data-out>z = +1.80 · SHORT SPREAD</span>
                    </div>
                </div>` : "";
        return `
        <section class="snap-section hero" id="proj-hero" data-domain="${p.domain}" data-sim="project:${p.id}:hero">
            <div class="snap-inner">
                <div class="crumbs" data-hero><a href="index.html">Home</a> / <a href="${d.file}">${d.name}</a> / ${p.title}</div>
                <h1 data-hero>${p.title}</h1>
                <p class="lead" data-hero>${p.summary}</p>
                <div class="tags" style="margin-top:14px" data-hero>${tags([p.status, ...p.tags])}</div>
                <div class="snap-jump-pills" data-hero style="margin-top:20px">
                    <a href="#proj-overview" class="pill jump-pill">01 Overview</a>
                    <a href="#proj-arch" class="pill jump-pill">02 Architecture</a>
                    <a href="#proj-math" class="pill jump-pill">03 Mathematics</a>
                    <a href="#proj-nav" class="pill jump-pill">04 Navigation</a>
                </div>
            </div>
            <div class="sim-tag" aria-hidden="true">${(window.SLIDE_SIMS && SLIDE_SIMS[`project:${p.id}:hero`]?.caption) || (window.SIM_TAGS && SIM_TAGS[p.id]) || d.tag}</div>
            <a class="snap-cue" href="#proj-overview">Scroll to overview</a>
        </section>

        <section class="snap-section project-snap" id="proj-overview" data-domain="${p.domain}" data-sim="project:${p.id}:overview">
            <div class="snap-inner" style="max-width:880px">
                <span class="kw-case-badge" data-reveal>01 · Problem</span>
                <h2 class="snap-title" data-reveal style="font-size:clamp(30px, 4.2vw, 52px)">Context &amp; Formulation</h2>
                <div class="snap-overview-card glass" data-reveal>
                    ${p.intro.map((t) => `<p>${t}</p>`).join("")}
                </div>
                ${miniDemo}
            </div>
            <div class="sim-tag" aria-hidden="true">${(window.SLIDE_SIMS && SLIDE_SIMS[`project:${p.id}:overview`]?.caption) || (window.SIM_TAGS && SIM_TAGS[p.domain]) || d.tag}</div>
            <a class="snap-cue" href="#proj-arch">Next: Architecture</a>
        </section>

        <section class="snap-section project-snap" id="proj-arch" data-domain="${p.domain}" data-sim="project:${p.id}:arch">
            <div class="snap-inner" style="max-width:960px">
                <span class="kw-case-badge" data-reveal>02 · Approach</span>
                <h2 class="snap-title" data-reveal style="font-size:clamp(30px, 4.2vw, 52px)">System Pipeline</h2>
                <ol class="snap-arch-grid" data-reveal>
                    ${p.arch.map(([n, t]) => `<li class="glass"><strong>${n}</strong><span>${t}</span></li>`).join("")}
                </ol>
            </div>
            <div class="sim-tag" aria-hidden="true">${(window.SLIDE_SIMS && SLIDE_SIMS[`project:${p.id}:arch`]?.caption) || (window.SIM_TAGS && SIM_TAGS[archSim]) || "System architecture & pipeline graph"}</div>
            <a class="snap-cue" href="#proj-math">Next: Mathematics</a>
        </section>

        <section class="snap-section project-snap" id="proj-math" data-domain="${p.domain}" data-sim="project:${p.id}:math">
            <div class="snap-inner" style="max-width:960px">
                <span class="kw-case-badge" data-reveal>03 · Mathematics &amp; Result</span>
                <h2 class="snap-title" data-reveal style="font-size:clamp(30px, 4.2vw, 52px)">Analytical &amp; Numerical Formulations</h2>
                <div class="snap-math-grid" data-reveal>
                    ${p.math.map((m) => `
                    <div class="math-block glass">
                        <h3>${m.h}</h3>
                        ${m.p ? `<p>${m.p}</p>` : ""}
                        <div class="eq">$$${m.eq}$$</div>
                        ${m.after ? `<p>${m.after}</p>` : ""}
                    </div>`).join("")}
                </div>
            </div>
            <div class="sim-tag" aria-hidden="true">${(window.SLIDE_SIMS && SLIDE_SIMS[`project:${p.id}:math`]?.caption) || (window.SIM_TAGS && SIM_TAGS[mathSim]) || "Analytical formulation & numerical foundations"}</div>
            <a class="snap-cue" href="#proj-nav">Next: Navigation</a>
        </section>

        <section class="snap-section about-contact-section" id="proj-nav" data-domain="${p.domain}" data-sim="project:${p.id}:nav">
            <div class="snap-inner" style="max-width:960px">
                <div class="section-head" data-reveal><span class="idx">04</span><h2>Related Work &amp; Source Code</h2></div>
                <p class="lead" data-reveal>Explore other technical deep-dives in ${d.name} or navigate back to the domain index.</p>
                <div class="pn snap-nav-grid" data-reveal>
                    ${nb.map((n) => `
                    <a class="card glass" href="project.html?p=${n.id}">
                        <span class="no">${n === sib[i - 1] ? "← Previous" : "Next →"}</span>
                        <h3>${n.title}</h3>
                        <p>${n.summary}</p>
                        <span class="go">Open deep-dive</span>
                    </a>`).join("")}
                </div>
                <div class="pills" data-reveal style="margin-top:24px">
                    <a class="pill" href="${d.file}">← All ${d.name} projects</a>
                    <a class="pill" href="index.html">← Back to Hub</a>
                </div>
            </div>
            <div class="sim-tag" aria-hidden="true">${(window.SLIDE_SIMS && SLIDE_SIMS[`project:${p.id}:nav`]?.caption) || "Related project navigation & domain links"}</div>
        </section>`;
    };

    /* ---------- research paper detail page template ---------- */
    const paperDetailPage = (p) => {
        const d = SITE.domains[p.domain] || { name: "Data Science", file: "datascience.html" };
        const papers = SITE.papers || [];
        const i = papers.findIndex((x) => x.id === p.id);
        const prev = i > 0 ? papers[i - 1] : null;
        const next = i >= 0 && i < papers.length - 1 ? papers[i + 1] : null;
        return `
        <section class="snap-section hero" id="paper-hero" data-domain="papers" data-sim="paper:${p.id}:hero" style="--a:var(--rgb-papers)">
            <div class="snap-inner" style="max-width:980px">
                <div class="crumbs" data-hero><a href="index.html">Home</a> / <a href="papers.html">Research Papers</a> / <span>${p.short || p.title}</span></div>
                <h1 data-hero style="font-size:clamp(24px, 3.2vw, 42px);line-height:1.2;max-width:980px">${p.title}</h1>
                <div class="paper-meta" data-hero>
                    <span class="venue">${p.venue}</span>
                    <span>·</span>
                    <span>${p.authors}</span>
                    <span class="tag-status">${p.status}</span>
                </div>
                <div class="snap-overview-card glass" data-hero style="padding:20px 26px;margin-top:14px;max-width:980px">
                    <div class="paper-section-tag" style="margin-bottom:8px">Executive Abstract</div>
                    <p style="font-size:15px;line-height:1.75;color:var(--fg);margin:0">${p.abstract}</p>
                </div>
                <div class="snap-actions" data-hero style="margin-top:16px">
                    <a href="#paper-theory" class="snap-cta-btn glass" style="--a:var(--rgb-papers)">
                        <span>Inspect Mathematical Formulation &amp; Proofs</span>
                        <span class="arr">↓</span>
                    </a>
                    <button type="button" class="copy-btn pill" data-copy="${p.bibtex.replace(/"/g, '&quot;')}" aria-label="Copy BibTeX Citation">
                        <span class="copy-icon">⎘</span> <span class="copy-text">Copy BibTeX</span>
                    </button>
                    <a href="papers.html" class="pill">← All Papers</a>
                </div>
            </div>
            <div class="sim-tag" aria-hidden="true">${(window.SLIDE_SIMS && SLIDE_SIMS[`paper:${p.id}:hero`]?.caption) || (window.SIM_TAGS && window.SECTION_SIMS && SIM_TAGS[SECTION_SIMS["paper:" + p.id]]) || "Fokker–Planck Langevin diffusion · ∂p/∂t = ∇·(∇V p + D∇p) · Kramers double-well escape"}</div>
            <a class="snap-cue" href="#paper-theory">Next: Formulation &amp; Proofs</a>
        </section>

        <section class="snap-section project-snap" id="paper-theory" data-domain="papers" data-sim="paper:${p.id}:theory" style="--a:var(--rgb-papers)">
            <div class="snap-inner" style="max-width:980px">
                <h2 class="snap-title" data-reveal style="font-size:clamp(24px, 3.2vw, 42px)">Analytical Model &amp; Core Contributions</h2>
                <div class="snap-overview-card glass" data-reveal style="padding:20px 26px;max-width:980px">
                    <div class="paper-section-tag" style="margin-bottom:6px">Governing Analytical Model · ${p.venue}</div>
                    <div class="hero-eq glass snap-eq" style="align-self:stretch;padding:14px 20px;margin:8px 0;font-size:1.05rem">$$${p.eq}$$</div>
                    <p style="color:var(--muted);font-size:13.5px;margin:4px 0 0">Continuous-time formulation derived in <strong>${p.venue}</strong> (${p.year}), proving asymptotic convergence and spectral bounds.</p>
                </div>
                <ol class="snap-arch-grid" data-reveal style="max-width:980px;margin-top:16px">
                    ${p.highlights.map(([n, t]) => `<li class="glass"><strong>${n}</strong><span>${t}</span></li>`).join("")}
                </ol>
            </div>
            <div class="sim-tag" aria-hidden="true">${(window.SLIDE_SIMS && SLIDE_SIMS[`paper:${p.id}:theory`]?.caption) || (window.SIM_TAGS && SIM_TAGS[p.domain]) || "Foundational theoretical formulation"}</div>
            <a class="snap-cue" href="#paper-cite">Next: Citation &amp; Related Papers</a>
        </section>

        <section class="snap-section about-contact-section" id="paper-cite" data-domain="papers" data-sim="paper:${p.id}:cite" style="--a:var(--rgb-papers)">
            <div class="snap-inner" style="max-width:980px">
                <div class="section-head" data-reveal><span class="idx">02</span><h2>Citation, Code &amp; Sibling Papers</h2></div>
                <p class="lead" data-reveal style="margin-bottom:16px">Official academic reference citation for LaTeX publications, along with sibling deep-dives across research domains.</p>
                <div class="contact-card glass" data-reveal style="padding:22px 28px;max-width:980px">
                    <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:10px">
                        <span class="contact-status"><span class="status-dot"></span> BibTeX Citation Record · LaTeX</span>
                        <button type="button" class="copy-btn snap-cta-btn glass" style="--a:var(--rgb-papers)" data-copy="${p.bibtex.replace(/"/g, '&quot;')}" aria-label="Copy BibTeX Citation">
                            <span class="copy-icon">⎘</span> <span class="copy-text">Copy BibTeX</span>
                        </button>
                    </div>
                    <pre class="eq glass" style="padding:14px 18px;border-radius:10px;font-family:var(--mono);font-size:12px;color:var(--fg);overflow-x:auto;white-space:pre;margin:10px 0"><code>${p.bibtex}</code></pre>
                    <div class="pn snap-nav-grid" style="margin-top:14px;margin-bottom:14px">
                        ${prev ? `
                        <a class="card glass" href="paper.html?p=${prev.id}">
                            <span class="no">← Previous Paper</span>
                            <h3 style="font-size:15px;line-height:1.25">${prev.title}</h3>
                            <p style="font-size:12.5px">${prev.summary}</p>
                            <span class="go">Read paper deep-dive</span>
                        </a>` : ""}
                        ${next ? `
                        <a class="card glass" href="paper.html?p=${next.id}">
                            <span class="no">Next Paper →</span>
                            <h3 style="font-size:15px;line-height:1.25">${next.title}</h3>
                            <p style="font-size:12.5px">${next.summary}</p>
                            <span class="go">Read paper deep-dive</span>
                        </a>` : ""}
                    </div>
                    <div class="pills" style="margin-top:14px">
                        <a class="pill" href="papers.html">← All Research Papers</a>
                        <a class="pill" href="${d.file}">Explore ${d.name} Domain →</a>
                        <a class="pill" href="index.html">← Back to Hub</a>
                    </div>
                </div>
            </div>
            <div class="sim-tag" aria-hidden="true">${(window.SLIDE_SIMS && SLIDE_SIMS[`paper:${p.id}:cite`]?.caption) || (window.SIM_TAGS && SIM_TAGS["papers"]) || "Poincaré hyperbolic disc · ds² = 4|dz|²/(1 − |z|²)² · conformal Möbius citation geodesics"}</div>
        </section>`;
    };

    /* ---------- chrome: sound controls & HUD ---------- */
    const chrome = () => {
        const soundBtn = $(".sound-btn");
        if (soundBtn) {
            const syncSound = () => {
                const on = SOUND.isEnabled();
                soundBtn.dataset.muted = on ? "false" : "true";
                soundBtn.setAttribute("aria-label", on ? "Mute sound effects" : "Enable sound effects");
                soundBtn.title = on ? "Mute audio" : "Enable audio";
                soundBtn.classList.toggle("muted", !on);
            };
            syncSound();
            window.addEventListener("audiounlock", syncSound);
            soundBtn.addEventListener("click", (e) => {
                e.preventDefault();
                e.stopPropagation();
                SOUND.toggle();
                syncSound();
            });
        }

        const navEl = $(".nav");
        if (navEl) {
            const syncNavScroll = () => {
                const y = window.scrollY || document.documentElement.scrollTop || 0;
                navEl.classList.toggle("is-scrolled", y > 24);
            };
            syncNavScroll();
            window.addEventListener("scroll", syncNavScroll, { passive: true });
        }
    };

    /* ---------- motion: native scroll-triggered reveals and progress ---------- */
    let revealIO = null;
    const observeReveals = () => {
        if (revealIO) revealIO.disconnect();
        // Always immediately reveal hero elements in the active/hero section so they never stay blank
        document.querySelectorAll(".snap-section:first-of-type [data-hero], .snap-section.hero [data-hero], [data-hero]").forEach((el) => el.classList.add("revealed"));
        if (REDUCED) {
            document.querySelectorAll("[data-reveal]").forEach((el) => el.classList.add("revealed"));
            return;
        }
        revealIO = new IntersectionObserver((entries) => {
            entries.forEach((e) => {
                if (e.isIntersecting) {
                    e.target.classList.add("revealed");
                    revealIO.unobserve(e.target);
                }
            });
        }, { threshold: 0.05 });
        document.querySelectorAll("[data-reveal]").forEach((el) => revealIO.observe(el));
    };

    /* ---------- snap observer & native scroll navigation ---------- */
    let snapAbort = null, snapIO = null;
    const setupSnapObserver = () => {
        if (snapAbort) snapAbort.abort();
        if (snapIO) snapIO.disconnect();
        snapAbort = new AbortController();
        const sig = snapAbort.signal;

        const sections = Array.from(document.querySelectorAll(".snap-section"));
        if (!sections.length) return;

        const dots = document.querySelectorAll(".snap-dot");
        let curIdx = 0;
        const initialIdx = sections.findIndex((s) => {
            const r = s.getBoundingClientRect();
            return r.top >= -window.innerHeight * 0.45 && r.top < window.innerHeight * 0.55;
        });
        if (initialIdx !== -1) curIdx = initialIdx;
        KW._secIdx = curIdx;
        KW._secTotal = sections.length;
        let lastId = sections[curIdx] ? sections[curIdx].id : null;

        const scrollToSection = (idx) => {
            if (idx < 0 || idx >= sections.length) return;
            curIdx = idx;
            KW._secIdx = curIdx;
            if (D.dataset.page === "hub" && window.hyperspaceJourney && typeof window.hyperspaceJourney.jumpToSection === "function") {
                window.hyperspaceJourney.jumpToSection(idx);
                return;
            }
            if (window.THREAD_STAGE && typeof window.THREAD_STAGE.goToSection === "function") {
                window.THREAD_STAGE.goToSection(idx);
                return;
            }
            sections[idx].scrollIntoView({ behavior: REDUCED ? "instant" : "smooth" });
        };

        // Pointer drag and wheel horizontal scroll for course grids (skipped when grid has no horizontal overflow)
        $$(".course-grid").forEach((grid) => {
            let isDown = false, startX = 0, scrollStart = 0;
            grid.addEventListener("pointerdown", (e) => {
                if (e.target.closest("a, button")) return;
                if (grid.scrollWidth <= grid.clientWidth + 2) return;
                isDown = true;
                startX = e.clientX;
                scrollStart = grid.scrollLeft;
                grid.setPointerCapture(e.pointerId);
            }, { signal: sig });
            grid.addEventListener("pointermove", (e) => {
                if (!isDown) return;
                grid.scrollLeft = scrollStart - (e.clientX - startX);
            }, { signal: sig });
            const stop = () => { isDown = false; };
            grid.addEventListener("pointerup", stop, { signal: sig });
            grid.addEventListener("pointercancel", stop, { signal: sig });
            grid.addEventListener("wheel", (e) => {
                if (grid.scrollWidth <= grid.clientWidth + 2) return;
                const delta = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
                if (Math.abs(delta) < 1) return;
                const atStart = grid.scrollLeft <= 1;
                const atEnd = grid.scrollLeft + grid.clientWidth >= grid.scrollWidth - 2;
                if ((delta > 0 && !atEnd) || (delta < 0 && !atStart)) {
                    e.preventDefault();
                    e.stopPropagation();
                    grid.scrollLeft += delta;
                }
            }, { passive: false, signal: sig });
        });

        // Keyboard navigation
        window.addEventListener("keydown", (e) => {
            if (e.metaKey || e.ctrlKey || e.altKey) return;
            if (e.target && (/INPUT|TEXTAREA|SELECT/.test(e.target.tagName) || e.target.isContentEditable)) return;
            const S = window.THREAD_STAGE;
            if (S && S.supported && typeof S.currentIndex === "number") curIdx = S.currentIndex;
            if (e.key === "ArrowDown" || e.key === "PageDown" || e.key === "j" || e.key === "J") {
                if (curIdx < sections.length - 1) {
                    e.preventDefault();
                    scrollToSection(curIdx + 1);
                }
            } else if (e.key === "ArrowUp" || e.key === "PageUp" || e.key === "k" || e.key === "K") {
                if (curIdx > 0) {
                    e.preventDefault();
                    scrollToSection(curIdx - 1);
                }
            }
        }, { signal: sig });

        // In-page hash link clicks
        document.addEventListener("click", (e) => {
            const a = e.target.closest && e.target.closest('a[href^="#"]');
            if (!a) return;
            const hash = a.getAttribute("href");
            if (!hash || hash === "#") return;
            const target = document.querySelector(hash);
            if (target && target.classList.contains("snap-section")) {
                const idx = sections.indexOf(target);
                if (idx !== -1) {
                    e.preventDefault();
                    scrollToSection(idx);
                }
            }
        }, { signal: sig });

        // Track active section for theme, dots, and sound
        snapIO = new IntersectionObserver((entries) => {
            entries.forEach((entry) => {
                if (entry.isIntersecting) {
                    const id = entry.target.id;
                    const idx = sections.indexOf(entry.target);
                    if (idx !== -1) {
                        curIdx = idx;
                        KW._secIdx = idx;
                        // Sync native scroll and anchor navigation with the 3D stage transition
                        if (entry.intersectionRatio >= 0.55) {
                            const hj = window.hyperspaceJourney;
                            if (hj && hj.isTransitioning) return;
                            const S = window.THREAD_STAGE;
                            const midTransition = S && S.trans && S.trans.active && (S.trans.toIndex === idx || S.trans.queuedIndex === idx);
                            if (S && S.supported && typeof S.goToSection === "function" && S.currentIndex !== idx && !midTransition) {
                                S.goToSection(idx);
                            }
                        }
                    }
                    const d = entry.target.dataset.domain;
                    if (d && D.dataset.domain !== d) {
                        D.dataset.domain = d;
                        KW.refresh();
                        window.dispatchEvent(new Event("themechange"));
                    }
                    if (window.STAGE_MANAGER && typeof window.STAGE_MANAGER.activate === "function" && !(window.hyperspaceJourney && window.hyperspaceJourney.isTransitioning)) {
                        const secSim = entry.target.dataset && entry.target.dataset.sim;
                        if (secSim) window.STAGE_MANAGER.activate(secSim);
                    }
                    dots.forEach((dot) => {
                        const href = dot.getAttribute("href");
                        dot.classList.toggle("active", href === "#" + id);
                    });
                    const dotsRail = $(".snap-dots");
                    if (dotsRail && idx !== -1) {
                        const railP = sections.length > 1 ? idx / (sections.length - 1) : 0;
                        dotsRail.style.setProperty("--rail-p", railP.toFixed(4));
                    }
                    if (lastId !== null && lastId !== id) {
                        SOUND.warp(0);
                        if (window.matchMedia && window.matchMedia("(pointer: coarse), (max-width: 900px)").matches) {
                            if (navigator.vibrate && navigator.userActivation && navigator.userActivation.isActive) {
                                navigator.vibrate(8);
                            }
                        }
                    }
                    lastId = id;
                }
            });
        }, { threshold: [0.5, 0.55] });

        sections.forEach((s) => snapIO.observe(s));
    };

    /* ---------- Page Initialization & Simulation Binding ---------- */
    KW.refresh();
    chrome();
    const main = $("#main");

    /* ---------- live navbar canvas animation ---------- */
    const NAV_INPUT = {
        x: 0.5, y: 0.5,
        canvasX: -1000, canvasY: -1000,
        inNav: false,
        brandHover: false,
        clickImpulse: 0
    };

    if (typeof window !== "undefined") {
        window.addEventListener("pointermove", (e) => {
            NAV_INPUT.x = e.clientX / Math.max(window.innerWidth, 1);
            NAV_INPUT.y = e.clientY / Math.max(window.innerHeight, 1);
            const navEl = $(".nav-live");
            if (navEl) {
                const r = navEl.getBoundingClientRect();
                NAV_INPUT.canvasX = e.clientX - r.left;
                NAV_INPUT.canvasY = e.clientY - r.top;
                NAV_INPUT.inNav = e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom;
            }
        }, { passive: true });

        window.addEventListener("pointerdown", (e) => {
            const navEl = $(".nav-live");
            if (navEl) {
                const r = navEl.getBoundingClientRect();
                if (e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom) {
                    NAV_INPUT.clickImpulse = 1.0;
                }
            }
        }, { passive: true });

        const resetInNav = () => { NAV_INPUT.inNav = false; };
        window.addEventListener("pointerup", resetInNav, { passive: true });
        window.addEventListener("pointercancel", resetInNav, { passive: true });
        document.addEventListener("mouseleave", resetInNav, { passive: true });

        document.addEventListener("pointerenter", (e) => {
            if (e.target && e.target.closest && e.target.closest(".brand")) {
                NAV_INPUT.brandHover = true;
            }
        }, true);

        document.addEventListener("pointerleave", (e) => {
            if (e.target && e.target.closest && e.target.closest(".brand")) {
                NAV_INPUT.brandHover = false;
            }
        }, true);

        // Mobile gyroscope tilt gently feeding NAV_INPUT when motion is permitted
        if (!REDUCED && "DeviceOrientationEvent" in window) {
            window.addEventListener("deviceorientation", (e) => {
                if (e.gamma === null && e.beta === null) return;
                if (NAV_INPUT.inNav) return;
                const gx = Math.max(0, Math.min(1, 0.5 + (e.gamma || 0) / 70));
                const gy = Math.max(0, Math.min(1, 0.5 + ((e.beta || 45) - 45) / 70));
                NAV_INPUT.x += (gx - NAV_INPUT.x) * 0.12;
                NAV_INPUT.y += (gy - NAV_INPUT.y) * 0.12;
            }, { passive: true });
        }
    }

const NAV = {};
const navFade = (ctx, w, h, left) => { // feather the strip's edges into the glass navbar
    ctx.save();
    ctx.globalCompositeOperation = "destination-in";
    const g = ctx.createLinearGradient(0, 0, w, 0);
    g.addColorStop(0, left ? "rgba(0,0,0,0)" : "#000"); g.addColorStop(0.04, "#000");
    g.addColorStop(0.96, "#000"); g.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
    ctx.restore();
};

// Hero: Laniakea Cosmic Watershed Streamlines converging to the Great Attractor
// Enhanced faithfully from Tully et al. cosmic velocity field visualization
NAV.hub = () => {
    const rng = (seed) => {
        let s = seed >>> 0;
        return () => {
            s = (s + 0x6D2B79F5) >>> 0;
            let t = Math.imul(s ^ (s >>> 15), s | 1);
            t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
            return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
        };
    };

    const NUM_FILAMENTS = 140;
    const NUM_STARS = 180;
    const rand = rng(0x1a71a);

    const filaments = [];
    for (let i = 0; i < NUM_FILAMENTS; i++) {
        const branch = rand() < 0.62 ? "spine" : (rand() < 0.85 ? "lower" : "outer_blue");
        filaments.push({
            branch,
            seed: rand(),
            spread: (rand() - 0.5) * 2,
            speed: 0.08 + rand() * 0.12,
            offset: rand(),
            width: 0.6 + rand() * 0.9,
            alpha: 0.18 + rand() * 0.55
        });
    }

    const dust = [];
    for (let i = 0; i < NUM_STARS; i++) {
        dust.push({
            u: rand(),
            v: (rand() - 0.5) * 2,
            r: 0.4 + rand() * 1.1,
            twinkle: 1.5 + rand() * 3.5,
            phase: rand() * TAU,
            isCyan: rand() < 0.35
        });
    }

    return (ctx, w, h, t, dt) => {
        const a = KW.col.a || [245, 175, 60];
        const mid = h / 2;
        const x0 = 12;
        const x1 = w - 12;
        const trackW = x1 - x0;
        if (trackW < 30) return;

        const calm = !!(window.KW && KW.REDUCED);
        const mouseX = NAV_INPUT.inNav ? NAV_INPUT.canvasX : (w * NAV_INPUT.x);
        const mouseY = NAV_INPUT.inNav ? NAV_INPUT.canvasY : mid;

        const apexX = x0 + trackW * 0.72 + (mouseX - (x0 + trackW * 0.5)) * 0.08;
        const apexY = mid - h * 0.08 + (mouseY - mid) * 0.08;

        const branchForkX = x0 + trackW * 0.60;
        const branchForkY = mid + h * 0.12;

        const mwX = x0 + trackW * 0.44;
        const mwY = mid + h * 0.14;

        ctx.save();

        // 1. Deep Amber Cosmic Watershed Ellipsoidal Glow
        const bgGrad = ctx.createRadialGradient(apexX - trackW * 0.15, mid, 2, apexX, mid, trackW * 0.45);
        bgGrad.addColorStop(0, "rgba(225, 160, 45, 0.22)");
        bgGrad.addColorStop(0.45, "rgba(180, 110, 20, 0.11)");
        bgGrad.addColorStop(0.85, "rgba(20, 15, 35, 0.03)");
        bgGrad.addColorStop(1, "rgba(0, 0, 0, 0)");

        ctx.save();
        ctx.translate(apexX - trackW * 0.1, mid);
        ctx.scale(1.4, 0.55);
        ctx.fillStyle = bgGrad;
        ctx.beginPath();
        ctx.arc(0, 0, trackW * 0.36, 0, TAU);
        ctx.fill();
        ctx.restore();

        // 2. Peripheral Blue/Cyan Boundary Streams
        ctx.lineWidth = 0.8;
        for (let i = 0; i < filaments.length; i++) {
            const f = filaments[i];
            if (f.branch !== "outer_blue") continue;

            const startX = x0 + f.seed * trackW;
            const isTop = f.spread > 0;
            const startY = isTop ? 2 : h - 2;
            const endX = startX + f.spread * 40;
            const endY = isTop ? h * 0.28 : h * 0.72;

            ctx.strokeStyle = `rgba(140, 180, 255, ${f.alpha * 0.35})`;
            ctx.beginPath();
            ctx.moveTo(startX, startY);
            ctx.quadraticCurveTo(startX + 15, (startY + endY) * 0.5, endX, endY);
            ctx.stroke();
        }

        // 3. Dense Converging Golden Streamlines with Branching Flow
        for (let i = 0; i < NUM_FILAMENTS; i++) {
            const f = filaments[i];
            if (f.branch === "outer_blue") continue;

            const flow = (f.offset + (calm ? 0 : t * f.speed)) % 1.0;
            const spreadRad = (1.0 - Math.pow(flow, 1.8)) * (h * 0.46) * f.spread;

            ctx.lineWidth = f.width;

            if (f.branch === "spine") {
                const sx = x0 + trackW * 0.15 + (1 - flow) * trackW * 0.55;
                const sy = mid + Math.sin(f.seed * TAU + (calm ? 0 : t * 0.5)) * spreadRad;

                const cpx = sx * 0.4 + apexX * 0.6;
                const cpy = sy * 0.5 + apexY * 0.5;

                const alpha = Math.min(1.0, (0.15 + 0.85 * Math.pow(flow, 1.6)) * f.alpha);
                ctx.strokeStyle = `rgba(255, ${Math.floor(215 + f.seed * 35)}, ${Math.floor(110 + f.seed * 60)}, ${alpha})`;

                ctx.beginPath();
                ctx.moveTo(sx, sy);
                ctx.quadraticCurveTo(cpx, cpy, apexX, apexY);
                ctx.stroke();
            } else {
                const sx = x0 + trackW * 0.05 + (1 - flow) * trackW * 0.42;
                const sy = mid + h * 0.28 + Math.cos(f.seed * TAU) * (spreadRad * 0.6);

                const alpha = (0.12 + 0.75 * Math.pow(flow, 1.4)) * f.alpha * 0.85;
                ctx.strokeStyle = `rgba(255, 230, 140, ${alpha})`;

                ctx.beginPath();
                ctx.moveTo(sx, sy);
                ctx.quadraticCurveTo(branchForkX - 20, branchForkY + 10, branchForkX, branchForkY);
                ctx.stroke();
            }
        }

        // 4. Stippled Galaxy Clusters & Cosmic Dust
        for (let i = 0; i < dust.length; i++) {
            const d = dust[i];
            const gx = x0 + trackW * (0.28 + d.u * 0.55);
            const gy = (mid + d.v * (h * 0.32) * Math.sin(d.u * Math.PI)) + Math.sin(t * 0.2 + d.phase) * 1.5;

            const tw = 0.5 + 0.5 * Math.sin((calm ? 0 : t * d.twinkle) + d.phase);
            const dustAlpha = 0.3 + 0.6 * tw;

            ctx.fillStyle = d.isCyan
                ? `rgba(180, 220, 255, ${dustAlpha * 0.75})`
                : `rgba(255, 250, 220, ${dustAlpha * 0.85})`;

            ctx.beginPath();
            ctx.arc(gx, gy, d.r, 0, TAU);
            ctx.fill();
        }

        // 5. Great Attractor Core Focal Bloom
        ctx.globalCompositeOperation = "lighter";
        const gaGlow = ctx.createRadialGradient(apexX, apexY, 0, apexX, apexY, 18);
        gaGlow.addColorStop(0, "rgba(255, 255, 240, 0.95)");
        gaGlow.addColorStop(0.2, "rgba(255, 210, 110, 0.75)");
        gaGlow.addColorStop(0.6, "rgba(240, 150, 40, 0.25)");
        gaGlow.addColorStop(1, "rgba(0, 0, 0, 0)");
        ctx.fillStyle = gaGlow;
        ctx.beginPath();
        ctx.arc(apexX, apexY, 18, 0, TAU);
        ctx.fill();

        const forkGlow = ctx.createRadialGradient(branchForkX, branchForkY, 0, branchForkX, branchForkY, 12);
        forkGlow.addColorStop(0, "rgba(255, 255, 220, 0.8)");
        forkGlow.addColorStop(0.4, "rgba(255, 180, 70, 0.35)");
        forkGlow.addColorStop(1, "rgba(0, 0, 0, 0)");
        ctx.fillStyle = forkGlow;
        ctx.beginPath();
        ctx.arc(branchForkX, branchForkY, 12, 0, TAU);
        ctx.fill();

        ctx.globalCompositeOperation = "source-over";

        // 6. Milky Way Red Dot Marker
        const mwPulse = calm ? 1.0 : (0.85 + 0.25 * Math.sin(t * 3.6));
        const mwHalo = ctx.createRadialGradient(mwX, mwY, 0, mwX, mwY, 6 * mwPulse);
        mwHalo.addColorStop(0, "rgba(255, 50, 60, 0.95)");
        mwHalo.addColorStop(0.5, "rgba(255, 40, 50, 0.4)");
        mwHalo.addColorStop(1, "rgba(255, 0, 0, 0)");

        ctx.fillStyle = mwHalo;
        ctx.beginPath();
        ctx.arc(mwX, mwY, 6 * mwPulse, 0, TAU);
        ctx.fill();

        ctx.fillStyle = "#ff2a3a";
        ctx.beginPath();
        ctx.arc(mwX, mwY, 2.2, 0, TAU);
        ctx.fill();

        ctx.fillStyle = "#ffffff";
        ctx.beginPath();
        ctx.arc(mwX, mwY, 0.8, 0, TAU);
        ctx.fill();

        // 7. Telemetry Caption on Hover
        if (NAV_INPUT.inNav && trackW > 180) {
            ctx.font = '600 7px "JetBrains Mono", monospace';
            ctx.fillStyle = "rgba(255, 225, 140, 0.85)";
            ctx.fillText("LANIAKEA · 10¹⁷ M☉", x0 + 4, h - 3);
            ctx.fillStyle = "rgba(255, 80, 80, 0.9)";
            ctx.textAlign = "right";
            ctx.fillText("MILKY WAY", x1 - 4, h - 3);
            ctx.textAlign = "left";
        }

        ctx.restore();
    };
};
NAV.contact = NAV.hub;

// Mathematics: Calabi-Yau Cross-Section Morph & Riemann Curvature with metric contraction
NAV.math = () => {
    return (ctx, w, h, t) => {
        const a = KW.col.a;
        const b = KW.col.pal[1] || [129, 140, 248];
        const mid = h / 2;
        const R = h * 0.36;
        const x0 = 12;
        const x1 = w - 12;
        const trackW = x1 - x0;
        if (trackW < 40) return;

        const k = TAU / Math.max(trackW / 2.5, 90);
        const omega = 2.2;
        const phi = t * 1.6;
        const mouseX = NAV_INPUT.inNav ? NAV_INPUT.canvasX : (w * NAV_INPUT.x);

        ctx.save();
        const step = 6;
        for (let x = x0; x <= x1; x += step) {
            const dx = x - mouseX;
            const contraction = Math.exp(-(dx * dx) / (2 * 45 * 45));
            const warpedX = x - dx * 0.48 * contraction;

            const y1 = mid - R * Math.sin(k * (x - x0) - omega * t);
            const y2 = mid - R * Math.cos(k * (x - x0) + phi);

            const ribIntensity = 0.18 + 0.55 * contraction;
            ctx.strokeStyle = rgba(a, ribIntensity);
            ctx.lineWidth = 1 + contraction * 0.8;
            ctx.beginPath();
            ctx.moveTo(warpedX, y1);
            ctx.lineTo(warpedX, y2);
            ctx.stroke();

            if (contraction > 0.4) {
                ctx.fillStyle = rgba(b, contraction * 0.9);
                ctx.beginPath();
                ctx.arc(warpedX, y1, 1.3, 0, TAU);
                ctx.arc(warpedX, y2, 1.3, 0, TAU);
                ctx.fill();
            }
        }

        const drawWave = (fn, isPsi1, col) => {
            ctx.strokeStyle = col;
            ctx.lineWidth = 1.5;
            ctx.beginPath();
            for (let x = x0; x <= x1; x += 2) {
                const dx = x - mouseX;
                const contraction = Math.exp(-(dx * dx) / (2 * 45 * 45));
                const warpedX = x - dx * 0.48 * contraction;
                const arg = isPsi1 ? (k * (x - x0) - omega * t) : (k * (x - x0) + phi);
                const y = mid - R * fn(arg);
                x === x0 ? ctx.moveTo(warpedX, y) : ctx.lineTo(warpedX, y);
            }
            ctx.stroke();
        };

        drawWave(Math.cos, false, rgba(b, 0.85));
        drawWave(Math.sin, true, rgba(a, 0.95));

        if (mouseX >= x0 && mouseX <= x1) {
            ctx.strokeStyle = rgba(a, 0.45);
            ctx.setLineDash([2, 3]);
            ctx.beginPath();
            ctx.moveTo(mouseX, mid - R - 2);
            ctx.lineTo(mouseX, mid + R + 2);
            ctx.stroke();
            ctx.setLineDash([]);
        }
        ctx.restore();
    };
};

// Physics: Kerr Spacetime Geodesic Motion, Oblate Ergosphere & Frame-Dragging Lensing
// Physics: the solar system, painted. The Sun and all eight planets as soft watercolour / anime sprites in a row,
// drifting and spinning gently, with twinkling four-point stars, a shooting star, a moon, Saturn's ring, hover labels
// and a sparkle burst on click. Sprites are painted once per layout (cheap per frame).
NAV.physics = () => {
    const BODIES = [
        { id: "sun", name: "Sun", r: 0.46, light: [255, 246, 190], mid: [255, 204, 92], dark: [255, 140, 70],
          washes: [[255, 226, 140], [255, 160, 78], [255, 240, 205], [255, 190, 90]], spin: 0.012, bob: 0.5, halo: [255, 196, 96], haloA: 0.5, haloR: 3.0 },
        { id: "mercury", name: "Mercury", r: 0.18, light: [236, 222, 208], mid: [204, 184, 172], dark: [142, 122, 138],
          washes: [[217, 167, 160], [184, 170, 181], [239, 224, 208]], spin: 0.02, bob: 1.0, halo: [220, 190, 180], haloA: 0.16, haloR: 2.2 },
        { id: "venus", name: "Venus", r: 0.27, light: [253, 241, 182], mid: [242, 208, 134], dark: [217, 154, 108],
          washes: [[255, 233, 160], [245, 183, 132], [255, 246, 214]], spin: 0.016, bob: 0.9, halo: [255, 226, 150], haloA: 0.22, haloR: 2.3 },
        { id: "earth", name: "Earth", r: 0.29, light: [160, 224, 248], mid: [74, 163, 224], dark: [44, 95, 181],
          washes: [[120, 205, 245], [60, 140, 215], [190, 240, 255]], spin: 0.03, bob: 1.0, halo: [120, 200, 255], haloA: 0.26, haloR: 2.4 },
        { id: "mars", name: "Mars", r: 0.22, light: [255, 190, 160], mid: [238, 122, 92], dark: [185, 71, 90],
          washes: [[255, 160, 127], [217, 86, 106], [255, 210, 184]], spin: 0.028, bob: 1.1, halo: [255, 150, 130], haloA: 0.2, haloR: 2.2 },
        { id: "jupiter", name: "Jupiter", r: 0.44, light: [255, 241, 202], mid: [243, 197, 138], dark: [208, 138, 95],
          washes: [[255, 246, 220], [240, 178, 122], [217, 138, 120], [248, 220, 166]], spin: 0.05, bob: 0.8, halo: [255, 214, 160], haloA: 0.22, haloR: 2.1,
          bands: [{ y: 0.18, h: 0.12, k: 2, ph: 0.4, amp: 0.02, col: [217, 138, 120], a: 0.5 },
                  { y: 0.34, h: 0.14, k: 3, ph: 1.9, amp: 0.025, col: [255, 246, 220], a: 0.7 },
                  { y: 0.50, h: 0.12, k: 2, ph: 3.1, amp: 0.02, col: [240, 178, 122], a: 0.6 },
                  { y: 0.66, h: 0.16, k: 3, ph: 0.9, amp: 0.03, col: [248, 220, 166], a: 0.65 },
                  { y: 0.82, h: 0.12, k: 2, ph: 2.4, amp: 0.02, col: [217, 138, 120], a: 0.45 }] },
        { id: "saturn", name: "Saturn", r: 0.33, light: [247, 236, 255], mid: [216, 194, 234], dark: [157, 132, 201],
          washes: [[247, 217, 230], [205, 183, 238], [255, 242, 216]], spin: 0.04, bob: 0.9, halo: [226, 200, 250], haloA: 0.24, haloR: 2.4,
          ring: [[255, 228, 240], [214, 196, 243], [255, 241, 215]],
          bands: [{ y: 0.3, h: 0.14, k: 2, ph: 0.8, amp: 0.02, col: [247, 217, 230], a: 0.55 },
                  { y: 0.55, h: 0.16, k: 3, ph: 2.2, amp: 0.02, col: [205, 183, 238], a: 0.5 },
                  { y: 0.76, h: 0.12, k: 2, ph: 1.1, amp: 0.02, col: [255, 242, 216], a: 0.5 }] },
        { id: "uranus", name: "Uranus", r: 0.30, light: [210, 252, 244], mid: [134, 224, 212], dark: [74, 168, 196],
          washes: [[176, 240, 232], [127, 208, 232], [216, 255, 246]], spin: 0.035, bob: 1.0, halo: [150, 235, 225], haloA: 0.22, haloR: 2.3,
          ring: [[200, 250, 244]] },
        { id: "neptune", name: "Neptune", r: 0.29, light: [170, 190, 255], mid: [79, 104, 224], dark: [43, 47, 146],
          washes: [[127, 155, 255], [107, 79, 208], [182, 200, 255]], spin: 0.04, bob: 1.1, halo: [110, 130, 255], haloA: 0.26, haloR: 2.4,
          bands: [{ y: 0.28, h: 0.14, k: 2, ph: 0.3, amp: 0.02, col: [182, 200, 255], a: 0.5 },
                  { y: 0.6, h: 0.18, k: 3, ph: 1.7, amp: 0.025, col: [107, 79, 208], a: 0.5 }] }
    ];
    const STAR_COLS = [[255, 255, 255], [255, 244, 200], [255, 192, 222], [172, 236, 255], [208, 192, 255]];
    const N = BODIES.length;

    const rng = (seed) => {
        let s = seed >>> 0;
        return () => {
            s = (s + 0x6D2B79F5) >>> 0;
            let t = s;
            t = Math.imul(t ^ (t >>> 15), t | 1);
            t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
            return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
        };
    };
    const mk = (w, h) => {
        const c = document.createElement("canvas");
        c.width = Math.max(2, Math.ceil(w));
        c.height = Math.max(2, Math.ceil(h));
        return c;
    };
    const css = (c, a) => `rgba(${c[0] | 0},${c[1] | 0},${c[2] | 0},${a === undefined ? 1 : a})`;
    const mixc = (a, b, k) => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
    const clampv = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

    /* Periodic texture (tile width = 2 x height) painted with soft pigment blots, bands and grain. */
    const paintTex = (b, Rpx, seed) => {
        const TH = Math.max(8, Math.ceil(2 * Rpx)), TW = TH * 2;
        const c = mk(TW, TH), g = c.getContext("2d"), rnd = rng(seed);
        const base = g.createLinearGradient(0, 0, 0, TH);
        base.addColorStop(0, css(mixc(b.mid, b.dark, 0.35)));
        base.addColorStop(0.5, css(b.light));
        base.addColorStop(1, css(mixc(b.mid, b.dark, 0.6)));
        g.fillStyle = base;
        g.fillRect(0, 0, TW, TH);

        const blot = (x, y, rx, ry, col, a) => {
            for (const ox of [-TW, 0, TW]) {
                g.save();
                g.translate(x + ox, y);
                g.scale(1, Math.max(0.05, ry / rx));
                const gr = g.createRadialGradient(0, 0, 0, 0, 0, rx);
                gr.addColorStop(0, css(col, a));
                gr.addColorStop(0.55, css(col, a * 0.55));
                gr.addColorStop(1, css(col, 0));
                g.fillStyle = gr;
                g.beginPath();
                g.arc(0, 0, rx, 0, TAU);
                g.fill();
                g.restore();
            }
        };
        const pick = (arr) => arr[Math.floor(rnd() * arr.length)];

        const nWash = b.id === "sun" ? 26 : 16;
        for (let i = 0; i < nWash; i++) {
            const rx = TH * (0.16 + rnd() * 0.3);
            blot(rnd() * TW, rnd() * TH, rx, rx * (0.6 + rnd() * 0.5), pick(b.washes), 0.22 + rnd() * 0.32);
        }
        if (b.bands) {
            for (const bd of b.bands) {
                for (let x = 0; x < TW; x += TH * 0.18) {
                    const y = (bd.y + Math.sin(x / TW * TAU * bd.k + bd.ph) * bd.amp) * TH;
                    blot(x, y, TH * 0.26, TH * bd.h * 0.55, bd.col, bd.a * 0.55);
                }
            }
        }
        // body-specific painting
        if (b.id === "jupiter") {
            blot(TW * 0.3, TH * 0.64, TH * 0.22, TH * 0.11, [244, 128, 140], 0.85);
            blot(TW * 0.3, TH * 0.64, TH * 0.13, TH * 0.06, [255, 205, 196], 0.55);
        } else if (b.id === "neptune") {
            blot(TW * 0.6, TH * 0.4, TH * 0.15, TH * 0.07, [235, 240, 255], 0.75);
            blot(TW * 0.15, TH * 0.7, TH * 0.18, TH * 0.06, [30, 30, 120], 0.35);
        } else if (b.id === "mars") {
            for (let x = 0; x < TW; x += TH * 0.22) blot(x, 0, TH * 0.2, TH * 0.1, [255, 255, 255], 0.85);
            for (let x = 0; x < TW; x += TH * 0.3) blot(x, TH, TH * 0.16, TH * 0.07, [255, 255, 255], 0.7);
            for (let i = 0; i < 6; i++) blot(rnd() * TW, TH * (0.3 + rnd() * 0.4), TH * 0.2, TH * 0.1, [150, 60, 84], 0.35);
        } else if (b.id === "earth") {
            for (let i = 0; i < 9; i++) {
                const x = rnd() * TW, y = TH * (0.26 + rnd() * 0.46), rx = TH * (0.12 + rnd() * 0.16);
                blot(x, y, rx, rx * 0.7, [118, 205, 135], 0.9);
                blot(x + rx * 0.15, y - rx * 0.1, rx * 0.5, rx * 0.34, [244, 239, 192], 0.7);
            }
            for (let x = 0; x < TW; x += TH * 0.24) { blot(x, 0, TH * 0.2, TH * 0.08, [255, 255, 255], 0.85); blot(x, TH, TH * 0.2, TH * 0.08, [255, 255, 255], 0.85); }
        } else if (b.id === "mercury") {
            for (let i = 0; i < 12; i++) {
                const x = rnd() * TW, y = TH * (0.16 + rnd() * 0.68), rr = TH * (0.04 + rnd() * 0.07);
                for (const ox of [-TW, 0, TW]) {
                    g.strokeStyle = css(b.dark, 0.34);
                    g.lineWidth = Math.max(1, rr * 0.28);
                    g.beginPath(); g.arc(x + ox, y, rr, 0, TAU); g.stroke();
                    g.fillStyle = css([255, 244, 236], 0.18);
                    g.beginPath(); g.arc(x + ox - rr * 0.2, y - rr * 0.2, rr * 0.55, 0, TAU); g.fill();
                }
            }
        } else if (b.id === "venus") {
            g.lineCap = "round";
            for (let i = 0; i < 5; i++) {
                g.strokeStyle = css(i % 2 ? [255, 246, 214] : [245, 183, 132], 0.3);
                g.lineWidth = TH * 0.09;
                g.beginPath();
                for (let x = -TW * 0.1; x <= TW * 1.1; x += 4) {
                    const y = TH * (0.16 + i * 0.17) + Math.sin(x / TW * TAU * 2 + i) * TH * 0.05;
                    x <= -TW * 0.1 ? g.moveTo(x, y) : g.lineTo(x, y);
                }
                g.stroke();
            }
        } else if (b.id === "sun") {
            for (let i = 0; i < 40; i++) blot(rnd() * TW, rnd() * TH, TH * (0.05 + rnd() * 0.08), TH * (0.05 + rnd() * 0.07), rnd() > 0.5 ? [255, 250, 220] : [255, 130, 60], 0.3);
        }
        // paper grain
        const nGrain = Math.floor(TW * TH / 70);
        for (let i = 0; i < nGrain; i++) {
            g.fillStyle = rnd() > 0.45 ? `rgba(255,255,255,${0.05 + rnd() * 0.08})` : `rgba(30,20,60,${0.04 + rnd() * 0.07})`;
            const sz = 0.7 + rnd() * 1.1;
            g.fillRect(rnd() * TW, rnd() * TH, sz, sz);
        }
        return { c, TW, TH };
    };

    /* Static sphere shading, pooled-pigment rim, anime highlights. Drawn over the scrolling texture. */
    const paintShade = (b, Rpx, seed) => {
        const pad = 2;
        const S = Math.ceil(2 * Rpx + 2 * pad), cx = S / 2, cy = S / 2;
        const c = mk(S, S), g = c.getContext("2d"), rnd = rng(seed ^ 0x9e3779b9);
        g.save();
        g.beginPath(); g.arc(cx, cy, Rpx, 0, TAU); g.clip();
        const sh = g.createRadialGradient(cx - 0.36 * Rpx, cy - 0.4 * Rpx, 0.1 * Rpx, cx, cy, 1.04 * Rpx);
        sh.addColorStop(0, "rgba(255,255,255,0.24)");
        sh.addColorStop(0.42, "rgba(255,255,255,0)");
        sh.addColorStop(0.74, css(b.dark, 0.2));
        sh.addColorStop(1, css(mixc(b.dark, [10, 8, 40], 0.45), 0.6));
        g.fillStyle = sh; g.fillRect(0, 0, S, S);
        const rl = g.createRadialGradient(cx + 0.8 * Rpx, cy + 0.8 * Rpx, 0, cx + 0.8 * Rpx, cy + 0.8 * Rpx, 0.85 * Rpx);
        rl.addColorStop(0, css(mixc(b.light, [255, 255, 255], 0.4), 0.34));
        rl.addColorStop(1, css(b.light, 0));
        g.fillStyle = rl; g.fillRect(0, 0, S, S);
        g.restore();

        // watercolour edge: pigment pools unevenly along the rim
        const segs = 48;
        for (let i = 0; i < segs; i++) {
            const a0 = i / segs * TAU, a1 = (i + 1.4) / segs * TAU, k = rnd();
            g.strokeStyle = css(mixc(b.dark, [20, 10, 60], 0.35), 0.16 + 0.3 * k);
            g.lineWidth = Rpx * (0.03 + 0.05 * k);
            g.beginPath(); g.arc(cx, cy, Rpx - g.lineWidth * 0.5, a0, a1); g.stroke();
        }
        // anime highlights
        g.save();
        g.translate(cx - 0.38 * Rpx, cy - 0.42 * Rpx);
        g.rotate(-0.6);
        g.scale(1, 0.55);
        const hl = g.createRadialGradient(0, 0, 0, 0, 0, 0.3 * Rpx);
        hl.addColorStop(0, "rgba(255,255,255,0.7)");
        hl.addColorStop(1, "rgba(255,255,255,0)");
        g.fillStyle = hl; g.beginPath(); g.arc(0, 0, 0.3 * Rpx, 0, TAU); g.fill();
        g.restore();
        g.fillStyle = "rgba(255,255,255,0.85)";
        g.beginPath(); g.arc(cx - 0.12 * Rpx, cy - 0.64 * Rpx, Math.max(0.8, 0.045 * Rpx), 0, TAU); g.fill();
        return { c, S };
    };

    const paintHalo = (b, Rpx, hpx) => {
        const Rh = Rpx * b.haloR;
        const Rv = Math.max(Rpx * 0.9, Math.min(Rh, hpx * 0.5 - 7));
        const SW = Math.ceil(2 * Rh), SH = Math.ceil(2 * Rv);
        const c = mk(SW, SH), g = c.getContext("2d");
        g.translate(SW / 2, SH / 2);
        g.scale(1, Rv / Rh);
        const gr = g.createRadialGradient(0, 0, Rpx * 0.7, 0, 0, Rh);
        gr.addColorStop(0, css(b.halo, b.haloA));
        gr.addColorStop(0.45, css(b.halo, b.haloA * 0.35));
        gr.addColorStop(1, css(b.halo, 0));
        g.fillStyle = gr; g.fillRect(-Rh, -Rh, 2 * Rh, 2 * Rh);
        return { c, SW, SH };
    };

    const sparkle = (ctx, x, y, s, rot) => {
        const k = 0.2;
        ctx.beginPath();
        for (let i = 0; i < 4; i++) {
            const a = rot + i * Math.PI / 2, a2 = a + Math.PI / 4, a3 = a + Math.PI / 2;
            const tx = x + Math.cos(a) * s, ty = y + Math.sin(a) * s;
            const nx = x + Math.cos(a3) * s, ny = y + Math.sin(a3) * s;
            i === 0 ? ctx.moveTo(tx, ty) : null;
            ctx.quadraticCurveTo(x + Math.cos(a2) * s * k, y + Math.sin(a2) * s * k, nx, ny);
        }
        ctx.closePath();
        ctx.fill();
    };

    // state
    let built = null;            // { key, bodies[], stars[], ... }
    const hover = new Array(N).fill(0);
    const scroll = new Array(N).fill(0).map((_, i) => i * 0.137);
    const waves = [];
    const bursts = [];
    const shoot = { on: false, x: 0, y: 0, vx: 0, vy: 0, life: 0, next: 4 };
    let par = 0;

    const layout = (w, h) => {
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        const x0 = 12, x1 = w - 12, trackW = x1 - x0;
        // planets sit in a tight, centred row like the reference (spread only as far as the strip needs); stars fill the rest
        const innerW = trackW * 0.93, spacing = Math.min(innerW / N, h * 2.6);
        const innerX0 = x0 + (trackW - spacing * N) / 2;
        let maxHalf = 0;
        for (const b of BODIES) maxHalf = Math.max(maxHalf, (b.ring && b.id === "saturn" ? 1.95 : 1.0) * b.r * h);
        const kfit = clampv(spacing * 0.9 / (2 * maxHalf), 0.5, 1);
        const key = [Math.round(w / 8), Math.round(h), dpr, Math.round(kfit * 20)].join("|");
        if (built && built.key === key) return built;

        const bodies = BODIES.map((b, i) => {
            const R = b.r * h * kfit, Rpx = R * dpr;
            const tex = paintTex(b, Rpx, 1000 + i * 77);
            return { b, i, R, Rpx, dpr, tex, shade: paintShade(b, Rpx, 5000 + i * 31), halo: paintHalo(b, Rpx, h * dpr),
                     cx: innerX0 + (i + 0.5) * spacing, phase: i * 0.83 + 0.3 };
        });
        // stars in the gaps
        const rnd = rng(424242 + Math.round(w));
        const nStars = clampv(Math.round(trackW / 34), 14, 64);
        const stars = [];
        for (let k = 0; k < nStars * 3 && stars.length < nStars; k++) {
            const sx = x0 + rnd() * trackW, sy = 3 + rnd() * (h - 6);
            let ok = true;
            for (const bd of bodies) { if (Math.hypot(sx - bd.cx, sy - h / 2) < bd.R * 1.45 + 4) { ok = false; break; } }
            if (!ok) continue;
            const big = rnd() < 0.34;
            stars.push({ x: sx, y: sy, s: big ? 2.8 + rnd() * 3.4 : 0.8 + rnd() * 0.9, big,
                         col: STAR_COLS[Math.floor(rnd() * STAR_COLS.length)], sp: 1.2 + rnd() * 2.2, ph: rnd() * TAU,
                         d: 0.25 + rnd() * 0.75, rot: rnd() * 0.6 - 0.3 });
        }
        built = { key, bodies, stars, spacing, kfit, dpr, innerX0 };
        return built;
    };

    const drawWindow = (ctx, tex, sc, R) => {
        const win = tex.TH;
        const sx = (((sc % 1) + 1) % 1) * tex.TW;
        const first = Math.min(win, tex.TW - sx);
        const wpx = 2 * R * first / win;
        ctx.drawImage(tex.c, sx, 0, first, tex.TH, -R, -R, wpx, 2 * R);
        if (first < win) ctx.drawImage(tex.c, 0, 0, win - first, tex.TH, -R + wpx, -R, 2 * R - wpx, 2 * R);
    };

    const ringArc = (ctx, rx, ry, a0, a1, col, lw, alpha) => {
        ctx.strokeStyle = css(col, alpha);
        ctx.lineWidth = lw;
        ctx.beginPath();
        ctx.ellipse(0, 0, rx, ry, 0, a0, a1);
        ctx.stroke();
    };

    return (ctx, w, h, t, dt) => {
        const x0 = 12, x1 = w - 12, trackW = x1 - x0, mid = h / 2;
        if (trackW < 40) return;
        const L = layout(w, h);
        const calm = !!(window.KW && KW.REDUCED);
        const ga0 = ctx.globalAlpha;
        const px = NAV_INPUT.inNav ? NAV_INPUT.canvasX / Math.max(w, 1) - 0.5 : 0;
        par += (px - par) * Math.min(1, dt * 4);

        // click -> sparkle burst + bounce wave
        if (NAV_INPUT.clickImpulse > 0) {
            NAV_INPUT.clickImpulse = 0;
            const bx = NAV_INPUT.inNav ? NAV_INPUT.canvasX : w / 2, by = NAV_INPUT.inNav ? NAV_INPUT.canvasY : mid;
            waves.push({ x: bx, age: 0 });
            if (waves.length > 4) waves.shift();
            for (let i = 0; i < 12; i++) {
                const a = Math.random() * TAU, v = 30 + Math.random() * 70;
                bursts.push({ x: bx, y: by, vx: Math.cos(a) * v, vy: Math.sin(a) * v * 0.7, life: 0, max: 0.7 + Math.random() * 0.5,
                              s: 1.8 + Math.random() * 2.6, col: STAR_COLS[Math.floor(Math.random() * STAR_COLS.length)], rot: Math.random() });
            }
        }

        // hover target (nearest body to the pointer)
        let hot = -1;
        if (NAV_INPUT.inNav) {
            let best = 1e9;
            for (const bd of L.bodies) {
                const d = Math.abs(NAV_INPUT.canvasX - bd.cx);
                if (d < best) { best = d; hot = bd.i; }
            }
            if (best > L.spacing * 0.5) hot = -1;
        }

        ctx.save();

        // faint nebula washes behind everything
        ctx.globalCompositeOperation = "lighter";
        const neb = [[0.2, [150, 120, 255], 0.07], [0.52, [255, 150, 200], 0.055], [0.82, [110, 190, 255], 0.07]];
        for (let i = 0; i < neb.length; i++) {
            const nx = x0 + trackW * neb[i][0] + Math.sin(t * 0.12 + i * 2) * 30 + par * 20 * (i + 1) * 0.3;
            const nr = trackW * 0.2;
            ctx.save();
            ctx.translate(nx, mid);
            ctx.scale(1, (h * 0.42) / nr);
            const gr = ctx.createRadialGradient(0, 0, 0, 0, 0, nr);
            gr.addColorStop(0, css(neb[i][1], neb[i][2] * ga0));
            gr.addColorStop(1, css(neb[i][1], 0));
            ctx.fillStyle = gr;
            ctx.fillRect(-nr, -nr, 2 * nr, 2 * nr);
            ctx.restore();
        }

        // stars
        for (const st of L.stars) {
            const tw = 0.5 + 0.5 * Math.sin(t * st.sp + st.ph);
            const a = (0.5 + 0.5 * tw) * ga0;
            const sx = st.x + par * 14 * st.d, sy = st.y;
            ctx.fillStyle = css(st.col, a);
            if (st.big) sparkle(ctx, sx, sy, st.s * (0.8 + 0.3 * tw), st.rot + (calm ? 0 : Math.sin(t * 0.4 + st.ph) * 0.15));
            else { ctx.beginPath(); ctx.arc(sx, sy, st.s, 0, TAU); ctx.fill(); }
        }

        // shooting star
        if (!calm) {
            shoot.next -= dt;
            if (!shoot.on && shoot.next <= 0) {
                shoot.on = true; shoot.life = 0;
                shoot.x = x0 + trackW * (0.1 + Math.random() * 0.55); shoot.y = 3 + Math.random() * 6;
                shoot.vx = 190 + Math.random() * 90; shoot.vy = 55 + Math.random() * 30;
                shoot.next = 7 + Math.random() * 8;
            }
            if (shoot.on) {
                shoot.life += dt; shoot.x += shoot.vx * dt; shoot.y += shoot.vy * dt;
                const f = 1 - shoot.life / 0.9;
                if (f <= 0 || shoot.y > h + 6) shoot.on = false;
                else {
                    const len = 52, ux = shoot.vx / Math.hypot(shoot.vx, shoot.vy), uy = shoot.vy / Math.hypot(shoot.vx, shoot.vy);
                    const tx = shoot.x - ux * len, ty = shoot.y - uy * len;
                    const gr = ctx.createLinearGradient(shoot.x, shoot.y, tx, ty);
                    gr.addColorStop(0, css([255, 255, 255], 0.9 * f * ga0));
                    gr.addColorStop(0.4, css([190, 220, 255], 0.35 * f * ga0));
                    gr.addColorStop(1, css([190, 220, 255], 0));
                    ctx.strokeStyle = gr; ctx.lineWidth = 1.4; ctx.lineCap = "round";
                    ctx.beginPath(); ctx.moveTo(shoot.x, shoot.y); ctx.lineTo(tx, ty); ctx.stroke();
                    ctx.fillStyle = css([255, 255, 255], f * ga0);
                    sparkle(ctx, shoot.x, shoot.y, 3.2, t * 3);
                }
            }
        }
        ctx.globalCompositeOperation = "source-over";

        // planets
        for (const bd of L.bodies) {
            const b = bd.b, i = bd.i, R = bd.R;
            hover[i] += ((hot === i ? 1 : 0) - hover[i]) * Math.min(1, dt * 9);
            const hv = hover[i];
            if (!calm) scroll[i] += dt * b.spin * (1 + 3.2 * hv);

            let bounce = 0;
            for (const wv of waves) {
                const a = wv.age - Math.abs(bd.cx - wv.x) / 520;
                if (a > 0 && a < 1.3) bounce -= Math.sin(a * TAU * 1.1) * Math.exp(-a * 3) * h * 0.2;
            }
            // hover growth, bob and bounce are all limited to the headroom the strip leaves around this body
            let sc = 1 + 0.2 * hv;
            if (R * sc > h / 2 - 2) sc = Math.max(1, (h / 2 - 2) / R);
            const room = Math.max(0.5, h / 2 - R * sc - 1.5);
            const bob = calm ? 0 : clampv(Math.sin(t * 0.9 + bd.phase) * h * 0.04 * b.bob, -room * 0.6, room * 0.6);
            const cx = bd.cx + (calm ? 0 : Math.cos(t * 0.5 + bd.phase) * 1.6) + par * 4 * (0.4 + b.r);
            const cy = mid + clampv(bob + bounce - hv * 2.4, -room, room);

            ctx.save();
            ctx.translate(cx, cy);
            ctx.scale(sc, sc);

            // halo (additive)
            ctx.globalCompositeOperation = "lighter";
            const pulse = b.id === "sun" ? 0.85 + 0.15 * Math.sin(t * 1.6) : 1;
            ctx.globalAlpha = ga0 * Math.min(1, (0.8 + 0.5 * hv) * pulse);
            const hsw = bd.halo.SW / bd.dpr, hsh = bd.halo.SH / bd.dpr;
            ctx.drawImage(bd.halo.c, -hsw / 2, -hsh / 2, hsw, hsh);
            // sun rays
            if (b.id === "sun") {
                ctx.globalAlpha = ga0 * 0.13;
                ctx.fillStyle = css([255, 214, 120]);
                const rot = calm ? 0 : t * 0.08;
                for (let k = 0; k < 10; k++) {
                    const a = rot + k * TAU / 10;
                    const len = Math.min(R * (1.9 + 0.35 * Math.sin(t * 1.3 + k * 1.7)), (h / 2 - 6) / Math.max(Math.abs(Math.sin(a)), 0.05));
                    ctx.beginPath();
                    ctx.moveTo(Math.cos(a - 0.09) * R * 0.95, Math.sin(a - 0.09) * R * 0.95);
                    ctx.lineTo(Math.cos(a) * len, Math.sin(a) * len);
                    ctx.lineTo(Math.cos(a + 0.09) * R * 0.95, Math.sin(a + 0.09) * R * 0.95);
                    ctx.closePath(); ctx.fill();
                }
            }
            ctx.globalCompositeOperation = "source-over";
            ctx.globalAlpha = ga0;

            // rings, back half
            const ringTilt = b.id === "saturn" ? -0.38 + (calm ? 0 : 0.035 * Math.sin(t * 0.7)) : 1.32;
            if (b.ring) {
                ctx.save(); ctx.rotate(ringTilt);
                if (b.id === "saturn") {
                    const rad = [1.9, 1.62, 1.36];
                    for (let k = 0; k < 3; k++) ringArc(ctx, R * rad[k], R * rad[k] * 0.3, Math.PI, TAU, b.ring[k % b.ring.length], R * 0.17, 0.62 * ga0);
                } else ringArc(ctx, R * 1.7, R * 0.3, Math.PI, TAU, b.ring[0], Math.max(0.8, R * 0.05), 0.5 * ga0);
                ctx.restore();
            }

            // moon behind earth
            let moon = null;
            if (b.id === "earth") {
                const ma = calm ? 0.8 : t * 1.25;
                moon = { x: Math.cos(ma) * R * 2.0, y: Math.sin(ma) * R * 0.55 - R * 0.2, front: Math.sin(ma) > 0, r: Math.max(1.6, R * 0.22) };
                if (!moon.front) { ctx.fillStyle = css([236, 230, 244], 0.9 * ga0); ctx.beginPath(); ctx.arc(moon.x, moon.y, moon.r, 0, TAU); ctx.fill(); }
            }

            // body: scrolling texture inside a circular clip, then static shading on top
            ctx.save();
            ctx.beginPath(); ctx.arc(0, 0, R, 0, TAU); ctx.clip();
            drawWindow(ctx, bd.tex, scroll[i], R);
            ctx.restore();
            const ss = bd.shade.S / bd.dpr;
            ctx.drawImage(bd.shade.c, -ss / 2, -ss / 2, ss, ss);

            // rings, front half
            if (b.ring) {
                ctx.save(); ctx.rotate(ringTilt);
                if (b.id === "saturn") {
                    const rad = [1.9, 1.62, 1.36];
                    for (let k = 0; k < 3; k++) ringArc(ctx, R * rad[k], R * rad[k] * 0.3, 0, Math.PI, b.ring[k % b.ring.length], R * 0.17, 0.9 * ga0);
                } else ringArc(ctx, R * 1.7, R * 0.3, 0, Math.PI, b.ring[0], Math.max(0.8, R * 0.05), 0.75 * ga0);
                ctx.restore();
            }
            if (moon && moon.front) {
                ctx.fillStyle = css([248, 244, 252], ga0); ctx.beginPath(); ctx.arc(moon.x, moon.y, moon.r, 0, TAU); ctx.fill();
                ctx.fillStyle = css([160, 150, 190], 0.35 * ga0); ctx.beginPath(); ctx.arc(moon.x + moon.r * 0.3, moon.y + moon.r * 0.3, moon.r * 0.7, 0, TAU); ctx.fill();
            }

            // hovered: orbiting sparkles
            if (hv > 0.02) {
                ctx.globalCompositeOperation = "lighter";
                for (let k = 0; k < 3; k++) {
                    const a = t * 2.1 + k * TAU / 3, rr = R * (1.45 + 0.1 * Math.sin(t * 3 + k));
                    ctx.fillStyle = css(STAR_COLS[(k + i) % STAR_COLS.length], 0.9 * hv * ga0);
                    sparkle(ctx, Math.cos(a) * rr, Math.sin(a) * rr * 0.8, 2.2 + 1.2 * hv, a);
                }
                ctx.globalCompositeOperation = "source-over";
            }
            ctx.restore();

            // label
            if (hv > 0.04 && L.spacing > 84) {
                ctx.save();
                ctx.globalAlpha = ga0 * Math.min(1, hv * 1.2);
                ctx.font = "600 10px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace";
                ctx.textBaseline = "middle"; ctx.textAlign = "left";
                ctx.shadowColor = css(b.halo, 0.9); ctx.shadowBlur = 8;
                ctx.fillStyle = css(mixc(b.light, [255, 255, 255], 0.5));
                const ext = (b.id === "saturn" ? 1.95 : 1) * R * sc;
                ctx.fillText(b.name.toUpperCase(), cx + ext + 7, cy);
                ctx.restore();
            }
        }

        // click burst sparkles
        ctx.globalCompositeOperation = "lighter";
        for (let k = bursts.length - 1; k >= 0; k--) {
            const p = bursts[k];
            p.life += dt;
            if (p.life >= p.max) { bursts.splice(k, 1); continue; }
            p.x += p.vx * dt; p.y += p.vy * dt; p.vx *= 0.96; p.vy *= 0.96;
            const f = 1 - p.life / p.max;
            ctx.fillStyle = css(p.col, f * ga0);
            sparkle(ctx, p.x, p.y, p.s * (0.5 + f), p.rot * TAU + p.life * 3);
        }
        for (let k = waves.length - 1; k >= 0; k--) { waves[k].age += dt; if (waves[k].age > 1.6) waves.splice(k, 1); }

        ctx.restore();
        ctx.globalAlpha = ga0;
    };
};

// Data Science: Stochastic Diffusion / Denoising SDE Waveform from noise to clean density
NAV.datascience = () => {
    let noisePulsePos = -100;
    let noisePulseAmp = 0;

    return (ctx, w, h, t, dt) => {
        const a = KW.col.a;
        const mid = h / 2;
        const R = h * 0.38;
        const x0 = 12;
        const x1 = w - 12;
        const trackW = x1 - x0;
        if (trackW < 40) return;

        if (NAV_INPUT.clickImpulse > 0) {
            noisePulseAmp = 1.0;
            noisePulsePos = NAV_INPUT.inNav ? (NAV_INPUT.canvasX - x0) / trackW : 0;
            NAV_INPUT.clickImpulse = 0;
        } else if (NAV_INPUT.inNav && noisePulseAmp < 0.2) {
            noisePulseAmp = 0.55;
            noisePulsePos = (NAV_INPUT.canvasX - x0) / trackW;
        }

        if (noisePulseAmp > 0.01) {
            noisePulseAmp *= Math.exp(-dt * 2.4);
            noisePulsePos += dt * 0.7;
        }

        ctx.save();
        ctx.strokeStyle = rgba(a, 0.92);
        ctx.lineWidth = 1.4;
        ctx.beginPath();

        const xStep = 2;
        for (let x = x0; x <= x1; x += xStep) {
            const s = (x - x0) / trackW;

            const n1 = Math.sin(x * 0.65 + t * 14.0) * Math.cos(x * 1.3 - t * 9.0);
            const n2 = Math.sin(x * 1.85 + t * 22.0) * 0.5;
            const rawNoise = (n1 + n2) * 0.8;

            const noiseStd = Math.pow(1 - s, 1.8);

            const g1 = Math.exp(-Math.pow(s - 0.70, 2) / (2 * 0.05 * 0.05));
            const g2 = Math.exp(-Math.pow(s - 0.88, 2) / (2 * 0.04 * 0.04));
            const cleanTarget = (0.65 * g1 + 0.45 * g2) * 1.6 - 0.25;

            const pulseDist = Math.abs(s - noisePulsePos);
            const pulseShock = noisePulseAmp * Math.exp(-Math.pow(pulseDist, 2) / (2 * 0.08 * 0.08)) * Math.sin(x * 1.2 + t * 18);

            const yVal = (rawNoise * noiseStd) + (cleanTarget * Math.pow(s, 1.4)) + pulseShock;
            const y = mid - R * Math.max(-1.1, Math.min(1.1, yVal));

            x === x0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y);
        }
        ctx.stroke();

        ctx.strokeStyle = rgba(a, 0.20);
        ctx.lineWidth = 1.0;
        ctx.setLineDash([2, 3]);

        ctx.beginPath();
        for (let x = x0; x <= x1; x += 4) {
            const s = (x - x0) / trackW;
            const env = Math.pow(1 - s, 1.6) * 0.85;
            const y = mid - R * env;
            x === x0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y);
        }
        ctx.stroke();

        ctx.beginPath();
        for (let x = x0; x <= x1; x += 4) {
            const s = (x - x0) / trackW;
            const env = Math.pow(1 - s, 1.6) * 0.85;
            const y = mid + R * env;
            x === x0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y);
        }
        ctx.stroke();
        ctx.setLineDash([]);

        if (trackW > 160) {
            ctx.fillStyle = rgba(a, 0.55);
            ctx.font = '500 7px "JetBrains Mono", monospace';
            ctx.fillText("NOISE (t=1)", x0 + 4, mid + R + 1);
            ctx.textAlign = "right";
            ctx.fillText("DENOISED (t=0)", x1 - 4, mid + R + 1);
            ctx.textAlign = "left";
        }

        ctx.restore();
    };
};

// Quant Finance: Order Book Depth & Volatility Smile with hover execution cursor
NAV.quant = () => {
    let tickCount = 8842;
    let poissonAcc = 0;
    const BOOK_LEVELS = 18;
    const bidDepths = Array.from({ length: BOOK_LEVELS }, () => 0.2 + Math.random() * 0.8);
    const askDepths = Array.from({ length: BOOK_LEVELS }, () => 0.2 + Math.random() * 0.8);

    return (ctx, w, h, t, dt) => {
        const a = KW.col.a;
        const bidCol = KW.col.pal[3] || [34, 197, 94];
        const askCol = KW.col.pal[0] || [244, 63, 94];
        const mid = h / 2;

        poissonAcc += dt * 11;
        while (poissonAcc >= 1) {
            poissonAcc--;
            tickCount++;
            const idx = (Math.random() * BOOK_LEVELS) | 0;
            if (Math.random() < 0.5) bidDepths[idx] = Math.max(0.1, Math.min(1.0, bidDepths[idx] + (Math.random() - 0.48) * 0.35));
            else askDepths[idx] = Math.max(0.1, Math.min(1.0, askDepths[idx] + (Math.random() - 0.48) * 0.35));
        }

        const x0 = 12;
        const x1 = w - 12;
        const trackW = x1 - x0;
        if (trackW < 40) return;

        const isHovered = NAV_INPUT.inNav;
        const execCursorX = isHovered ? Math.max(x0, Math.min(x1, NAV_INPUT.canvasX)) : -1;
        const bookMidX = x0 + trackW * 0.5;

        ctx.save();

        const barW = Math.max(2, Math.floor((trackW * 0.46) / BOOK_LEVELS));
        const maxH = h * 0.36;

        for (let i = 0; i < BOOK_LEVELS; i++) {
            const bx = bookMidX - 4 - (i + 1) * barW;
            if (bx < x0) break;
            const bh = bidDepths[i] * maxH;
            ctx.fillStyle = rgba(bidCol, 0.40 + (1 - i / BOOK_LEVELS) * 0.45);
            ctx.fillRect(bx, mid - bh, barW - 1, bh);
        }

        for (let i = 0; i < BOOK_LEVELS; i++) {
            const ax = bookMidX + 4 + i * barW;
            if (ax + barW > x1) break;
            const ah = askDepths[i] * maxH;
            ctx.fillStyle = rgba(askCol, 0.40 + (1 - i / BOOK_LEVELS) * 0.45);
            ctx.fillRect(ax, mid, barW - 1, ah);
        }

        const jumpRisk = 0.08 * Math.sin(t * 3.2);
        ctx.strokeStyle = rgba(a, 0.90);
        ctx.lineWidth = 1.3;
        ctx.beginPath();
        for (let x = x0; x <= x1; x += 2) {
            const normK = (x - bookMidX) / (trackW * 0.48);
            const smileY = mid - (h * 0.32) + (normK * normK * 14) + (jumpRisk * normK * 6);
            x === x0 ? ctx.moveTo(x, smileY) : ctx.lineTo(x, smileY);
        }
        ctx.stroke();

        ctx.strokeStyle = rgba(a, 0.25);
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(x0, mid);
        ctx.lineTo(x1, mid);
        ctx.stroke();

        if (isHovered && execCursorX >= x0 && execCursorX <= x1) {
            ctx.strokeStyle = "rgba(255, 255, 255, 0.95)";
            ctx.lineWidth = 1.2;
            ctx.setLineDash([2, 2]);
            ctx.beginPath();
            ctx.moveTo(execCursorX, mid - maxH - 2);
            ctx.lineTo(execCursorX, mid + maxH + 2);
            ctx.stroke();
            ctx.setLineDash([]);

            ctx.fillStyle = rgba(a, 1);
            ctx.beginPath();
            ctx.arc(execCursorX, mid, 2.5, 0, TAU);
            ctx.fill();

            ctx.font = '600 7.5px "JetBrains Mono", monospace';
            ctx.fillStyle = "rgba(255, 255, 255, 0.95)";
            ctx.fillText("EXEC @ 0.0 bps", Math.min(execCursorX + 4, x1 - 65), mid - 8);
        }

        ctx.restore();
    };
};

// Computer Science: Live Instruction Pipeline / Sorting Ribbon with clock halt & opcode inspection
NAV.cs = () => {
    const N_BARS = 32;
    let bars = Array.from({ length: N_BARS }, (_, i) => (i + 1) / N_BARS);
    let sortGen = null;
    let cmpA = -1, cmpB = -1;
    let sortDone = false;
    let holdTimer = 0;

    function* bitonicSort(arr) {
        for (let k = 2; k <= arr.length; k *= 2) {
            for (let j = k / 2; j > 0; j = Math.floor(j / 2)) {
                for (let i = 0; i < arr.length; i++) {
                    const l = i ^ j;
                    if (l > i) {
                        const dir = ((i & k) === 0);
                        if ((arr[i] > arr[l]) === dir) {
                            const tmp = arr[i]; arr[i] = arr[l]; arr[l] = tmp;
                            yield [i, l];
                        }
                    }
                }
            }
        }
    }

    const resetSort = () => {
        for (let i = bars.length - 1; i > 0; i--) {
            const j = (Math.random() * (i + 1)) | 0;
            const tmp = bars[i]; bars[i] = bars[j]; bars[j] = tmp;
        }
        sortGen = bitonicSort(bars);
        sortDone = false;
        cmpA = -1; cmpB = -1;
    };
    resetSort();

    const OPCODES = [
        { code: "0x90", name: "NOP" },
        { code: "0xE9", name: "JMP" },
        { code: "0x55", name: "PUSH" },
        { code: "0x48", name: "MOV" },
        { code: "0xC3", name: "RET" },
        { code: "0x0F", name: "SYSCALL" }
    ];

    const STAGES = ["IF", "ID", "EX", "MEM", "WB"];

    return (ctx, w, h, t, dt) => {
        const a = KW.col.a;
        const mid = h / 2;
        const isHalted = NAV_INPUT.inNav;

        const x0 = 12;
        const x1 = w - 12;
        const trackW = x1 - x0;
        if (trackW < 40) return;

        if (!isHalted) {
            if (!sortDone && sortGen) {
                for (let k = 0; k < 2; k++) {
                    const r = sortGen.next();
                    if (r.done) {
                        sortDone = true;
                        holdTimer = 1.6;
                        cmpA = -1; cmpB = -1;
                        break;
                    }
                    cmpA = r.value[0]; cmpB = r.value[1];
                }
            } else if ((holdTimer -= dt) <= 0) {
                resetSort();
            }
        }

        ctx.save();

        const pipeY = mid - 4;
        const pipeSpan = Math.min(trackW * 0.45, 180);
        const stageGap = pipeSpan / STAGES.length;
        const clkProgress = isHalted ? 0.5 : ((t * 2.2) % 1);
        const activeStage = Math.floor(clkProgress * STAGES.length);

        ctx.font = '600 7.5px "JetBrains Mono", monospace';
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";

        for (let i = 0; i < STAGES.length; i++) {
            const sx = x0 + i * stageGap + stageGap * 0.5;
            const isActive = !isHalted && i === activeStage;
            const stageW = stageGap - 4;
            const stageH = 10;

            ctx.fillStyle = rgba(a, isActive ? 0.35 : 0.09);
            ctx.strokeStyle = rgba(a, isActive ? 1.0 : 0.30);
            ctx.lineWidth = 1;
            ctx.fillRect(sx - stageW / 2, pipeY - stageH / 2, stageW, stageH);
            ctx.strokeRect(sx - stageW / 2, pipeY - stageH / 2, stageW, stageH);

            ctx.fillStyle = rgba(isActive ? [255, 255, 255] : a, isActive ? 1.0 : 0.65);
            ctx.fillText(STAGES[i], sx, pipeY);

            if (i < STAGES.length - 1) {
                ctx.strokeStyle = rgba(a, isActive ? 0.8 : 0.25);
                ctx.beginPath();
                ctx.moveTo(sx + stageW / 2, pipeY);
                ctx.lineTo(sx + stageGap - stageW / 2, pipeY);
                ctx.stroke();
            }
        }

        const sortStartX = x0 + pipeSpan + 14;
        const sortW = x1 - sortStartX;
        if (sortW > 40) {
            const n = Math.min(N_BARS, Math.floor(sortW / 4.5));
            const bw = sortW / n;
            const maxBarH = h * 0.65;

            for (let i = 0; i < n; i++) {
                const bx = sortStartX + i * bw;
                const bh = Math.max(2, bars[i] * maxBarH);
                const isHot = (i === cmpA || i === cmpB);
                const by = h - 2 - bh;

                ctx.fillStyle = rgba(a, isHot ? 1.0 : sortDone ? 0.85 : 0.32);
                ctx.fillRect(bx, by, Math.max(bw - 1.2, 1), bh);

                if (isHot) {
                    ctx.fillStyle = "#ffffff";
                    ctx.fillRect(bx, by, Math.max(bw - 1.2, 1), 2);
                }
            }
        }

        if (isHalted && NAV_INPUT.canvasX >= x0 && NAV_INPUT.canvasX <= x1) {
            const opIdx = Math.floor(Math.abs(NAV_INPUT.canvasX * 0.1)) % OPCODES.length;
            const op = OPCODES[opIdx];
            const hx = NAV_INPUT.canvasX;

            ctx.font = '600 8px "JetBrains Mono", monospace';
            ctx.textAlign = "center";
            ctx.fillStyle = "rgba(248, 113, 113, 0.95)";
            ctx.fillText(`[${op.code} ${op.name}]`, hx, h - 3);
        }

        ctx.restore();
    };
};

// Research Papers: Poincaré hyperbolic disk gauge with citation stream telemetry
NAV.papers = () => {
    return (ctx, w, h, t) => {
        const a = KW.col.a, mid = h / 2, R = Math.min(h * 0.38, 12);
        const cx = 18;
        // Mini Poincaré disk glyph
        ctx.strokeStyle = rgba(a, 0.45); ctx.lineWidth = 1.2;
        ctx.beginPath(); ctx.arc(cx, mid, R, 0, TAU); ctx.stroke();
        const sweep = t * 2.2;
        ctx.strokeStyle = rgba(a, 0.9); ctx.beginPath();
        ctx.arc(cx, mid, R, sweep, sweep + 1.6); ctx.stroke();
        ctx.fillStyle = rgba(a, 1); ctx.beginPath();
        ctx.arc(cx + Math.cos(sweep) * R * 0.6, mid + Math.sin(sweep) * R * 0.6, 2, 0, TAU); ctx.fill();

        // Citation stream horizon
        const x0 = 38, x1 = w - 16;
        ctx.strokeStyle = rgba(a, 0.22); ctx.lineWidth = 1;
        ctx.beginPath(); ctx.moveTo(x0, mid); ctx.lineTo(x1, mid); ctx.stroke();
        const px = x0 + (x1 - x0) * ((t * 0.5) % 1);
        ctx.fillStyle = rgba(a, 0.95); ctx.beginPath(); ctx.arc(px, mid, 2.5, 0, TAU); ctx.fill();

        [0.25, 0.55, 0.82].forEach((frac) => {
            const bx = x0 + (x1 - x0) * frac;
            const hot = Math.abs(px - bx) < 16;
            ctx.fillStyle = rgba(a, hot ? 1 : 0.35);
            ctx.fillRect(bx - 3, mid - 4, 6, 8);
        });
    };
};

// Academic Coursework: 4-stage prerequisite pipeline [FND] → [CORE] → [HNR] → [DEG]
NAV.courses = () => {
    const labels = ["FND", "CORE", "HNR", "DEG"];
    return (ctx, w, h, t) => {
        const a = KW.col.a, mid = h / 2, n = labels.length;
        const x0 = 18, span = w - 36, gap = span / (n - 1);
        ctx.font = '700 8.5px "JetBrains Mono", ui-monospace, monospace';
        ctx.textAlign = "center"; ctx.textBaseline = "middle";

        ctx.strokeStyle = rgba(a, 0.25); ctx.lineWidth = 1;
        ctx.beginPath(); ctx.moveTo(x0, mid); ctx.lineTo(x0 + span, mid); ctx.stroke();

        const cycle = (t * 0.7) % (n - 1);
        const stage = Math.floor(cycle), frac = cycle - stage;
        const sx = x0 + stage * gap + frac * gap;
        ctx.fillStyle = rgba(a, 0.95); ctx.beginPath(); ctx.arc(sx, mid, 2.6, 0, TAU); ctx.fill();

        for (let i = 0; i < n; i++) {
            const x = x0 + i * gap;
            const active = i <= stage + (frac > 0.5 ? 1 : 0);
            ctx.fillStyle = rgba(a, active ? 0.2 : 0.08);
            ctx.strokeStyle = rgba(a, active ? 0.9 : 0.35);
            ctx.lineWidth = 1;
            ctx.fillRect(x - 14, mid - 7, 28, 14);
            ctx.strokeRect(x - 14, mid - 7, 28, 14);
            ctx.fillStyle = rgba(a, active ? 1 : 0.45);
            ctx.fillText(labels[i], x, mid);
        }
    };
};

const initNavSim = (c) => {
    const ctx = c.getContext("2d"), inst = {};
    let W = 0, Hh = 0, cur = null, prev = null, mix = 1;
    KW.fit(c, (w, h, dpr) => { W = w; Hh = h; ctx.setTransform(dpr, 0, 0, dpr, 0, 0); });
    KW.loop(c, (t, dt) => {
        ctx.clearRect(0, 0, W, Hh);
        if (W < 76) return;
        const d = document.documentElement.dataset.domain, k = NAV[d] ? d : "math";
        if (!cur) cur = k;
        else if (k !== cur) { prev = cur; cur = k; mix = 0; }
        if (mix < 1) {
            mix = Math.min(1, mix + dt * 2.5); // cross-fade over ~400ms
            if (prev) {
                ctx.save(); ctx.globalAlpha = 1 - mix;
                (inst[prev] || (inst[prev] = NAV[prev]()))(ctx, W, Hh, t, dt);
                ctx.restore();
            }
        }
        ctx.save(); ctx.globalAlpha = mix;
        (inst[cur] || (inst[cur] = NAV[cur]()))(ctx, W, Hh, t, dt);
        ctx.restore();
        navFade(ctx, W, Hh, true);
    });
};

    const navCanvas = $(".nav-live canvas");
    if (navCanvas) {
        try { initNavSim(navCanvas); } catch (e) { console.warn("Nav sim:", e); }
    }

    /* ---------- Laniakea hero overlay: parallax deep-space backdrop, projected 3D labels, and the "you are here" HUD ---------- */
    const createLaniakeaOverlay = (canvas, opts = {}) => {
        const ctx = canvas.getContext("2d", { alpha: true });
        const TAU = Math.PI * 2, reduced = !!opts.reducedMotion;
        const clamp01 = (x) => Math.min(1, Math.max(0, x));
        const sstep = (a, b, x) => { const t = clamp01((x - a) / (b - a)); return t * t * (3 - 2 * t); };
        let W = 0, H = 0, dpr = 1, dwS = 0, vwS = 0, secDwS = 0, secVwS = 0, hudAlpha = 1, lastT = 0;
        let lastSecIdx = -1, bootStart = 0;
        const labelAlphas = new Map();
        let seed = 0x5EED2026 >>> 0;
        const rnd = () => { seed = (seed + 0x6D2B79F5) >>> 0; let t = Math.imul(seed ^ (seed >>> 15), seed | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
        const stars = [];
        for (let i = 0; i < 560; i++) { const d = 0.15 + 0.85 * Math.pow(rnd(), 1.4); stars.push({ x: rnd(), y: rnd(), d, s: 0.35 + 0.95 * d * rnd(), a: 0.10 + 0.50 * rnd() * (0.4 + d), ph: rnd() * TAU, f: 0.4 + 1.8 * rnd(), c: rnd() }); }
        const bright = stars.filter((s) => s.s > 0.95).slice(0, 36);
        const acc = "255,96,64";
        const fam = '"Space Grotesk","Inter","Helvetica Neue",system-ui,sans-serif', mono = '"JetBrains Mono",ui-monospace,Menlo,monospace';
        const roundRect = (c, x, y, w, h, r) => { c.beginPath(); c.moveTo(x + r, y); c.arcTo(x + w, y, x + w, y + h, r); c.arcTo(x + w, y + h, x, y + h, r); c.arcTo(x, y + h, x, y, r); c.arcTo(x, y, x + w, y, r); c.closePath(); };
        const radial = (x, y, r, stops) => { const g = ctx.createRadialGradient(x, y, 0, x, y, r); for (const s of stops) g.addColorStop(s[0], s[1]); ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); ctx.fill(); };

        const resize = (w, h, ratio = 1) => { dpr = Math.min(w < 900 ? 1.5 : 2, ratio || 1); W = w; H = h; canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr); };

        const drawBackdrop = (t, yaw, pitch) => {
            ctx.save(); ctx.globalCompositeOperation = "lighter";
            // very faint colour depth, drifting at a different rate from the galaxy field
            const dx = -yaw * 38, dy = pitch * 24;
            radial(W * 0.64 + dx, H * 0.46 + dy, W * 0.52, [[0, "rgba(30,56,130,0.085)"], [0.6, "rgba(16,28,76,0.04)"], [1, "rgba(0,0,0,0)"]]);
            radial(W * 0.18 + dx * 0.4, H * 0.82 + dy * 0.4, W * 0.34, [[0, "rgba(70,40,120,0.05)"], [1, "rgba(0,0,0,0)"]]);
            for (const s of stars) {
                let x = ((s.x * W - yaw * s.d * 90 + t * s.d * 1.5) % W + W) % W, y = ((s.y * H + pitch * s.d * 55) % H + H) % H;
                const tw = reduced ? 1 : 0.75 + 0.25 * Math.sin(t * s.f + s.ph);
                ctx.fillStyle = s.c < 0.6 ? `rgba(214,226,255,${(s.a * tw).toFixed(3)})` : s.c < 0.85 ? `rgba(255,244,226,${(s.a * tw).toFixed(3)})` : `rgba(170,196,255,${(s.a * tw).toFixed(3)})`;
                ctx.beginPath(); ctx.arc(x, y, s.s, 0, TAU); ctx.fill();
            }
            for (const s of bright) { const x = ((s.x * W - yaw * s.d * 90) % W + W) % W, y = ((s.y * H + pitch * s.d * 55) % H + H) % H; radial(x, y, 7 * s.d + 2, [[0, `rgba(210,225,255,${0.22 * s.d})`], [1, "rgba(0,0,0,0)"]]); }
            ctx.restore();
        };

        const SECTION_HERO_META = [
            { sub: "LOCAL GROUP · MILKY WAY", locus: "● HERO PARTICLE LAUNCH POINT", coords: "RA 12h · −27°" },
            { sub: "RIEMANN ZETA CRITICAL STRIP", locus: "● NON-TRIVIAL ZERO WELLS", coords: "Re(s) = ½ · ζ(½ + iγₙ) = 0" },
            { sub: "KERR BLACK HOLE (a/M = 0.95)", locus: "● RELATIVISTIC ISCO ORBIT", coords: "r_isco = 1.94M" },
            { sub: "REVERSE-TIME DIFFUSION SDE", locus: "● ZERO-ENTROPY SCORE ATTRACTOR", coords: "∇_x log p_t(x)" },
            { sub: "ROUGH BERGOMI VOLATILITY SURFACE", locus: "● STOCHASTIC LOCAL VOLATILITY APEX", coords: "H ≈ 0.10 · η = 1.9" },
            { sub: "8-QUBIT HILBERT REGISTER", locus: "● GROVER / SHOR ORACLE PEAK", coords: "dim(ℋ) = 256" },
            { sub: "CHENCINER–MONTGOMERY CHOREOGRAPHY", locus: "● THREE-BODY PRIMARY LOCUS", coords: "T = 6.326 · E = −1.29" }
        ];

        const drawSectionEqOverlay = (simKey, tSec, cx, cy, R, vwA, dwA) => {
            const cyan = (a) => `rgba(120,220,255,${(a * vwA).toFixed(3)})`;
            const amber = (a) => `rgba(255,205,120,${(a * dwA).toFixed(3)})`;
            const arrow = (x0, y0, x1, y1, col, lw = 1.2) => {
                const ang = Math.atan2(y1 - y0, x1 - x0), hl = Math.min(8, Math.hypot(x1 - x0, y1 - y0) * 0.34);
                if (hl < 1.2) return;
                ctx.strokeStyle = col; ctx.lineWidth = lw;
                ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1);
                ctx.lineTo(x1 - Math.cos(ang - 0.5) * hl, y1 - Math.sin(ang - 0.5) * hl);
                ctx.moveTo(x1, y1);
                ctx.lineTo(x1 - Math.cos(ang + 0.5) * hl, y1 - Math.sin(ang + 0.5) * hl);
                ctx.stroke();
            };
            const ticks = (tx, ty, r0, r1, n, rot, col, lw = 1.1) => {
                ctx.strokeStyle = col; ctx.lineWidth = lw; ctx.beginPath();
                for (let i = 0; i < n; i++) {
                    const a = rot + (i / n) * TAU;
                    ctx.moveTo(tx + Math.cos(a) * r0, ty + Math.sin(a) * r0);
                    ctx.lineTo(tx + Math.cos(a) * r1, ty + Math.sin(a) * r1);
                }
                ctx.stroke();
            };
            const ring = (rx, ry, r, col, lw = 1.1) => { ctx.strokeStyle = col; ctx.lineWidth = lw; ctx.beginPath(); ctx.arc(rx, ry, r, 0, TAU); ctx.stroke(); };
            const callout = (text, x, y, alpha, tone, align = "left", dot = true) => {
                if (alpha < 0.04) return;
                ctx.save();
                ctx.globalCompositeOperation = "source-over";
                ctx.font = `500 10.5px ${mono}`;
                ctx.textBaseline = "middle";
                const tw = ctx.measureText(text).width;
                const padX = 7, boxH = 20, boxW = tw + padX * 2 + (dot ? 10 : 0);
                const rawBx = align === "center" ? x - boxW * 0.5 : (align === "right" ? x - boxW : x);
                const bx = Math.max(12, Math.min(W - boxW - 12, rawBx));
                const by = Math.max(58, Math.min(H - boxH - 18, y - boxH * 0.5));
                const midY = by + boxH * 0.5;
                ctx.fillStyle = `rgba(6, 10, 22, ${(0.78 * alpha).toFixed(3)})`;
                ctx.strokeStyle = tone === "cyan"
                    ? `rgba(120, 220, 255, ${(0.44 * alpha).toFixed(3)})`
                    : `rgba(255, 205, 120, ${(0.44 * alpha).toFixed(3)})`;
                ctx.lineWidth = 1;
                roundRect(ctx, bx, by, boxW, boxH, 5);
                ctx.fill();
                ctx.stroke();
                let tx = bx + padX;
                if (dot) {
                    ctx.fillStyle = tone === "cyan"
                        ? `rgba(110, 225, 255, ${(0.95 * alpha).toFixed(3)})`
                        : `rgba(255, 200, 105, ${(0.95 * alpha).toFixed(3)})`;
                    ctx.beginPath();
                    ctx.arc(tx + 2.5, midY, 2.5, 0, TAU);
                    ctx.fill();
                    tx += 10;
                }
                ctx.textAlign = "left";
                ctx.fillStyle = tone === "cyan"
                    ? `rgba(218, 244, 255, ${(0.94 * alpha).toFixed(3)})`
                    : `rgba(255, 236, 198, ${(0.94 * alpha).toFixed(3)})`;
                ctx.fillText(text, tx, midY);
                ctx.restore();
            };

            ctx.save();
            ctx.globalCompositeOperation = "lighter";
            ctx.lineCap = "round";

            if (simKey === "hub:domain-math") {
                const zr = (typeof window !== "undefined") && window.__ZETA_READOUT__;
                const p3 = zr && !zr.is3D && zr.proj3D ? zr.proj3D : null;
                if (p3 && p3.head && p3.head.visible) {
                    const hx = p3.head.x, hy = p3.head.y;
                    if (vwA > 0.01) {
                        // 3D surface tangent phase-flow arrows across the tilted topography
                        for (let i = 0; i < p3.flowVectors.length; i++) {
                            const fv = p3.flowVectors[i];
                            const ph = 0.55 + 0.45 * Math.sin(tSec * 2.6 - i * 0.45);
                            arrow(fv.x0, fv.y0, fv.x1, fv.y1, cyan(0.76 * ph), 1.3);
                        }
                        ring(hx, hy, 16 + 3 * Math.sin(tSec * 2.8), cyan(0.68), 1.25);
                        ticks(hx, hy, 20, 27, 8, tSec * 0.25, cyan(0.55), 1.1);
                        callout("ANALYTIC CONTINUATION · ζ(s)", p3.tealAnchor.visible ? p3.tealAnchor.x : hx - 90, p3.tealAnchor.visible ? p3.tealAnchor.y - 38 : hy - 60, vwA, "cyan", "right");
                        callout("PHASE ISOLINES · arg ζ(s)", hx, hy - 34, vwA, "cyan", "center");
                        callout("CONVERGENCE · Re(s) > 1", p3.poleAnchor.visible ? p3.poleAnchor.x + 28 : hx + 110, p3.poleAnchor.visible ? p3.poleAnchor.y + 18 : hy + 40, vwA, "cyan", "left");
                    }
                    if (dwA > 0.01) {
                        // 3D-projected dashed strip bounds Re(s) = 0, Re(s) = 1
                        ctx.setLineDash([4, 6]);
                        ctx.strokeStyle = amber(0.38); ctx.lineWidth = 1.05;
                        ctx.beginPath();
                        if (p3.stripLeft.length === 2 && p3.stripLeft[0].visible && p3.stripLeft[1].visible) {
                            ctx.moveTo(p3.stripLeft[0].x, p3.stripLeft[0].y);
                            ctx.lineTo(p3.stripLeft[1].x, p3.stripLeft[1].y);
                        }
                        if (p3.stripRight.length === 2 && p3.stripRight[0].visible && p3.stripRight[1].visible) {
                            ctx.moveTo(p3.stripRight[0].x, p3.stripRight[0].y);
                            ctx.lineTo(p3.stripRight[1].x, p3.stripRight[1].y);
                        }
                        ctx.stroke();
                        ctx.setLineDash([]);

                        // Glowing 3D-projected Critical Line Re(s) = 1/2
                        if (p3.critLine.length >= 2) {
                            ctx.strokeStyle = amber(0.78); ctx.lineWidth = 1.75;
                            ctx.beginPath();
                            let started = false;
                            for (let i = 0; i < p3.critLine.length; i++) {
                                const pt = p3.critLine[i];
                                if (!pt.visible) continue;
                                if (!started) { ctx.moveTo(pt.x, pt.y); started = true; }
                                else ctx.lineTo(pt.x, pt.y);
                            }
                            ctx.stroke();
                        }

                        // Live travelling 3D zero-funnel reticles & non-overlapping callouts
                        let lastLabelY = -999;
                        for (let i = 0; i < p3.zeros.length; i++) {
                            const z = p3.zeros[i];
                            const za = dwA * (z.alpha || 1);
                            const pulse = 1 + 0.22 * Math.sin(tSec * 3.0 - i * 0.9);
                            ring(z.x, z.y, 11 * pulse, amber(0.84 * (z.alpha || 1)), 1.3);
                            ctx.fillStyle = amber(0.95 * (z.alpha || 1));
                            ctx.beginPath(); ctx.arc(z.x, z.y, 3.0, 0, TAU); ctx.fill();
                            if (Math.abs(z.y - lastLabelY) >= 30) {
                                callout(`ζ(½ + ${z.gamma.toFixed(2)}i) = 0`, z.x + 18, z.y, za, "amber", "left", false);
                                lastLabelY = z.y;
                            }
                        }

                        const topPt = p3.critLine[p3.critLine.length - 1];
                        const botLeft = p3.stripLeft[0];
                        callout("CRITICAL LINE · Re(s) = ½", (topPt && topPt.visible) ? topPt.x : hx, (topPt && topPt.visible) ? topPt.y - 18 : 74, dwA, "amber", "center");
                        callout("CRITICAL STRIP · 0 < Re(s) < 1", (botLeft && botLeft.visible) ? botLeft.x - 10 : hx - 120, (botLeft && botLeft.visible) ? botLeft.y + 14 : H * 0.72, dwA, "amber", "right");
                    }
                }
            } else if (simKey === "hub:domain-physics") {
                const kr = (typeof window !== "undefined") && window.__KERR_READOUT__;
                const sc = kr && kr.screenCenter;
                const kx = (sc && Number.isFinite(sc.x)) ? sc.x : cx;
                const ky = (sc && Number.isFinite(sc.y)) ? sc.y : cy;
                const kR = (sc && Number.isFinite(sc.radiusPx)) ? Math.max(R, sc.radiusPx * 1.18) : R * 1.4;
                const spinVal = kr && typeof kr.spin === "number" ? kr.spin : 0.998;
                const rPlusVal = kr && typeof kr.rPlus === "number" ? kr.rPlus : 1.06;
                const rIscoVal = kr && typeof kr.rIsco === "number" ? kr.rIsco : 1.24;
                if (vwA > 0.01) {
                    ctx.setLineDash([4, 5]); ring(kx, ky, kR * 0.34, cyan(0.56), 1.2); ring(kx, ky, kR * 0.92, cyan(0.38), 1.1); ctx.setLineDash([]);
                    // Concentric Boyer-Lindquist frame-dragging velocity arrows
                    [0.36, 0.58, 0.84].forEach((f, ri) => {
                        const n = 7 + ri * 3, spd = (1.25 - ri * 0.34) * tSec, span = 0.36 - ri * 0.08, al = 0.84 - ri * 0.18;
                        for (let i = 0; i < n; i++) {
                            const a = spd + (i / n) * TAU, r = kR * f;
                            arrow(kx + Math.cos(a) * r, ky + Math.sin(a) * r, kx + Math.cos(a + span) * r, ky + Math.sin(a + span) * r, cyan(al), 1.35 - ri * 0.15);
                        }
                    });
                    // Curved geodesic infall streamlines
                    for (let i = 0; i < 6; i++) {
                        const a = (i / 6) * TAU + tSec * 0.18;
                        arrow(kx + Math.cos(a) * kR * 1.14, ky + Math.sin(a) * kR * 1.14, kx + Math.cos(a + 0.35) * kR * 0.68, ky + Math.sin(a + 0.35) * kR * 0.68, cyan(0.45), 1.1);
                    }
                    callout(`ERGOSPHERE · r_E = 2.00M`, kx, ky - kR * 0.92 - 16, vwA, "cyan", "center");
                    callout(`EVENT HORIZON · r₊ = ${rPlusVal.toFixed(2)}M`, kx + kR * 0.38, ky - kR * 0.24, vwA, "cyan", "left");
                    callout(`FRAME-DRAGGING · a/M = ${spinVal.toFixed(3)}`, kx - kR * 0.92, ky + kR * 0.56, vwA, "cyan", "right");
                }
                if (dwA > 0.01) {
                    const base = Math.PI * 0.78 + 0.10 * Math.sin(tSec * 0.8);
                    ctx.setLineDash([3, 5]); ring(kx, ky, kR * 0.44, amber(0.45), 1.1); ring(kx, ky, kR * 0.64, amber(0.36), 1.0); ctx.setLineDash([]);
                    // Approaching limb (Doppler boost g > 1)
                    [0.46, 0.64, 0.82].forEach((f, i) => {
                        ctx.strokeStyle = amber(0.82 - i * 0.18); ctx.lineWidth = 2.8 - i * 0.65;
                        ctx.beginPath(); ctx.arc(kx, ky, kR * f, base - 0.58, base + 0.58); ctx.stroke();
                    });
                    // Receding limb (redshift g < 1)
                    ctx.strokeStyle = amber(0.28); ctx.lineWidth = 1.4;
                    ctx.beginPath(); ctx.arc(kx, ky, kR * 0.64, base + Math.PI - 0.52, base + Math.PI + 0.52); ctx.stroke();
                    for (let i = 0; i < 14; i++) {
                        const a = base - 0.68 + (i / 13) * 1.36;
                        ctx.strokeStyle = amber(0.65); ctx.lineWidth = 1.1; ctx.beginPath();
                        ctx.moveTo(kx + Math.cos(a) * kR * 0.85, ky + Math.sin(a) * kR * 0.85);
                        ctx.lineTo(kx + Math.cos(a) * kR * 1.02, ky + Math.sin(a) * kR * 1.02); ctx.stroke();
                    }
                    callout(`DOPPLER BOOST · F ∝ g⁴T⁴ (g > 1)`, kx + Math.cos(base) * kR * 0.88 - 10, ky + Math.sin(base) * kR * 0.88 + 18, dwA, "amber", "right");
                    callout(`ISCO · r = ${rIscoVal.toFixed(2)}M`, kx, ky - kR * 0.48 - 14, dwA, "amber", "center");
                    callout(`RECEDING LIMB · g < 1`, kx + Math.cos(base + Math.PI) * kR * 0.68 + 12, ky + Math.sin(base + Math.PI) * kR * 0.68, dwA, "amber", "left");
                }
            } else if (simKey === "hub:domain-datascience") {
                const ds = (typeof window !== "undefined") && window.__DS_READOUT__;
                const dsCx = W * 0.60, dsCy = H * 0.50, dsR = Math.min(W, H) * 0.34;
                if (vwA > 0.01) {
                    // Full-stage 2D score vector field converging toward manifold attractors
                    const attractors = [
                        { x: dsCx, y: dsCy },
                        { x: dsCx - dsR * 0.58, y: dsCy + dsR * 0.32 },
                        { x: dsCx + dsR * 0.54, y: dsCy - dsR * 0.34 }
                    ];
                    for (let gy = 0.18; gy <= 0.84; gy += 0.16) {
                        for (let gx = 0.14; gx <= 0.90; gx += 0.12) {
                            const px = gx * W, py = gy * H;
                            let fx = 0, fy = 0;
                            for (const at of attractors) {
                                const dx = at.x - px, dy = at.y - py, d2 = dx * dx + dy * dy + 2400;
                                fx += dx / d2; fy += dy / d2;
                            }
                            const mag = Math.hypot(fx, fy) || 1;
                            const len = 18 + 10 * Math.sin(tSec * 2.4 + gx * 6 + gy * 4);
                            const ex = px + (fx / mag) * len, ey = py + (fy / mag) * len;
                            arrow(px, py, ex, ey, cyan(0.46), 1.15);
                        }
                    }
                    [0.96, 0.62, 0.30].forEach((f, ri) => {
                        for (let i = 0; i < 12; i++) {
                            const a = (i / 12) * TAU + ri * 0.26, ph = 0.42 + 0.58 * (0.5 + 0.5 * Math.sin(tSec * 3.2 - ri * 1.6 - i * 0.35));
                            arrow(dsCx + Math.cos(a) * dsR * f, dsCy + Math.sin(a) * dsR * f, dsCx + Math.cos(a) * dsR * (f - 0.24), dsCy + Math.sin(a) * dsR * (f - 0.24), cyan(0.78 * ph), 1.3);
                        }
                    });
                    callout("SCORE DRIFT · ∇ₓ log p_t(x)", dsCx, dsCy - dsR * 0.96 - 14, vwA, "cyan", "center");
                    callout(`TARGET MANIFOLD · ${((ds && ds.shapeName) || "GALAXY").toUpperCase()}`, dsCx + dsR * 0.45, dsCy + dsR * 0.55, vwA, "cyan", "left");
                    callout("REVERSE PROBABILITY FLOW", dsCx - dsR * 0.72, dsCy + dsR * 0.32, vwA, "cyan", "right");
                }
                if (dwA > 0.01) {
                    for (let i = 0; i < 3; i++) {
                        const ph = (tSec * 0.52 + i / 3) % 1;
                        ring(dsCx, dsCy, dsR * (0.20 + 0.85 * ph), amber(0.65 * (1 - ph)), 1.25);
                    }
                    ctx.setLineDash([3, 5]); ring(dsCx, dsCy, dsR * 0.65, amber(0.38), 1.0); ring(dsCx, dsCy, dsR * 1.02, amber(0.28), 1.0); ctx.setLineDash([]);
                    for (let i = 0; i < 28; i++) {
                        const a = (i / 28) * TAU + 0.14 * Math.sin(tSec * 2.6 + i * 1.7);
                        const r = dsR * (0.30 + 0.66 * (0.5 + 0.5 * Math.sin(i * 3.1 + tSec * 2.1)));
                        const px = dsCx + Math.cos(a) * r, py = dsCy + Math.sin(a) * r;
                        ctx.fillStyle = amber(0.75); ctx.beginPath(); ctx.arc(px, py, 2.0, 0, TAU); ctx.fill();
                        arrow(px, py, px + Math.cos(a + 0.8) * 14, py + Math.sin(a + 0.8) * 14, amber(0.45), 1.0);
                    }
                    const sigTxt = ds && typeof ds.sigmaT === "number" ? `σ(t) = ${ds.sigmaT.toFixed(2)}` : "σ(t)";
                    callout(`WIENER DIFFUSION · g(t) dW̄_t`, dsCx, dsCy - dsR * 0.98 - 14, dwA, "amber", "center");
                    callout(`NOISE SCHEDULE · ${sigTxt}`, dsCx + dsR * 0.55, dsCy - dsR * 0.45, dwA, "amber", "left");
                    callout("GAUSSIAN PRIOR · 𝒩(0, I)", dsCx - dsR * 0.68, dsCy + dsR * 0.52, dwA, "amber", "right");
                }
            } else if (simKey === "hub:domain-quant") {
                if (vwA > 0.01) {
                    const ph = (tSec * 0.9) % 1;
                    [0.94, 0.60].forEach((f, ri) => {
                        const w = 0.45 + 0.55 * Math.max(0, Math.sin((ph + ri * 0.45) * Math.PI));
                        for (let i = 0; i < 10; i++) {
                            const a = (i / 10) * TAU + ri * 0.31;
                            arrow(cx + Math.cos(a) * R * f, cy + Math.sin(a) * R * f, cx + Math.cos(a) * R * (f - 0.24), cy + Math.sin(a) * R * (f - 0.24), cyan(0.75 * w), 1.25);
                        }
                    });
                }
                if (dwA > 0.01) {
                    const dx = R * 0.85, dy = -R * 0.65;
                    ctx.strokeStyle = amber(0.28); ctx.lineWidth = 6; ctx.beginPath(); ctx.moveTo(cx - dx, cy - dy); ctx.lineTo(cx + dx, cy + dy); ctx.stroke();
                    ctx.strokeStyle = amber(0.85); ctx.lineWidth = 1.5; ctx.beginPath(); ctx.moveTo(cx - dx, cy - dy); ctx.lineTo(cx + dx, cy + dy); ctx.stroke();
                    const len = Math.hypot(dx, dy), nx = -dy / len * 8, ny = dx / len * 8;
                    ctx.strokeStyle = amber(0.68); ctx.lineWidth = 1.1; ctx.beginPath();
                    for (let i = -4; i <= 4; i++) {
                        const u = i / 4, px = cx + dx * u * 0.85, py = cy + dy * u * 0.85;
                        ctx.moveTo(px - nx, py - ny); ctx.lineTo(px + nx, py + ny);
                    }
                    ctx.stroke();
                }
            } else if (simKey === "hub:domain-cs") {
                if (vwA > 0.01) {
                    ctx.setLineDash([3, 5]); ring(cx, cy, R * 0.86, cyan(0.55), 1.2); ctx.setLineDash([]);
                    ring(cx, cy, R * 0.30, cyan(0.45), 1.1);
                    const pulse = 0.5 + 0.5 * Math.sin(tSec * 2.8);
                    for (let i = 0; i < 16; i++) {
                        const a = (i / 16) * TAU, isTarget = i % 8 === 2;
                        const r1 = R * (isTarget ? 0.62 + 0.36 * pulse : 0.42 + 0.08 * Math.sin(tSec * 2 + i));
                        ctx.strokeStyle = cyan(isTarget ? 0.88 : 0.38); ctx.lineWidth = isTarget ? 2.4 : 1.1;
                        ctx.beginPath(); ctx.moveTo(cx + Math.cos(a) * R * 0.32, cy + Math.sin(a) * R * 0.32);
                        ctx.lineTo(cx + Math.cos(a) * r1, cy + Math.sin(a) * r1); ctx.stroke();
                    }
                }
                if (dwA > 0.01) {
                    const r = R * 0.78;
                    for (let i = 0; i < 8; i++) {
                        const a0 = (i / 8) * TAU, a1 = ((i + 3) % 8 / 8) * TAU, ph = 0.35 + 0.65 * (0.5 + 0.5 * Math.sin(tSec * 2.4 - i * 0.7));
                        ctx.strokeStyle = amber(0.58 * ph); ctx.lineWidth = 1.2;
                        ctx.beginPath(); ctx.moveTo(cx + Math.cos(a0) * r, cy + Math.sin(a0) * r);
                        ctx.quadraticCurveTo(cx, cy, cx + Math.cos(a1) * r, cy + Math.sin(a1) * r); ctx.stroke();
                        ctx.fillStyle = amber(0.82); ctx.beginPath(); ctx.arc(cx + Math.cos(a0) * r, cy + Math.sin(a0) * r, 2.3, 0, TAU); ctx.fill();
                    }
                }
            } else if (simKey === "hub:contact") {
                const cr = (typeof window !== "undefined") && window.__CONTACT_READOUT__;
                const ex = (cr && Number.isFinite(cr.earthX)) ? cr.earthX : W * 0.60;
                const ey = (cr && Number.isFinite(cr.earthY)) ? cr.earthY : H * 0.50;
                const er = (cr && Number.isFinite(cr.earthR)) ? cr.earthR : R * 0.75;
                if (vwA > 0.01) {
                    const bx = (cr && Number.isFinite(cr.beaconX)) ? cr.beaconX : ex + er * 0.25;
                    const by = (cr && Number.isFinite(cr.beaconY)) ? cr.beaconY : ey - er * 0.15;
                    // Earth meridian/latitude wireframe arcs & sidereal spin axis
                    ctx.setLineDash([3, 5]);
                    ring(ex, ey, er * 1.08, cyan(0.42), 1.0);
                    ctx.beginPath(); ctx.ellipse(ex, ey, er * 0.98, er * 0.28, -0.41, 0, TAU); ctx.stroke();
                    ctx.beginPath(); ctx.ellipse(ex, ey, er * 0.36, er * 0.98, -0.41, 0, TAU); ctx.stroke();
                    ctx.setLineDash([]);
                    // Sidereal rotation axis vector arrow
                    const tilt = -0.41;
                    arrow(ex - Math.sin(tilt) * er * 1.25, ey + Math.cos(tilt) * er * 1.25, ex + Math.sin(tilt) * er * 1.42, ey - Math.cos(tilt) * er * 1.42, cyan(0.75), 1.35);
                    // Expanding telemetry uplink beacon waves from India coordinates
                    for (let i = 0; i < 3; i++) {
                        const ph = (tSec * 0.65 + i / 3) % 1;
                        ring(bx, by, 10 + er * 0.95 * ph, cyan(0.82 * (1 - ph)), 1.35);
                    }
                    ticks(bx, by, 12, 20, 4, tSec * 0.35, cyan(0.72), 1.1);
                    const lst = cr && typeof cr.spinDeg === "number" ? `LST ${cr.spinDeg.toFixed(1)}°` : "Ω_⊕";
                    callout("INDIA BEACON · 21.5°N, 78.5°E", bx + 18, by - 12, vwA, "cyan", "left");
                    callout(`SIDEREAL SPIN · ${lst}`, ex + Math.sin(tilt) * er * 1.44 + 10, ey - Math.cos(tilt) * er * 1.44, vwA, "cyan", "left");
                    callout("TELEMETRY UPLINK", ex - er * 1.12, ey + er * 0.72, vwA, "cyan", "right");
                }
                if (dwA > 0.01) {
                    const orbA = (cr && Number.isFinite(cr.orbitA)) ? cr.orbitA : 2.02;
                    const rho = (cr && Number.isFinite(cr.orbitRho)) ? cr.orbitRho : 42.6 * Math.PI / 180;
                    const inc = (cr && Number.isFinite(cr.orbitInc)) ? cr.orbitInc : 14 * Math.PI / 180;
                    const rx = orbA * er, ry = orbA * er * Math.sin(inc);
                    ctx.strokeStyle = amber(0.48); ctx.lineWidth = 1.2; ctx.setLineDash([4, 4]);
                    ctx.beginPath(); ctx.ellipse(ex, ey, rx, ry, rho, 0, TAU); ctx.stroke(); ctx.setLineDash([]);
                    // Perigee & apogee markers
                    const pxA = ex + Math.cos(rho) * rx, pyA = ey + Math.sin(rho) * rx;
                    const pxB = ex - Math.cos(rho) * rx, pyB = ey - Math.sin(rho) * rx;
                    ctx.fillStyle = amber(0.82);
                    ctx.beginPath(); ctx.arc(pxA, pyA, 2.8, 0, TAU); ctx.arc(pxB, pyB, 2.8, 0, TAU); ctx.fill();

                    const mx = (cr && Number.isFinite(cr.moonX)) ? cr.moonX : ex + Math.cos(rho) * rx * Math.cos(tSec * 0.7);
                    const my = (cr && Number.isFinite(cr.moonY)) ? cr.moonY : ey + Math.sin(rho) * rx * Math.cos(tSec * 0.7);
                    const mr = (cr && Number.isFinite(cr.moonR)) ? Math.max(12, cr.moonR * 1.45) : 14;
                    const pulse = 1 + 0.28 * Math.sin(tSec * 3.5);
                    ring(mx, my, mr * pulse, amber(0.82), 1.35);
                    ticks(mx, my, mr + 3, mr + 8, 4, tSec * 0.25, amber(0.72), 1.1);
                    // Tangent orbital velocity arrow at Moon
                    const mAng = (cr && typeof cr.moonAngleDeg === "number") ? (cr.moonAngleDeg * Math.PI / 180) : (tSec * 0.7);
                    const vxL = -Math.sin(mAng) * orbA * er, vyL = Math.cos(mAng) * orbA * er * Math.sin(inc);
                    const vxW = vxL * Math.cos(rho) - vyL * Math.sin(rho);
                    const vyW = vxL * Math.sin(rho) + vyL * Math.cos(rho);
                    const vMag = Math.hypot(vxW, vyW) || 1;
                    arrow(mx, my, mx + (vxW / vMag) * 44, my - (vyW / vMag) * 44, amber(0.88), 1.4);

                    const mDeg = cr && typeof cr.moonAngleDeg === "number" ? `θ = ${cr.moonAngleDeg.toFixed(1)}°` : "";
                    callout(`LUNAR ORBIT · a_☾ = 384,400 km`, ex, ey - ry * 1.25 - 24, dwA, "amber", "center");
                    callout(`ORBITAL VELOCITY · 1.02 km/s ${mDeg}`, mx + 18, my - 16, dwA, "amber", "left");
                    callout("APOGEE / PERIGEE NODES", pxB - 12, pyB + 16, dwA, "amber", "right");
                }
            }

            ctx.restore();
        };

        const drawSectionAmbientCartography = (simKey, tSec, cx, cy, R, alpha) => {
            if (alpha <= 0.015) return;
            const kScale = Math.max(0.85, Math.min(1.25, Math.min(W, H) / 860));

            const drawAmbientReticle = (rx, ry, rBase) => {
                const rInner = rBase;
                const rOuter = rBase * 1.62;
                const rot = reduced ? 0 : tSec * 0.14;
                ctx.save();
                ctx.globalCompositeOperation = "lighter";
                ctx.strokeStyle = `rgba(186,226,255,${(0.52 * alpha).toFixed(3)})`;
                ctx.lineWidth = 0.9;
                ctx.beginPath(); ctx.arc(rx, ry, rInner, 0, TAU); ctx.stroke();

                ctx.strokeStyle = `rgba(145,212,255,${(0.36 * alpha).toFixed(3)})`;
                ctx.lineWidth = 0.8;
                for (let q = 0; q < 4; q++) {
                    const a0 = rot + q * (TAU * 0.25) + 0.18;
                    ctx.beginPath(); ctx.arc(rx, ry, rOuter, a0, a0 + 0.52); ctx.stroke();
                }

                const t0 = rInner + 3 * kScale, t1 = rOuter + 4 * kScale;
                ctx.strokeStyle = `rgba(210,235,255,${(0.42 * alpha).toFixed(3)})`;
                ctx.lineWidth = 0.8;
                ctx.beginPath();
                ctx.moveTo(rx - t1, ry); ctx.lineTo(rx - t0, ry);
                ctx.moveTo(rx + t0, ry); ctx.lineTo(rx + t1, ry);
                ctx.moveTo(rx, ry - t1); ctx.lineTo(rx, ry - t0);
                ctx.moveTo(rx, ry + t0); ctx.lineTo(rx, ry + t1);
                ctx.stroke();

                if (!reduced) {
                    const ph = (tSec * 0.45) % 1;
                    const bAlpha = (1 - ph) * 0.24 * alpha;
                    const bRad = rInner + ((rOuter + 14 * kScale) - rInner) * ph;
                    ctx.strokeStyle = `rgba(185,236,255,${bAlpha.toFixed(3)})`;
                    ctx.lineWidth = 0.95;
                    ctx.beginPath(); ctx.arc(rx, ry, bRad, 0, TAU); ctx.stroke();
                }
                ctx.restore();
            };

            const drawAmbientRings = (rx, ry, radii, labels) => {
                ctx.save();
                ctx.strokeStyle = `rgba(160, 195, 245, ${(0.10 * alpha).toFixed(3)})`;
                ctx.lineWidth = 1;
                ctx.setLineDash([3, 6]);
                ctx.font = `500 ${Math.max(8, 8.5 * kScale)}px ${mono}`;
                ctx.fillStyle = `rgba(160, 195, 245, ${(0.34 * alpha).toFixed(3)})`;
                ctx.textAlign = "left";
                ctx.textBaseline = "middle";
                const arcAng = -Math.PI * 0.25;
                for (let i = 0; i < radii.length; i++) {
                    const r = radii[i];
                    if (r < 18 || r > Math.max(W, H) * 1.4) continue;
                    ctx.beginPath();
                    ctx.arc(rx, ry, r, 0, TAU);
                    ctx.stroke();
                    if (labels && labels[i]) {
                        const tx = rx + Math.cos(arcAng) * r + 4;
                        const ty = ry + Math.sin(arcAng) * r - 4;
                        if (tx >= 20 && tx < W - 56 && ty > 56 && ty < H - 24) {
                            ctx.fillText(labels[i], tx, ty);
                        }
                    }
                }
                ctx.setLineDash([]);
                ctx.restore();
            };

            const drawAmbientLandmark = (ax, ay, lx, ly, title, sub, align = "left") => {
                const clx = Math.max(24, Math.min(W - 24, lx));
                const cly = Math.max(66, Math.min(H - 64, ly));
                ctx.save();
                // Anchor dot
                ctx.fillStyle = `rgba(210, 232, 255, ${(0.62 * alpha).toFixed(3)})`;
                ctx.beginPath(); ctx.arc(ax, ay, 2.0, 0, TAU); ctx.fill();
                // Hairline leader
                ctx.strokeStyle = `rgba(186, 216, 255, ${(0.24 * alpha).toFixed(3)})`;
                ctx.lineWidth = 0.85;
                ctx.beginPath(); ctx.moveTo(ax, ay); ctx.lineTo(clx, cly); ctx.stroke();

                // Frameless tracked uppercase title + quiet mono sublabel
                const tx = align === "right" ? clx - 6 : (align === "center" ? clx : clx + 6);
                ctx.font = `600 ${Math.round(10.5 * kScale)}px ${fam}`;
                ctx.textAlign = align;
                ctx.textBaseline = sub ? "bottom" : "middle";
                ctx.fillStyle = `rgba(226, 236, 252, ${(0.60 * alpha).toFixed(3)})`;
                ctx.fillText(title, tx, sub ? cly - 1 : cly);

                if (sub) {
                    ctx.font = `500 ${Math.round(8.5 * kScale)}px ${mono}`;
                    ctx.textBaseline = "top";
                    ctx.fillStyle = `rgba(168, 196, 236, ${(0.40 * alpha).toFixed(3)})`;
                    ctx.fillText(sub, tx, cly + 2);
                }
                ctx.restore();
            };

            if (simKey === "hub:domain-physics") {
                const kr = (typeof window !== "undefined") && window.__KERR_READOUT__;
                const sc = kr && kr.screenCenter;
                const kx = (sc && Number.isFinite(sc.x)) ? sc.x : cx;
                const ky = (sc && Number.isFinite(sc.y)) ? sc.y : cy;
                const kR = (sc && Number.isFinite(sc.radiusPx)) ? Math.max(R, sc.radiusPx * 1.18) : R * 1.35;
                drawAmbientRings(kx, ky, [kR * 0.42, kR * 0.72, kR * 1.04], ["2M", "5M", "10M"]);
                drawAmbientReticle(kx, ky, Math.max(11, kR * 0.085));
                drawAmbientLandmark(kx + kR * 0.44, ky - kR * 0.56, kx + kR * 0.72, ky - kR * 0.86, "ERGOSPHERE BOUNDARY", "r_E = 2.00M · Kerr spin", "left");
                drawAmbientLandmark(kx - kR * 0.24, ky - kR * 0.36, kx - kR * 0.48, ky - kR * 0.72, "PHOTON SPHERE", "Unstable light ring", "right");
                drawAmbientLandmark(kx + kR * 0.68, ky + kR * 0.26, kx + kR * 0.94, ky + kR * 0.52, "PROGRADE ACCRETION", "Doppler-beamed plasma", "left");
            } else if (simKey === "hub:domain-math") {
                const zr = (typeof window !== "undefined") && window.__ZETA_READOUT__;
                const p3 = zr && !zr.is3D && zr.proj3D ? zr.proj3D : null;
                if (p3 && p3.head && p3.head.visible) {
                    // 3D-projected dashed critical strip rails Re(s) = 0 & Re(s) = 1
                    ctx.save();
                    ctx.strokeStyle = `rgba(160, 195, 245, ${(0.14 * alpha).toFixed(3)})`;
                    ctx.lineWidth = 1;
                    ctx.setLineDash([3, 6]);
                    ctx.beginPath();
                    if (p3.stripLeft.length === 2 && p3.stripLeft[0].visible && p3.stripLeft[1].visible) {
                        ctx.moveTo(p3.stripLeft[0].x, p3.stripLeft[0].y);
                        ctx.lineTo(p3.stripLeft[1].x, p3.stripLeft[1].y);
                    }
                    if (p3.stripRight.length === 2 && p3.stripRight[0].visible && p3.stripRight[1].visible) {
                        ctx.moveTo(p3.stripRight[0].x, p3.stripRight[0].y);
                        ctx.lineTo(p3.stripRight[1].x, p3.stripRight[1].y);
                    }
                    ctx.stroke();
                    ctx.setLineDash([]);
                    ctx.restore();

                    // Breathing observatory reticle locked onto the live 3D critical-line tracer head
                    drawAmbientReticle(p3.head.x, p3.head.y, 13 * kScale);
                    drawAmbientLandmark(p3.head.x, p3.head.y, p3.head.x + 56, p3.head.y + 42, "CRITICAL LINE", "Re(s) = ½ · live tracer", "left");
                    if (p3.tealAnchor && p3.tealAnchor.visible) {
                        drawAmbientLandmark(p3.tealAnchor.x, p3.tealAnchor.y, p3.tealAnchor.x - 42, p3.tealAnchor.y - 46, "ANALYTIC CONTINUATION", "Re(s) < ½ · phase valleys", "right");
                    }
                    if (p3.zeros && p3.zeros.length > 0) {
                        const zBest = p3.zeros[Math.floor(p3.zeros.length * 0.5)];
                        drawAmbientLandmark(zBest.x, zBest.y, zBest.x + 54, zBest.y - 38, `ZERO FUNNEL · t = ${zBest.gamma.toFixed(2)}`, "ζ(½ + it) = 0 · Hardy Z(t)", "left");
                    } else if (p3.poleAnchor && p3.poleAnchor.visible) {
                        drawAmbientLandmark(p3.poleAnchor.x, p3.poleAnchor.y, p3.poleAnchor.x + 48, p3.poleAnchor.y - 36, "DIRICHLET RIDGE", "Re(s) > ½ · convergence", "left");
                    }
                }
            } else if (simKey === "hub:domain-datascience") {
                const dsCx = W * 0.64, dsCy = H * 0.50, dsR = Math.min(W, H) * 0.32;
                drawAmbientRings(dsCx, dsCy, [dsR * 0.36, dsR * 0.68, dsR * 1.00], ["1σ", "2σ", "3σ"]);
                drawAmbientReticle(dsCx, dsCy, 13 * kScale);
                drawAmbientLandmark(dsCx + dsR * 0.28, dsCy - dsR * 0.42, dsCx + dsR * 0.56, dsCy - dsR * 0.76, "SCORE MANIFOLD", "Reverse VP-SDE · t → 0", "left");
                drawAmbientLandmark(dsCx + dsR * 0.62, dsCy + dsR * 0.22, dsCx + dsR * 0.86, dsCy + dsR * 0.48, "PROBABILITY FLOW ODE", "∇ₓ log p_t(x) trajectories", "left");
                drawAmbientLandmark(dsCx - dsR * 0.48, dsCy + dsR * 0.42, dsCx - dsR * 0.72, dsCy + dsR * 0.72, "ISOTROPIC PRIOR", "Gaussian noise 𝒩(0, I)", "right");
            } else if (simKey === "hub:contact") {
                const cr = (typeof window !== "undefined") && window.__CONTACT_READOUT__;
                const ex = (cr && Number.isFinite(cr.earthX)) ? cr.earthX : W * 0.60;
                const ey = (cr && Number.isFinite(cr.earthY)) ? cr.earthY : H * 0.50;
                const er = (cr && Number.isFinite(cr.earthR)) ? cr.earthR : R * 0.72;
                const bx = (cr && Number.isFinite(cr.beaconX)) ? cr.beaconX : ex;
                const by = (cr && Number.isFinite(cr.beaconY)) ? cr.beaconY : ey;
                const mx = (cr && Number.isFinite(cr.moonX)) ? cr.moonX : ex + er * 1.6;
                const my = (cr && Number.isFinite(cr.moonY)) ? cr.moonY : ey - er * 0.6;
                drawAmbientRings(ex, ey, [er * 1.28, er * 2.02, er * 2.75], ["1.3 R⊕", "2.0 R⊕", "2.8 R⊕"]);
                drawAmbientReticle(bx, by, 11 * kScale);
                drawAmbientLandmark(bx, by, ex + er * 1.05, ey - er * 1.15, "INDIA TELEMETRY", "21.5°N, 78.5°E · Beacon", "left");
                drawAmbientLandmark(ex - er * 0.42, ey - er * 0.92, ex - er * 0.88, ey - er * 1.32, "SIDEREAL FRAME", "Axial tilt 23.4° · Ω⊕", "right");
                drawAmbientLandmark(mx, my, Math.min(W - 140, mx + 44), Math.max(96, my - 36), "LUNAR TRANSIT", "384,400 km · 1.02 km/s", "left");
            }
        };

        const draw = (tSec, st = {}) => {
            ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, canvas.width, canvas.height);
            ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
            const dtS = lastT ? Math.min(0.05, tSec - lastT) : 0.016; lastT = tSec;
            const M = window.__LANIAKEA_MAP__;
            const curRaw = (window.__CURSOR__) || (M && M.cursor);
            const ptrYaw = (curRaw && curRaw.active && W > 0) ? (curRaw.x / W - 0.5) * 0.42 : 0;
            const ptrPitch = (curRaw && curRaw.active && H > 0) ? (curRaw.y / H - 0.5) * 0.34 : 0;
            const rawLaniakeaAlpha = st.laniakeaAlpha === undefined ? 1 : st.laniakeaAlpha;
            const isHyperspace = typeof document !== "undefined" && document.documentElement.classList.contains("hyperspace-active");
            hudAlpha += ((isHyperspace ? 0 : 1) - hudAlpha) * Math.min(1, dtS * 18);
            const laniakeaAlpha = rawLaniakeaAlpha * hudAlpha;
            const yaw = rawLaniakeaAlpha > 0.25 ? ((M && M.yaw) || ptrYaw) : ptrYaw;
            const pitch = rawLaniakeaAlpha > 0.25 ? ((M && M.pitch) || ptrPitch) : ptrPitch;
            if (rawLaniakeaAlpha <= 0.01) {
                labelAlphas.clear();
            }
            // Continuous deep-space parallax starfield across all 5 sections
            const backdropAlpha = Math.max(0.58, rawLaniakeaAlpha);
            ctx.save(); ctx.globalAlpha = backdropAlpha;
            drawBackdrop(tSec, yaw, pitch);
            ctx.restore();

            const eqObj = (typeof window !== "undefined") && window.__SECTION_EQ_MODE__;
            const eqMode = (eqObj && eqObj.sim === st.simKey && st.simKey !== "hub:intro") ? (eqObj.mode || 0) : 0;
            secDwS += ((eqMode === 1 ? 1 : 0) - secDwS) * Math.min(1, dtS * 7);
            secVwS += ((eqMode === 2 ? 1 : 0) - secVwS) * Math.min(1, dtS * 7);

            const cx = (st.hero && Number.isFinite(st.hero.x)) ? st.hero.x : W * 0.60;
            const cy = (st.hero && Number.isFinite(st.hero.y)) ? st.hero.y : H * 0.50;
            const baseR = Math.min(W, H) * 0.24;

            if (st.simKey && st.simKey !== "hub:intro" && rawLaniakeaAlpha < 0.85 && hudAlpha > 0.01) {
                const ambAlpha = (1 - rawLaniakeaAlpha) * (1 - 0.82 * Math.max(secVwS, secDwS)) * hudAlpha;
                drawSectionAmbientCartography(st.simKey, tSec, cx, cy, baseR, ambAlpha);
            }

            if ((secVwS > 0.01 || secDwS > 0.01) && hudAlpha > 0.01 && st.simKey && st.simKey !== "hub:intro") {
                drawSectionEqOverlay(st.simKey, tSec, cx, cy, baseR, secVwS * hudAlpha, secDwS * hudAlpha);
            }

            const ox = st.ox || 0, oy = st.oy || 0;
            const unitPx = (M && M.unitPx) || Math.min(W, H), aspect = (M && M.aspect) || 1.316;
            const L = unitPx * aspect, k = Math.max(0.85, Math.min(1.35, L / 900));

            const trs = st.textRects || [];
            const rectDist = (a, b) => Math.hypot(Math.max(b.x - (a.x + a.w), a.x - (b.x + b.w), 0), Math.max(b.y - (a.y + a.h), a.y - (b.y + b.h), 0));
            const segRectDist = (ax, ay, bx, by, r) => {
                const cx = r.x + r.w * 0.5, cy = r.y + r.h * 0.5;
                const vx = bx - ax, vy = by - ay, l2 = vx * vx + vy * vy;
                const t = l2 > 1 ? Math.max(0, Math.min(1, ((cx - ax) * vx + (cy - ay) * vy) / l2)) : 0;
                const px = ax + t * vx, py = ay + t * vy;
                const dx = Math.max(r.x - px, 0, px - (r.x + r.w));
                const dy = Math.max(r.y - py, 0, py - (r.y + r.h));
                return Math.hypot(dx, dy);
            };
            const isCalloutLayout = document.documentElement.dataset.layout === "callout";
            const leaderSegs = (isCalloutLayout && window.__CALLOUT_LINES__ && window.__CALLOUT_LINES__[st.sectionIndex || 0]) || [];
            const rects = [];

            // Prevent background 2D galaxy labels from overlapping any active callout cards (using cached rects)
            if (isCalloutLayout && window.__CALLOUT_RECTS__) {
                const cached = window.__CALLOUT_RECTS__[st.sectionIndex || 0];
                if (cached) {
                    for (let bi = 0; bi < cached.length; bi++) rects.push(cached[bi]);
                }
            }

            const hit = (r) => { for (const q of rects) if (!(r.x + r.w < q.x || r.x > q.x + q.w || r.y + r.h < q.y || r.y > q.y + q.h)) return true; return false; };

            // ---- Laniakea Cluster & Void Labels + Local Group Reticle (only drawn when Laniakea intro is visible)
            if (laniakeaAlpha > 0.01 && M && M.ready && M.projectUV) {
                const curRaw = M.cursor && M.cursor.active ? M.cursor : null, cur = curRaw ? { x: curRaw.x - ox, y: curRaw.y - oy } : null;
                const fmt = (x, d) => (x >= 0 ? "+" : "−") + Math.abs(x).toFixed(d);
                const modeNow = M.mode || 0;
                dwS += ((modeNow === 1 ? 1 : 0) - dwS) * Math.min(1, dtS * 6);
                vwS += ((modeNow === 2 ? 1 : 0) - vwS) * Math.min(1, dtS * 6);

                const fs = Math.max(9.5, Math.min(15, L * 0.0128)); ctx.textBaseline = "middle";
                const ins = clamp01(typeof M.insideness === "number" ? M.insideness : ((M.formation && M.formation.insideness) || 0));

                // Local Group ("You Are Here") hairline astrophysical reticle + default label + distance scale rings
                const lgPt = (M.localGroup && Number.isFinite(M.localGroup.x))
                    ? M.localGroup
                    : (M.LG ? M.projectUV(M.LG[0], M.LG[1], 0) : null);
                if (lgPt) {
                    const lx = lgPt.x - ox, ly = lgPt.y - oy;
                    if (lx >= -40 && lx <= W + 40 && ly >= -40 && ly <= H + 40) {
                        // Cosmological distance scale rings (100 / 200 / 300 Mly) centred on Local Group
                        ctx.save();
                        const mlyH = M.mlyH || 320;
                        const arcAng = -Math.PI * 0.25;
                        ctx.strokeStyle = `rgba(160, 195, 245, ${(0.10 * laniakeaAlpha).toFixed(3)})`;
                        ctx.lineWidth = 1;
                        ctx.setLineDash([3, 6]);
                        ctx.font = `500 ${Math.max(8, 8.5 * k)}px ${mono}`;
                        ctx.fillStyle = `rgba(160, 195, 245, ${(0.34 * laniakeaAlpha).toFixed(3)})`;
                        ctx.textAlign = "left";
                        ctx.textBaseline = "middle";
                        for (const mly of [100, 200, 300]) {
                            const rMly = (mly / mlyH) * unitPx;
                            if (rMly < 16 || rMly > Math.max(W, H) * 1.4) continue;
                            ctx.beginPath();
                            ctx.arc(lx, ly, rMly, 0, TAU);
                            ctx.stroke();
                            const tx = lx + Math.cos(arcAng) * rMly + 4;
                            const ty = ly + Math.sin(arcAng) * rMly - 4;
                            if (tx >= 24 && tx < W - 48 && ty > 12 && ty < H - 12) {
                                ctx.fillText(`${mly} Mly`, tx, ty);
                            }
                        }
                        ctx.setLineDash([]);
                        ctx.restore();

                        const lockPulse = reduced ? 0 : (0.5 + 0.5 * Math.sin(tSec * 5.2));
                        const rInner = (14.0 - 2.4 * ins) * k;
                        const rOuter = (23.0 - 4.8 * ins) * k;
                        const retAlpha = (0.68 + 0.30 * ins) * laniakeaAlpha;
                        const rot = reduced ? 0 : (tSec * (0.14 + 0.95 * ins));

                        ctx.save();
                        ctx.globalCompositeOperation = "lighter";
                        ctx.strokeStyle = `rgba(186,226,255,${retAlpha.toFixed(3)})`;
                        ctx.lineWidth = 0.95 + 0.45 * ins;
                        ctx.beginPath(); ctx.arc(lx, ly, rInner, 0, TAU); ctx.stroke();

                        // 4 hairline segmented locking arcs
                        ctx.strokeStyle = `rgba(145,212,255,${((0.46 + 0.46 * ins) * laniakeaAlpha).toFixed(3)})`;
                        ctx.lineWidth = 0.85 + 0.35 * ins;
                        for (let q = 0; q < 4; q++) {
                            const a0 = rot + q * (TAU * 0.25) + 0.18;
                            ctx.beginPath(); ctx.arc(lx, ly, rOuter, a0, a0 + 0.52); ctx.stroke();
                        }

                        // 4 cardinal hairline crosshair ticks
                        const t0 = rInner + 3 * k, t1 = rOuter + 4.5 * k;
                        ctx.strokeStyle = `rgba(210,235,255,${((0.52 + 0.42 * ins) * laniakeaAlpha).toFixed(3)})`;
                        ctx.lineWidth = 0.85;
                        ctx.beginPath();
                        ctx.moveTo(lx - t1, ly); ctx.lineTo(lx - t0, ly);
                        ctx.moveTo(lx + t0, ly); ctx.lineTo(lx + t1, ly);
                        ctx.moveTo(lx, ly - t1); ctx.lineTo(lx, ly - t0);
                        ctx.moveTo(lx, ly + t0); ctx.lineTo(lx, ly + t1);
                        ctx.stroke();

                        // Subtle continuous breathing pulse ring even at rest
                        if (!reduced) {
                            const ph = (tSec * 0.45) % 1;
                            const bAlpha = (1 - ph) * (0.28 + 0.42 * ins) * laniakeaAlpha;
                            const bRad = rInner + ((rOuter + 14 * k) - rInner) * ph;
                            ctx.strokeStyle = `rgba(185,236,255,${bAlpha.toFixed(3)})`;
                            ctx.lineWidth = 1.0;
                            ctx.beginPath(); ctx.arc(lx, ly, bRad, 0, TAU); ctx.stroke();
                        }

                        // Smooth expanding lock pulse as insideness climbs during pre-warp centering
                        if (ins > 0.02 && !reduced) {
                            const ph = (tSec * 1.15) % 1;
                            const pAlpha = (1 - ph) * ins * (0.55 + 0.25 * lockPulse) * laniakeaAlpha;
                            ctx.strokeStyle = `rgba(165,228,255,${pAlpha.toFixed(3)})`;
                            ctx.lineWidth = 1.0;
                            ctx.beginPath(); ctx.arc(lx, ly, rInner + 26 * k * ph, 0, TAU); ctx.stroke();
                        }
                        ctx.restore();

                        // Always-visible "Local Group" label paired with the reticle
                        const lgTy = ly - 3 * k;
                        const lgFont = `500 ${fs * 0.98}px ${fam}`;
                        ctx.save();
                        ctx.shadowColor = "rgba(0,0,0,0.92)"; ctx.shadowBlur = W < 760 ? 0 : 5;
                        ctx.font = lgFont;
                        const lgW = Math.max(ctx.measureText("Local Group").width, 74 * k);
                        const lgTx = Math.max(24, Math.min(W - lgW - 24, lx + rOuter + 8 * k));
                        rects.push({ x: lgTx - 4, y: lgTy - fs * 0.7, w: lgW + 8, h: fs * 2.15 });
                        ctx.globalAlpha = Math.min(1, (0.90 + 0.10 * ins) * laniakeaAlpha);
                        ctx.textAlign = "left";
                        ctx.fillStyle = "rgba(224,242,255,0.96)";
                        ctx.fillText("Local Group", lgTx, lgTy);
                        ctx.font = `600 8.5px ${mono}`;
                        ctx.fillStyle = "rgba(165, 224, 255, 0.85)";
                        ctx.fillText(ins > 0.12 ? "LOCKED · MILKY WAY" : "YOU ARE HERE", lgTx, lgTy + fs * 0.94);
                        ctx.restore();
                    }
                }

                const MAJOR = new Set(["Virgo Cluster", "Centaurus Cluster", "Hydra Cluster", "Fornax Cluster", "Pavo Cluster", "Pegasus Cluster", "Antlia Cluster", "Cancer Cluster"]);
                const SUPER_ANCHORS = {
                    "VIRGO|SUPERCLUSTER": "Virgo Cluster",
                    "CENTAURUS|SUPERCLUSTER": "Centaurus Cluster",
                    "HYDRA|SUPERCLUSTER": "Hydra Cluster",
                    "PAVO-INDUS|SUPERCLUSTER": "Pavo Cluster",
                    "SOUTHERN|SUPERCLUSTER": "Fornax Cluster"
                };
                const NODES = ["Virgo Cluster", "Centaurus Cluster", "Hydra Cluster"], byName = {}; M.labels.forEach((l) => { byName[l[1]] = l; });
                const rank = (l) => l[0] === "super" ? 0 : l[0] === "grp" ? (MAJOR.has(l[1]) ? 1 : 2) : l[0] === "void" ? 3 : 9;
                const order = M.labels.map((l, i) => i).sort((a, b) => rank(M.labels[a]) - rank(M.labels[b]));
                const revealR = 180;
                const fadeRate = reduced ? 1 : Math.min(1, dtS * 9);
                ctx.save(); ctx.shadowColor = "rgba(0,0,0,0.9)"; ctx.shadowBlur = W < 760 ? 0 : 5;
                for (const idx of order) {
                    const l = M.labels[idx], kind = l[0], name = l[1], suf = l[2], u0 = l[3], v = l[4], u1 = l[5];
                    if (kind === "lg") continue;
                    let targetA = 0, x = 0, y = 0, f = fs, parts = null, labelW = 0, labelH = 0;
                    const p = M.projectUV(kind === "grp" ? u0 : (u0 + u1) / 2, v, 0.02);
                    if (p) {
                        x = p.x - ox; y = p.y - oy;
                        if (x >= -40 && x <= W + 40 && y >= (isCalloutLayout ? 78 : 10) && y <= H - (isCalloutLayout ? 68 : 10)) {
                            const isNode = NODES.indexOf(name) >= 0;
                            let vis = 1;
                            if (kind === "grp" || kind === "void") {
                                vis = cur ? sstep(revealR, 65, Math.hypot(x - cur.x, y - cur.y)) : 0;
                                if (isNode && dwS > 0.02) vis = Math.max(vis, dwS);
                            }
                            if (vis >= 0.03) {
                                const depth = clamp01((p.z + 0.32) / 0.64);
                                f = fs * (0.94 + 0.12 * depth) * (kind === "grp" && !MAJOR.has(name) ? 0.94 : 1);
                                const rawContrast = (0.28 + 0.72 * M.vig((u0 + u1) / 2, v)) * (0.62 + 0.38 * depth);
                                const baseContrast = kind === "grp" ? Math.max(0.78, rawContrast) : kind === "void" ? Math.max(0.68, rawContrast) : rawContrast;
                                let a = baseContrast * vis * laniakeaAlpha;
                                if (dwS > 0.001) a *= kind === "void" ? 1 - 0.8 * dwS : isNode ? 1 + 0.25 * dwS : 1 - 0.65 * dwS;
                                let w;
                                if (kind === "super") { parts = name.split("|"); ctx.font = `400 ${f * 1.05}px ${fam}`; w = Math.max(...parts.map((t) => ctx.measureText(t).width)); }
                                else if (kind === "void") { ctx.font = `italic 300 ${f * 1.02}px ${fam}`; w = ctx.measureText(name).width; }
                                else {
                                    ctx.font = `400 ${f}px ${fam}`;
                                    w = ctx.measureText(name).width;
                                    if (suf) { ctx.font = `400 ${f * 0.62}px ${fam}`; w += ctx.measureText(" " + suf + "MLY").width; }
                                }
                                const hh = parts ? parts.length * f * 1.2 : f * 1.3;
                                labelW = w; labelH = hh;
                                const padX = (kind === "grp" || kind === "void") ? 4 : 0;
                                const padY = (kind === "grp" || kind === "void") ? 2 : 0;
                                const minX = 24 + padX + (kind === "grp" ? 0 : w * 0.5);
                                const maxX = Math.max(minX, W - 24 - padX - (kind === "grp" ? w : w * 0.5));
                                x = Math.max(minX, Math.min(maxX, x));
                                const r = { x: (kind === "grp" ? x : x - w / 2) - padX, y: y - hh / 2 - padY, w: w + padX * 2, h: hh + padY * 2 };
                                let near = 1; for (const tr of trs) near = Math.min(near, sstep(0, 46, rectDist(r, tr)));
                                // Dim galaxy-name labels when a callout leader line crosses over them
                                for (const seg of leaderSegs) {
                                    const dSeg = segRectDist(seg[0], seg[1], seg[2], seg[3], r);
                                    if (dSeg < 22) near = Math.min(near, 0.22 + 0.78 * (dSeg / 22));
                                }
                                a *= near;
                                if (a >= 0.05 && !hit(r)) {
                                    rects.push(r);
                                    targetA = Math.min(1, a);
                                }
                            }
                        }
                    }
                    const prevA = labelAlphas.get(idx) || 0;
                    const labelAlpha = prevA + (targetA - prevA) * fadeRate;
                    labelAlphas.set(idx, labelAlpha);
                    if (labelAlpha < 0.02 || !p) continue;
                    ctx.globalAlpha = Math.min(1, labelAlpha);
                    if (kind === "super") {
                        const lines = Array.isArray(parts) ? parts : name.split("|");
                        ctx.font = `400 ${f * 1.05}px ${fam}`;
                        const sw = labelW || Math.max(...lines.map((t) => ctx.measureText(t).width));
                        const sh = labelH || lines.length * f * 1.2;
                        x = Math.max(24 + sw * 0.5, Math.min(W - 24 - sw * 0.5, x));
                        const anchorName = SUPER_ANCHORS[name];
                        const anchorL = anchorName && byName[anchorName];
                        const ap = anchorL ? M.projectUV(anchorL[3], anchorL[4], 0.02) : null;
                        if (ap) {
                            const ax = ap.x - ox, ay = ap.y - oy;
                            const dx = ax - x, dy = ay - y, dist = Math.hypot(dx, dy);
                            ctx.save();
                            ctx.shadowBlur = 0;
                            if (dist > 14) {
                                const hw = sw * 0.5 + 5, hh = sh * 0.5 + 3;
                                const tExit = Math.min(Math.abs(dx) > 1e-3 ? hw / Math.abs(dx) : 1e9, Math.abs(dy) > 1e-3 ? hh / Math.abs(dy) : 1e9);
                                const frac = Math.min(0.85, tExit);
                                const sx = x + dx * frac, sy = y + dy * frac;
                                if (Math.hypot(ax - sx, ay - sy) > 4) {
                                    ctx.strokeStyle = "rgba(205, 228, 255, 0.34)";
                                    ctx.lineWidth = 1;
                                    ctx.beginPath();
                                    ctx.moveTo(sx, sy);
                                    ctx.lineTo(ax, ay);
                                    ctx.stroke();
                                }
                            }
                            ctx.fillStyle = "rgba(205, 228, 255, 0.85)";
                            ctx.beginPath();
                            ctx.arc(ax, ay, 2.5, 0, TAU);
                            ctx.fill();
                            ctx.restore();
                        }
                        ctx.textAlign = "center";
                        ctx.fillStyle = "rgba(255,255,255,0.94)";
                        lines.forEach((t, i) => ctx.fillText(t, x, y + (i - (lines.length - 1) / 2) * f * 1.2));
                    } else if (kind === "void") {
                        ctx.font = `italic 300 ${f * 1.02}px ${fam}`;
                        const vw = labelW || ctx.measureText(name).width;
                        const vh = labelH || f * 1.3;
                        x = Math.max(28 + vw * 0.5, Math.min(W - 28 - vw * 0.5, x));
                        ctx.save();
                        ctx.shadowBlur = 0;
                        ctx.fillStyle = "rgba(6, 10, 20, 0.66)";
                        roundRect(ctx, x - vw / 2 - 4, y - vh / 2 - 2, vw + 8, vh + 4, 4);
                        ctx.fill();
                        ctx.restore();
                        ctx.save();
                        ctx.shadowColor = "rgba(0,0,0,0.9)";
                        ctx.shadowBlur = W < 760 ? 2 : 4;
                        ctx.textAlign = "center";
                        ctx.fillStyle = "rgba(198,218,248,0.80)";
                        ctx.fillText(name, x, y);
                        ctx.restore();
                    } else {
                        ctx.font = `400 ${f}px ${fam}`;
                        const tw = ctx.measureText(name).width;
                        let totalW = tw;
                        if (suf) { ctx.font = `400 ${f * 0.62}px ${fam}`; totalW += ctx.measureText(" " + suf + "MLY").width; }
                        const gh = labelH || f * 1.3;
                        x = Math.max(28, Math.min(W - 28 - totalW, x));
                        ctx.save();
                        ctx.shadowBlur = 0;
                        ctx.fillStyle = "rgba(6, 10, 20, 0.66)";
                        roundRect(ctx, x - 4, y - gh / 2 - 2, totalW + 8, gh + 4, 4);
                        ctx.fill();
                        ctx.restore();
                        ctx.save();
                        ctx.shadowColor = "rgba(0,0,0,0.9)";
                        ctx.shadowBlur = W < 760 ? 2 : 4;
                        ctx.textAlign = "left";
                        ctx.font = `400 ${f}px ${fam}`;
                        ctx.fillStyle = "rgba(235,244,255,0.94)";
                        ctx.fillText(name, x, y);
                        if (suf) {
                            ctx.font = `400 ${f * 0.62}px ${fam}`;
                            ctx.fillStyle = "rgba(176,132,255,0.96)";
                            ctx.fillText(" " + suf + "MLY", x + tw, y + f * 0.08);
                        }
                        ctx.restore();
                    }
                }
                ctx.restore(); ctx.globalAlpha = 1;

                if (dwS > 0.01) {
                    ctx.save(); ctx.globalCompositeOperation = "lighter"; ctx.lineWidth = 1.2;
                    for (const n of NODES) {
                        const l = byName[n]; if (!l) continue; const p = M.projectUV(l[3] - 0.011, l[4], 0.02); if (!p) continue;
                        const x = p.x - ox, y = p.y - oy;
                        for (let i = 0; i < 2; i++) { const ph = ((tSec * 0.8 + i * 0.5) % 1); ctx.strokeStyle = `rgba(255,205,130,${(0.55 * (1 - ph) * dwS * laniakeaAlpha).toFixed(3)})`; ctx.beginPath(); ctx.arc(x, y, (10 + 34 * ph) * k, 0, TAU); ctx.stroke(); }
                        ctx.fillStyle = `rgba(255,225,170,${(0.85 * dwS * laniakeaAlpha).toFixed(3)})`; ctx.font = `600 ${Math.max(9, 9.5 * k)}px ${mono}`; ctx.textAlign = "left"; ctx.fillText("δ " + fmt(M.densityAt(l[3] - 0.011, l[4]), 1), x + 16 * k, y - 16 * k);
                    }
                    ctx.restore();
                }
                if (vwS > 0.01) {
                    ctx.save(); ctx.globalCompositeOperation = "lighter"; ctx.lineCap = "round";
                    for (let gy = 0; gy < 10; gy++) for (let gx = 0; gx < 17; gx++) {
                        const u = 0.14 + gx * 0.052, v = 0.09 + gy * 0.085; if (M.vig(u, v) < 0.3) continue;
                        const vel = M.velocityAt(u, v); if (vel.mag < 25) continue;
                        const du = vel.vx / vel.mag * 0.022 / M.aspect, dv = vel.vy / vel.mag * 0.022, p = M.projectUV(u, v, 0.01), q = M.projectUV(u + du, v + dv, 0.01); if (!p || !q) continue;
                        const ax = p.x - ox, ay = p.y - oy, bx = q.x - ox, by = q.y - oy, ang = Math.atan2(by - ay, bx - ax), len = Math.hypot(bx - ax, by - ay);
                        const sp = Math.min(1, vel.mag / 700), ph = (tSec * 1.4 - u * 3) % 1, al = vwS * (0.18 + 0.55 * sp) * (0.6 + 0.4 * Math.sin(ph * TAU)) * laniakeaAlpha;
                        ctx.strokeStyle = `rgba(150,205,255,${al.toFixed(3)})`; ctx.lineWidth = 1.1; ctx.beginPath(); ctx.moveTo(ax, ay); ctx.lineTo(bx, by); ctx.lineTo(bx - Math.cos(ang - 0.5) * len * 0.3, by - Math.sin(ang - 0.5) * len * 0.3); ctx.moveTo(bx, by); ctx.lineTo(bx - Math.cos(ang + 0.5) * len * 0.3, by - Math.sin(ang + 0.5) * len * 0.3); ctx.stroke();
                    }
                    ctx.restore();
                }
            }

            // Shared cursor-lens overlay ring synced with LaniakeaFormation's live Schwarzschild lensPx (54 -> ~125px on press/hold)
            const C = (typeof window !== "undefined") && (window.__CURSOR__ || (M && M.cursor));
            const hasLiveLens = laniakeaAlpha > 0.01 && M && typeof M.lensPx === "number" && M.lensPx > 0;
            const lensVisible = !!(C && C.active && (C.down || (hasLiveLens && M.lensPx > 55.5)));
            if (lensVisible && (!isCalloutLayout || (C.x > 110 && C.x < W - 110 && C.y > 96 && C.y < H - 80))) {
                const str = typeof C.strength === "number" ? C.strength : (C.down ? 2.2 : 0.38);
                const lx = C.x - ox, ly = C.y - oy;
                const r = hasLiveLens ? M.lensPx : 54 * (0.78 + 0.58 * str);
                const ramp = hasLiveLens ? clamp01((r - 54) / 71) : clamp01((str - 0.38) / 1.82);
                const releaseFade = C.down ? 1 : clamp01((r - 54.5) / 14);
                const ringA = Math.min(0.88, (0.28 + 0.52 * ramp)) * releaseFade;
                ctx.save(); ctx.globalCompositeOperation = "lighter";
                ctx.strokeStyle = `rgba(190,215,255,${ringA.toFixed(3)})`;
                ctx.lineWidth = 1 + 0.35 * ramp;
                ctx.beginPath(); ctx.arc(lx, ly, r, 0, TAU); ctx.stroke();
                ctx.setLineDash([2, 5]); ctx.beginPath(); ctx.arc(lx, ly, r * 1.55, 0, TAU); ctx.stroke(); ctx.setLineDash([]);
                if (isCalloutLayout) {
                    ctx.fillStyle = `rgba(190,215,255,${(Math.min(0.95, 0.38 + 0.45 * ramp) * releaseFade).toFixed(3)})`;
                    ctx.font = `500 8px ${mono}`;
                    ctx.textAlign = "center";
                    ctx.fillText("LENS · θ_E", Math.max(36, Math.min(W - 36, lx)), ly - r - 6);
                }
                ctx.restore();
            }

            ctx.restore();
        };
        return { resize, draw };
    };

    /* ---------- Interactive Two-Chip Section Equation HUDs (below section heading on all 7 sections) ---------- */
    const SECTION_EQ_SPECS = {
        "hub:intro": {
            kicker: "01 // PECULIAR VELOCITY",
            chip1: `<i><b>v</b><sub>p</sub></i>(<b>r</b>)`,
            chip1Tex: `\\boldsymbol{v}_p(\\mathbf{r})`,
            chip1Title: "Peculiar velocity infall flow",
            op: ` = −(<i>H</i><sub>0</sub><i>f</i> / 4π) ∫ `,
            opTex: `= -\\tfrac{H_0 f}{4\\pi}\\!\\int`,
            chip2: `<i>δ<sub>m</sub></i>(<b>r</b>′)`,
            chip2Tex: `\\delta_m(\\mathbf{r}')`,
            chip2Title: "Over-density cluster nodes",
            tail: ` · (<b>r</b> − <b>r</b>′) / |<b>r</b> − <b>r</b>′|<sup>2</sup> d<sup>2</sup><i>r</i>′`,
            tailTex: `\\cdot\\,\\tfrac{\\mathbf{r}-\\mathbf{r}'}{|\\mathbf{r}-\\mathbf{r}'|^2}\\,\\mathrm{d}^2r'`,
            readout: `δ = −0.87 · |vₚ| = 264 km/s`,
            legend: `<div class="kw-eq-legend"><span><i class="kw-leg-dot kw-leg-amber"></i>Infall / Overdensity</span><span><i class="kw-leg-dot kw-leg-blue"></i>Receding / Voids</span></div>`
        },
        "hub:domain-math": {
            kicker: "03 // RIEMANN ZETA",
            chip1: `<i>ζ</i>(<i>s</i>) = Σ <i>n</i><sup>−<i>s</i></sup>`,
            chip1Tex: `\\zeta(s) = \\sum_{n=1}^{\\infty} n^{-s}`,
            chip1Title: "Riemann zeta analytic continuation & phase isolines",
            op: ` ,   `,
            opTex: `,\\quad`,
            chip2: `Re(<i>s</i>) = ½`,
            chip2Tex: `\\operatorname{Re}(s) = \\tfrac{1}{2}`,
            chip2Title: "Critical line & non-trivial zero wells",
            tail: ``,
            tailTex: ``,
            readout: `w(t) = ζ(½ + it) · t = 4.00 · Z(t) = —`,
            legend: `<div class="kw-eq-legend kw-eq-legend--math"><span><i class="kw-leg-dot kw-leg-teal"></i>Phase flow · Re(s) &lt; ½</span><span class="kw-leg-sep" aria-hidden="true">·</span><span><i class="kw-leg-dot kw-leg-cream-gold"></i>Critical line · Zeros</span></div>`
        },
        "hub:domain-physics": {
            kicker: "02 // KERR SPACETIME",
            chip1: `d<i>s</i><sup>2</sup> = −(1 − 2<i>Mr</i>/<i>Σ</i>)d<i>t</i><sup>2</sup>`,
            chip1Tex: `\\mathrm{d}s^2_{\\mathrm{Kerr}} = -\\!\\left(1-\\tfrac{2Mr}{\\Sigma}\\right)\\mathrm{d}t^2`,
            chip1Title: "Kerr metric & frame-dragging geodesics",
            op: ` ,   `,
            opTex: `,\\quad`,
            chip2: `<i>F</i>(<i>r</i>) ∝ <i>g</i><sup>4</sup> <i>T</i><sub>eff</sub><sup>4</sup>`,
            chip2Tex: `F(r) \\propto g^4 T_{\\mathrm{eff}}^4`,
            chip2Title: "Novikov–Thorne relativistic Doppler flux",
            tail: ``,
            tailTex: ``,
            readout: `a/M = 0.998 · r₊ = 1.06M · r_ISCO = 1.24M`,
            legend: `<div class="kw-eq-legend"><span><i class="kw-leg-dot kw-leg-cyan"></i>Frame-dragging / Geodesics</span><span><i class="kw-leg-dot kw-leg-amber"></i>Doppler flux / ISCO</span></div>`
        },
        "hub:domain-datascience": {
            kicker: "04 // REVERSE VP-SDE",
            chip1: `d<b>x</b> = [<b>f</b> − <i>g</i><sup>2</sup>∇<sub><b>x</b></sub> log <i>p<sub>t</sub></i>]d<i>t</i>`,
            chip1Tex: `\\mathrm{d}\\mathbf{x} = \\bigl[\\mathbf{f} - g^2\\nabla_{\\mathbf{x}}\\!\\log p_t\\bigr]\\mathrm{d}t`,
            chip1Title: "Reverse-time probability flow & score drift",
            op: ` + `,
            opTex: `+`,
            chip2: `<i>g</i>(<i>t</i>) d<b>W̄</b><sub><i>t</i></sub>`,
            chip2Tex: `g(t)\\,\\mathrm{d}\\bar{\\mathbf{W}}_t`,
            chip2Title: "Reverse-time Wiener stochastic diffusion",
            tail: ``,
            tailTex: ``,
            readout: `t = 0.45 · α(t) = 0.89 · σ(t) = 0.45 · Spiral Galaxy`,
            legend: `<div class="kw-eq-legend"><span><i class="kw-leg-dot kw-leg-cyan"></i>Score drift ∇log p_t</span><span><i class="kw-leg-dot kw-leg-amber"></i>Wiener diffusion σ(t)</span></div>`
        },
        "hub:domain-quant": {
            kicker: "QUANT // BINOMIAL LATTICE",
            chip1: `<i>V</i><sub><i>i,j</i></sub><sup><i>n</i></sup> = max(<i>Φ</i>, <i>e</i><sup>−<i>rΔt</i></sup> 𝔼<sup>ℚ</sup>[<i>V</i><sup><i>n</i>+1</sup>])`,
            chip1Tex: `V_{i,j}^{n} = \\max\\!\\left(\\Phi,\\, e^{-r\\Delta t}\\,\\mathbb{E}^{\\mathbb{Q}}[V^{n+1}]\\right)`,
            chip1Title: "Risk-neutral backward-induction lattice expectation",
            op: ` ,   `,
            opTex: `,\\quad`,
            chip2: `<i>Δ<sub>k</sub></i> = ∂<i>V</i> / ∂<i>S<sub>k</sub></i>`,
            chip2Tex: `\\Delta_k = \\tfrac{\\partial V}{\\partial S_k}`,
            chip2Title: "Bivariate Delta sensitivity & early-exercise seam",
            tail: ``,
            tailTex: ``,
            readout: `3D Binomial Crystal · Backward induction · Early-exercise seam`
        },
        "hub:domain-cs": {
            kicker: "CS // QUANTUM REGISTER",
            chip1: `<i>G</i>|<i>ψ</i>⟩ = (2|<i>ψ</i>⟩⟨<i>ψ</i>| − <i>I</i>)<i>O<sub>ω</sub></i>|<i>ψ</i>⟩`,
            chip1Tex: `G|\\psi\\rangle = (2|\\psi\\rangle\\langle\\psi| - I)O_{\\omega}|\\psi\\rangle`,
            chip1Title: "Grover amplitude amplification diffusion operator",
            op: ` ,   `,
            opTex: `,\\quad`,
            chip2: `QFT<sub>2<sup><i>n</i></sup></sub> |<i>x</i>, <i>a<sup>x</sup></i> mod 15⟩`,
            chip2Tex: `\\mathrm{QFT}_{2^n}|x,\\, a^x\\bmod 15\\rangle`,
            chip2Title: "Shor modular exponentiation & quantum Fourier transform",
            tail: ``,
            tailTex: ``,
            readout: `8-Qubit Register (N = 256) · Grover amplification · Shor mod 15`
        },
        "hub:contact": {
            kicker: "05 // ORBITAL KINEMATICS",
            chip1: `<b>r</b><sub>⊕</sub>(<i>t</i>) = <i>R<sub>z</sub></i>(<i>Ω</i><sub>⊕</sub><i>t</i>) <b>r̂</b>`,
            chip1Tex: `\\mathbf{r}_{\\oplus}(t) = R_z(\\Omega_{\\oplus}t)\\,\\hat{\\mathbf{r}}`,
            chip1Title: "Sidereal terrestrial rotation & India beacon",
            op: ` + `,
            opTex: `+`,
            chip2: `<b>r</b><sub>☾</sub>(<i>t</i>) = <i>a</i><sub>☾</sub> <i>R</i><sub>orb</sub>(<i>ω</i><sub>☾</sub><i>t</i>)`,
            chip2Tex: `\\mathbf{r}_{\\text{☾}}(t) = a_{\\text{☾}} R_{\\mathrm{orb}}(\\omega_{\\text{☾}} t)`,
            chip2Title: "Lunar orbital transit kinematics",
            tail: ``,
            tailTex: ``,
            readout: `21.5°N, 78.5°E · LST 0.0° · Lunar θ = 0.0°`,
            legend: `<div class="kw-eq-legend"><span><i class="kw-leg-dot kw-leg-cyan"></i>Sidereal beacon / Rotation</span><span><i class="kw-leg-dot kw-leg-amber"></i>Lunar transit / Orbit</span></div>`
        }
    };

    let introEqReadoutBound = false;
    let liveEqReadoutsBound = false;
    let eqGlobalBound = false;
    const initSectionEquationHuds = () => {
        window.__SECTION_EQ_MODE__ = window.__SECTION_EQ_MODE__ || { sim: "hub:intro", mode: 0 };
        const isHubPage = Boolean(D && D.dataset && D.dataset.page === "hub");
        const secs = document.querySelectorAll(".snap-section");

        const clearAllEqFocus = (exceptHud) => {
            document.querySelectorAll(".kw-eq-hud").forEach((h) => {
                if (exceptHud && h === exceptHud) return;
                if (typeof h._clearPin === "function") {
                    h._clearPin();
                } else {
                    h.querySelectorAll(".kw-eq-chip.is-active, .kw-eq-chip.is-pinned").forEach((c) => {
                        c.classList.remove("is-active", "is-pinned");
                        c.setAttribute("aria-pressed", "false");
                    });
                    const parentSec = h.closest(".snap-section");
                    if (parentSec) parentSec.classList.remove("is-eq-focus");
                }
            });
            if (!exceptHud) {
                const curSim = (window.__SECTION_EQ_MODE__ && window.__SECTION_EQ_MODE__.sim) || "hub:intro";
                window.__SECTION_EQ_MODE__ = { sim: curSim, mode: 0 };
                if (window.__LANIAKEA_MAP__) window.__LANIAKEA_MAP__.mode = 0;
                document.querySelectorAll(".kerr-coord-tag, .rz-coord-tag, .kw-stage-probe").forEach((el) => {
                    el.style.opacity = "0";
                });
            }
        };

        if (!eqGlobalBound) {
            eqGlobalBound = true;
            window.__CLEAR_SECTION_EQ__ = () => clearAllEqFocus(null);
            document.addEventListener("keydown", (e) => {
                if (e.key === "Escape") clearAllEqFocus(null);
            });
            document.addEventListener("pointerdown", (e) => {
                if (!e.target || !e.target.closest || !e.target.closest(".kw-eq-hud")) {
                    const hasPinned = document.querySelector(".kw-eq-chip.is-pinned");
                    if (hasPinned) clearAllEqFocus(null);
                }
            });
        }

        secs.forEach((sec) => {
            if (sec.classList.contains("home-clean") && !isHubPage) return;
            const simKey = (sec.dataset && sec.dataset.sim) ||
                (sec.id === "intro" ? "hub:intro" :
                 sec.id === "about-contact" ? "hub:contact" :
                 sec.id && sec.id.startsWith("domain-") ? "hub:" + sec.id : "");
            const spec = SECTION_EQ_SPECS[simKey];
            if (!spec) return;

            // Hide legacy static .hero-eq.snap-eq inside this section so there is no duplicate equation box
            sec.querySelectorAll(".hero-eq.snap-eq").forEach((oldEq) => {
                oldEq.hidden = true;
                oldEq.setAttribute("aria-hidden", "true");
                oldEq.style.setProperty("display", "none", "important");
            });

            if (sec.querySelector(".kw-eq-hud")) return;

            const anchor = (simKey === "hub:intro" || sec.id === "intro")
                ? sec.querySelector("h1")
                : (simKey === "hub:contact" || sec.id === "about-contact")
                    ? (sec.querySelector(".section-head") || sec.querySelector("h2"))
                    : (sec.querySelector("h2.snap-title") || sec.querySelector("h2") || sec.querySelector("h1"));
            if (!anchor) return;

            const hud = document.createElement("div");
            const isLaniakeaHud = simKey === "hub:intro" || sec.id === "intro";
            const isFloatingHud = isHubPage || isLaniakeaHud;
            hud.className = isFloatingHud
                ? (isLaniakeaHud ? "kw-eq-hud kw-eq-hud--floating kw-eq-hud--laniakea" : "kw-eq-hud kw-eq-hud--floating")
                : "kw-eq-hud";
            hud.dataset.sim = simKey;
            const legendHtml = spec.legend || (isLaniakeaHud
                ? `<div class="kw-eq-legend"><span><i class="kw-leg-dot kw-leg-amber"></i>Infall / Overdensity</span><span><i class="kw-leg-dot kw-leg-blue"></i>Receding / Voids</span></div>`
                : simKey === "hub:domain-math"
                    ? `<div class="kw-eq-legend kw-eq-legend--math"><span><i class="kw-leg-dot kw-leg-teal"></i>Teal: Weak · Re(s) &lt; ½</span><span class="kw-leg-sep" aria-hidden="true">·</span><span><i class="kw-leg-dot kw-leg-cream-gold"></i>Amber-Gold: Strong · Re(s) &gt; ½</span></div>`
                    : "");
            const encTex = (s) => (s ? String(s).replace(/&/g, "&amp;").replace(/"/g, "&quot;") : "");
            hud.innerHTML =
                `<div class="kw-eq-topbar">` +
                    `<span class="kw-eq-kicker">${spec.kicker || "EQUATION"}</span>` +
                    `<button type="button" class="kw-eq-collapse" aria-expanded="true" title="Toggle formula">−</button>` +
                `</div>` +
                `<div class="kw-eq-row">` +
                    `<span class="kw-eq-chip kw-eq-chip--cyan" data-mode="2" data-sim="${simKey}" role="button" tabindex="0" aria-pressed="false" title="${spec.chip1Title || ""}" aria-label="${spec.chip1Title || "Velocity mode"}"${spec.chip1Tex ? ` data-tex="${encTex(spec.chip1Tex)}"` : ""}>${spec.chip1}</span>` +
                    `<span class="kw-eq-op"${spec.opTex ? ` data-tex="${encTex(spec.opTex)}"` : ""}>${spec.op}</span>` +
                    `<span class="kw-eq-chip kw-eq-chip--amber" data-mode="1" data-sim="${simKey}" role="button" tabindex="0" aria-pressed="false" title="${spec.chip2Title || ""}" aria-label="${spec.chip2Title || "Density mode"}"${spec.chip2Tex ? ` data-tex="${encTex(spec.chip2Tex)}"` : ""}>${spec.chip2}</span>` +
                    (spec.tail ? `<span class="kw-eq-tail"${spec.tailTex ? ` data-tex="${encTex(spec.tailTex)}"` : ""}>${spec.tail}</span>` : "") +
                `</div>` +
                `<div class="kw-eq-footer">` +
                    `<div class="kw-eq-readout">${spec.readout}</div>` +
                    legendHtml +
                `</div>`;

            const renderHudKatex = () => {
                if (!window.katex || typeof window.katex.renderToString !== "function") return false;
                hud.querySelectorAll("[data-tex]").forEach((el) => {
                    if (el.dataset.katexDone === "1") return;
                    try {
                        el.innerHTML = window.katex.renderToString(el.dataset.tex, {
                            throwOnError: false,
                            displayMode: false,
                            strict: false
                        });
                        el.dataset.katexDone = "1";
                    } catch (_) {}
                });
                return true;
            };
            if (!renderHudKatex()) {
                let tries = 0;
                const kt = setInterval(() => {
                    tries++;
                    if (renderHudKatex() || tries > 60) clearInterval(kt);
                }, 50);
                window.addEventListener("load", () => renderHudKatex(), { once: true });
            }

            if (isFloatingHud) {
                sec.appendChild(hud);
            } else {
                anchor.insertAdjacentElement("afterend", hud);
            }

            let pinnedChip = null;
            const applyMode = (targetChip) => {
                hud.querySelectorAll(".kw-eq-chip").forEach((c) => {
                    const isAct = c === targetChip;
                    c.classList.toggle("is-active", isAct);
                    c.classList.toggle("is-pinned", c === pinnedChip);
                    c.setAttribute("aria-pressed", String(c === pinnedChip));
                });
                const modeVal = targetChip ? (Number(targetChip.dataset.mode) || 0) : 0;
                sec.classList.toggle("is-eq-focus", modeVal !== 0);
                window.__SECTION_EQ_MODE__ = { sim: simKey, mode: modeVal };
                if (simKey === "hub:intro" && window.__LANIAKEA_MAP__) {
                    window.__LANIAKEA_MAP__.mode = modeVal;
                }
            };
            hud._clearPin = () => {
                pinnedChip = null;
                applyMode(null);
            };

            const collapseBtn = hud.querySelector(".kw-eq-collapse");
            if (collapseBtn) {
                collapseBtn.addEventListener("click", (e) => {
                    e.stopPropagation();
                    const collapsed = hud.classList.toggle("is-collapsed");
                    collapseBtn.setAttribute("aria-expanded", String(!collapsed));
                    collapseBtn.textContent = collapsed ? "+" : "−";
                    if (collapsed) {
                        pinnedChip = null;
                        applyMode(null);
                    }
                });
            }

            hud.querySelectorAll(".kw-eq-chip").forEach((chip) => {
                chip.addEventListener("pointerenter", (e) => {
                    if (e.pointerType === "touch") return;
                    applyMode(chip);
                });
                chip.addEventListener("pointerleave", (e) => {
                    if (e.pointerType === "touch") return;
                    applyMode(pinnedChip);
                });
                chip.addEventListener("click", (e) => {
                    e.stopPropagation();
                    pinnedChip = (pinnedChip === chip) ? null : chip;
                    applyMode(pinnedChip);
                });
                chip.addEventListener("focus", () => applyMode(chip));
                chip.addEventListener("blur", () => applyMode(pinnedChip));
                chip.addEventListener("keydown", (e) => {
                    if (e.key === "Escape") {
                        pinnedChip = null;
                        applyMode(null);
                    } else if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        pinnedChip = (pinnedChip === chip) ? null : chip;
                        applyMode(pinnedChip);
                    }
                });
            });
        });

        if (!introEqReadoutBound) {
            introEqReadoutBound = true;
            window.addEventListener("pointermove", (e) => {
                const M = window.__LANIAKEA_MAP__;
                if (!M || !M.ready || typeof M.densityAt !== "function" || typeof M.velocityAt !== "function") return;
                const readoutEl = document.querySelector('.kw-eq-hud[data-sim="hub:intro"] .kw-eq-readout, #intro .kw-eq-readout');
                if (!readoutEl) return;
                let ru = (M.LG && M.LG[0]) ?? 0.511, rv = (M.LG && M.LG[1]) ?? 0.562;
                if (typeof M.uvFromScreen === "function" && Number.isFinite(e.clientX) && Number.isFinite(e.clientY)) {
                    const q = M.uvFromScreen(e.clientX, e.clientY);
                    if (q && q.u > -0.02 && q.u < 1.02 && q.v > -0.02 && q.v < 1.02) {
                        ru = q.u;
                        rv = q.v;
                    }
                }
                const fmt = (x, d) => (x >= 0 ? "+" : "−") + Math.abs(x).toFixed(d);
                const densVal = M.densityAt(ru, rv);
                const velObj = M.velocityAt(ru, rv) || { mag: 0 };
                const txt = `δ = ${fmt(densVal, 2)} · |vₚ| = ${Math.round(velObj.mag || 0)} km/s`;
                if (readoutEl.firstChild && readoutEl.firstChild.nodeType === 3) {
                    if (readoutEl.firstChild.nodeValue !== txt) readoutEl.firstChild.nodeValue = txt;
                } else if (readoutEl.textContent !== txt) {
                    readoutEl.textContent = txt;
                }
            }, { passive: true });
        }

        if (!liveEqReadoutsBound) {
            liveEqReadoutsBound = true;
            const lastReadouts = {};
            const setReadout = (sim, txt) => {
                if (!txt || lastReadouts[sim] === txt) return;
                const el = document.querySelector(`.kw-eq-hud[data-sim="${sim}"] .kw-eq-readout`);
                if (el) {
                    lastReadouts[sim] = txt;
                    el.textContent = txt;
                }
            };
            const syncLiveReadouts = () => {
                const stgMgr = window.STAGE_MANAGER;
                const activeSim = (window.__ACTIVE_HUB_SIM__) ||
                    (stgMgr && typeof stgMgr.getActiveKey === "function" ? stgMgr.getActiveKey() : "");

                if (D.dataset.domain === "math" || activeSim === "hub:domain-math") {
                    const ext = window.__ZETA_READOUT__;
                    const stg = stgMgr && typeof stgMgr.getActiveStage === "function" ? stgMgr.getActiveStage() : null;
                    const data = ext || (stg && typeof stg.getReadout === "function" ? stg.getReadout() : stg);
                    if (data && typeof data.trailHeadT === "number" && Number.isFinite(data.trailHeadT)) {
                        const tVal = data.trailHeadT;
                        const zVal = typeof data.Z === "number" ? data.Z : (typeof data._prevHeadZ === "number" ? data._prevHeadZ : null);
                        const hp = data.headPos || data._headPos || (typeof data.re === "number" ? { re: data.re, im: data.im } : null);
                        const zeroT = typeof data.lastZero === "number" ? data.lastZero : (typeof data.lastDetectedZero === "number" ? data.lastDetectedZero : null);
                        let txt = `w(t) = ζ(½ + ${tVal.toFixed(2)}i)`;
                        if (hp && Number.isFinite(hp.re) && Number.isFinite(hp.im)) {
                            const imSign = hp.im >= 0 ? "+" : "−";
                            txt += ` = ${hp.re.toFixed(2)} ${imSign} ${Math.abs(hp.im).toFixed(2)}i`;
                        }
                        if (zVal !== null && Number.isFinite(zVal)) {
                            txt += ` · Z(t) = ${zVal >= 0 ? "+" : "−"}${Math.abs(zVal).toFixed(2)}`;
                        }
                        if (zeroT !== null && Number.isFinite(zeroT)) {
                            txt += ` · t₀ ≈ ${zeroT.toFixed(2)}`;
                        }
                        setReadout("hub:domain-math", txt);
                    }
                }

                if (activeSim === "hub:domain-physics" && window.__KERR_READOUT__) {
                    const k = window.__KERR_READOUT__;
                    if (typeof k.spin === "number") {
                        setReadout("hub:domain-physics", `a/M = ${k.spin.toFixed(3)} · r₊ = ${k.rPlus.toFixed(2)}M · r_ISCO = ${k.rIsco.toFixed(2)}M · i = ${k.inclinationDeg.toFixed(1)}°`);
                    }
                }

                if (activeSim === "hub:domain-datascience" && window.__DS_READOUT__) {
                    const ds = window.__DS_READOUT__;
                    if (typeof ds.tDiff === "number") {
                        setReadout("hub:domain-datascience", `t = ${ds.tDiff.toFixed(2)} · α(t) = ${ds.alphaT.toFixed(2)} · σ(t) = ${ds.sigmaT.toFixed(2)} · ${ds.shapeName}`);
                    }
                }

                if (activeSim === "hub:contact" && window.__CONTACT_READOUT__) {
                    const cr = window.__CONTACT_READOUT__;
                    if (typeof cr.spinDeg === "number") {
                        setReadout("hub:contact", `21.5°N, 78.5°E · LST ${cr.spinDeg.toFixed(1)}° · Lunar θ = ${cr.moonAngleDeg.toFixed(1)}°`);
                    }
                }

                setTimeout(() => requestAnimationFrame(syncLiveReadouts), 100);
            };
            requestAnimationFrame(syncLiveReadouts);

            if (isHubPage && !document.querySelector(".kw-stage-probe")) {
                const probeEl = document.createElement("div");
                probeEl.className = "kw-stage-probe";
                document.body.appendChild(probeEl);
                const hideProbe = () => { probeEl.style.opacity = "0"; };
                window.addEventListener("pointermove", (e) => {
                    const activeSim = window.__ACTIVE_HUB_SIM__ || "";
                    if (activeSim !== "hub:domain-datascience" && activeSim !== "hub:contact") {
                        hideProbe();
                        return;
                    }
                    const hitEl = document.elementFromPoint && document.elementFromPoint(e.clientX, e.clientY);
                    if (hitEl && hitEl.closest && hitEl.closest("a, button, .home-card, .home-domain-row, .home-list-item, .contact-card, .kw-editorial-col, .home-head, .section-head, .tags, .kw-eq-hud, .nav")) {
                        hideProbe();
                        return;
                    }
                    const W = window.innerWidth || 1440, H = window.innerHeight || 900;
                    if (activeSim === "hub:domain-datascience") {
                        const ds = window.__DS_READOUT__;
                        const cx = W * 0.64, cy = H * 0.50, dsR = Math.min(W, H) * 0.32;
                        const rNorm = (Math.hypot(e.clientX - cx, e.clientY - cy) / Math.max(40, dsR)) * 3.0;
                        if (rNorm > 3.8) { hideProbe(); return; }
                        const tDiff = ds && typeof ds.tDiff === "number" ? ds.tDiff : 0.45;
                        probeEl.textContent = `‖x‖ = ${rNorm.toFixed(2)}σ · t = ${tDiff.toFixed(2)} · ∇log p_t`;
                    } else {
                        const cr = window.__CONTACT_READOUT__;
                        if (!cr || !Number.isFinite(cr.earthR)) { hideProbe(); return; }
                        const rE = Math.hypot(e.clientX - cr.earthX, e.clientY - cr.earthY) / Math.max(20, cr.earthR);
                        if (rE > 4.2) { hideProbe(); return; }
                        const deg = ((Math.atan2(cr.earthY - e.clientY, e.clientX - cr.earthX) * 180 / Math.PI) % 360 + 360) % 360;
                        probeEl.textContent = `r = ${rE.toFixed(2)} R⊕ · θ = ${deg.toFixed(0)}° · LST ${cr.spinDeg.toFixed(1)}°`;
                    }
                    probeEl.style.transform = `translate3d(${Math.round(e.clientX + 14)}px, ${Math.round(e.clientY - 18)}px, 0)`;
                    probeEl.style.opacity = "1";
                }, { passive: true });
                document.addEventListener("pointerleave", hideProbe);
                window.addEventListener("blur", hideProbe);
            }
        }
    };
    KW.initSectionEquationHuds = initSectionEquationHuds;

    /* ---------- Course Cards: brief toggle & parametric wireframe canvases ---------- */
    const drawCourseWireframe = (ctx, w, h, type, accent, t) => {
        const cx = w * 0.5, cy = h * 0.5;
        const R = Math.min(w, h) * 0.42;
        ctx.clearRect(0, 0, w, h);
        ctx.strokeStyle = accent;
        ctx.fillStyle = accent;
        ctx.lineWidth = 0.85;
        ctx.lineCap = "round";
        ctx.lineJoin = "round";

        if (type === "wave-surface") {
            const count = 14, steps = 56;
            for (let i = 0; i < count; i++) {
                const u = (i / (count - 1)) * 2 - 1;
                ctx.globalAlpha = 0.28 + 0.52 * (1 - Math.abs(u) * 0.65);
                ctx.beginPath();
                for (let j = 0; j <= steps; j++) {
                    const s = (j / steps) * 2 - 1;
                    const pinch = 0.22 + 0.78 * Math.pow(Math.cos(s * 1.32 + t * 0.34), 2);
                    const wave = Math.sin(s * 2.7 + t * 0.72 + u * 1.2) * R * 0.24;
                    const x = cx + s * R * 1.16;
                    const y = cy + u * R * 0.54 * pinch + wave * (0.55 + 0.45 * Math.cos(u * 1.35));
                    if (j === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
                }
                ctx.stroke();
            }
        } else if (type === "ruled-saddle") {
            const yaw = t * 0.36;
            const pitch = 0.48 + 0.12 * Math.sin(t * 0.28);
            const cyaw = Math.cos(yaw), syaw = Math.sin(yaw);
            const cp = Math.cos(pitch), sp = Math.sin(pitch);
            const proj = (x, y, z) => {
                const x1 = x * cyaw - z * syaw;
                const z1 = x * syaw + z * cyaw;
                const y2 = y * cp - z1 * sp;
                const z2 = y * sp + z1 * cp;
                const sc = 2.8 / (2.8 - z2 * 0.55);
                return [cx + x1 * R * 0.88 * sc, cy + y2 * R * 0.88 * sc, z2];
            };
            const arcPt = (s, side) => {
                const ang = s * 1.05;
                return proj(Math.sin(ang) * 0.95, side * 0.78, side * Math.cos(ang) * 0.55 + s * side * 0.45);
            };
            // Two opposing tilted boundary arcs
            ctx.globalAlpha = 0.72;
            for (const side of [-1, 1]) {
                ctx.beginPath();
                for (let j = 0; j <= 32; j++) {
                    const s = (j / 32) * 2 - 1;
                    const p = arcPt(s, side);
                    if (j === 0) ctx.moveTo(p[0], p[1]); else ctx.lineTo(p[0], p[1]);
                }
                ctx.stroke();
            }
            // 16 ruled chords spanning the two opposing arcs
            const count = 16;
            for (let i = 0; i < count; i++) {
                const s = (i / (count - 1)) * 2 - 1;
                const a = arcPt(s, -1), b = arcPt(s, 1);
                ctx.globalAlpha = 0.30 + 0.48 * (1 - Math.abs(s) * 0.55);
                ctx.beginPath();
                ctx.moveTo(a[0], a[1]);
                ctx.lineTo(b[0], b[1]);
                ctx.stroke();
            }
        } else if (type === "torus-rings") {
            const count = 14, segs = 36, R0 = 0.62, r0 = 0.34;
            const tiltX = 0.94 + 0.14 * Math.sin(t * 0.24);
            const spinZ = t * 0.14;
            const ctxX = Math.cos(tiltX), stxX = Math.sin(tiltX);
            const cZ = Math.cos(spinZ), sZ = Math.sin(spinZ);
            for (let i = 0; i < count; i++) {
                const phi = (i / count) * TAU + t * 0.28;
                const cPhi = Math.cos(phi), sPhi = Math.sin(phi);
                ctx.globalAlpha = 0.26 + 0.52 * (0.5 + 0.5 * Math.sin(phi));
                ctx.beginPath();
                for (let j = 0; j <= segs; j++) {
                    const th = (j / segs) * TAU;
                    const rr = R0 + r0 * Math.cos(th);
                    const x0 = rr * cPhi, y0 = rr * sPhi, z0 = r0 * Math.sin(th);
                    const x1 = x0 * cZ - y0 * sZ, y1 = x0 * sZ + y0 * cZ;
                    const y2 = y1 * ctxX - z0 * stxX, z2 = y1 * stxX + z0 * ctxX;
                    const sc = 2.9 / (2.9 - z2 * 0.65);
                    const px = cx + x1 * R * 1.02 * sc;
                    const py = cy + y2 * R * 1.02 * sc;
                    if (j === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
                }
                ctx.stroke();
            }
        } else if (type === "lissajous") {
            const count = 10, segs = 96;
            for (let i = 0; i < count; i++) {
                const k = i / count;
                const d = k * Math.PI * 0.85 + t * 0.32;
                ctx.globalAlpha = 0.24 + 0.56 * (1 - k * 0.55);
                ctx.beginPath();
                for (let j = 0; j <= segs; j++) {
                    const th = (j / segs) * TAU;
                    const px = cx + R * 0.96 * Math.sin(3 * th + d);
                    const py = cy + R * 0.78 * Math.sin(2 * th + t * 0.18 + i * 0.08);
                    if (j === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
                }
                ctx.stroke();
            }
        } else if (type === "phase-flow") {
            // 12 symmetric saddle/vortex streamline contours (4 twin-vortex loops + 2 separatrices + 6 saddle branches)
            const rot = 0.14 * Math.sin(t * 0.28);
            const cr = Math.cos(rot), sr = Math.sin(rot);
            const put = (x, y) => [cx + (x * cr - y * sr), cy + (x * sr + y * cr)];
            const breath = 1 + 0.05 * Math.sin(t * 0.55);
            // 4 inner vortex loops (2 per lobe)
            for (let side of [-1, 1]) {
                for (let k = 0; k < 2; k++) {
                    const rx = R * (0.20 + k * 0.14) * breath;
                    const ry = R * (0.15 + k * 0.11) * breath;
                    const ox = side * R * 0.46;
                    ctx.globalAlpha = 0.36 + k * 0.22;
                    ctx.beginPath();
                    for (let j = 0; j <= 40; j++) {
                        const th = (j / 40) * TAU + t * 0.45 * side;
                        const p = put(ox + Math.cos(th) * rx, Math.sin(th) * ry);
                        if (j === 0) ctx.moveTo(p[0], p[1]); else ctx.lineTo(p[0], p[1]);
                    }
                    ctx.stroke();
                }
            }
            // 2 figure-8 homoclinic separatrices
            for (let k = 0; k < 2; k++) {
                const sc = R * (0.92 + k * 0.14) * breath;
                ctx.globalAlpha = k === 0 ? 0.78 : 0.44;
                ctx.beginPath();
                for (let j = 0; j <= 84; j++) {
                    const th = (j / 84) * TAU;
                    const s = Math.sin(th), c = Math.cos(th);
                    const den = 1 + s * s;
                    const p = put((sc * c) / den, (sc * 0.85 * s * c) / den);
                    if (j === 0) ctx.moveTo(p[0], p[1]); else ctx.lineTo(p[0], p[1]);
                }
                ctx.stroke();
            }
            // 6 symmetric saddle streamline branches (3 top, 3 bottom)
            for (let side of [-1, 1]) {
                for (let k = 0; k < 3; k++) {
                    const off = R * (0.20 + k * 0.18);
                    ctx.globalAlpha = 0.28 + (2 - k) * 0.14;
                    ctx.beginPath();
                    for (let j = 0; j <= 40; j++) {
                        const u = (j / 40) * 2 - 1;
                        const x = u * R * 1.08;
                        const y = side * (off + Math.sqrt(off * off * 0.25 + u * u * R * R * 0.26) * 0.65);
                        const p = put(x, y * 0.78);
                        if (j === 0) ctx.moveTo(p[0], p[1]); else ctx.lineTo(p[0], p[1]);
                    }
                    ctx.stroke();
                }
            }
        } else {
            // Default "ellipses": 12 nested rotated ellipses precessing smoothly around centre
            const count = 12;
            for (let i = 0; i < count; i++) {
                const a = (i / count) * Math.PI + t * 0.24;
                const rx = R * 0.96;
                const ry = R * (0.31 + 0.09 * Math.sin(t * 0.42 + i * 0.52));
                ctx.globalAlpha = 0.26 + 0.52 * (0.5 + 0.5 * Math.sin(a * 2 + t * 0.3));
                ctx.beginPath();
                ctx.ellipse(cx, cy, rx, ry, a, 0, TAU);
                ctx.stroke();
            }
        }

        // Centred 2.2px focal dot
        ctx.globalAlpha = 0.92;
        ctx.beginPath();
        ctx.arc(cx, cy, 2.2, 0, TAU);
        ctx.fill();
        ctx.globalAlpha = 1;
    };

    const initCourseCards = () => {
        const cards = $$(".course-card");
        if (!cards.length) return;
        const reduced = REDUCED || (window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches);

        cards.forEach((card) => {
            if (card.dataset.courseCardBound === "1") return;
            card.dataset.courseCardBound = "1";

            // 1. Expandable course brief toggle
            const toggle = card.querySelector(".course-brief-toggle");
            const brief = card.querySelector(".course-brief");
            const label = card.querySelector(".course-foot-label");
            if (toggle && brief) {
                toggle.addEventListener("click", () => {
                    const willOpen = brief.hidden;
                    brief.hidden = !willOpen;
                    toggle.setAttribute("aria-expanded", willOpen ? "true" : "false");
                    if (label) label.textContent = willOpen ? "Close course brief" : "Open course brief";
                    card.classList.toggle("is-open", willOpen);
                });
            }

            // 2. Parametric geometric wireframe canvas
            const canvas = card.querySelector("canvas.course-visual-canvas");
            if (!canvas) return;
            if (canvas.__dispose) canvas.__dispose();
            const ctx = canvas.getContext("2d");
            if (!ctx) return;

            const type = canvas.dataset.visual || card.dataset.courseVisual || "ellipses";
            const accent = canvas.dataset.accent || "#7ec8bd";
            const wrap = canvas.parentElement || canvas;
            let w = 260, h = 185, dpr = 1;
            let phase = 0, speed = 1, hovered = false, visible = false, rafId = 0, last = 0, dead = false;

            const render = () => {
                ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
                drawCourseWireframe(ctx, w, h, type, accent, phase);
            };

            const sizeCanvas = () => {
                if (dead) return;
                const isMobile = window.innerWidth <= 768 || (window.matchMedia && window.matchMedia("(pointer: coarse)").matches);
                dpr = Math.min(window.devicePixelRatio || 1, isMobile ? 1.5 : 2);
                w = Math.max(canvas.clientWidth || wrap.clientWidth || 260, 1);
                h = Math.max(canvas.clientHeight || wrap.clientHeight || 185, 1);
                canvas.width = Math.round(w * dpr);
                canvas.height = Math.round(h * dpr);
                render();
            };

            const tick = (now) => {
                rafId = 0;
                if (dead || !canvas.isConnected) {
                    if (canvas.__dispose) canvas.__dispose();
                    return;
                }
                if (!visible) return;
                if (!document.hidden) {
                    const dt = Math.min(Math.max((now - last) / 1000, 0), 0.05);
                    speed += ((hovered ? 2.4 : 1.0) - speed) * Math.min(1, dt * 6);
                    phase += dt * speed;
                    render();
                }
                last = now;
                rafId = requestAnimationFrame(tick);
            };

            const start = () => {
                if (dead || reduced || rafId) return;
                last = performance.now();
                rafId = requestAnimationFrame(tick);
            };

            const onEnter = () => { hovered = true; };
            const onLeave = () => { hovered = false; };
            card.addEventListener("pointerenter", onEnter);
            card.addEventListener("pointerleave", onLeave);

            sizeCanvas();
            let ro = null;
            if (typeof ResizeObserver === "function") {
                ro = new ResizeObserver(sizeCanvas);
                ro.observe(wrap);
            }
            window.addEventListener("resize", sizeCanvas, { passive: true });

            let io = null;
            if (!reduced && typeof IntersectionObserver === "function") {
                io = new IntersectionObserver((entries) => {
                    visible = !!(entries[0] && entries[0].isIntersecting);
                    if (visible) start();
                }, { threshold: 0.05 });
                io.observe(card);
            } else if (!reduced) {
                visible = true;
                start();
            }

            canvas.__dispose = () => {
                dead = true;
                if (rafId) { cancelAnimationFrame(rafId); rafId = 0; }
                if (ro) { try { ro.disconnect(); } catch (e) {} }
                if (io) { try { io.disconnect(); } catch (e) {} }
                window.removeEventListener("resize", sizeCanvas);
                card.removeEventListener("pointerenter", onEnter);
                card.removeEventListener("pointerleave", onLeave);
            };
        });
    };
    KW.initCourseCards = initCourseCards;

    /* ---------- Full-Viewport Hero Stage & Persistent Cross-Section "YOU ARE HERE" HUD ---------- */
    const initHeroLaniakeaStage = () => {
        const heroSec = document.querySelector('.snap-section[data-sim="hub:intro"], .snap-section.hero#hub-intro, .snap-section.hero[data-domain="hub"]') || document.querySelector(".snap-section");
        if (!heroSec) return;
        let c = document.querySelector("canvas.laniakea-hero-canvas");
        if (!c) {
            c = document.createElement("canvas"); c.className = "laniakea-hero-canvas"; c.setAttribute("aria-hidden", "true");
            document.body.appendChild(c);
        }
        c.style.cssText = "position:fixed;inset:0;width:100%;height:100dvh;pointer-events:none;z-index:2;";
        if (c.__dispose) c.__dispose();

        const reduced = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
        const overlay = createLaniakeaOverlay(c, { reducedMotion: reduced });
        const sm = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * t * (t * (t * 6 - 15) + 10); };
        const fit = () => { overlay.resize(window.innerWidth, window.innerHeight, window.devicePixelRatio || 1); };
        fit();

        const handle = (window.__LANIAKEA_MAP__ = window.__LANIAKEA_MAP__ || { ready: false, yaw: 0, pitch: 0, unitPx: 600, portrait: false });
        const cur = (window.__CURSOR__ = window.__CURSOR__ || { x: 0, y: 0, down: false, active: false, strength: 0.38 });
        handle.mode = 0; handle.cursor = cur;
        const onMove = (e) => {
            cur.x = e.clientX; cur.y = e.clientY;
            const chip = e.target && e.target.closest ? e.target.closest(".kw-eq-chip") : null;
            const k = !chip && e.target && e.target.closest ? e.target.closest(".katex") : null;
            let mode = 0;
            if (chip) {
                const hud = chip.closest(".kw-eq-hud");
                if (!hud || hud.dataset.sim === "hub:intro") {
                    mode = Number(chip.dataset.mode) || 0;
                }
            } else if (window.__SECTION_EQ_MODE__ && window.__SECTION_EQ_MODE__.sim === "hub:intro" && window.__SECTION_EQ_MODE__.mode) {
                mode = window.__SECTION_EQ_MODE__.mode;
            } else if (k) {
                const integ = k.querySelector(".op-symbol, .mop"), ix = integ ? integ.getBoundingClientRect().left : k.getBoundingClientRect().left + k.getBoundingClientRect().width * 0.55;
                mode = e.clientX < ix ? 2 : 1;
            }
            cur._katexMode = (chip || k) ? mode : 0;
            handle.mode = mode;
            cur.active = !(chip || k);
        };
        const onDown = (e) => {
            cur.x = e.clientX; cur.y = e.clientY;
            const uiHit = e.target && e.target.closest ? e.target.closest(".kw-eq-hud, .kw-eq-chip, .katex, a, button") : null;
            cur.down = !uiHit;
            cur.active = !uiHit;
            if (e.pointerType === "touch") onMove(e);
        };
        const onUp = (e) => {
            cur.down = false;
            if (e && e.pointerType === "touch") { cur.active = false; cur._katexMode = 0; handle.mode = 0; }
        };
        const onLeave = () => { cur.active = false; cur.down = false; cur._katexMode = 0; handle.mode = 0; };
        window.addEventListener("pointermove", onMove, { passive: true }); window.addEventListener("pointerdown", onDown, { passive: true });
        window.addEventListener("pointerup", onUp, { passive: true }); window.addEventListener("pointercancel", onUp, { passive: true }); document.documentElement.addEventListener("pointerleave", onLeave);
        window.addEventListener("resize", fit, { passive: true });

        let rectsCache = [], rectsAt = 0;
        let cachedSecs = document.querySelectorAll(".snap-section");
        const textRects = (now) => {
            if (now - rectsAt < 180) return rectsCache; rectsAt = now;
            const S = window.THREAD_STAGE;
            const idx = (S && S.supported) ? S.currentIndex : 0;
            if (!cachedSecs.length) cachedSecs = document.querySelectorAll(".snap-section");
            const activeSec = cachedSecs[idx] || heroSec;
            const els = Array.from(activeSec.querySelectorAll("h1,h2,p,.kw-eq-hud,.snap-overview-card,.contact-card,.card")), kx = activeSec.querySelector(".katex");
            if (kx) els.push(kx.closest('[class*="formula"],[class*="equation"],[class*="eq"]') || (kx.parentElement && kx.parentElement.parentElement) || kx);
            rectsCache = els.map((el) => { const r = el.getBoundingClientRect(); return { x: r.left - 8, y: r.top - 6, w: r.width + 16, h: r.height + 12 }; }).filter((r) => r.w > 8 && r.h > 8);
            return rectsCache;
        };

        const laniakeaVisibility = () => {
            if (window.__CUSTOM_STAGE_ACTIVE__ || (window.STAGE_MANAGER && typeof window.STAGE_MANAGER.isCustomStageActive === "function" && window.STAGE_MANAGER.isCustomStageActive())) {
                return 0;
            }
            const hs = window.hyperspaceJourney;
            if (hs && hs.isTransitioning) {
                const tl = window.HyperspaceJourneyController && window.HyperspaceJourneyController.TIMELINE;
                const uiFadeStart = (tl && tl.UI_FADE_START) || 9.5;
                if (hs.fromIndex === 0 && hs.targetIndex !== 0) {
                    const u = Math.max(0, Math.min(1, hs.jumpTime / 0.65));
                    return 1 - u * u * (3 - 2 * u);
                }
                if (hs.targetIndex === 0 && hs.fromIndex !== 0) {
                    const op = typeof hs.getUiOpacity === "function" ? hs.getUiOpacity() : 0;
                    return hs.jumpTime >= uiFadeStart ? Math.max(0, Math.min(1, op)) : 0;
                }
                return 0;
            }
            if (hs && hs.currentIndex !== 0) return 0;
            if (D.dataset.domain && D.dataset.domain !== "hub") return 0;
            const S = window.THREAD_STAGE; if (!S || !S.supported) return 1;
            const T = S.trans;
            if (T && T.active) {
                if (T.fromIndex === 0 && T.toIndex !== 0) return (0.12 + 0.88 * (1 - sm(0.02, 0.30, T.u))) * (1 - sm(0.38, 0.49, T.u));
                if (T.toIndex === 0 && T.fromIndex !== 0) return sm(0.72, 1.0, T.u);
                return 0;
            }
            return S.currentIndex === 0 ? 1 : 0;
        };

        let raf = 0;
        let lastEqSimKey = "";
        const loop = (now) => {
            raf = requestAnimationFrame(loop);
            if (document.hidden) return;
            const targetStr = cur.down ? 2.2 : 0.38;
            const rate = cur.down ? 0.065 : 0.22;
            cur.strength = cur.strength !== undefined ? cur.strength + (targetStr - cur.strength) * rate : targetStr;
            const S = window.THREAD_STAGE, T = S && S.trans;
            const hs = S && S.supported ? S.heroScreen : null;
            const activeIdx = (T && T.active) ? (T.u > 0.5 ? T.toIndex : T.fromIndex) : ((S && S.currentIndex) || 0);
            if (!cachedSecs.length) cachedSecs = document.querySelectorAll(".snap-section");
            const activeSec = (cachedSecs && cachedSecs[activeIdx]) || null;
            const simKey = (activeSec && activeSec.dataset && activeSec.dataset.sim) ||
                (activeSec && activeSec.id === "intro" ? "hub:intro" :
                 activeSec && activeSec.id === "about-contact" ? "hub:contact" :
                 activeSec && activeSec.id && activeSec.id.startsWith("domain-") ? "hub:" + activeSec.id : "");
            if (simKey !== lastEqSimKey) {
                lastEqSimKey = simKey;
                window.__ACTIVE_HUB_SIM__ = simKey;
                if (typeof window.__CLEAR_SECTION_EQ__ === "function") window.__CLEAR_SECTION_EQ__();
            }
            overlay.draw(now * 0.001, {
                ox: 0, oy: 0,
                laniakeaAlpha: laniakeaVisibility(),
                sectionIndex: activeIdx,
                simKey,
                vS: (T && typeof T.vS === "number") ? T.vS : 0,
                textRects: textRects(now),
                hero: hs ? { x: hs.x, y: hs.y } : null,
                launch: T && T.active ? T.u : 0,
                lock: T && T.active ? sm(0.75, 1.0, T.u) : 1
            });
        };
        raf = requestAnimationFrame(loop);
        c.__dispose = () => { cancelAnimationFrame(raf); window.removeEventListener("resize", fit); window.removeEventListener("pointermove", onMove); window.removeEventListener("pointerdown", onDown); window.removeEventListener("pointerup", onUp); window.removeEventListener("pointercancel", onUp); document.documentElement.removeEventListener("pointerleave", onLeave); };
    };

    const initPage = () => {
        const u = new URL(location.href);
        const seg = u.pathname.split("/").filter(Boolean).pop() || "index";
        const file = seg.endsWith(".html") ? seg : seg + ".html";
        const domKey = keys.find((k) => SITE.domains[k].file === file);
        let curPage = "hub", curDomain = "hub", curTitle = "Kushan Waghmare · Portfolio";
        if (domKey) {
            curPage = "domain";
            curDomain = domKey;
            curTitle = `${SITE.domains[domKey].name} · Kushan Waghmare`;
        } else if (file === "project.html") {
            curPage = "project";
            curDomain = "hub";
            curTitle = "Project · Kushan Waghmare";
        } else if (file === "paper.html") {
            curPage = "paper";
            curDomain = "papers";
            curTitle = "Research Paper · Kushan Waghmare";
        } else if (file === "papers.html") {
            curPage = "papers";
            curDomain = "papers";
            curTitle = "Research Papers · Kushan Waghmare";
        } else if (file === "courses.html") {
            curPage = "courses";
            curDomain = "courses";
            curTitle = "Academic Coursework & Curricula · Kushan Waghmare";
        }

        D.dataset.page = curPage;
        D.dataset.domain = curDomain;
        document.title = curTitle;
        KW.refresh();

        if (curPage === "paper" || (curPage === "papers" && u.searchParams.get("p"))) {
            const paperId = u.searchParams.get("p");
            const p = (SITE.papers || []).find((x) => x.id === paperId) || (SITE.papers && SITE.papers[0]);
            if (p) {
                D.dataset.page = "paper";
                D.dataset.domain = "papers";
                curTitle = `${p.title} · Kushan Waghmare`;
                document.title = curTitle;
                main.innerHTML = paperDetailPage(p);
            }
        } else if (curPage === "project") {
            const pParam = u.searchParams.get("p");
            const idParam = u.searchParams.get("id");
            const p = pParam
                ? SITE.projects.find((x) => x.id === pParam)
                : (idParam
                    ? (SITE.projects.find((x) => x.id === idParam) || (Number.isInteger(Number(idParam)) ? SITE.projects[Number(idParam)] : null))
                    : null);
            if (p) {
                D.dataset.domain = p.domain;
                KW.refresh();
                document.title = `${p.title} · Kushan Waghmare`;
                main.innerHTML = projectPage(p);
            }
        }

        const resolveGpuSim = (simKey) => {
            if (simKey === "hub:intro") return { mod: "hub", key: "hub" };
            if (simKey === "hub:domain-cs" || simKey === "domain:cs:0") {
                return { mod: "qsim", key: "cs" };
            }
            if (simKey === "hub:domain-math" || simKey === "domain:math:0") {
                return { mod: "cy", key: "cy-cross-section" };
            }
            if (simKey === "domain:math:1" || simKey.startsWith("project:mobius-surfaces")) {
                return { mod: "math", key: "mobius-surfaces" };
            }
            if (simKey === "domain:physics:2" || simKey.startsWith("project:split-step-schrodinger")) {
                return { mod: "schrodinger", key: "split-step-schrodinger" };
            }
            if (simKey === "domain:physics:1" || simKey.startsWith("project:nbody-leapfrog") || simKey.startsWith("paper:symplectic-energy-bounds-nbody:hero")) {
                return { mod: "nbody", key: "nbody-leapfrog" };
            }
            if (simKey === "hub:domain-quant" || simKey === "domain:quant:0") {
                return { mod: "crystal", key: "options-pricing" };
            }
            if (simKey === "domain:quant:1") {
                return { mod: "copula", key: "copula" };
            }
            if (simKey.startsWith("project:options-pricing")) {
                return { mod: "crystal", key: "options-pricing" };
            }
            if (simKey.startsWith("paper:hft-stat-arb-microstructure:hero") || simKey === "course:QF4020" || simKey === "track:advanced-quant-systems" || simKey === "domain:quant:2" || simKey.startsWith("project:stat-arb:hero")) {
                return { mod: "lob", key: "order-book-terrain" };
            }
            if (simKey === "hub:domain-datascience" || simKey === "domain:datascience:0") {
                return { mod: "diffusion", key: "diffusion" };
            }
            if (simKey.startsWith("paper:langevin-loss-landscapes:hero")) {
                return { mod: "datascience", key: "langevin-loss-landscapes" };
            }
            if (simKey === "course:PH2040") {
                return { mod: "ising", key: "ising-model" };
            }
            if (simKey === "course:PH3010" || simKey === "track:physics-curriculum") {
                return { mod: "fdtd", key: "fdtd-wave-optics" };
            }
            if (simKey === "domain:physics:3" || simKey === "course:PH2010") {
                return { mod: "pendulum", key: "pendulum" };
            }
            if (simKey === "domain:math:2" || simKey.startsWith("project:fourier-spectral")) {
                return { mod: "fourier", key: "fourier-spectral" };
            }
            if (simKey === "domain:datascience:1" || simKey.startsWith("project:regularised-regression") || simKey === "course:DS3001") {
                return { mod: "regression", key: "regularised-regression" };
            }
            if (simKey === "domain:datascience:2" || simKey.startsWith("project:spectral-clustering")) {
                return { mod: "spectral", key: "spectral-clustering" };
            }
            if (simKey === "domain:quant:3" || simKey === "course:MA2010") {
                return { mod: "markov", key: "markov" };
            }
            return null;
        };

        if (window.THREAD_STAGE && typeof window.THREAD_STAGE.refreshSections === "function") {
            window.THREAD_STAGE.refreshSections();
        }
        if (!window.hyperspaceJourney && typeof window.HyperspaceJourneyController === "function") {
            window.hyperspaceJourney = KW.hyperspaceJourney = new window.HyperspaceJourneyController();
        }
        if (window.hyperspaceJourney && typeof window.hyperspaceJourney.syncToCurrentPage === "function") {
            window.hyperspaceJourney.syncToCurrentPage();
        }

        setupSnapObserver();
        initSectionEquationHuds();
        initCourseCards();
        initHeroLaniakeaStage();
        observeReveals();
        if (KW._updateScrollParallax) KW._updateScrollParallax();
        const renderMath = () => {
            const doRender = () => {
                if (window.renderMathInElement) {
                    try {
                        renderMathInElement(document.body, {
                            throwOnError: false,
                            delimiters: [
                                { left: "$$", right: "$$", display: true },
                                { left: "$", right: "$", display: false }
                            ]
                        });
                    } catch (e) {}
                    return true;
                }
                return false;
            };

            if (!doRender()) {
                let attempts = 0;
                const timer = setInterval(() => {
                    attempts++;
                    if (doRender() || attempts > 40) clearInterval(timer);
                }, 50);
                if (!window.renderMathInElement) {
                    window.addEventListener("load", () => doRender(), { once: true });
                }
            }
        };
        renderMath();
    };

    initPage();

    /* ---------- Seamless Fast Page Transition (preserves Web Audio) ---------- */
    const loadPage = async (urlStr, push = true) => {
        try {
            SOUND.warp(0);
            const res = await fetch(urlStr);
            if (!res.ok) throw new Error("Fetch failed");
            const text = await res.text();
            const doc = new DOMParser().parseFromString(text, "text/html");
            const newMain = doc.querySelector("#main");
            if (!newMain) { location.href = urlStr; return; }

            const newDomain = doc.documentElement.dataset.domain || "hub";
            const newPage = doc.documentElement.dataset.page || "hub";

            const newNav = doc.querySelector("header.nav");
            const curNav = $("header.nav");
            if (newNav && curNav) {
                const curBrandGroup = $(".nav-brand-group", curNav);
                const newBrandGroup = $(".nav-brand-group", newNav);
                if (curBrandGroup && newBrandGroup) curBrandGroup.innerHTML = newBrandGroup.innerHTML;
                const curLinks = $(".links", curNav);
                const newLinks = $(".links", newNav);
                if (curLinks && newLinks) {
                    const curBack = $(".nav-back-link", curLinks);
                    const newBack = $(".nav-back-link", newLinks);
                    if (curBack) curBack.remove();
                    if (newBack) curLinks.prepend(newBack.cloneNode(true));
                    const contactLink = $(".nav-contact-link", curLinks);
                    if (contactLink) {
                        contactLink.setAttribute("href", newPage === "hub" ? "#about-contact" : "/#about-contact");
                    }
                }
            }

            main.innerHTML = newMain.innerHTML;
            document.title = doc.title;
            D.dataset.domain = newDomain;
            D.dataset.page = newPage;
            KW.refresh();

            if (push) history.pushState(null, "", urlStr);
            const targetUrl = new URL(urlStr, location.origin);
            lastNavPathname = targetUrl.pathname;
            if (targetUrl.hash) {
                const targetEl = document.querySelector(targetUrl.hash);
                if (targetEl) targetEl.scrollIntoView({ behavior: "instant" });
                else window.scrollTo({ top: 0, behavior: "instant" });
            } else {
                window.scrollTo({ top: 0, behavior: "instant" });
            }
            initPage();
        } catch (e) {
            location.href = urlStr;
        }
    };
    KW.loadPage = loadPage;

    const DOMAIN_ROUTE_RE = /(?:^|\/)(?:math|physics|datascience|quant|cs)(?:\.html)?\/?$/i;

    document.addEventListener("click", (e) => {
        // Allow native navigation for local file previews to avoid fetch CORS errors
        if (location.protocol === "file:") return;
        if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
        const a = e.target.closest && e.target.closest("a[href]");
        if (!a || a.target === "_blank") return;
        const raw = a.getAttribute("href");
        if (!raw || raw.startsWith("#") || raw.startsWith("mailto:") || raw.startsWith("tel:") || raw.startsWith("javascript:")) return;
        const u = new URL(raw, location.href);
        if (u.origin !== location.origin) return;
        e.preventDefault();
        loadPage(u.href, true);
    });

    let lastNavPathname = location.pathname;
    window.addEventListener("popstate", () => {
        if (location.pathname !== lastNavPathname) {
            lastNavPathname = location.pathname;
            loadPage(location.href, false);
        }
    });

    let spotRaf = 0, spotCard = null, spotX = 0, spotY = 0;
    document.addEventListener("pointermove", (e) => {
        if (e.pointerType === "touch") return;
        const c = e.target.closest && e.target.closest(".card, .paper-card, .course-card, .contact-card");
        if (!c) return;
        spotCard = c; spotX = e.clientX; spotY = e.clientY;
        if (spotRaf) return;
        spotRaf = requestAnimationFrame(() => {
            spotRaf = 0;
            if (!spotCard) return;
            const r = spotCard.getBoundingClientRect();
            spotCard.style.setProperty("--mx", spotX - r.left + "px");
            spotCard.style.setProperty("--my", spotY - r.top + "px");
        });
    }, { passive: true });
    document.addEventListener("click", (e) => {
        const btn = e.target.closest && e.target.closest(".copy-btn");
        if (btn && btn.dataset.copy) {
            SOUND.copy();
            const label = btn.querySelector(".copy-text") || btn;
            const originalText = label.textContent;
            navigator.clipboard.writeText(btn.dataset.copy).then(() => {
                label.textContent = "Copied to clipboard!";
                btn.classList.add("copied");
                setTimeout(() => {
                    label.textContent = originalText;
                    btn.classList.remove("copied");
                }, 2200);
            }).catch(() => {});
            return;
        }
        const interactive = e.target.closest && e.target.closest(".snap-dot, .pill, .snap-cta-btn, .snap-cue, .card, .nav a");
        if (interactive) {
            SOUND.click();
        }
    });

    let lastHoverTime = 0;
    document.addEventListener("pointerover", (e) => {
        const target = e.target.closest && e.target.closest(".snap-dot, .pill, .snap-cta-btn, .card, .copy-btn, .sound-btn, .nav a, .snap-cue, .kw-eq-chip");
        if (target) {
            const now = performance.now();
            if (now - lastHoverTime > 65) {
                SOUND.hover();
                lastHoverTime = now;
            }
        }
    }, { passive: true });

    /* ---------- Phase 4 interaction motion: magnetic controls & scroll-linked parallax ---------- */
    if (!REDUCED && matchMedia("(hover: hover) and (pointer: fine)").matches) {
        const MAG_SEL = ".pill, .snap-cta-btn, .sound-btn";
        let activeMag = null;
        const resetMag = (el) => {
            if (!el) return;
            el.style.setProperty("--mag-x", "0px");
            el.style.setProperty("--mag-y", "0px");
        };
        let magRaf = 0, magX = 0, magY = 0;
        document.addEventListener("pointermove", (e) => {
            if (e.pointerType === "touch") return;
            const el = e.target.closest && e.target.closest(MAG_SEL);
            if (el !== activeMag) {
                resetMag(activeMag);
                activeMag = el || null;
            }
            if (!el) return;
            magX = e.clientX; magY = e.clientY;
            if (magRaf) return;
            magRaf = requestAnimationFrame(() => {
                magRaf = 0;
                if (!activeMag) return;
                const r = activeMag.getBoundingClientRect();
                const mx = Math.max(-4, Math.min(4, ((magX - (r.left + r.width / 2)) / Math.max(r.width / 2, 1)) * 4));
                const my = Math.max(-4, Math.min(4, ((magY - (r.top + r.height / 2)) / Math.max(r.height / 2, 1)) * 4));
                activeMag.style.setProperty("--mag-x", mx.toFixed(2) + "px");
                activeMag.style.setProperty("--mag-y", my.toFixed(2) + "px");
            });
        }, { passive: true });
        document.addEventListener("pointerout", (e) => {
            if (activeMag && (!e.relatedTarget || !activeMag.contains(e.relatedTarget))) {
                resetMag(activeMag);
                activeMag = null;
            }
        }, { passive: true });
    }

    if (!REDUCED) {
        let scrollRaf = 0;
        // Normalised offset from viewport centre (-1..1) for visible snap sections
        const updateScrollParallax = () => {
            scrollRaf = 0;
            const vh = window.innerHeight || 1;
            const secs = document.querySelectorAll(".snap-section");
            for (let i = 0; i < secs.length; i++) {
                const sec = secs[i];
                const r = sec.getBoundingClientRect();
                if (r.bottom <= 0 || r.top >= vh) continue;
                const norm = Math.max(-1, Math.min(1, (r.top + r.height / 2 - vh / 2) / Math.max((vh + r.height) / 2, 1)));
                sec.style.setProperty("--scroll-p", norm.toFixed(4));
            }
        };
        const onScrollParallax = () => {
            if (!scrollRaf) scrollRaf = requestAnimationFrame(updateScrollParallax);
        };
        window.addEventListener("scroll", onScrollParallax, { passive: true });
        window.addEventListener("resize", onScrollParallax, { passive: true });
        KW._updateScrollParallax = updateScrollParallax;
        updateScrollParallax();
    }
})();

/* =====================================================================
   Callout layout: simulation centred, content as small labelled boxes
   joined to real formation features and a concentric hero ring by leader lines.
   Opt-out:  ?layout=classic   (persisted)   |   ?layout=callout to restore.
   Active only on viewports >= 1100px wide.
   ===================================================================== */
(() => {
    const root = document.documentElement;
    let pref = null;
    try {
        pref = new URLSearchParams(location.search).get("layout");
        if (pref) {
            localStorage.setItem("kw-layout", pref);
        } else {
            pref = localStorage.getItem("kw-layout");
        }
    } catch (e) {}

    const mq = window.matchMedia("(min-width: 1100px)");
    const reducedMotion = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const apply = () => {
        root.dataset.layout = (pref !== "classic" && mq.matches) ? "callout" : "classic";
    };
    apply();
    if (mq.addEventListener) mq.addEventListener("change", apply);
    else if (mq.addListener) mq.addListener(apply);

    const LABELS = [
        [".crumbs", "PATH"],
        ["h1, h2, .snap-title, .section-head", "VECTOR"],
        [".lead, .snap-lead, .snap-overview-card, .two-col", "METRIC"],
        [".snap-math-grid, .hero-eq, .snap-eq, .math-block", "FORMULATION"],
        [".snap-actions, .snap-arch-grid, .tags, .contact-card", "SPECTRUM"],
        [".snap-jump-pills", "INDEX"],
        [".edu", "RECORD"],
        [".kw-extra-callout", "TELEMETRY"]
    ];

    // Real 3D / UV feature anchors per section so each corner box points at a meaningful structure:
    // Order: [0: upper-left, 1: lower-left, 2: upper-right, 3: lower-right]
    const SECTION_FEATURES = {
        "hub:intro": [
            { name: "LOCAL GROUP · 0 MLY", uv: [0.511, 0.562, 0.02], scale: "1.0× · ORIGIN" },
            { name: "CENTAURUS · 170 MLY", uv: [0.351, 0.873, 0.02], scale: "2.4× · ATTRACTOR" },
            { name: "VIRGO CLUSTER · 54 MLY", uv: [0.556, 0.674, 0.02], scale: "2.1× · CORE LOBE" },
            { name: "HYDRA–ANTLIA · 158 MLY", uv: [0.585, 0.779, 0.02], scale: "1.9× · FILAMENT" }
        ],
        "hub:domain-math": [
            { name: "LORENZ LOBE α⁻", world: [-1.15, 0.72, 0.15], scale: "2.2× · MANIFOLD" },
            { name: "HOPF TORUS FIBER", world: [-0.95, -0.78, -0.20], scale: "1.8× · S³→S²" },
            { name: "LORENZ LOBE α⁺", world: [1.15, 0.72, -0.15], scale: "2.2× · ATTRACTOR" },
            { name: "SADDLE BIFURCATION", world: [0.85, -0.72, 0.25], scale: "2.6× · LYAPUNOV" }
        ],
        "hub:domain-physics": [
            { name: "PHOTON RING r_ph", world: [-0.92, 0.55, 0.10], scale: "3.0× · GEODESIC" },
            { name: "ERGOSPHERE S⁺", world: [-1.25, -0.58, 0.25], scale: "2.1× · FRAME DRAG" },
            { name: "RELATIVISTIC JET", world: [0.45, 1.15, 0.0], scale: "2.4× · POLAR AXIS" },
            { name: "ISCO DISK r_ms", world: [1.35, -0.42, -0.18], scale: "2.5× · DOPPLER" }
        ],
        "hub:domain-datascience": [
            { name: "SCORE FIELD ∇log p", world: [-1.18, 0.68, 0.12], scale: "2.0× · LANGEVIN" },
            { name: "LATENT WELL μ₁", world: [-0.92, -0.74, -0.18], scale: "2.3× · ATTRACTOR" },
            { name: "FOKKER–PLANCK FLUX", world: [1.14, 0.66, -0.12], scale: "1.9× · DRIFT" },
            { name: "SPECTRAL GAP λ₂", world: [0.98, -0.70, 0.20], scale: "2.2× · EIGENMODE" }
        ],
        "hub:domain-quant": [
            { name: "IMPLIED VOL SMILE", world: [-1.22, 0.64, 0.20], scale: "2.1× · DUPIRÉ" },
            { name: "BID DEPTH TIER L₂", world: [-1.05, -0.68, -0.15], scale: "2.4× · MICROSTR." },
            { name: "CONVEXITY WING σ_T", world: [1.22, 0.64, -0.20], scale: "2.1× · SURFACE" },
            { name: "ASK QUEUE IMBALANCE", world: [1.05, -0.68, 0.15], scale: "2.4× · ORDER FLOW" }
        ],
        "hub:domain-cs": [
            { name: "BLOCH NORTH |0⟩", world: [-0.88, 0.86, 0.10], scale: "2.2× · STATEVEC" },
            { name: "SIMD LANE CLUSTER", world: [-1.18, -0.64, -0.20], scale: "1.9× · REGISTER" },
            { name: "HADAMARD EQUATOR", world: [1.12, 0.58, 0.18], scale: "2.5× · COHERENCE" },
            { name: "ENTANGLED BELL PAIR", world: [0.92, -0.78, -0.15], scale: "2.3× · UNITARY" }
        ],
        "hub:contact": [
            { name: "ORBITAL SHELL n=1", world: [-0.95, 0.68, 0.12], scale: "2.0× · NODE 01" },
            { name: "PHASE LATTICE A", world: [-0.85, -0.68, -0.12], scale: "1.8× · CHANNEL" },
            { name: "HARMONIC SHELL n=2", world: [0.95, 0.68, -0.12], scale: "2.0× · NODE 02" },
            { name: "RESONANCE WELL Ω", world: [0.85, -0.68, 0.12], scale: "2.2× · TERMINAL" }
        ]
    };

    const labelFor = (el, n) => {
        let base = "VECTOR";
        for (const [sel, name] of LABELS) {
            if (el.matches && (el.matches(sel) || el.querySelector(sel))) {
                base = name;
                break;
            }
        }
        return base + "_" + String(n).padStart(2, "0");
    };

    // Offset of el inside sec from layout (offset*) values, so reveal / warp transforms don't skew the lines.
    const posIn = (el, sec) => {
        let x = 0, y = 0, o = el;
        while (o && o !== sec) {
            x += o.offsetLeft;
            y += o.offsetTop;
            o = o.offsetParent;
        }
        return { x, y, w: el.offsetWidth, h: el.offsetHeight };
    };

    const decorateBox = (b, idx, total, feat) => {
        b.style.setProperty("--kw-idx", idx);
        const label = b.dataset.label || labelFor(b, idx + 1);
        b.dataset.label = label;
        const idxStr = `[${String(idx + 1).padStart(2, "0")}/${String(total).padStart(2, "0")}]`;

        let hdr = b.querySelector(":scope > .kw-hdr");
        if (!hdr) {
            hdr = document.createElement("div");
            hdr.className = "kw-hdr";
            hdr.setAttribute("aria-hidden", "true");
            hdr.innerHTML = `<span class="kw-hdr-left"><span class="kw-hdr-dot"></span><span class="kw-hdr-title">${label}</span></span><span class="kw-hdr-idx">${idxStr}</span>`;
            b.insertBefore(hdr, b.firstChild);
        }

        // Restyle identity box (#intro h1) with a clean mono role subtitle underneath
        const h1 = b.querySelector("h1");
        if (h1 && !b.querySelector(".kw-role-sub")) {
            const sub = document.createElement("div");
            sub.className = "kw-role-sub";
            sub.textContent = "IIT MADRAS · DATA SCIENCE & QUANTITATIVE SYSTEMS";
            h1.insertAdjacentElement("afterend", sub);
        }

        // Live volumetric HUD preview canvas (samples #stage-canvas around target + active AR feeds)
        if (!b.querySelector(":scope > .kw-crop-wrap")) {
            const wrap = document.createElement("div");
            wrap.className = "kw-crop-wrap";
            wrap.setAttribute("aria-hidden", "true");
            wrap.dataset.target = (feat && feat.name) || "LOCUS LOCK";
            const cv = document.createElement("canvas");
            cv.className = "kw-crop";
            cv.width = 360;
            cv.height = 100;
            b.__kwCropCanvas = cv;
            b.__kwCropCtx = cv.getContext("2d");
            wrap.appendChild(cv);
            hdr.insertAdjacentElement("afterend", wrap);
        }

        // Tabular mono metadata line updated at 4 Hz with crisp micro-symbols
        if (!b.querySelector(":scope > .kw-meta")) {
            const meta = document.createElement("div");
            meta.className = "kw-meta";
            meta.setAttribute("aria-hidden", "true");
            const isSimOverlay = b.classList.contains("kw-sim-overlay");
            const scaleTxt = (feat && feat.scale) || "2.0× · LOCK";
            if (isSimOverlay) {
                const shortScale = scaleTxt.split("·")[0].trim();
                meta.innerHTML = `<span class="kw-meta-coord">XY 000·000</span><span class="kw-meta-scale">${shortScale}</span><span class="kw-meta-live">90 FPS</span>`;
            } else {
                meta.innerHTML = `<span class="kw-meta-coord">+ [XY 000·000]</span><span class="kw-meta-scale">${scaleTxt} · 42.8°</span><span class="kw-meta-live">90 FPS · 0.00c</span>`;
            }
            b.appendChild(meta);
        }
    };

    const DOMAIN_TELEMETRY = {
        "hub": {
            c1: {
                label: "OBSERVATION_03",
                grid: `<div><span>TARGET REGION</span><strong>VIRGO · 54 MLY</strong></div><div><span>STREAM VELOCITY</span><strong>σ_v = 480 KM/S</strong></div><div><span>PEAK DENSITY</span><strong>δρ/ρ = +3.42</strong></div><div><span>FLOW REGIME</span><strong>LORENTZ EXP</strong></div>`
            },
            c2: {
                label: "TELEMETRY_04",
                grid: `<div><span>SUPERCLUSTER</span><strong>LANIAKEA · 520 MLY</strong></div><div><span>ATTRACTOR FLOW</span><strong>v_p = 630 KM/S</strong></div><div><span>PARTICLE FIELD</span><strong>65,536 NODES</strong></div><div><span>METRIC FRAME</span><strong>SGX · J2000</strong></div>`
            }
        },
        "math": {
            c1: {
                label: "MANIFOLD_03",
                grid: `<div><span>TOPOLOGY</span><strong>HOPF S³→S² FIBER</strong></div><div><span>HAUSDORFF DIM</span><strong>d_H = 2.06 ± 0.01</strong></div><div><span>LYAPUNOV λ₁</span><strong>+0.9056 BIT/S</strong></div><div><span>INVARIANT MEASURE</span><strong>ERGODIC μ</strong></div>`
            },
            c2: {
                label: "TELEMETRY_04",
                grid: `<div><span>ATTRACTOR</span><strong>LORENZ 1963 · 3D</strong></div><div><span>INTEGRATOR</span><strong>SYMPLECTIC RK4</strong></div><div><span>CONVERGENCE</span><strong>10⁻⁶ TOLERANCE</strong></div><div><span>CHERN NUMBER</span><strong>c₁ = 1 · INVARIANT</strong></div>`
            }
        },
        "physics": {
            c1: {
                label: "RELATIVISTIC_03",
                grid: `<div><span>METRIC TENSOR</span><strong>KERR–SCHILD g_μν</strong></div><div><span>SPIN PARAMETER</span><strong>a* = 0.937 M</strong></div><div><span>FRAME DRAGGING</span><strong>ω_drag = 0.62 c/M</strong></div><div><span>PHOTON SPHERE</span><strong>r_ph = 1.42 r_s</strong></div>`
            },
            c2: {
                label: "TELEMETRY_04",
                grid: `<div><span>EVENT HORIZON</span><strong>r_+ = 1.35 r_s</strong></div><div><span>RELATIVISTIC JET</span><strong>Γ = 10.4 · LORENTZ</strong></div><div><span>DOPPLER BEAMING</span><strong>δ³ FACTOR 4.8×</strong></div><div><span>INTEGRATION</span><strong>GEODESIC RAYTRACE</strong></div>`
            }
        },
        "datascience": {
            c1: {
                label: "SCORE_FIELD_03",
                grid: `<div><span>DIFFUSION DRIFT</span><strong>s_θ(x, t) = ∇log p</strong></div><div><span>SCORE RESIDUAL</span><strong>‖s - s*‖² &lt; 0.012</strong></div><div><span>SPECTRAL GAP</span><strong>λ₂ - λ₁ = 0.48</strong></div><div><span>SAMPLER</span><strong>ANNEALED LANGEVIN</strong></div>`
            },
            c2: {
                label: "TELEMETRY_04",
                grid: `<div><span>STATE SPACE</span><strong>65,536 NODES</strong></div><div><span>FOKKER–PLANCK</span><strong>∂p/∂t = ∇·(D∇p - vp)</strong></div><div><span>CONVERGENCE</span><strong>TV DISTANCE &lt; 0.005</strong></div><div><span>FLOW TOPOLOGY</span><strong>STOCHASTIC DRIFT</strong></div>`
            }
        },
        "quant": {
            c1: {
                label: "VOLATILITY_03",
                grid: `<div><span>IMPLIED VOL</span><strong>DUPIRÉ LOCAL VOL σ</strong></div><div><span>CONVEXITY SKEW</span><strong>∂²C/∂K² &gt; 0 FREE</strong></div><div><span>HEDGE RATIO</span><strong>BLACK–SCHOLES Δ</strong></div><div><span>GAMMA PROFILE</span><strong>Γ_max = 0.142</strong></div>`
            },
            c2: {
                label: "TELEMETRY_04",
                grid: `<div><span>ORDER FLOW</span><strong>L2 DEPTH BOOK</strong></div><div><span>BID-ASK SPREAD</span><strong>0.5 BPS · QUEUE</strong></div><div><span>MICROSTRUCTURE</span><strong>HAWKES POINT PROC</strong></div><div><span>LATENCY FRAME</span><strong>SUB-MICROSECOND</strong></div>`
            }
        },
        "cs": {
            c1: {
                label: "COHERENCE_03",
                grid: `<div><span>QUANTUM STATE</span><strong>BLOCH VECTOR |ψ⟩</strong></div><div><span>FIDELITY F</span><strong>99.94% COHERENCE</strong></div><div><span>GATE SET</span><strong>CLIFFORD + T</strong></div><div><span>ENTANGLEMENT</span><strong>BELL STATE |Φ⁺⟩</strong></div>`
            },
            c2: {
                label: "TELEMETRY_04",
                grid: `<div><span>SIMD PIPELINE</span><strong>AVX-512 / METAL GPU</strong></div><div><span>STATEVECTOR</span><strong>2²⁰ AMPLITUDES</strong></div><div><span>REGISTER WIDTH</span><strong>512-BIT VECTOR LANES</strong></div><div><span>EXECUTION MODE</span><strong>HARDWARE-ACCEL</strong></div>`
            }
        },
        "papers": {
            c1: {
                label: "PREPRINT_03",
                grid: `<div><span>INDEX FRAME</span><strong>ARXIV / INSPIRE-HEP</strong></div><div><span>METHODOLOGY</span><strong>ANALYTIC DERIVATION</strong></div><div><span>PEER REVIEW</span><strong>OPEN ACCESS MONO</strong></div><div><span>CITATIONS</span><strong>FORMULATION READY</strong></div>`
            },
            c2: {
                label: "TELEMETRY_04",
                grid: `<div><span>MONOGRAPH</span><strong>IITM DS &amp; QUANT</strong></div><div><span>NUMERICS</span><strong>SYMPLECTIC SOLVER</strong></div><div><span>REPRODUCIBILITY</span><strong>FULL SOURCE CODE</strong></div><div><span>BENCHMARK</span><strong>HARDWARE VERIFIED</strong></div>`
            }
        },
        "courses": {
            c1: {
                label: "SYLLABUS_03",
                grid: `<div><span>INSTITUTION</span><strong>IIT MADRAS</strong></div><div><span>PROGRAMME</span><strong>BS DATA SCIENCE</strong></div><div><span>DISCIPLINE</span><strong>MATH · QUANT · CS</strong></div><div><span>CORE GPA</span><strong>TOP TIER STANDING</strong></div>`
            },
            c2: {
                label: "TELEMETRY_04",
                grid: `<div><span>DUAL DEGREE</span><strong>VBMV BS PHYSICS</strong></div><div><span>LAB TRACK</span><strong>CLASSICAL &amp; QUANTUM</strong></div><div><span>ACCREDITATION</span><strong>DEGREE TRACK</strong></div><div><span>STATUS</span><strong>ACTIVE CONCURRENT</strong></div>`
            }
        },
        "contact": {
            c1: {
                label: "AFFILIATION_03",
                grid: `<div><span>INSTITUTION</span><strong>IIT MADRAS</strong></div><div><span>DISCIPLINE</span><strong>DS · QUANT · CS</strong></div><div><span>DEGREE TRACK</span><strong>BS DATA SCIENCE</strong></div><div><span>ACADEMIC FOCUS</span><strong>COMPUTATIONAL SYSTEMS</strong></div>`
            },
            c2: {
                label: "TELEMETRY_04",
                grid: `<div><span>AVAILABILITY</span><strong>RESEARCH &amp; QUANT</strong></div><div><span>PRIMARY STACK</span><strong>C · PYTHON · GPU · METAL</strong></div><div><span>SECURITY/COMM</span><strong>GPG VERIFIED CHANNEL</strong></div><div><span>CHANNEL STATUS</span><strong>DIRECT LINK READY</strong></div>`
            }
        }
    };

    const build = (inner, sec) => {
        if (inner.querySelector(":scope > .kw-col")) return;
        const blocks = Array.from(inner.children).filter((c) => c.nodeType === 1 && !/^(SCRIPT|STYLE)$/.test(c.tagName));
        if (!blocks.length) return;
        inner.classList.add("hud-inset-grid");

        const isIntro = sec.id === "intro" || (sec.dataset && sec.dataset.sim === "hub:intro");

        const L = document.createElement("div"), R = document.createElement("div");
        L.className = "kw-col l kw-editorial-col" + (isIntro ? " kw-hero-identity" : "");
        R.className = "kw-col r";

        // Move all natural content elements into the left editorial column unboxed
        while (inner.firstChild) {
            L.appendChild(inner.firstChild);
        }

        inner.appendChild(L);
        inner.appendChild(R);
    };

    // Fixed central focal coordinate for diagnostic callout ring (unified at 60% width across all sections)
    const getHeroInSec = (sec, W, H) => {
        return { cx: W * 0.60, cy: H * 0.50 };
    };

    // Project feature descriptor to fixed section-local (x, y) coordinates
    const resolveTarget = (feat, sgn, slotIdx, slotCount, cx, cy, ring, W, H, sec) => {
        const ang = slotCount === 1 ? 0 : (((slotIdx + 0.5) / slotCount) - 0.5) * Math.PI * 0.62;
        return {
            x: cx + sgn * ring * Math.cos(ang),
            y: cy + ring * Math.sin(ang),
            name: (feat && feat.name) || "LOCUS"
        };
    };

    const SVGNS = "http://www.w3.org/2000/svg";
    const allSecs = () => Array.from(document.querySelectorAll(".snap-section"));

    const draw = (sec, secIdx) => {
        if (root.dataset.layout !== "callout") return;
        if (!sec.querySelector(".kw-callout")) {
            const existingSvg = sec.querySelector(":scope > .kw-leaders");
            if (existingSvg) existingSvg.remove();
            if (typeof secIdx === "number") {
                if (window.__CALLOUT_LINES__) delete window.__CALLOUT_LINES__[secIdx];
                if (window.__CALLOUT_RECTS__) delete window.__CALLOUT_RECTS__[secIdx];
            }
            return;
        }
        const W = sec.clientWidth, H = sec.clientHeight;
        if (!W || !H) return;
        let svg = sec.querySelector(":scope > .kw-leaders");
        if (!svg) {
            svg = document.createElementNS(SVGNS, "svg");
            svg.setAttribute("class", "kw-leaders");
            svg.setAttribute("aria-hidden", "true");
            sec.insertBefore(svg, sec.firstChild);
            svg.addEventListener("pointerover", (ev) => {
                const g = ev.target.closest && ev.target.closest(".kw-leader-group");
                if (!g) return;
                const bIdx = g.dataset.boxIdx;
                if (bIdx === undefined) return;
                sec.dataset.hoverBox = bIdx;
                g.classList.add("is-hovered");
                const card = sec.querySelector(`.kw-callout[data-box-idx="${bIdx}"]`);
                if (card) card.classList.add("is-hovered");
            });
            svg.addEventListener("pointerout", (ev) => {
                const g = ev.target.closest && ev.target.closest(".kw-leader-group");
                if (!g) return;
                delete sec.dataset.hoverBox;
                g.classList.remove("is-hovered");
                sec.querySelectorAll(".kw-callout.is-hovered").forEach((c) => c.classList.remove("is-hovered"));
            });
        }

        const { cx, cy } = getHeroInSec(sec, W, H);
        const ring = Math.min(W, H) * 0.265;
        let out = "";

        const simKey = (sec && sec.dataset && sec.dataset.sim) || "hub:intro";
        const rawDomain = (sec && (sec.dataset.domain || (sec.id && sec.id.replace("domain-", "")) || "hub")) || "hub";
        const domKey = rawDomain.replace("domain-", "");
        const feats = SECTION_FEATURES[simKey] || SECTION_FEATURES["hub:domain-" + domKey] || SECTION_FEATURES[domKey] || SECTION_FEATURES["hub:intro"];
        const hoveredIdx = sec.dataset.hoverBox;
        const segs = [];
        const apertureRects = [];

        // Gather all box rects in section space to avoid routing leader lines through sibling boxes
        const allBoxes = Array.from(sec.querySelectorAll(".kw-callout")).map((el) => ({ el, r: posIn(el, sec) }));

        [["l", -1, 1], ["r", 1, 2]].forEach(([side, sgn, featOffset]) => {
            const items = (side === "l")
                ? Array.from(sec.querySelectorAll(`.kw-col.l > .kw-callout, .snap-inner > .kw-sim-overlay, :scope > .kw-sim-overlay`))
                : Array.from(sec.querySelectorAll(`.kw-col.r > .kw-callout`));
            const n = items.length;
            items.forEach((el, i) => {
                const p = posIn(el, sec);
                const boxIdx = el.dataset.boxIdx || String(featOffset + i);
                const feat = feats[(featOffset + i) % feats.length];
                const tgt = resolveTarget(feat, sgn, i, n, cx, cy, ring, W, H, sec);

                // Target aperture dimensions (small rectangle on simulation)
                const rw = 48, rh = 28;

                // Anchor at the inner edge of the header bar (y = p.y + 15)
                const ax = sgn < 0 ? p.x + p.w : p.x;
                const ay = p.y + 15; // centre of the 30px header bar
                let tx = tgt.x, ty = tgt.y;

                // Ensure target sits inward from the box edge
                if (sgn < 0 && tx <= ax + 18) tx = Math.max(ax + 28, cx - ring * 0.65);
                if (sgn > 0 && tx >= ax - 18) tx = Math.min(ax - 28, cx + ring * 0.65);

                // Connect leader line to the outer edge of the small rectangle
                const rx = ax <= tx ? (tx - rw * 0.5) : (tx + rw * 0.5);
                const ry = ty;

                // Route line: diagonal from box header edge (ax, ay) to elbow (ex, ey), then horizontal to aperture edge (rx, ry)
                const dx = rx - ax;
                const dy = ry - ay;
                const diagSpan = Math.min(Math.abs(dx) * 0.48, Math.max(26, Math.abs(dy) * 0.85));
                const stepDir = dx >= 0 ? 1 : -1;
                let ex = ax + stepDir * diagSpan;
                let ey = ry;

                // If horizontal segment at ey would clip another box on the same flank, nudge elbow outside the box
                for (const other of allBoxes) {
                    if (other.el === el) continue;
                    const or = other.r;
                    const minX = Math.min(ax, rx), maxX = Math.max(ax, rx);
                    if (maxX > or.x - 6 && minX < or.x + or.w + 6 && ey > or.y - 8 && ey < or.y + or.h + 8) {
                        ex = sgn < 0 ? Math.max(ex, or.x + or.w + 16) : Math.min(ex, or.x - 16);
                    }
                }

                // Store target coordinates, bearing and aperture dimensions on the element for live crop sampling & 4 Hz metadata
                const azDeg = Math.round(((Math.atan2(ty - cy, tx - cx) * 180 / Math.PI) + 360) % 360);
                const elVal = Math.max(-89.9, Math.min(89.9, ((cy - ty) / Math.max(1, H * 0.5)) * 65));
                const elStr = (elVal >= 0 ? "+" : "") + elVal.toFixed(1);
                el.__kwTarget = { x: tx, y: ty, rw, rh, az: azDeg, el: elStr, name: tgt.name, scale: (feat && feat.scale) || "7.5× · MAG" };
                segs.push([ax, ay, ex, ey], [ex, ey, rx, ry]);

                const isHov = hoveredIdx !== undefined && String(hoveredIdx) === String(boxIdx);
                const cls = "kw-leader-group" + (isHov ? " is-hovered" : "");

                // Corner ticks + mid-edge optical ticks for small aperture rectangle
                const cLen = 6;
                const x0 = tx - rw * 0.5, y0 = ty - rh * 0.5;
                const x1 = tx + rw * 0.5, y1 = ty + rh * 0.5;
                const cornersD = `M${x0.toFixed(1)} ${(y0 + cLen).toFixed(1)} L${x0.toFixed(1)} ${y0.toFixed(1)} L${(x0 + cLen).toFixed(1)} ${y0.toFixed(1)} ` +
                                 `M${(x1 - cLen).toFixed(1)} ${y0.toFixed(1)} L${x1.toFixed(1)} ${y0.toFixed(1)} L${x1.toFixed(1)} ${(y0 + cLen).toFixed(1)} ` +
                                 `M${x0.toFixed(1)} ${(y1 - cLen).toFixed(1)} L${x0.toFixed(1)} ${y1.toFixed(1)} L${(x0 + cLen).toFixed(1)} ${y1.toFixed(1)} ` +
                                 `M${(x1 - cLen).toFixed(1)} ${y1.toFixed(1)} L${x1.toFixed(1)} ${y1.toFixed(1)} L${x1.toFixed(1)} ${(y1 - cLen).toFixed(1)}`;
                const crossD = `M${(tx - 4).toFixed(1)} ${ty.toFixed(1)} L${(tx + 4).toFixed(1)} ${ty.toFixed(1)} M${tx.toFixed(1)} ${(ty - 4).toFixed(1)} L${tx.toFixed(1)} ${(ty + 4).toFixed(1)} ` +
                               `M${x0.toFixed(1)} ${ty.toFixed(1)} L${(x0 + 3).toFixed(1)} ${ty.toFixed(1)} M${(x1 - 3).toFixed(1)} ${ty.toFixed(1)} L${x1.toFixed(1)} ${ty.toFixed(1)} ` +
                               `M${tx.toFixed(1)} ${y0.toFixed(1)} L${tx.toFixed(1)} ${(y0 + 3).toFixed(1)} M${tx.toFixed(1)} ${(y1 - 3).toFixed(1)} L${tx.toFixed(1)} ${y1.toFixed(1)}`;
                const pathD = `M${ax.toFixed(1)} ${ay.toFixed(1)} L${ex.toFixed(1)} ${ey.toFixed(1)} L${rx.toFixed(1)} ${ry.toFixed(1)}`;

                const tagLabel = tgt.name || "LOCUS";
                const tagBgW = Math.max(36, tagLabel.length * 5.6 + 8);
                apertureRects.push({
                    x: x0 - 12,
                    y: y0 - 20,
                    w: Math.max(rw, tagBgW) + 24,
                    h: rh + 32
                });

                out += `<g class="${cls}" data-box-idx="${boxIdx}" style="--kw-idx:${boxIdx}">` +
                       `<path class="kw-line-glow" d="${pathD}"/>` +
                       `<path class="kw-line" d="${pathD}"/>` +
                       `<circle class="kw-node-halo" cx="${ax.toFixed(1)}" cy="${ay.toFixed(1)}" r="4.8"/>` +
                       `<circle class="kw-node" cx="${ax.toFixed(1)}" cy="${ay.toFixed(1)}" r="2.4"/>` +
                       `<circle cx="${ex.toFixed(1)}" cy="${ey.toFixed(1)}" r="1.3" fill="rgb(var(--a, 96, 156, 255))" opacity="0.75"/>` +
                       `<g class="kw-aperture" data-box-idx="${boxIdx}">` +
                       `<rect class="kw-aperture-box" x="${x0.toFixed(1)}" y="${y0.toFixed(1)}" width="${rw}" height="${rh}" rx="1"/>` +
                       `<path class="kw-aperture-corners" d="${cornersD}"/>` +
                       `<path class="kw-aperture-cross" d="${crossD}"/>` +
                       `<circle cx="${tx.toFixed(1)}" cy="${ty.toFixed(1)}" r="1.2" fill="#ffffff" opacity="0.88"/>` +
                       `<rect class="kw-aperture-bg" x="${(x0 - 3).toFixed(1)}" y="${(y0 - 13).toFixed(1)}" width="${tagBgW.toFixed(1)}" height="12" rx="2" fill="rgba(3, 7, 18, 0.82)"/>` +
                       `<text class="kw-aperture-tag" x="${x0.toFixed(1)}" y="${(y0 - 4).toFixed(1)}">${tagLabel}</text>` +
                       `<text class="kw-aperture-sub" x="${x1.toFixed(1)}" y="${(y0 - 4).toFixed(1)}" text-anchor="end">7.5×</text>` +
                       `</g>` +
                       `</g>`;
            });
        });

        window.__CALLOUT_LINES__ = window.__CALLOUT_LINES__ || {};
        window.__CALLOUT_RECTS__ = window.__CALLOUT_RECTS__ || {};
        if (typeof secIdx === "number") {
            window.__CALLOUT_LINES__[secIdx] = segs;
            window.__CALLOUT_RECTS__[secIdx] = allBoxes.map((b) => ({
                x: b.r.x - 16,
                y: b.r.y - 16,
                w: b.r.w + 32,
                h: b.r.h + 32
            })).concat(apertureRects);
        }
        if (svg.__kwLast !== out) { svg.__kwLast = out; svg.innerHTML = out; }
    };

    const ro = window.ResizeObserver ? new ResizeObserver((es) => {
        const secs = new Set(es.map((e) => e.target.closest(".snap-section")).filter(Boolean));
        const list = allSecs();
        secs.forEach((s) => requestAnimationFrame(() => draw(s, list.indexOf(s))));
    }) : null;

    let pmCacheSecs = null, pmCacheSec = null, pmCacheBoxes = null;

    const process = () => {
        const list = allSecs();
        pmCacheSecs = list;
        pmCacheSec = null;
        pmCacheBoxes = null;
        list.forEach((sec, idx) => {
            const inner = sec.querySelector(":scope > .snap-inner");
            if (!inner) return;
            build(inner, sec);
            if (!sec.__kwObs) {
                sec.__kwObs = true;
                if (ro) {
                    ro.observe(sec);
                    ro.observe(inner);
                }
            }
            if (ro) {
                inner.querySelectorAll(".kw-col").forEach((c) => {
                    if (!c.__kwObs) {
                        c.__kwObs = true;
                        ro.observe(c);
                    }
                });
            }
            draw(sec, idx);
        });
    };

    let queued = false;
    const schedule = () => {
        if (queued) return;
        queued = true;
        requestAnimationFrame(() => {
            queued = false;
            process();
        });
    };

    // Live zoom crops & dynamic leader tracking synced with the WebGL render frame (staggered round-robin)
    let lastCropAt = 0;
    let cropCursor = 0;
    let lastLeaderAt = 0;
    let lastMetaAt = 0;
    let fpsSmooth = 90;
    let lastFrameTs = performance.now();
    let cachedAccentSec = null;
    let cachedAccentRgb = "96, 156, 255";
    let cachedAccentLight = "215, 230, 255";

    const resolveSectionAccent = (sec) => {
        if (sec && sec !== cachedAccentSec) {
            cachedAccentSec = sec;
            cropCursor = 0;
            const raw = getComputedStyle(sec).getPropertyValue("--a").trim();
            const m = raw.match(/^(\d+)\s*,\s*(\d+)\s*,\s*(\d+)$/);
            if (m) {
                const r = Number(m[1]), g = Number(m[2]), bl = Number(m[3]);
                cachedAccentRgb = `${r}, ${g}, ${bl}`;
                cachedAccentLight = `${Math.round(r + (255 - r) * 0.72)}, ${Math.round(g + (255 - g) * 0.72)}, ${Math.round(bl + (255 - bl) * 0.72)}`;
            } else {
                cachedAccentRgb = "96, 156, 255";
                cachedAccentLight = "215, 230, 255";
            }
        }
        return { rgb: cachedAccentRgb, lightRgb: cachedAccentLight };
    };

    window.__ON_STAGE_FRAME__ = (stageCanvas, dpr) => {
        if (root.dataset.layout !== "callout" || document.hidden) return;
        const now = performance.now();
        const dt = Math.max(1, now - lastFrameTs);
        lastFrameTs = now;
        fpsSmooth = fpsSmooth * 0.9 + (1000 / dt) * 0.1;

        const S = window.THREAD_STAGE;
        const activeIdx = (S && S.supported && typeof S.currentIndex === "number") ? S.currentIndex : 0;
        const secs = allSecs();
        const activeSec = secs[activeIdx];
        if (!activeSec || !activeSec.querySelector(".kw-callout")) return;

        // Keep active section's ring and leader targets smoothly locked to heroScreen (~24 fps)
        if (now - lastLeaderAt > 350) {
            lastLeaderAt = now;
            draw(activeSec, activeIdx);
        }

        // 4 Hz tabular mono metadata updater (coordinates, scale, live fps and v/c)
        if (now - lastMetaAt > 250) {
            lastMetaAt = now;
            const T = S && S.trans;
            const vNum = (T && T.active) ? Math.min(0.99, 0.45 + 0.54 * Math.sin((T.u || 0) * Math.PI)) : 0.00;
            const fpsTxt = Math.round(Math.min(144, Math.max(24, fpsSmooth))).toString().padStart(2, "0");
            const boxes = activeSec.querySelectorAll(".kw-callout");
            for (let i = 0; i < boxes.length; i++) {
                const b = boxes[i];
                const tgt = b.__kwTarget;
                if (!tgt) continue;
                if (!b.__kwMetaCoord) {
                    b.__kwMetaCoord = b.querySelector(".kw-meta-coord");
                    b.__kwMetaScale = b.querySelector(".kw-meta-scale");
                    b.__kwMetaLive = b.querySelector(".kw-meta-live");
                }
                const isSimOverlay = b.classList.contains("kw-sim-overlay");
                if (isSimOverlay) {
                    if (b.__kwMetaCoord) b.__kwMetaCoord.textContent = `XY ${Math.round(tgt.x).toString().padStart(3, "0")}·${Math.round(tgt.y).toString().padStart(3, "0")}`;
                    if (b.__kwMetaScale && tgt.scale) b.__kwMetaScale.textContent = tgt.scale.split("·")[0].trim();
                    if (b.__kwMetaLive) b.__kwMetaLive.textContent = `${fpsTxt} FPS`;
                } else {
                    if (b.__kwMetaCoord) b.__kwMetaCoord.textContent = `+ [XY ${Math.round(tgt.x).toString().padStart(3, "0")}·${Math.round(tgt.y).toString().padStart(3, "0")}]`;
                    if (b.__kwMetaScale && tgt.scale) b.__kwMetaScale.textContent = tgt.scale.includes("°") ? tgt.scale : `${tgt.scale} · 42.8°`;
                    if (b.__kwMetaLive) b.__kwMetaLive.textContent = `${fpsTxt} FPS · ${vNum.toFixed(2)}c`;
                }
            }
        }

        // Stagger live 2D canvas crop blits round-robin (1 card per ~60 ms tick) to avoid WebGL readback stalls
        if (now - lastCropAt < 60 || fpsSmooth < 24 || document.hidden) return;
        lastCropAt = now;

        const sr = activeSec.getBoundingClientRect();
        if (sr.bottom < 0 || sr.top > window.innerHeight) return;

        const { rgb, lightRgb } = resolveSectionAccent(activeSec);
        const boxes = activeSec.querySelectorAll(".kw-callout");
        if (!boxes.length) return;
        const b = boxes[cropCursor % boxes.length];
        cropCursor = (cropCursor + 1) % boxes.length;

        const cv = b.__kwCropCanvas || b.querySelector("canvas.kw-crop");
        const tgt = b.__kwTarget;
        if (!cv || !tgt) return;
        const ctx2d = b.__kwCropCtx || cv.getContext("2d");
        if (!ctx2d) return;

        const vx = tgt.x + sr.left;
        const vy = tgt.y + sr.top;
        const rw = tgt.rw || 48, rh = tgt.rh || 28;
        const sw = rw * dpr, sh = rh * dpr;
        const sx = Math.max(0, Math.min(stageCanvas.width - sw, vx * dpr - sw * 0.5));
        const sy = Math.max(0, Math.min(stageCanvas.height - sh, vy * dpr - sh * 0.5));

        try {
            const cwTarget = Math.round(cv.clientWidth);
            const chTarget = Math.round(cv.clientHeight);
            if (cwTarget > 0 && chTarget > 0 && (cv.width !== cwTarget || cv.height !== chTarget)) {
                cv.width = cwTarget;
                cv.height = chTarget;
                cv.__vigGrad = null;
            }
            const cw = cv.width, ch = cv.height;
            if (!cw || !ch) return;
            const isCompact = ch < 68;
            ctx2d.clearRect(0, 0, cw, ch);

            // Smooth optical magnification of the simulation particles inside the aperture rectangle
            ctx2d.imageSmoothingEnabled = true;
            ctx2d.imageSmoothingQuality = "medium";
            ctx2d.globalAlpha = 0.94;
            ctx2d.drawImage(stageCanvas, sx, sy, sw, sh, 0, 0, cw, ch);
            ctx2d.globalAlpha = 1.0;

            // Cached optical edge vignette for contrast & phosphor framing
            if (!cv.__vigGrad) {
                const vg = ctx2d.createRadialGradient(cw * 0.5, ch * 0.5, Math.min(cw, ch) * 0.35, cw * 0.5, ch * 0.5, Math.max(cw, ch) * 0.72);
                vg.addColorStop(0, "rgba(2, 6, 16, 0)");
                vg.addColorStop(1, "rgba(2, 6, 16, 0.55)");
                cv.__vigGrad = vg;
            }
            ctx2d.fillStyle = cv.__vigGrad;
            ctx2d.fillRect(0, 0, cw, ch);

            const t = now * 0.0018;

            // Micro-grid raster in background
            ctx2d.strokeStyle = `rgba(${rgb}, 0.10)`;
            ctx2d.lineWidth = 0.6;
            ctx2d.beginPath();
            for (let gx = 18; gx < cw; gx += 20) { ctx2d.moveTo(gx, 0); ctx2d.lineTo(gx, ch); }
            for (let gy = 12; gy < ch; gy += 16) { ctx2d.moveTo(0, gy); ctx2d.lineTo(cw, gy); }
            ctx2d.stroke();

            // Corner ticks ┌ ┐ └ ┘ inside viewport
            ctx2d.strokeStyle = `rgba(${rgb}, 0.85)`;
            ctx2d.lineWidth = 1.4;
            const csz = isCompact ? 5 : 7;
            for (const [cx0, cy0, sx0, sy0] of [[6, 6, 1, 1], [cw - 6, 6, -1, 1], [6, ch - 6, 1, -1], [cw - 6, ch - 6, -1, -1]]) {
                ctx2d.beginPath();
                ctx2d.moveTo(cx0, cy0 + sy0 * csz);
                ctx2d.lineTo(cx0, cy0);
                ctx2d.lineTo(cx0 + sx0 * csz, cy0);
                ctx2d.stroke();
            }

            // Layout geometry with generous padding from corner brackets
            const padL = 16;
            const padR = 16;
            const radarR = isCompact
                ? Math.max(10, Math.min(14, (ch - 18) * 0.5))
                : Math.max(14, Math.min(22, (ch - 38) * 0.44));
            const rScale = radarR / 24;
            const rx = cw - padR - radarR - 2;
            const ry = isCompact ? ch * 0.5 : 28 + (ch - 38) * 0.5;

            const badgeW = isCompact ? 58 : Math.min(92, Math.max(68, cw * 0.32));
            const badgeH = isCompact ? 14 : 15;
            const badgeX = isCompact ? (rx - radarR - 8 - badgeW) : (cw - padR - badgeW);
            const badgeY = isCompact ? 9 : 10;

            // Optical Magnification Zoom Badge
            ctx2d.fillStyle = `rgba(${rgb}, 0.18)`;
            ctx2d.fillRect(badgeX, badgeY, badgeW, badgeH);
            ctx2d.strokeStyle = `rgba(${rgb}, 0.55)`;
            ctx2d.lineWidth = 0.8;
            ctx2d.strokeRect(badgeX, badgeY, badgeW, badgeH);
            ctx2d.fillStyle = `rgb(${lightRgb})`;
            ctx2d.font = isCompact ? "600 7.5px monospace" : "600 8px monospace";
            ctx2d.fillText(badgeW >= 88 ? "● MAG 7.5× ZOOM" : "● MAG 7.5×", badgeX + 5, badgeY + (isCompact ? 9.5 : 10.5), badgeW - 8);

            // Tactical Telemetry Header (padded cleanly inside top-left corner bracket)
            const maxTopW = Math.max(40, badgeX - padL - 8);
            const maxMidW = Math.max(40, rx - radarR - padL - 12);
            ctx2d.fillStyle = `rgba(${rgb}, 0.95)`;
            ctx2d.font = isCompact ? "600 7.5px monospace" : "600 8.5px monospace";
            ctx2d.fillText("TARGET ACQUIRE · LOCK", padL, isCompact ? 16 : 20, maxTopW);

            ctx2d.fillStyle = `rgba(${lightRgb}, 0.78)`;
            ctx2d.font = isCompact ? "500 7.5px monospace" : "500 8px monospace";
            ctx2d.fillText(`AZ ${tgt.az ?? 312}° · EL ${tgt.el ?? "+46.2"}°`, padL, isCompact ? 26 : 32, maxTopW);

            // Bold Feature Name (+ micro optical scale ruler when height permits)
            ctx2d.fillStyle = "#ffffff";
            ctx2d.font = isCompact ? "700 9px monospace" : "700 11px monospace";
            ctx2d.fillText(tgt.name || "RELATIVISTIC JET", padL, isCompact ? (ch - 10) : Math.min(62, ch - 24), maxMidW);

            if (!isCompact) {
                const rulerEnd = Math.min(113, rx - radarR - 14);
                if (rulerEnd > padL + 24) {
                    ctx2d.strokeStyle = `rgba(${rgb}, 0.42)`;
                    ctx2d.lineWidth = 0.9;
                    ctx2d.beginPath();
                    ctx2d.moveTo(padL, ch - 11); ctx2d.lineTo(rulerEnd, ch - 11);
                    for (let tx0 = padL; tx0 <= rulerEnd; tx0 += 12) {
                        const th = ((tx0 - padL) % 36 === 0) ? 4 : 2;
                        ctx2d.moveTo(tx0, ch - 11); ctx2d.lineTo(tx0, ch - 11 - th);
                    }
                    ctx2d.stroke();
                }
            }

            // Circular Radar Reticle (true circle scaled to radarR)
            const rot = reducedMotion ? 0.6 : t * 1.8;

            // Smoother phosphor persistence radar sweep glow (4-step trailing wedge)
            if (!reducedMotion) {
                const sweepSpan = 0.95;
                for (let s = 0; s < 4; s++) {
                    const a0 = rot - sweepSpan * (1 - s / 4);
                    const a1 = rot - sweepSpan * (1 - (s + 1) / 4);
                    ctx2d.fillStyle = `rgba(${rgb}, ${(0.04 + s * 0.045).toFixed(3)})`;
                    ctx2d.beginPath();
                    ctx2d.moveTo(rx, ry);
                    ctx2d.arc(rx, ry, radarR * 0.98, a0, a1);
                    ctx2d.closePath();
                    ctx2d.fill();
                }
            }

            // Outer dashed circle + 12 radial degree ticks
            ctx2d.strokeStyle = `rgba(${rgb}, 0.45)`;
            ctx2d.lineWidth = 1.2;
            ctx2d.setLineDash([3, 3]);
            ctx2d.beginPath(); ctx2d.arc(rx, ry, radarR, 0, Math.PI * 2); ctx2d.stroke();
            ctx2d.setLineDash([]);
            ctx2d.strokeStyle = `rgba(${lightRgb}, 0.45)`;
            ctx2d.lineWidth = 0.9;
            ctx2d.beginPath();
            for (let k0 = 0; k0 < 12; k0++) {
                const ang = (k0 / 12) * Math.PI * 2;
                const rIn = (k0 % 3 === 0 ? 20.5 : 22.0) * rScale;
                const rOut = 24.5 * rScale;
                ctx2d.moveTo(rx + Math.cos(ang) * rIn, ry + Math.sin(ang) * rIn);
                ctx2d.lineTo(rx + Math.cos(ang) * rOut, ry + Math.sin(ang) * rOut);
            }
            ctx2d.stroke();

            // Inner circle
            ctx2d.strokeStyle = `rgba(${lightRgb}, 0.72)`;
            ctx2d.lineWidth = 1;
            ctx2d.beginPath(); ctx2d.arc(rx, ry, 14 * rScale, 0, Math.PI * 2); ctx2d.stroke();

            // Rotating scanner needle + bright tip node
            const nx = rx + Math.cos(rot) * radarR, ny = ry + Math.sin(rot) * radarR;
            ctx2d.strokeStyle = `rgba(${rgb}, 0.95)`;
            ctx2d.lineWidth = 1.4;
            ctx2d.beginPath();
            ctx2d.moveTo(rx, ry);
            ctx2d.lineTo(nx, ny);
            ctx2d.stroke();
            ctx2d.fillStyle = `rgb(${lightRgb})`;
            ctx2d.beginPath(); ctx2d.arc(nx, ny, 1.5, 0, Math.PI * 2); ctx2d.fill();

            // Target bracket [ ] with subtle phosphor/chromatic accent
            const bsz = 6 * rScale;
            const brkOff = 9 * rScale;
            ctx2d.strokeStyle = `rgba(${rgb}, 0.45)`;
            ctx2d.lineWidth = 1.2;
            for (const [bx, by] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
                const px = rx + bx * brkOff + 0.7, py = ry + by * brkOff - 0.5;
                ctx2d.beginPath();
                ctx2d.moveTo(px, py - by * bsz); ctx2d.lineTo(px, py); ctx2d.lineTo(px - bx * bsz, py);
                ctx2d.stroke();
            }
            ctx2d.strokeStyle = "#ffffff";
            ctx2d.lineWidth = 1.2;
            for (const [bx, by] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
                const px = rx + bx * brkOff, py = ry + by * brkOff;
                ctx2d.beginPath();
                ctx2d.moveTo(px, py - by * bsz); ctx2d.lineTo(px, py); ctx2d.lineTo(px - bx * bsz, py);
                ctx2d.stroke();
            }
            ctx2d.fillStyle = `rgba(${rgb}, 0.95)`;
            ctx2d.beginPath(); ctx2d.arc(rx, ry, 1.4, 0, Math.PI * 2); ctx2d.fill();

            // Delicate holographic horizontal laser scan line with soft phosphor trail
            if (!reducedMotion) {
                const scanY = (now * 0.05) % ch;
                ctx2d.fillStyle = `rgba(${rgb}, 0.08)`;
                ctx2d.fillRect(0, scanY - 5, cw, 5);
                ctx2d.fillStyle = `rgba(${lightRgb}, 0.32)`;
                ctx2d.fillRect(0, scanY, cw, 1.2);
            }
        } catch (e) {}
    };

    // Subtle pointer parallax (<= 6px) on callout boxes, disabled under prefers-reduced-motion
    if (!reducedMotion) {
        let pmQueued = false, pmX = 0, pmY = 0;
        window.addEventListener("pointermove", (e) => {
            if (root.dataset.layout !== "callout") return;
            pmX = e.clientX; pmY = e.clientY;
            if (pmQueued) return;
            pmQueued = true;
            requestAnimationFrame(() => {
            pmQueued = false;
            const nx = (pmX / Math.max(1, window.innerWidth)) - 0.5;
            const ny = (pmY / Math.max(1, window.innerHeight)) - 0.5;
            const S = window.THREAD_STAGE;
            const activeIdx = (S && S.supported && typeof S.currentIndex === "number") ? S.currentIndex : 0;
            const secs = (pmCacheSecs && pmCacheSecs.length && pmCacheSecs[0].isConnected) ? pmCacheSecs : (pmCacheSecs = allSecs());
            const activeSec = secs[activeIdx];
            if (!activeSec) return;
            // Cache active section's callout nodes to avoid repeated DOM walks on pointermove
            if (activeSec !== pmCacheSec || !pmCacheBoxes) {
                pmCacheSec = activeSec;
                pmCacheBoxes = activeSec.querySelectorAll(".kw-callout");
            }
            for (let i = 0; i < pmCacheBoxes.length; i++) {
                const b = pmCacheBoxes[i];
                const factor = (i % 2 === 0 ? 4.5 : 6.0);
                b.style.setProperty("--px", (nx * factor).toFixed(2) + "px");
                b.style.setProperty("--py", (ny * factor).toFixed(2) + "px");
            }
            });
        }, { passive: true });
    }

    new MutationObserver((ms) => {
        if (ms.some((m) => !(m.target.closest && (m.target.closest(".kw-leaders") || m.target.closest(".kw-meta") || m.target.closest(".kw-crop-wrap") || m.target.closest(".kw-hdr") || m.target.closest(".kw-eq-readout"))))) {
            schedule();
        }
    }).observe(document.body || root, { childList: true, subtree: true });

    if (mq.addEventListener) mq.addEventListener("change", schedule);
    else if (mq.addListener) mq.addListener(schedule);
    window.addEventListener("load", schedule);
    window.addEventListener("resize", schedule, { passive: true });
    if (document.fonts && document.fonts.ready) {
        document.fonts.ready.then(schedule);
    }
    schedule();
})();