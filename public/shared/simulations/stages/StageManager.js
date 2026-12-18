/* Modular Section Stage Manager with HDR Selective Bloom & Legacy Particle Fallback
   (shared/simulations/stages/StageManager.js)
   Exposes window.StageManager and window.STAGE_MANAGER. */
(function (root, factory) {
    if (typeof module === "object" && module.exports) {
        module.exports = factory(root);
    } else {
        var api = factory(root);
        root.StageManager = api.StageManager;
        root.StarfieldBackdrop = api.StarfieldBackdrop;
        root.STAGE_MANAGER = api.singleton;
        root.KW = root.KW || {};
        root.KW.STAGE_MANAGER = api.singleton;
    }
}(typeof self !== "undefined" ? self : this, function (root) {
    "use strict";

    var FS_QUAD_VS = [
        "varying vec2 vUv;",
        "void main() {",
        "    vUv = uv;",
        "    gl_Position = vec4(position.xy, 0.0, 1.0);",
        "}"
    ].join("\n");

    var BRIGHT_PASS_FS = [
        "precision highp float;",
        "uniform sampler2D uScene;",
        "uniform float uThreshold;",
        "varying vec2 vUv;",
        "void main() {",
        "    vec3 c = texture2D(uScene, vUv).rgb;",
        "    float lum = dot(c, vec3(0.2126, 0.7152, 0.0722));",
        "    float knee = 0.16;",
        "    float soft = clamp((lum - uThreshold + knee) / (2.0 * knee), 0.0, 1.0);",
        "    soft = soft * soft * (3.0 - 2.0 * soft);",
        "    float contrib = max(lum - uThreshold, 0.0) + soft * knee * 0.35;",
        "    float scale = contrib / max(lum, 1e-4);",
        "    gl_FragColor = vec4(c * scale, 1.0);",
        "}"
    ].join("\n");

    var BLUR_PASS_FS = [
        "precision highp float;",
        "uniform sampler2D uTex;",
        "uniform vec2 uDir;",
        "varying vec2 vUv;",
        "void main() {",
        "    vec3 sum = texture2D(uTex, vUv).rgb * 0.2270270;",
        "    sum += texture2D(uTex, vUv + uDir * 1.3846154).rgb * 0.3162162;",
        "    sum += texture2D(uTex, vUv - uDir * 1.3846154).rgb * 0.3162162;",
        "    sum += texture2D(uTex, vUv + uDir * 3.2307692).rgb * 0.0702703;",
        "    sum += texture2D(uTex, vUv - uDir * 3.2307692).rgb * 0.0702703;",
        "    gl_FragColor = vec4(sum, 1.0);",
        "}"
    ].join("\n");

    var COMPOSITE_FS = [
        "precision highp float;",
        "uniform sampler2D uScene;",
        "uniform sampler2D uBloom;",
        "uniform float uBloomStrength;",
        "uniform float uOpacity;",
        "uniform vec2 uRes;",
        "uniform float uTime;",
        "uniform float uGrain;",
        "uniform float uVignette;",
        "uniform float uCaStrength;",
        "uniform float uLensActive;",
        "uniform vec2 uPointerUV;",
        "varying vec2 vUv;",
        "vec3 acesFilmic(vec3 x) {",
        "    const float a = 2.51;",
        "    const float b = 0.03;",
        "    const float c = 2.43;",
        "    const float d = 0.59;",
        "    const float e = 0.14;",
        "    return clamp((x * (a * x + b)) / (x * (c * x + d) + e), 0.0, 1.0);",
        "}",
        "float hash12(vec2 p) {",
        "    vec3 p3 = fract(vec3(p.xyx) * 0.1031);",
        "    p3 += dot(p3, p3.yzx + 33.33);",
        "    return fract((p3.x + p3.y) * p3.z);",
        "}",
        "void main() {",
        "    vec2 uv = vUv;",
        "    float lensRim = 0.0;",
        "    vec2 lensDisp = vec2(0.0);",
        "    if (uLensActive > 0.001) {",
        "        float aspect = uRes.x / max(1.0, uRes.y);",
        "        vec2 delta = uv - uPointerUV;",
        "        vec2 deltaAspect = vec2(delta.x * aspect, delta.y);",
        "        float dist = length(deltaAspect);",
        "        float px = 1.0 / max(1.0, uRes.y);",
        "        float lensRadius = 0.13 * mix(0.65, 1.0, uLensActive);",
        "        float lensMask = smoothstep(lensRadius, lensRadius - px * 3.0, dist) * uLensActive;",
        "        float rNorm = clamp(dist / max(1e-4, lensRadius), 0.0, 1.0);",
        "        float mag = mix(1.0, 1.0 / 2.2, lensMask * (1.0 - 0.14 * rNorm * rNorm));",
        "        uv = clamp(uPointerUV + delta * mag, 0.001, 0.999);",
        "        float rimDist = abs(dist - lensRadius);",
        "        lensRim = (1.0 - smoothstep(0.0, px * 1.4, rimDist)) * uLensActive;",
        "        lensDisp = (dist > 1e-4 ? (deltaAspect / dist) : vec2(0.0)) * (lensRim * 0.0016);",
        "    }",
        "    vec2 dCenter = uv - 0.5;",
        "    float edgeR2 = dot(dCenter, dCenter);",
        "    vec3 sceneRgb;",
        "    if ((uCaStrength > 0.00005 && edgeR2 > 0.04) || lensRim > 0.001) {",
        "        vec2 caVec = dCenter * (uCaStrength * edgeR2 * 2.2) + lensDisp;",
        "        sceneRgb.r = texture2D(uScene, clamp(uv + caVec, 0.001, 0.999)).r;",
        "        sceneRgb.g = texture2D(uScene, uv).g;",
        "        sceneRgb.b = texture2D(uScene, clamp(uv - caVec, 0.001, 0.999)).b;",
        "    } else {",
        "        sceneRgb = texture2D(uScene, uv).rgb;",
        "    }",
        "    vec3 bloomRgb = texture2D(uBloom, uv).rgb;",
        "    vec3 hdr = sceneRgb * 1.05 + bloomRgb * uBloomStrength;",
        "    vec3 mapped = acesFilmic(hdr);",
        "    vec3 srgb = pow(mapped, vec3(1.0 / 2.2));",
        "    float vig = 1.0 - uVignette * smoothstep(0.18, 0.92, edgeR2 * 1.85);",
        "    srgb *= vig;",
        "    float nonBlackMask = smoothstep(0.0, 0.02, max(srgb.r, max(srgb.g, srgb.b)));",
        "    vec2 grainSeed = gl_FragCoord.xy + fract(uTime * 17.31) * 413.0;",
        "    float tpdf = (hash12(grainSeed) + hash12(grainSeed + vec2(37.17, 19.83))) - 1.0;",
        "    srgb = clamp(srgb + tpdf * (uGrain * 0.5) * nonBlackMask, 0.0, 1.0);",
        "    if (lensRim > 0.001) {",
        "        srgb = mix(srgb, vec3(0.886, 0.910, 0.941), lensRim * 0.45);",
        "    }",
        "    gl_FragColor = vec4(srgb * uOpacity, 1.0);",
        "}"
    ].join("\n");

    function clamp(v, lo, hi) {
        return v < lo ? lo : (v > hi ? hi : v);
    }

    function mulberry32(seed) {
        var a = seed >>> 0;
        return function () {
            a |= 0;
            a = (a + 0x6D2B79F5) | 0;
            var t = Math.imul(a ^ (a >>> 15), 1 | a);
            t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
            return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
        };
    }

    var STAR_LAYER_A_VS = [
        "attribute float aSize;",
        "attribute vec3 aColour;",
        "uniform float uDpr;",
        "varying vec3 vColour;",
        "void main() {",
        "    vec3 rotPos = mat3(viewMatrix) * position;",
        "    vec4 clip = projectionMatrix * vec4(rotPos, 1.0);",
        "    clip.z = clip.w * 0.999;",
        "    gl_Position = clip;",
        "    gl_PointSize = clamp(aSize * uDpr, 1.0, 6.0);",
        "    vColour = aColour;",
        "}"
    ].join("\n");

    var STAR_LAYER_A_FS = [
        "precision highp float;",
        "uniform float uWarpFactor;",
        "uniform float uBloomThreshold;",
        "varying vec3 vColour;",
        "void main() {",
        "    vec2 p = gl_PointCoord * 2.0 - 1.0;",
        "    float d2 = dot(p, p);",
        "    if (d2 > 1.0) discard;",
        "    float core = exp(-d2 * 7.5);",
        "    float halo = exp(-d2 * 2.8);",
        "    vec3 blueTint = vec3(0.376, 0.647, 0.980);",
        "    vec3 starCol = mix(blueTint, vec3(1.0, 1.0, 1.0), smoothstep(0.15, 0.65, core));",
        "    float warp = clamp(uWarpFactor, 0.0, 1.0);",
        "    starCol = mix(starCol, blueTint, warp * 0.45);",
        "    float dim = mix(1.0, 0.35, warp);",
        "    vec3 rgb = max(vec3(0.0), starCol * vColour * dim * halo);",
        "    rgb = min(rgb, vec3(max(0.0, uBloomThreshold) * 0.89));",
        "    gl_FragColor = vec4(rgb, halo);",
        "}"
    ].join("\n");

    var WARP_LAYER_B_VS = [
        "attribute float aSize;",
        "attribute float aSeed;",
        "uniform float uTime;",
        "uniform float uWarpFactor;",
        "uniform float uDpr;",
        "varying float vSeed;",
        "void main() {",
        "    vec3 pos = position;",
        "    float speed = 18.0 + aSeed * 36.0;",
        "    pos.z = mod(pos.z + uTime * speed, 120.0) - 120.0;",
        "    vec4 mvPos = viewMatrix * vec4(pos, 1.0);",
        "    gl_Position = projectionMatrix * mvPos;",
        "    float dist = max(1.0, -mvPos.z);",
        "    float warp = clamp(uWarpFactor, 0.0, 1.0);",
        "    gl_PointSize = clamp((aSize * (80.0 / dist)) * uDpr * mix(0.8, 1.6, warp), 1.0, 8.0);",
        "    vSeed = aSeed;",
        "}"
    ].join("\n");

    var WARP_LAYER_B_FS = [
        "precision highp float;",
        "uniform float uWarpFactor;",
        "uniform float uBloomThreshold;",
        "varying float vSeed;",
        "void main() {",
        "    if (uWarpFactor <= 0.05) {",
        "        gl_FragColor = vec4(0.0);",
        "        return;",
        "    }",
        "    vec2 p = gl_PointCoord * 2.0 - 1.0;",
        "    float d2 = dot(p, p);",
        "    if (d2 > 1.0) discard;",
        "    float core = exp(-d2 * 7.5);",
        "    float halo = exp(-d2 * 2.8);",
        "    float fade = smoothstep(0.05, 1.0, uWarpFactor);",
        "    vec3 blueTint = vec3(0.376, 0.647, 0.980);",
        "    vec3 col = mix(blueTint, vec3(1.0, 1.0, 1.0), smoothstep(0.15, 0.65, core) * 0.7 + vSeed * 0.2);",
        "    vec3 rgb = min(col * halo * fade * 0.75, vec3(max(0.0, uBloomThreshold) * 0.89));",
        "    gl_FragColor = vec4(rgb, halo * fade);",
        "}"
    ].join("\n");

    function StarfieldBackdrop(THREE, opts) {
        opts = opts || {};
        this._THREE = THREE;
        this.scene = new THREE.Scene();
        this._time = 0;

        var isMobile = typeof window !== "undefined" && window.innerWidth <= 768;
        var starCount = isMobile ? 2000 : 4000;
        var bloomThreshold = typeof opts.bloomThreshold === "number" ? opts.bloomThreshold : getLookThreshold();
        var dpr = typeof opts.dpr === "number" ? opts.dpr : 1.0;

        // Layer A: Static Isotropic Celestial Sphere (R = 120.0)
        var rndA = mulberry32(0xC31E571A);
        var posA = new Float32Array(starCount * 3);
        var colA = new Float32Array(starCount * 3);
        var sizeA = new Float32Array(starCount);
        var R = 120.0;
        var maxLum = Math.min(0.819, bloomThreshold * 0.819);

        for (var i = 0; i < starCount; i++) {
            var u = rndA();
            var v = rndA();
            var cosT = 2.0 * u - 1.0;
            var sinT = Math.sqrt(Math.max(0.0, 1.0 - cosT * cosT));
            var phi = 2.0 * Math.PI * v;

            var m = rndA();
            var size, lum, t;
            if (m < 0.90) {
                t = Math.pow(rndA(), 2.6);
                size = 1.5 + 0.5 * t;
                lum = 0.22 + 0.34 * t;
            } else {
                t = Math.pow(rndA(), 1.8);
                size = 2.1 + 1.1 * t;
                lum = Math.min(maxLum, 0.55 + 0.27 * t);
            }
            lum = Math.min(lum, maxLum);

            var i3 = i * 3;
            posA[i3 + 0] = R * sinT * Math.cos(phi);
            posA[i3 + 1] = R * cosT;
            posA[i3 + 2] = R * sinT * Math.sin(phi);
            colA[i3 + 0] = lum;
            colA[i3 + 1] = lum;
            colA[i3 + 2] = lum;
            sizeA[i] = size;
        }

        this._celestialGeo = new THREE.BufferGeometry();
        this._celestialGeo.setAttribute("position", new THREE.BufferAttribute(posA, 3));
        this._celestialGeo.setAttribute("aColour", new THREE.BufferAttribute(colA, 3));
        this._celestialGeo.setAttribute("aSize", new THREE.BufferAttribute(sizeA, 1));

        this._celestialMat = new THREE.ShaderMaterial({
            uniforms: {
                uDpr: { value: dpr },
                uWarpFactor: { value: 0.0 },
                uBloomThreshold: { value: bloomThreshold }
            },
            vertexShader: STAR_LAYER_A_VS,
            fragmentShader: STAR_LAYER_A_FS,
            depthTest: false,
            depthWrite: false,
            transparent: true,
            blending: THREE.AdditiveBlending
        });

        this.celestialMesh = new THREE.Points(this._celestialGeo, this._celestialMat);
        this.celestialMesh.frustumCulled = false;
        this.scene.add(this.celestialMesh);

        // Layer B: Velocity-Gated Cylindrical Warp Volume (1600 points, r in [14, 160], z in [-120, 0])
        var warpCount = 1600;
        var rndB = mulberry32(0x57415250);
        var posB = new Float32Array(warpCount * 3);
        var sizeB = new Float32Array(warpCount);
        var seedB = new Float32Array(warpCount);

        for (var j = 0; j < warpCount; j++) {
            var theta = 2.0 * Math.PI * rndB();
            var r = 14.0 + (160.0 - 14.0) * Math.sqrt(rndB());
            var z = -120.0 * rndB();
            var j3 = j * 3;
            posB[j3 + 0] = r * Math.cos(theta);
            posB[j3 + 1] = r * Math.sin(theta);
            posB[j3 + 2] = z;
            sizeB[j] = 1.4 + 1.8 * rndB();
            seedB[j] = rndB();
        }

        this._warpGeo = new THREE.BufferGeometry();
        this._warpGeo.setAttribute("position", new THREE.BufferAttribute(posB, 3));
        this._warpGeo.setAttribute("aSize", new THREE.BufferAttribute(sizeB, 1));
        this._warpGeo.setAttribute("aSeed", new THREE.BufferAttribute(seedB, 1));

        this._warpMat = new THREE.ShaderMaterial({
            uniforms: {
                uTime: { value: 0.0 },
                uWarpFactor: { value: 0.0 },
                uDpr: { value: dpr },
                uBloomThreshold: { value: bloomThreshold }
            },
            vertexShader: WARP_LAYER_B_VS,
            fragmentShader: WARP_LAYER_B_FS,
            depthTest: false,
            depthWrite: false,
            transparent: true,
            blending: THREE.AdditiveBlending
        });

        this.warpMesh = new THREE.Points(this._warpGeo, this._warpMat);
        this.warpMesh.frustumCulled = false;
        this.warpMesh.visible = false;
        this.scene.add(this.warpMesh);
    }

    StarfieldBackdrop.prototype.update = function (dt, warpFactor, dpr, bloomThreshold) {
        var wf = clamp(typeof warpFactor === "number" ? warpFactor : 0.0, 0.0, 1.0);
        this._celestialMat.uniforms.uWarpFactor.value = wf;
        if (typeof dpr === "number") {
            this._celestialMat.uniforms.uDpr.value = dpr;
            this._warpMat.uniforms.uDpr.value = dpr;
        }
        if (typeof bloomThreshold === "number") {
            this._celestialMat.uniforms.uBloomThreshold.value = bloomThreshold;
            this._warpMat.uniforms.uBloomThreshold.value = bloomThreshold;
        }

        this.warpMesh.visible = wf >= 0.001;
        this._warpMat.uniforms.uWarpFactor.value = wf;
        if (this.warpMesh.visible) {
            this._time += (dt || 0.0) * (0.35 + wf * 1.65);
            this._warpMat.uniforms.uTime.value = this._time;
        }
    };

    StarfieldBackdrop.prototype.dispose = function () {
        if (this._celestialGeo) this._celestialGeo.dispose();
        if (this._celestialMat) this._celestialMat.dispose();
        if (this._warpGeo) this._warpGeo.dispose();
        if (this._warpMat) this._warpMat.dispose();
        this._celestialGeo = null;
        this._celestialMat = null;
        this._warpGeo = null;
        this._warpMat = null;
        this.celestialMesh = null;
        this.warpMesh = null;
        this.scene = null;
    };

    function getLookThreshold() {
        var tf = root.THREAD_FORMATIONS;
        if (tf && tf.LOOK && typeof tf.LOOK.bloomThreshold === "number") return tf.LOOK.bloomThreshold;
        var tm = root.THREAD_MATH;
        if (tm && tm.LOOK && typeof tm.LOOK.bloomThreshold === "number") return tm.LOOK.bloomThreshold;
        return 1.0;
    }

    function getCentredFlag(width) {
        if (typeof document !== "undefined" && document.documentElement) {
            if (document.documentElement.dataset && document.documentElement.dataset.layout === "callout") {
                return true;
            }
        }
        return width <= 768;
    }

    function StageManager() {
        this._registry = new Map();
        this._instances = new Map();
        this._compiled = new Set();
        this._activeKey = null;
        this._activeStage = null;
        this._disposed = false;

        this.canvas = null;
        this.renderer = null;
        this.camera = null;
        this._starCam = null;
        this._starBackdrop = null;
        this._bloomReady = false;
        this._sceneRT = null;
        this._bloomRT1 = null;
        this._bloomRT2 = null;
        this._quadGeo = null;
        this._quadCam = null;
        this._brightScene = null;
        this._brightMat = null;
        this._blurScene = null;
        this._blurMat = null;
        this._compScene = null;
        this._compMat = null;

        this._rafId = 0;
        this._lastNow = 0;
        this._elapsed = 0;
        this._targetPtrX = 0;
        this._targetPtrY = 0;
        this._ptrX = 0;
        this._ptrY = 0;
        this._lensDown = false;
        this._lensDownTime = 0;
        this._suppressNextClick = false;
        this._lensActive = 0;
        this._pointerUV = { x: 0.5, y: 0.5 };
        this._ingressZ = 0;
        this._ingressScale = 1;
        this._ingressOpacity = 1;
        this._shipScreenPos = { x: 0, y: 0, active: false };

        this._state = {
            time: 0,
            pointerX: 0,
            pointerY: 0,
            centred: false,
            isMobile: false,
            ingressZ: 0,
            ingressScale: 1,
            ingressOpacity: 1,
            reducedMotion: false,
            shipScreenPos: this._shipScreenPos
        };

        this._listeners = [];
        this._eventsBound = false;
        this._reducedMQ = (typeof window !== "undefined" && window.matchMedia)
            ? window.matchMedia("(prefers-reduced-motion: reduce)")
            : null;
    }

    StageManager.prototype.registerStage = function (simKey, ctorOrFactory) {
        if (!simKey || typeof ctorOrFactory !== "function") return;
        this._registry.set(simKey, ctorOrFactory);
    };

    StageManager.prototype._resolveCtor = function (simKey) {
        var ctor = this._registry.get(simKey);
        if (!ctor && simKey === "hub:domain-math" && typeof root.ResearchManifoldStage === "function") {
            ctor = root.ResearchManifoldStage;
            this._registry.set(simKey, ctor);
        }
        return ctor || null;
    };

    StageManager.prototype.hasCustomStage = function (simKey) {
        return Boolean(this._resolveCtor(simKey));
    };

    StageManager.prototype.getActiveKey = function () {
        return this._activeKey;
    };

    StageManager.prototype.getActiveStage = function () {
        return this._activeStage;
    };

    StageManager.prototype.isCustomStageActive = function () {
        return Boolean(this._activeStage);
    };

    StageManager.prototype._listen = function (target, type, fn, opts) {
        if (!target || !target.addEventListener) return;
        target.addEventListener(type, fn, opts);
        this._listeners.push({ target: target, type: type, fn: fn, opts: opts });
    };

    StageManager.prototype._bindEvents = function () {
        if (this._eventsBound || typeof window === "undefined") return;
        this._eventsBound = true;
        var self = this;

        var updateUV = function (e) {
            var w = Math.max(1, window.innerWidth);
            var h = Math.max(1, window.innerHeight);
            self._pointerUV.x = clamp(e.clientX / w, 0.0, 1.0);
            self._pointerUV.y = clamp(1.0 - (e.clientY / h), 0.0, 1.0);
        };

        this._listen(window, "pointerdown", function (e) {
            if (!self._activeStage || self._disposed) return;
            if (e.button !== undefined && e.button !== 0) return;
            var target = e.target;
            if (target && target.closest && target.closest("a, button, input, select, textarea, [role='button'], .kw-eq-hud, .nav, .snap-pager, .card, .pill, .stage-debug-hud")) {
                return;
            }
            self._lensDown = true;
            self._lensDownTime = performance.now();
            self._suppressNextClick = false;
            updateUV(e);
        }, { passive: true });

        this._listen(window, "pointermove", function (e) {
            var w = Math.max(1, window.innerWidth);
            var h = Math.max(1, window.innerHeight);
            self._targetPtrX = clamp((e.clientX / w) * 2.0 - 1.0, -1.0, 1.0);
            self._targetPtrY = clamp((e.clientY / h) * 2.0 - 1.0, -1.0, 1.0);
            updateUV(e);
        }, { passive: true });

        this._listen(window, "pointerup", function () {
            if (self._lensDown && (performance.now() - self._lensDownTime >= 200)) {
                self._suppressNextClick = true;
            }
            self._lensDown = false;
        }, { passive: true });

        this._listen(window, "pointercancel", function () { self._lensDown = false; }, { passive: true });
        this._listen(window, "blur", function () { self._lensDown = false; }, { passive: true });
        if (typeof document !== "undefined") {
            this._listen(document, "pointerleave", function () { self._lensDown = false; }, { passive: true });
        }

        this._listen(window, "resize", function () {
            self.resize();
        }, { passive: true });

        this._listen(window, "click", function (e) {
            if (!self._activeStage || self._disposed) return;
            if (typeof document !== "undefined" && document.hidden) return;
            if (self._suppressNextClick) {
                self._suppressNextClick = false;
                return;
            }
            var target = e.target;
            if (target && target.closest && target.closest("a, button, input, select, textarea, [role='button'], .kw-eq-hud, .nav")) {
                return;
            }
            if (typeof self._activeStage.onClick === "function") {
                self._activeStage.onClick(e, self._state);
            }
        }, false);
    };

    StageManager.prototype._ensureRenderer = function () {
        if (this.renderer) return true;
        var THREE = root.THREE;
        if (!THREE || typeof document === "undefined" || typeof window === "undefined") return false;

        var canvas = document.getElementById("custom-stage-canvas");
        if (!canvas) {
            canvas = document.createElement("canvas");
            canvas.id = "custom-stage-canvas";
            canvas.className = "stage-canvas";
            canvas.setAttribute("aria-hidden", "true");
            canvas.style.display = "none";
            var legacy = document.getElementById("stage-canvas");
            if (legacy && legacy.parentNode) {
                legacy.parentNode.insertBefore(canvas, legacy.nextSibling);
            } else {
                document.body.insertBefore(canvas, document.body.firstChild);
            }
        }
        this.canvas = canvas;

        try {
            this.renderer = new THREE.WebGLRenderer({
                canvas: canvas,
                alpha: false,
                antialias: true,
                powerPreference: "high-performance"
            });
        } catch (e) {
            this.renderer = null;
            return false;
        }

        var w = Math.max(1, window.innerWidth);
        var h = Math.max(1, window.innerHeight);
        var stageMaxDpr = (this._activeStage && typeof this._activeStage.maxDpr === "number")
            ? this._activeStage.maxDpr
            : 2;
        var dpr = Math.min(window.devicePixelRatio || 1, w <= 768 ? Math.min(1.5, stageMaxDpr) : stageMaxDpr);
        this.renderer.setPixelRatio(dpr);
        this.renderer.setSize(w, h, false);
        this.renderer.autoClear = false;
        this.renderer.setClearColor(0x000000, 1.0);
        this.renderer.toneMapping = THREE.NoToneMapping;
        this.renderer.outputEncoding = THREE.LinearEncoding;

        this.camera = new THREE.PerspectiveCamera(45, w / h, 0.1, 200);
        this.camera.position.set(0, 0, 7.2);
        this.camera.lookAt(0, 0, 0);

        this._starCam = new THREE.PerspectiveCamera(45, w / h, 0.1, 200);
        this._starCam.position.set(0, 0, 0);
        this._starBackdrop = new StarfieldBackdrop(THREE, {
            dpr: dpr,
            bloomThreshold: getLookThreshold()
        });

        this._initBloomPipeline(THREE, w, h, dpr);
        this._bindEvents();
        return true;
    };

    StageManager.prototype._initBloomPipeline = function (THREE, w, h, dpr) {
        this._bloomReady = false;
        if (!this.renderer) return;
        var gl = this.renderer.getContext();
        var caps = this.renderer.capabilities;
        var hasHalfFloat = Boolean(
            (caps && caps.isWebGL2 && (gl.getExtension("EXT_color_buffer_float") || gl.getExtension("EXT_color_buffer_half_float"))) ||
            (gl && (gl.getExtension("EXT_color_buffer_half_float") || gl.getExtension("OES_texture_half_float")))
        );
        if (!hasHalfFloat || typeof THREE.HalfFloatType === "undefined") {
            this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
            this.renderer.toneMappingExposure = 1.05;
            this.renderer.outputEncoding = THREE.sRGBEncoding;
            return;
        }

        var rw = Math.max(2, Math.round(w * dpr));
        var rh = Math.max(2, Math.round(h * dpr));
        var bw = Math.max(2, rw >> 1);
        var bh = Math.max(2, rh >> 1);

        var rtOpts = {
            type: THREE.HalfFloatType,
            format: THREE.RGBAFormat,
            minFilter: THREE.LinearFilter,
            magFilter: THREE.LinearFilter,
            depthBuffer: true,
            stencilBuffer: false,
            samples: (caps && caps.isWebGL2) ? 4 : 0
        };
        var bloomOpts = {
            type: THREE.HalfFloatType,
            format: THREE.RGBAFormat,
            minFilter: THREE.LinearFilter,
            magFilter: THREE.LinearFilter,
            depthBuffer: false,
            stencilBuffer: false
        };

        this._sceneRT = new THREE.WebGLRenderTarget(rw, rh, rtOpts);
        this._bloomRT1 = new THREE.WebGLRenderTarget(bw, bh, bloomOpts);
        this._bloomRT2 = new THREE.WebGLRenderTarget(bw, bh, bloomOpts);

        this._quadCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
        this._quadGeo = new THREE.PlaneGeometry(2, 2);

        this._brightMat = new THREE.ShaderMaterial({
            uniforms: {
                uScene: { value: this._sceneRT.texture },
                uThreshold: { value: getLookThreshold() }
            },
            vertexShader: FS_QUAD_VS,
            fragmentShader: BRIGHT_PASS_FS,
            depthTest: false,
            depthWrite: false
        });
        this._brightScene = new THREE.Scene();
        this._brightScene.add(new THREE.Mesh(this._quadGeo, this._brightMat));

        this._blurMat = new THREE.ShaderMaterial({
            uniforms: {
                uTex: { value: null },
                uDir: { value: new THREE.Vector2(1 / bw, 0) }
            },
            vertexShader: FS_QUAD_VS,
            fragmentShader: BLUR_PASS_FS,
            depthTest: false,
            depthWrite: false
        });
        this._blurScene = new THREE.Scene();
        this._blurScene.add(new THREE.Mesh(this._quadGeo, this._blurMat));

        this._compMat = new THREE.ShaderMaterial({
            uniforms: {
                uScene: { value: this._sceneRT.texture },
                uBloom: { value: this._bloomRT1.texture },
                uBloomStrength: { value: 0.52 },
                uOpacity: { value: 1.0 },
                uRes: { value: new THREE.Vector2(rw, rh) },
                uTime: { value: 0.0 },
                uGrain: { value: 0.014 },
                uVignette: { value: 0.34 },
                uCaStrength: { value: 0.0005 },
                uLensActive: { value: 0.0 },
                uPointerUV: { value: new THREE.Vector2(0.5, 0.5) }
            },
            vertexShader: FS_QUAD_VS,
            fragmentShader: COMPOSITE_FS,
            depthTest: false,
            depthWrite: false
        });
        this._compScene = new THREE.Scene();
        this._compScene.add(new THREE.Mesh(this._quadGeo, this._compMat));

        this._bloomReady = true;
    };

    StageManager.prototype._getOrCreateStage = function (simKey) {
        if (this._instances.has(simKey)) return this._instances.get(simKey);
        var Ctor = this._resolveCtor(simKey);
        if (!Ctor) return null;
        if (!this._ensureRenderer()) return null;

        var inst = (Ctor.prototype && typeof Ctor.prototype.init === "function")
            ? new Ctor()
            : Ctor();

        var w = Math.max(1, window.innerWidth);
        var h = Math.max(1, window.innerHeight);
        var dpr = this.renderer.getPixelRatio();
        var ctx = {
            THREE: root.THREE,
            renderer: this.renderer,
            camera: this.camera,
            width: w,
            height: h,
            dpr: dpr,
            centred: getCentredFlag(w),
            bloomThreshold: getLookThreshold(),
            bloomStrength: 0.85,
            simKey: simKey
        };
        if (typeof inst.init === "function") {
            inst.init(ctx);
        }
        this._instances.set(simKey, inst);
        return inst;
    };

    StageManager.prototype.precompile = function (simKey) {
        if (this._disposed || !simKey || this._compiled.has(simKey)) return false;
        if (!this.hasCustomStage(simKey)) return false;
        var inst = this._getOrCreateStage(simKey);
        if (!inst || !this.renderer || !this.camera) return false;
        var scene = typeof inst.getScene === "function" ? inst.getScene() : null;
        if (scene) {
            try {
                this.renderer.compile(scene, this.camera);
            } catch (e) {}
        }
        if (this._starBackdrop && this._starBackdrop.scene && this._starCam) {
            try {
                this.renderer.compile(this._starBackdrop.scene, this._starCam);
            } catch (e) {}
        }
        if (this._bloomReady) {
            try {
                this.renderer.compile(this._brightScene, this._quadCam);
                this.renderer.compile(this._blurScene, this._quadCam);
                this.renderer.compile(this._compScene, this._quadCam);
            } catch (e) {}
        }
        this._compiled.add(simKey);
        return true;
    };

    StageManager.prototype._setLegacyCanvasVisible = function (visible) {
        if (typeof document === "undefined") return;
        var legacy = document.getElementById("stage-canvas");
        if (legacy) {
            legacy.style.display = visible ? "" : "none";
        }
    };

    StageManager.prototype.activate = function (simKey) {
        if (this._disposed) return false;
        this._activeKey = simKey || null;

        if (!simKey || !this.hasCustomStage(simKey)) {
            this._activeStage = null;
            root.__CUSTOM_STAGE_ACTIVE__ = false;
            if (this.canvas) this.canvas.style.display = "none";
            this._setLegacyCanvasVisible(true);
            this._stopLoop();
            return false;
        }

        this.precompile(simKey);
        var inst = this._instances.get(simKey);
        if (!inst) {
            this._activeStage = null;
            root.__CUSTOM_STAGE_ACTIVE__ = false;
            if (this.canvas) this.canvas.style.display = "none";
            this._setLegacyCanvasVisible(true);
            this._stopLoop();
            return false;
        }

        this._activeStage = inst;
        root.__CUSTOM_STAGE_ACTIVE__ = true;
        this._setLegacyCanvasVisible(false);
        if (this.canvas) this.canvas.style.display = "block";
        this.resize();
        this._ensureLoop();
        return true;
    };

    StageManager.prototype.setIngress = function (zOffset, scale, opacity) {
        this._ingressZ = Number(zOffset) || 0;
        this._ingressScale = (typeof scale === "number" && Number.isFinite(scale)) ? scale : 1.0;
        this._ingressOpacity = (typeof opacity === "number" && Number.isFinite(opacity)) ? clamp(opacity, 0, 1) : 1.0;
    };

    StageManager.prototype.setShipScreenPos = function (x, y, active) {
        this._shipScreenPos.x = (typeof x === "number" && Number.isFinite(x)) ? x : 0;
        this._shipScreenPos.y = (typeof y === "number" && Number.isFinite(y)) ? y : 0;
        this._shipScreenPos.active = Boolean(active);
    };

    StageManager.prototype.resize = function () {
        if (this._disposed || !this.renderer || !this.camera || typeof window === "undefined") return;
        var w = Math.max(1, window.innerWidth);
        var h = Math.max(1, window.innerHeight);
        var stageMaxDpr = (this._activeStage && typeof this._activeStage.maxDpr === "number")
            ? this._activeStage.maxDpr
            : 2;
        var dpr = Math.min(window.devicePixelRatio || 1, w <= 768 ? Math.min(1.5, stageMaxDpr) : stageMaxDpr);
        this.camera.aspect = w / h;
        this.camera.updateProjectionMatrix();
        if (this._starCam) {
            this._starCam.aspect = w / h;
            this._starCam.updateProjectionMatrix();
        }
        this.renderer.setPixelRatio(dpr);
        this.renderer.setSize(w, h, false);

        if (this._starBackdrop && this._starBackdrop.scene && this._starCam) {
            try {
                this.renderer.compile(this._starBackdrop.scene, this._starCam);
            } catch (e) {}
        }
        if (this._bloomReady) {
            var rw = Math.max(2, Math.round(w * dpr));
            var rh = Math.max(2, Math.round(h * dpr));
            var bw = Math.max(2, rw >> 1);
            var bh = Math.max(2, rh >> 1);
            this._sceneRT.setSize(rw, rh);
            this._bloomRT1.setSize(bw, bh);
            this._bloomRT2.setSize(bw, bh);
            if (this._compMat && this._compMat.uniforms.uRes) {
                this._compMat.uniforms.uRes.value.set(rw, rh);
            }
        }

        if (this._activeStage && typeof this._activeStage.resize === "function") {
            this._activeStage.resize(w, h, dpr);
        }
    };

    StageManager.prototype._stopLoop = function () {
        if (this._rafId) {
            cancelAnimationFrame(this._rafId);
            this._rafId = 0;
        }
    };

    StageManager.prototype._ensureLoop = function () {
        if (this._disposed || this._rafId || !this._activeStage || !this.renderer) return;
        var self = this;
        this._lastNow = performance.now();
        var tick = function (now) {
            if (self._disposed || !self._activeStage) {
                self._rafId = 0;
                return;
            }
            var dt = clamp((now - self._lastNow) / 1000.0, 0.0, 0.05);
            self._lastNow = now;
            if (typeof document === "undefined" || !document.hidden) {
                self._renderFrame(dt);
            }
            self._rafId = requestAnimationFrame(tick);
        };
        this._rafId = requestAnimationFrame(tick);
    };

    StageManager.prototype._renderFrame = function (dt) {
        var stage = this._activeStage;
        if (!stage || !this.renderer || !this.camera) return;

        if (this._ingressOpacity <= 0.002) {
            if (this.canvas && this.canvas.style.display !== "none") {
                this.canvas.style.display = "none";
            }
            return;
        }
        if (this.canvas && this.canvas.style.display !== "block") {
            this.canvas.style.display = "block";
        }

        var reduced = Boolean(this._reducedMQ && this._reducedMQ.matches);
        if (reduced) {
            this._ptrX = 0;
            this._ptrY = 0;
        } else {
            var pLerp = clamp(dt * 7.0, 0.0, 1.0);
            this._ptrX += (this._targetPtrX - this._ptrX) * pLerp;
            this._ptrY += (this._targetPtrY - this._ptrY) * pLerp;
        }
        this._elapsed += dt;

        var w = typeof window !== "undefined" ? Math.max(1, window.innerWidth) : 1280;
        var st = this._state;
        st.time = this._elapsed;
        st.pointerX = this._ptrX;
        st.pointerY = this._ptrY;
        st.centred = getCentredFlag(w);
        st.isMobile = w <= 768;
        st.ingressZ = this._ingressZ;
        st.ingressScale = this._ingressScale;
        st.ingressOpacity = this._ingressOpacity;
        st.reducedMotion = reduced;
        st.shipScreenPos = this._shipScreenPos;

        if (typeof stage.update === "function") {
            stage.update(dt, st);
        }

        var scene = typeof stage.getScene === "function" ? stage.getScene() : null;
        if (!scene) return;
        if (scene.background) scene.background = null;

        var thr = typeof stage.bloomThreshold === "number" ? stage.bloomThreshold : 0.85;
        var str = typeof stage.bloomStrength === "number" ? stage.bloomStrength : 0.52;
        var warpFactor = (root.hyperspaceJourney && typeof root.hyperspaceJourney.warpFactor === "number")
            ? root.hyperspaceJourney.warpFactor
            : 0.0;

        if (this._starCam) {
            this._starCam.quaternion.copy(this.camera.quaternion);
            this._starCam.rotateY(-this._ptrX * 0.08);
            this._starCam.rotateX(this._ptrY * 0.05);
        }
        if (this._starBackdrop) {
            this._starBackdrop.update(dt, warpFactor, this.renderer.getPixelRatio(), thr);
        }

        if (!this._bloomReady) {
            this.renderer.setRenderTarget(null);
            // Pass 1: Layer 0 StarfieldBackdrop
            this.renderer.clear(true, true, false);
            if (this._starBackdrop && this._starBackdrop.scene && this._starCam) {
                this.renderer.render(this._starBackdrop.scene, this._starCam);
            }
            // Pass 2: Active SectionStage
            this.renderer.clearDepth();
            this.renderer.render(scene, this.camera);
            return;
        }

        // Pass 1 & 2: Layer 0 StarfieldBackdrop + Active SectionStage into HDR _sceneRT
        this.renderer.setRenderTarget(this._sceneRT);
        this.renderer.clear(true, true, false);
        if (this._starBackdrop && this._starBackdrop.scene && this._starCam) {
            this.renderer.render(this._starBackdrop.scene, this._starCam);
        }
        this.renderer.clearDepth();
        this.renderer.render(scene, this.camera);

        // Pass 3: Bright-pass extraction (luminance > bloomThreshold)
        this._brightMat.uniforms.uThreshold.value = thr;
        this.renderer.setRenderTarget(this._bloomRT1);
        this.renderer.clear(true, false, false);
        this.renderer.render(this._brightScene, this._quadCam);

        // Pass 4: Half-res separable Gaussian blur (2 default iterations, or stage-tuned multi-scale passes)
        var bw = this._bloomRT1.width;
        var bh = this._bloomRT1.height;
        var blurPasses = (typeof stage.bloomIterations === "number" && stage.bloomIterations >= 1)
            ? Math.min(4, Math.round(stage.bloomIterations))
            : 2;
        for (var i = 0; i < blurPasses; i++) {
            var stepScale = (blurPasses > 2)
                ? (i === 0 ? 1.0 : (i === 1 ? 1.65 : 2.75))
                : (i === 0 ? 1.0 : 1.25);
            this._blurMat.uniforms.uTex.value = this._bloomRT1.texture;
            this._blurMat.uniforms.uDir.value.set(stepScale / bw, 0.0);
            this.renderer.setRenderTarget(this._bloomRT2);
            this.renderer.clear(true, false, false);
            this.renderer.render(this._blurScene, this._quadCam);

            this._blurMat.uniforms.uTex.value = this._bloomRT2.texture;
            this._blurMat.uniforms.uDir.value.set(0.0, stepScale / bh);
            this.renderer.setRenderTarget(this._bloomRT1);
            this.renderer.clear(true, false, false);
            this.renderer.render(this._blurScene, this._quadCam);
        }

        // Pass 5: ACES Filmic tone-mapped composite onto screen (with grain, vignette, CA & lens zoom)
        var lensHeld = this._lensDown && (performance.now() - this._lensDownTime >= 200) && !reduced;
        var targetLens = lensHeld ? 1.0 : 0.0;
        this._lensActive += (targetLens - this._lensActive) * 0.14;
        if (this._lensActive < 0.0005 && !lensHeld) this._lensActive = 0.0;

        this._compMat.uniforms.uBloomStrength.value = str;
        this._compMat.uniforms.uOpacity.value = this._ingressOpacity;
        this._compMat.uniforms.uTime.value = this._elapsed;
        this._compMat.uniforms.uCaStrength.value = reduced ? 0.0 : 0.0005;
        this._compMat.uniforms.uLensActive.value = this._lensActive;
        this._compMat.uniforms.uPointerUV.value.set(this._pointerUV.x, this._pointerUV.y);
        this.renderer.setRenderTarget(null);
        this.renderer.clear(true, false, false);
        this.renderer.render(this._compScene, this._quadCam);
    };

    StageManager.prototype.dispose = function () {
        if (this._disposed) return;
        this._disposed = true;
        this._stopLoop();

        for (var i = 0; i < this._listeners.length; i++) {
            var l = this._listeners[i];
            try { l.target.removeEventListener(l.type, l.fn, l.opts); } catch (e) {}
        }
        this._listeners.length = 0;

        this._instances.forEach(function (inst) {
            if (inst && typeof inst.dispose === "function") {
                try { inst.dispose(); } catch (e) {}
            }
        });
        this._instances.clear();
        this._compiled.clear();
        this._activeStage = null;
        this._activeKey = null;
        root.__CUSTOM_STAGE_ACTIVE__ = false;

        if (this._starBackdrop) {
            this._starBackdrop.dispose();
            this._starBackdrop = null;
        }
        this._starCam = null;

        if (this._sceneRT) this._sceneRT.dispose();
        if (this._bloomRT1) this._bloomRT1.dispose();
        if (this._bloomRT2) this._bloomRT2.dispose();
        if (this._quadGeo) this._quadGeo.dispose();
        if (this._brightMat) this._brightMat.dispose();
        if (this._blurMat) this._blurMat.dispose();
        if (this._compMat) this._compMat.dispose();
        if (this.renderer) this.renderer.dispose();
        if (this.canvas && this.canvas.parentNode) {
            this.canvas.parentNode.removeChild(this.canvas);
        }
        this._setLegacyCanvasVisible(true);
    };

    StageManager.StarfieldBackdrop = StarfieldBackdrop;
    var singleton = new StageManager();
    return { StageManager: StageManager, StarfieldBackdrop: StarfieldBackdrop, singleton: singleton };
}));
