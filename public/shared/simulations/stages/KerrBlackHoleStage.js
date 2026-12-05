/* Real-Time Relativistic Kerr Black Hole Raymarcher (shared/simulations/stages/KerrBlackHoleStage.js).
   - Registered on STAGE_MANAGER as "hub:domain-physics".
   - scene.background = null (transparent outer space over Layer 0 StarfieldBackdrop).
   - Front-to-back geodesic raymarcher (104 adaptive steps) with front equatorial bridge across shadow,
     5-octave domain-warped wispy FBM plasma + 6:1 azimuthal striations, relativistic Doppler beaming (g^3.0),
     razor-thin HDR photon ring, single 1px Platinum-Silver inner horizon circle, and 2048x2048 HiDPI callouts.
   - < 200ms click morphs spin a between 0.998M (Extremal Kerr) and 0.000M (Schwarzschild) over 1.1s. */

(function (root) {
    "use strict";

    const MORPH_DURATION = 1.1;
    const UNFOLD_DURATION = 1.2;
    const EXTREMAL_SPIN = 0.998;
    const BASE_INCLINATION_DEG = 7.5;
    const BASE_ROLL_DEG = -4.0;
    const QUAD_W = 11.4;
    const QUAD_H = 8.6;
    const CAM_DIST = 22.0;
    const FOV_SCALE = 0.36;

    function computeBoyerLindquist(spin) {
        const a = Math.max(0.0, Math.min(EXTREMAL_SPIN, spin));
        const a2 = a * a;
        const oneMinusA2 = Math.max(0.0, 1.0 - a2);
        const rPlus = 1.0 + Math.sqrt(oneMinusA2);
        const z1 = 1.0 + Math.cbrt(oneMinusA2) * (Math.cbrt(1.0 + a) + Math.cbrt(1.0 - a));
        const z2 = Math.sqrt(3.0 * a2 + z1 * z1);
        const rIsco = 3.0 + z2 - Math.sqrt(Math.max(0.0, (3.0 - z1) * (3.0 + z1 + 2.0 * z2)));
        const rErgo = 2.0;
        return { spin: a, rPlus, rIsco, rErgo };
    }

    function computeScale(w, h) {
        const isNarrow = w < 760 || w < h * 0.95;
        const base = Math.min(h * 0.00094, 0.82);
        return isNarrow ? base * 0.68 : Math.max(0.68, base);
    }

    /* 2048x2048 HiDPI Micro-Callouts Texture (zero boxes, 1.0px horizontal-then-45-deg leaders + JetBrains Mono) */
    function buildCalloutTexture(THREE) {
        if (typeof document === "undefined") return null;
        const size = 2048;
        const canvas = document.createElement("canvas");
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext("2d");
        if (!ctx) return null;

        ctx.clearRect(0, 0, size, size);

        const drawLeader = (x0, y0, x1, y1, x2, y2, label) => {
            ctx.strokeStyle = "rgba(226, 232, 240, 0.45)"; // #E2E8F0
            ctx.lineWidth = 2.0;
            ctx.beginPath();
            ctx.moveTo(x0, y0);
            ctx.lineTo(x1, y1);
            ctx.lineTo(x2, y2);
            ctx.stroke();

            ctx.font = '600 22px "JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, monospace';
            ctx.fillStyle = "rgba(203, 213, 225, 0.62)"; // #CBD5E1
            ctx.textBaseline = "middle";
            ctx.textAlign = "right";
            ctx.fillText(label, x2 - 14, y2);
        };

        // Horizontal-then-45-deg leaders in clean left corridor beside the shadow (clear of HUD and photon ring)
        drawLeader(860, 900, 740, 780, 620, 780, "ERGOSPHERE");
        drawLeader(880, 1024, 740, 1024, 620, 1024, "r₊ · EVENT HORIZON");
        drawLeader(860, 1148, 740, 1268, 620, 1268, "r_ISCO · PROGRADE ORBIT");

        const tex = new THREE.CanvasTexture(canvas);
        tex.minFilter = THREE.LinearFilter;
        tex.magFilter = THREE.LinearFilter;
        tex.needsUpdate = true;
        return tex;
    }

    const VS_QUAD = `
precision highp float;

varying vec2 vUv;

void main() {
    vUv = position.xy / vec2(${(QUAD_W * 0.5).toFixed(2)}, ${(QUAD_H * 0.5).toFixed(2)});
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

    /* Shader 1: High-Precision Adaptive Kerr Geodesic Raymarcher (Front-to-Back Compositing) */
    const FS_KERR = `
precision highp float;

uniform float uTime;
uniform float uSpin;
uniform float uRPlus;
uniform float uRIsco;
uniform float uMorph;
uniform float uOpacity;
uniform float uDpr;
uniform vec3 uShipScreenPos;
uniform vec3 uCamPos;
uniform vec3 uCamRight;
uniform vec3 uCamUp;
uniform vec3 uCamFwd;
uniform float uFovScale;
uniform float uAspect;

varying vec2 vUv;

float hash21(vec2 p) {
    p = fract(p * vec2(127.1, 311.7));
    p += dot(p, p + 34.23);
    return fract(p.x * p.y);
}

float noise2(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    float a = hash21(i);
    float b = hash21(i + vec2(1.0, 0.0));
    float c = hash21(i + vec2(0.0, 1.0));
    float d = hash21(i + vec2(1.0, 1.0));
    return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}

float fbm5(vec2 p) {
    float v = 0.0;
    float a = 0.5;
    mat2 rot = mat2(0.80, -0.60, 0.60, 0.80);
    for (int i = 0; i < 5; i++) {
        v += a * noise2(p);
        p = rot * p * 2.04;
        a *= 0.5;
    }
    return v;
}

vec4 evalDiskSample(vec3 hit, vec3 rayDir, float weight) {
    float rHit = length(hit.xz);
    if (rHit < uRIsco * 0.94 || rHit > 13.6) return vec4(0.0);

    float phi = atan(hit.z, hit.x);
    float omega = 1.8 / (pow(rHit, 1.45) + uSpin);
    float swirl = phi - uTime * omega + 4.2 / sqrt(rHit);

    // 5-octave domain-warped FBM + fine 6:1 azimuthal striation octave + high-contrast dark dust lanes
    vec2 baseCoord = vec2(log(rHit) * 3.8, swirl * 2.2);
    vec2 warp = vec2(
        fbm5(baseCoord + vec2(uTime * 0.03, 0.0)),
        fbm5(baseCoord + vec2(4.7, 2.1))
    );
    float turb = pow(clamp(fbm5(baseCoord + 1.25 * warp), 0.0, 1.0), 1.75);
    float striation = pow(clamp(fbm5(vec2(log(rHit) * 14.0 + turb * 1.4, swirl * 2.3)), 0.0, 1.0), 1.5);
    float dustLanes = smoothstep(0.22, 0.78, turb * 0.58 + striation * 0.42);

    float outerFbm = fbm5(vec2(rHit * 0.35, phi * 2.0 - uTime * 0.02));
    float innerEnv = smoothstep(uRIsco * 0.95, uRIsco + 0.35, rHit);
    float outerEnv = 1.0 - smoothstep(7.5, 13.5, rHit + outerFbm * 2.4);
    float frontBridge = smoothstep(-0.2, 0.8, hit.z) * (1.0 - smoothstep(uRIsco, uRIsco + 2.2, rHit));
    float density = dustLanes * innerEnv * outerEnv * weight * (1.0 + 0.35 * frontBridge);
    if (density <= 0.002) return vec4(0.0);

    // Relativistic Doppler beaming: prograde counter-clockwise so left limb approaches observer
    float vOrb = min(0.68, 1.0 / sqrt(max(rHit, 1.05)));
    vec3 vel = normalize(vec3(hit.z, 0.0, -hit.x)) * vOrb;
    float g = sqrt(max(0.05, 1.0 - dot(vel, vel))) / max(0.25, 1.0 - dot(vel, -rayDir));
    float flux = pow(clamp(g, 0.35, 2.2), 3.0);

    // Saturated Color Ramp:
    // Left approaching outer tendrils: electric sapphire-cyan (vec3(0.18, 0.68, 0.98) -> vec3(0.55, 0.88, 1.0))
    // Inner approaching bridge & inner lensed arch: incandescent cream-gold (vec3(2.3, 1.95, 1.30))
    // Outer lensed arches: rich warm amber-gold (vec3(0.85, 0.52, 0.18))
    // Right receding wing: fiery burnt orange -> deep crimson-copper (vec3(0.82, 0.34, 0.06) -> vec3(0.45, 0.09, 0.03))
    float approachT = smoothstep(0.92, 1.44, g);
    float outerWing = smoothstep(2.4, 7.2, rHit);
    float innerCore = 1.0 - smoothstep(uRIsco, uRIsco + 2.2, rHit);
    float archBand  = smoothstep(0.16, 0.52, abs(rayDir.y));

    vec3 leftCyan = mix(vec3(0.18, 0.68, 0.98), vec3(0.55, 0.88, 1.00), striation);
    vec3 rightAmber = mix(vec3(0.45, 0.09, 0.03), vec3(0.82, 0.34, 0.06), dustLanes);
    rightAmber = mix(rightAmber, vec3(0.85, 0.52, 0.18), innerCore * 0.70);
    vec3 creamGold = vec3(2.30, 1.95, 1.30);
    vec3 outerArchGold = vec3(0.85, 0.52, 0.18);

    vec3 approachCol = mix(creamGold, leftCyan, outerWing * 0.92);
    vec3 col = mix(rightAmber, approachCol, approachT);
    vec3 archCol = mix(outerArchGold, creamGold, innerCore * 0.85);
    col = mix(col, archCol, archBand * 0.82);
    col = mix(col, vec3(2.45, 2.10, 1.45), frontBridge * 0.85);

    col *= (0.45 + 0.65 * clamp(flux * 0.55, 0.20, 1.75));

    // Keep receding right limb & outer tendrils strictly LDR <= 0.68; only inner bridge & inner arch bloom
    float hdrAllow = clamp(max(max(innerCore * approachT, archBand * innerCore * 0.9), frontBridge), 0.0, 1.0);
    col = mix(min(col, vec3(0.68)), min(col, vec3(2.45)), hdrAllow);

    return vec4(col, clamp(density * 0.92, 0.0, 0.96));
}

void main() {
    if (uOpacity <= 0.002) discard;

    // Smooth outer quad vignette -> alpha = 0.0 well inside quad bounds
    float edgeR = length(vUv * vec2(1.0, 1.08));
    float quadMask = 1.0 - smoothstep(0.66, 0.98, edgeR);
    if (quadMask <= 0.002) discard;

    float shipDim = 1.0;
    if (uShipScreenPos.z > 0.5) {
        vec2 fragCss = gl_FragCoord.xy / max(uDpr, 0.5);
        float distToShip = length(fragCss - uShipScreenPos.xy);
        shipDim = mix(0.45, 1.0, smoothstep(25.0, 95.0, distToShip));
    }

    vec2 screen = vUv * vec2(uAspect, 1.0) * uFovScale;
    vec3 rayDir = normalize(uCamFwd + screen.x * uCamRight + screen.y * uCamUp);

    vec3 p = uCamPos;
    vec3 v = rayDir;

    vec3 accumRgb = vec3(0.0);
    float transmittance = 1.0;
    bool captured = false;
    float rMin = 1e4;

    for (int i = 0; i < 128; i++) {
        float r = length(p);
        if (r <= uRPlus * 1.02) {
            captured = true;
            break;
        }
        if (r > 28.0 && dot(p, v) > 0.0) {
            break;
        }

        float dt = clamp(0.075 * (r - uRPlus * 0.82), 0.035, 0.60);

        vec3 L = cross(p, v);
        float h2 = dot(L, L);
        vec3 acc = -1.5 * h2 * p / pow(max(r, 0.1), 5.0);
        vec3 drag = cross(vec3(0.0, 1.0, 0.0), p) * (0.65 * uSpin / (r * r * r + 0.25));
        v = normalize(v + (acc + drag) * dt);

        vec3 pNext = p + v * dt;

        // Exact segment closest-approach for razor-smooth photon ring
        vec3 seg = pNext - p;
        float segLen2 = max(dot(seg, seg), 1e-8);
        float tSeg = clamp(-dot(p, seg) / segLen2, 0.0, 1.0);
        float segMinR = length(p + seg * tSeg);
        if (segMinR < rMin) rMin = segMinR;

        // 3 thin analytical planes (0.0, +hPlane, -hPlane) independent of 1/|v.y|
        if (transmittance > 0.01) {
            float rMid = length(0.5 * (p.xz + pNext.xz));
            float hPlane = 0.08 * (rMid / 6.0);
            for (int k = 0; k < 3; k++) {
                float yOff = (k == 0) ? 0.0 : ((k == 1) ? hPlane : -hPlane);
                float dy0 = p.y - yOff;
                float dy1 = pNext.y - yOff;
                if (dy0 * dy1 <= 0.0) {
                    float tCross = dy0 / (dy0 - dy1);
                    vec3 hit = mix(p, pNext, tCross);
                    float w = (k == 0) ? 0.60 : 0.22;
                    vec4 disk = evalDiskSample(hit, v, w);
                    if (disk.a > 0.002) {
                        accumRgb += transmittance * disk.rgb * disk.a;
                        transmittance *= (1.0 - disk.a);
                    }
                }
            }
        }

        p = pNext;
    }

    // Razor-delicate photon ring + 1.0px Platinum-Silver inner horizon outline hugging exact D-shadow
    if (!captured) {
        float rPh = mix(1.50 * uRPlus, 1.24 * uRPlus, uSpin);
        float photonRing = exp(-pow((rMin - rPh) / 0.022, 2.0)) * 1.4;
        if (photonRing > 0.002) {
            float phAlpha = clamp(photonRing * 0.85, 0.0, 0.95);
            accumRgb += transmittance * vec3(2.40, 2.05, 1.35) * phAlpha;
            transmittance *= (1.0 - phAlpha);
        }
        float horizonOutline = exp(-pow((rMin - uRPlus * 1.06) / 0.012, 2.0));
        if (horizonOutline > 0.004) {
            float hoAlpha = clamp(horizonOutline * 0.32, 0.0, 0.36);
            accumRgb += transmittance * vec3(0.886, 0.910, 0.941) * hoAlpha;
            transmittance *= (1.0 - hoAlpha);
        }
    }

    float maskAll = quadMask * uMorph * uOpacity * shipDim;
    float finalAlpha = captured ? maskAll : clamp((1.0 - transmittance) * maskAll, 0.0, 1.0);
    if (finalAlpha <= 0.002) discard;

    // NormalBlending expects unpremultiplied RGB: accumRgb / finalAlpha
    vec3 outRgb = (accumRgb * maskAll) / max(finalAlpha, 1e-4);
    gl_FragColor = vec4(outRgb, finalAlpha);
}
`;

    /* Shader 2: Single Delicate 1.0px Platinum-Silver Inner Horizon Circle (fwidth(), LDR, premultiplied a=1.0) */
    const VS_HORIZON_CIRCLE = VS_QUAD;

    const FS_HORIZON_CIRCLE = `
precision highp float;

uniform float uRPlus;
uniform float uSpin;
uniform float uMorph;
uniform float uOpacity;
uniform float uAspect;
uniform float uFovScale;

varying vec2 vUv;

void main() {
    if (uOpacity <= 0.002) discard;
    vec2 screen = vUv * vec2(uAspect, 1.0) * uFovScale;
    float rScreen = length(screen);
    // Match inner dark shadow core radius (~1.05..1.45 * rPlus / CAM_DIST)
    float rTarget = mix(0.115, 0.088, uSpin);
    float fw = max(fwidth(rScreen), 1e-4);
    float line = 1.0 - min(abs(rScreen - rTarget) / fw, 1.0);
    if (line <= 0.004) discard;

    vec3 outCol = vec3(0.886, 0.910, 0.941) * (0.32 * line * uMorph * uOpacity);
    gl_FragColor = vec4(outCol, 1.0);
}
`;

    /* Shader 3: 2048x2048 HiDPI Micro-Callout Overlay (LDR, premultiplied a=1.0) */
    const VS_CALLOUTS = VS_QUAD;

    const FS_CALLOUTS = `
precision highp float;

uniform sampler2D uTex;
uniform float uMorph;
uniform float uOpacity;

varying vec2 vUv;

void main() {
    if (uOpacity <= 0.002) discard;
    vec2 uv = vUv * 0.5 + 0.5;
    vec4 tex = texture2D(uTex, uv);
    if (tex.a <= 0.005) discard;
    vec3 outCol = min(tex.rgb, vec3(0.68)) * tex.a * uMorph * uOpacity;
    gl_FragColor = vec4(outCol, 1.0);
}
`;

    class KerrBlackHoleStage {
        constructor() {
            this.THREE = null;
            this.scene = null;
            this.rootGroup = null;

            this.kerrGeo = null;
            this.kerrMat = null;
            this.kerrMesh = null;

            this.circleMat = null;
            this.circleMesh = null;

            this.calloutTex = null;
            this.calloutMat = null;
            this.calloutMesh = null;

            this._targetSpin = EXTREMAL_SPIN;
            this._morphProgress = 0.0; // 0 = extremal Kerr, 1 = Schwarzschild
            this._spin = EXTREMAL_SPIN;
            this._bl = computeBoyerLindquist(EXTREMAL_SPIN);

            this._unfoldElapsed = 0.0;
            this._elapsedTime = 0.0;
            this._parallaxX = 0.0;
            this._parallaxY = 0.0;

            this._vpWidth = 1440;
            this._vpHeight = 900;
            this._isNarrow = false;
            this._scale = 0.82;
            this._posX = 2.85;
            this._posY = 0.0;

            this._camera = null;
            this._camPos = null;
            this._camRight = null;
            this._camUp = null;
            this._camFwd = null;
            this._shipPosUniform = null;

            this._cursorScreen = { x: 0, y: 0, active: false };
            this._pointerNDC = { x: 0, y: 0, active: false };
            this._isHolding = false;
            this._holdDownAt = 0;
            this._raycaster = null;
            this._quadPlane = null;
            this._hitVec = null;
            this._ndcVec = null;
            this._domListeners = [];
            this._coordTagEl = null;
            this._tagEl = null;
            this._initialized = false;
        }

        init(ctx) {
            if (this._initialized) return;
            const THREE = (ctx && ctx.THREE) || root.THREE;
            if (!THREE) throw new Error("[KerrBlackHoleStage] THREE not available.");
            this.THREE = THREE;
            this._camera = (ctx && ctx.camera) || null;

            this.scene = new THREE.Scene();
            this.scene.background = null;

            this.rootGroup = new THREE.Group();
            const w = (ctx && ctx.width) || (typeof window !== "undefined" ? window.innerWidth : 1440);
            const h = (ctx && ctx.height) || (typeof window !== "undefined" ? window.innerHeight : 900);
            const dpr = (ctx && ctx.dpr) || (typeof window !== "undefined" ? Math.min(window.devicePixelRatio || 1, 2) : 1);

            this._vpWidth = w;
            this._vpHeight = h;
            this._isNarrow = w < 760 || w < h * 0.95;
            this._scale = computeScale(w, h);
            this._posX = this._isNarrow ? 0.0 : 2.85;
            this.rootGroup.position.set(this._posX, this._posY, this._isNarrow ? -3.4 : -3.35);
            this.rootGroup.scale.setScalar(this._scale);
            this.scene.add(this.rootGroup);

            this._camPos = new THREE.Vector3(0, 3.6, CAM_DIST);
            this._camRight = new THREE.Vector3(1, 0, 0);
            this._camUp = new THREE.Vector3(0, 1, 0);
            this._camFwd = new THREE.Vector3(0, 0, -1);
            this._shipPosUniform = new THREE.Vector3(0, 0, 0);
            this._raycaster = new THREE.Raycaster();
            this._quadPlane = new THREE.Plane(new THREE.Vector3(0, 0, 1), 0);
            this._hitVec = new THREE.Vector3();
            this._ndcVec = new THREE.Vector2();

            const aspect = QUAD_W / QUAD_H;
            this.kerrGeo = new THREE.PlaneGeometry(QUAD_W, QUAD_H, 1, 1);

            // 1. Relativistic Kerr Raymarcher + Volumetric Accretion Disk
            this.kerrMat = new THREE.ShaderMaterial({
                vertexShader: VS_QUAD,
                fragmentShader: FS_KERR,
                uniforms: {
                    uTime: { value: 0.0 },
                    uSpin: { value: this._spin },
                    uRPlus: { value: this._bl.rPlus },
                    uRIsco: { value: this._bl.rIsco },
                    uMorph: { value: 0.0 },
                    uOpacity: { value: 1.0 },
                    uDpr: { value: dpr },
                    uShipScreenPos: { value: this._shipPosUniform },
                    uCamPos: { value: this._camPos },
                    uCamRight: { value: this._camRight },
                    uCamUp: { value: this._camUp },
                    uCamFwd: { value: this._camFwd },
                    uFovScale: { value: FOV_SCALE },
                    uAspect: { value: aspect }
                },
                transparent: true,
                depthWrite: false,
                depthTest: false,
                fog: false,
                side: THREE.DoubleSide
            });
            this.kerrMesh = new THREE.Mesh(this.kerrGeo, this.kerrMat);
            this.kerrMesh.frustumCulled = false;
            this.kerrMesh.renderOrder = 1;
            this.rootGroup.add(this.kerrMesh);

            // 2. Single Delicate 1.0px Platinum-Silver Inner Horizon Circle (z = +0.02)
            this.circleMat = new THREE.ShaderMaterial({
                vertexShader: VS_HORIZON_CIRCLE,
                fragmentShader: FS_HORIZON_CIRCLE,
                uniforms: {
                    uRPlus: { value: this._bl.rPlus },
                    uSpin: { value: this._spin },
                    uMorph: { value: 0.0 },
                    uOpacity: { value: 1.0 },
                    uFovScale: { value: FOV_SCALE },
                    uAspect: { value: aspect }
                },
                extensions: { derivatives: true },
                transparent: true,
                depthWrite: false,
                depthTest: false,
                fog: false,
                side: THREE.DoubleSide,
                blending: THREE.AdditiveBlending
            });
            this.circleMesh = new THREE.Mesh(this.kerrGeo, this.circleMat);
            this.circleMesh.position.z = 0.02;
            this.circleMesh.frustumCulled = false;
            this.circleMesh.visible = false;
            this.rootGroup.add(this.circleMesh);

            // 3. 2048x2048 HiDPI Micro-Callouts (z = +0.025)
            this.calloutTex = buildCalloutTexture(THREE);
            if (this.calloutTex) {
                this.calloutMat = new THREE.ShaderMaterial({
                    vertexShader: VS_CALLOUTS,
                    fragmentShader: FS_CALLOUTS,
                    uniforms: {
                        uTex: { value: this.calloutTex },
                        uMorph: { value: 0.0 },
                        uOpacity: { value: 1.0 }
                    },
                    transparent: true,
                    depthWrite: false,
                    depthTest: false,
                    fog: false,
                    side: THREE.DoubleSide,
                    blending: THREE.AdditiveBlending
                });
                this.calloutMesh = new THREE.Mesh(this.kerrGeo, this.calloutMat);
                this.calloutMesh.position.z = 0.025;
                this.calloutMesh.frustumCulled = false;
                this.calloutMesh.renderOrder = 3;
                this.rootGroup.add(this.calloutMesh);
            }

            this._bindDomPointer();
            this._syncSimTag();
            this._initialized = true;
        }

        _bindDomPointer() {
            if (typeof window === "undefined" || typeof document === "undefined") return;
            const onMove = (e) => {
                this._cursorScreen.x = e.clientX;
                this._cursorScreen.y = e.clientY;
                this._cursorScreen.active = true;
            };
            const onDown = (e) => {
                if (e.button === 0) {
                    this._isHolding = true;
                    this._holdDownAt = performance.now();
                }
            };
            const onUp = () => { this._isHolding = false; };
            const onLeave = () => {
                this._cursorScreen.active = false;
                this._isHolding = false;
            };
            window.addEventListener("pointermove", onMove, { passive: true });
            window.addEventListener("pointerdown", onDown, { passive: true });
            window.addEventListener("pointerup", onUp, { passive: true });
            window.addEventListener("pointercancel", onUp, { passive: true });
            document.addEventListener("pointerleave", onLeave, { passive: true });
            window.addEventListener("blur", onLeave, { passive: true });
            this._domListeners = [
                [window, "pointermove", onMove],
                [window, "pointerdown", onDown],
                [window, "pointerup", onUp],
                [window, "pointercancel", onUp],
                [document, "pointerleave", onLeave],
                [window, "blur", onLeave]
            ];

            if (!this._coordTagEl && document.body) {
                const el = document.createElement("div");
                el.className = "kerr-coord-tag";
                el.style.cssText = 'position:fixed;top:0;left:0;pointer-events:none;z-index:20;font:500 11px/1 "JetBrains Mono",ui-monospace,SFMono-Regular,Menlo,monospace;color:rgba(203,213,225,0.45);opacity:0;transition:opacity 180ms ease;letter-spacing:0.02em;white-space:nowrap;';
                document.body.appendChild(el);
                this._coordTagEl = el;
            }
        }

        _updateEquatorialHover(ptrX, ptrY) {
            const holdingLens = this._isHolding && (performance.now() - this._holdDownAt >= 200);
            const active = this._cursorScreen.active && !holdingLens && Number.isFinite(ptrX) && Number.isFinite(ptrY);

            let hitR = -1.0;
            let hitG = 1.0;
            if (active && this._camera && this._raycaster && this._quadPlane && this.rootGroup) {
                this._ndcVec.set(ptrX, -ptrY);
                this._raycaster.setFromCamera(this._ndcVec, this._camera);
                this._quadPlane.setFromNormalAndCoplanarPoint(
                    new this.THREE.Vector3(0, 0, 1).applyQuaternion(this.rootGroup.quaternion),
                    this.rootGroup.position
                );
                if (this._raycaster.ray.intersectPlane(this._quadPlane, this._hitVec)) {
                    this.rootGroup.worldToLocal(this._hitVec);
                    const vUvX = this._hitVec.x / (QUAD_W * 0.5);
                    const vUvY = this._hitVec.y / (QUAD_H * 0.5);
                    if (Math.abs(vUvX) < 1.0 && Math.abs(vUvY) < 1.0) {
                        const sx = vUvX * (QUAD_W / QUAD_H) * FOV_SCALE;
                        const sy = vUvY * FOV_SCALE;
                        const rayDir = new this.THREE.Vector3()
                            .copy(this._camFwd)
                            .addScaledVector(this._camRight, sx)
                            .addScaledVector(this._camUp, sy)
                            .normalize();
                        if (Math.abs(rayDir.y) > 1e-4) {
                            const tHit = -this._camPos.y / rayDir.y;
                            if (tHit > 0.0) {
                                const hx = this._camPos.x + rayDir.x * tHit;
                                const hz = this._camPos.z + rayDir.z * tHit;
                                hitR = Math.hypot(hx, hz);
                                const vOrb = Math.min(0.68, 1.0 / Math.sqrt(Math.max(hitR, 0.5)));
                                const invR = 1.0 / Math.max(hitR, 1e-4);
                                const tx = hz * invR, tz = -hx * invR;
                                const dop = -(tx * rayDir.x + tz * rayDir.z) * vOrb;
                                const gam = Math.sqrt(Math.max(0.05, 1.0 - vOrb * vOrb));
                                hitG = Math.max(0.35, Math.min(2.35, gam / Math.max(0.22, 1.0 - dop)));
                            }
                        }
                    }
                }
            }

            if (this._coordTagEl) {
                if (active && hitR >= this._bl.rPlus && hitR <= 13.5) {
                    this._coordTagEl.textContent = `r = ${hitR.toFixed(2)}M · g = ${hitG.toFixed(2)}`;
                    this._coordTagEl.style.transform = `translate3d(${Math.round(this._cursorScreen.x + 14)}px, ${Math.round(this._cursorScreen.y - 18)}px, 0)`;
                    this._coordTagEl.style.opacity = "1";
                } else {
                    this._coordTagEl.style.opacity = "0";
                }
            }
        }

        _syncSimTag() {
            if (typeof document !== "undefined") {
                if (!this._tagEl || !this._tagEl.isConnected) {
                    this._tagEl = document.querySelector('#domain-physics .sim-tag, [data-sim="hub:domain-physics"] .sim-tag');
                }
                const text = this._targetSpin > 0.5
                    ? `SPIN a = ${this._spin.toFixed(3)}M (EXTREMAL) · r_ISCO = ${this._bl.rIsco.toFixed(2)}M · Click for Schwarzschild`
                    : `SPIN a = ${this._spin.toFixed(3)}M (SCHWARZSCHILD) · r_ISCO = ${this._bl.rIsco.toFixed(2)}M · Click for Extremal Kerr`;
                if (this._tagEl && this._tagEl.textContent !== text) {
                    this._tagEl.textContent = text;
                }
            }
            if (typeof window !== "undefined") {
                window.__KERR_READOUT__ = this.getReadout();
            }
        }

        getReadout() {
            return {
                spin: this._spin,
                rPlus: this._bl.rPlus,
                rIsco: this._bl.rIsco,
                rErgo: this._bl.rErgo,
                inclinationDeg: BASE_INCLINATION_DEG + this._parallaxY * 12.0
            };
        }

        onPointerMove(x, y) {
            this._pointerNDC.x = x;
            this._pointerNDC.y = y;
            this._pointerNDC.active = true;
        }

        onPointerLeave() {
            this._pointerNDC.active = false;
        }

        getScene() {
            return this.scene;
        }

        onClick() {
            if (!this._initialized) return;
            this._targetSpin = this._targetSpin > 0.5 ? 0.0 : EXTREMAL_SPIN;
            this._syncSimTag();
        }

        resize(w, h, dpr) {
            if (!this._initialized) return;
            const effDpr = typeof dpr === "number" ? dpr : (typeof window !== "undefined" ? Math.min(window.devicePixelRatio || 1, 2) : 1);
            this._vpWidth = w;
            this._vpHeight = h;
            this._isNarrow = w < 760 || w < h * 0.95;
            this._scale = computeScale(w, h);
            if (this.kerrMat) {
                this.kerrMat.uniforms.uDpr.value = effDpr;
            }
        }

        update(dt, state) {
            if (!this._initialized) return;
            const st = state || {};
            const stepDt = Math.min(0.05, Math.max(0.0, dt || 0.016));
            const motion = st.reducedMotion ? 0.2 : 1.0;
            this._elapsedTime += stepDt * motion;

            // 1. Opening fade-in
            if (this._unfoldElapsed < UNFOLD_DURATION) {
                this._unfoldElapsed = Math.min(UNFOLD_DURATION, this._unfoldElapsed + stepDt);
            }
            const uRaw = this._unfoldElapsed / UNFOLD_DURATION;
            const morph = 1.0 - Math.pow(1.0 - uRaw, 3.0);

            // 2. Smooth 1.1s cubic ease-in-out spin morph (Extremal Kerr 0.998M <-> Schwarzschild 0.000M)
            const targetP = this._targetSpin > 0.5 ? 0.0 : 1.0;
            if (this._morphProgress !== targetP) {
                const dir = targetP > this._morphProgress ? 1.0 : -1.0;
                this._morphProgress = Math.max(0.0, Math.min(1.0, this._morphProgress + dir * (stepDt / MORPH_DURATION)));
            }
            const p = this._morphProgress;
            const easeP = p < 0.5 ? 4.0 * p * p * p : 1.0 - Math.pow(-2.0 * p + 2.0, 3.0) * 0.5;
            this._spin = EXTREMAL_SPIN * (1.0 - easeP);
            this._bl = computeBoyerLindquist(this._spin);

            // 3. Damped pointer parallax (lerp 0.05): +-12 deg tilt, +-9 deg azimuth, ~5 deg roll
            const ptrX = typeof st.pointerX === "number" ? st.pointerX : (this._pointerNDC.active ? this._pointerNDC.x : 0.0);
            const ptrY = typeof st.pointerY === "number" ? st.pointerY : (this._pointerNDC.active ? this._pointerNDC.y : 0.0);
            const pLerp = st.reducedMotion ? 1.0 : 0.05;
            this._parallaxX += (ptrX - this._parallaxX) * pLerp;
            this._parallaxY += (ptrY - this._parallaxY) * pLerp;

            const incRad = (BASE_INCLINATION_DEG + this._parallaxY * 12.0) * (Math.PI / 180.0);
            const azRad = (this._parallaxX * 9.0) * (Math.PI / 180.0);
            const cosInc = Math.cos(incRad);
            this._camPos.set(
                CAM_DIST * Math.sin(azRad) * cosInc,
                CAM_DIST * Math.sin(incRad),
                CAM_DIST * Math.cos(azRad) * cosInc
            );
            this._camFwd.copy(this._camPos).negate().normalize();
            this._camRight.set(0, 1, 0).cross(this._camFwd).negate().normalize();
            this._camUp.copy(this._camRight).cross(this._camFwd).normalize();

            // Subtle ~5 deg roll tilt
            const rollRad = BASE_ROLL_DEG * (Math.PI / 180.0);
            const cr = Math.cos(rollRad), sr = Math.sin(rollRad);
            const rx = this._camRight.x, ry = this._camRight.y, rz = this._camRight.z;
            const ux = this._camUp.x, uy = this._camUp.y, uz = this._camUp.z;
            this._camRight.set(rx * cr + ux * sr, ry * cr + uy * sr, rz * cr + uz * sr);
            this._camUp.set(ux * cr - rx * sr, uy * cr - ry * sr, uz * cr - rz * sr);

            // 4. Desktop right-shift framing (ignore isCentred on desktop)
            const isNarrow = Boolean(st.isMobile || this._isNarrow);
            const targetX = isNarrow ? 0.0 : 2.85;
            this._posX += (targetX - this._posX) * Math.min(1.0, stepDt * 8.0);
            const ingScale = typeof st.ingressScale === "number" ? st.ingressScale : 1.0;
            const ingZ = typeof st.ingressZ === "number" ? st.ingressZ : 0.0;
            const baseZ = isNarrow ? -3.4 : -3.35;

            this.rootGroup.position.set(this._posX, this._posY, baseZ + ingZ);
            this.rootGroup.scale.setScalar(this._scale * ingScale);
            this.rootGroup.updateMatrixWorld(true);

            // 5. Spacecraft dimming halo + equatorial cursor hover
            const ship = st.shipScreenPos;
            if (ship && ship.active && Number.isFinite(ship.x) && Number.isFinite(ship.y)) {
                const vpH = (typeof window !== "undefined" && window.innerHeight) ? window.innerHeight : this._vpHeight;
                this._shipPosUniform.set(ship.x, vpH - ship.y, 1.0);
            } else {
                this._shipPosUniform.set(0.0, 0.0, 0.0);
            }
            this._updateEquatorialHover(ptrX, ptrY);
            this._syncSimTag();

            // 6. Push uniforms
            const opacity = typeof st.ingressOpacity === "number" ? st.ingressOpacity : 1.0;
            const uK = this.kerrMat.uniforms;
            uK.uTime.value = this._elapsedTime;
            uK.uSpin.value = this._spin;
            uK.uRPlus.value = this._bl.rPlus;
            uK.uRIsco.value = this._bl.rIsco;
            uK.uMorph.value = morph;
            uK.uOpacity.value = opacity;

            if (this.circleMat) {
                const uC = this.circleMat.uniforms;
                uC.uRPlus.value = this._bl.rPlus;
                uC.uSpin.value = this._spin;
                uC.uMorph.value = morph;
                uC.uOpacity.value = opacity;
            }

            if (this.calloutMat) {
                this.calloutMat.uniforms.uMorph.value = morph;
                this.calloutMat.uniforms.uOpacity.value = opacity;
            }
        }

        dispose() {
            if (!this._initialized) return;
            if (this.scene && this.rootGroup) {
                this.scene.remove(this.rootGroup);
            }
            if (this.kerrGeo) { this.kerrGeo.dispose(); this.kerrGeo = null; }
            if (this.kerrMat) { this.kerrMat.dispose(); this.kerrMat = null; }
            if (this.circleMat) { this.circleMat.dispose(); this.circleMat = null; }
            if (this.calloutTex) { this.calloutTex.dispose(); this.calloutTex = null; }
            if (this.calloutMat) { this.calloutMat.dispose(); this.calloutMat = null; }
            if (this._domListeners && this._domListeners.length) {
                for (let i = 0; i < this._domListeners.length; i++) {
                    const [tgt, ev, fn] = this._domListeners[i];
                    tgt.removeEventListener(ev, fn);
                }
                this._domListeners = [];
            }
            if (this._coordTagEl && this._coordTagEl.parentNode) {
                this._coordTagEl.parentNode.removeChild(this._coordTagEl);
            }
            this._coordTagEl = null;
            this._tagEl = null;
            this.kerrMesh = null;
            this.circleMesh = null;
            this.calloutMesh = null;
            this.rootGroup = null;
            this.scene = null;
            this._camera = null;
            this._initialized = false;
        }
    }

    root.KerrBlackHoleStage = KerrBlackHoleStage;
    if (root.STAGE_MANAGER && typeof root.STAGE_MANAGER.registerStage === "function") {
        root.STAGE_MANAGER.registerStage("hub:domain-physics", KerrBlackHoleStage);
    }
    if (typeof module === "object" && module.exports) {
        module.exports = { KerrBlackHoleStage, computeBoyerLindquist, computeScale };
    }
}(typeof self !== "undefined" ? self : this));
