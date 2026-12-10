/* Real-Time Relativistic Kerr Black Hole Raymarcher (shared/simulations/stages/KerrBlackHoleStage.js).
   - Registered on STAGE_MANAGER as "hub:domain-physics".
   - scene.background = null (transparent outer space over Layer 0 StarfieldBackdrop).
   - Front-to-back geodesic raymarcher (112 adaptive steps) with front equatorial bridge across shadow,
     5-octave seam-free 3D domain-warped wispy FBM plasma + 6:1 azimuthal striations, relativistic Doppler beaming (g^3.0),
     razor-thin HDR photon ring, single 1px Platinum-Silver inner horizon outline, and 2048x2048 HiDPI callouts.
   - < 200ms click morphs spin a between 0.998M (Extremal Kerr) and 0.000M (Schwarzschild) over 1.1s. */

(function (root) {
    "use strict";

    const MORPH_DURATION = 1.1;
    const UNFOLD_DURATION = 1.2;
    const EXTREMAL_SPIN = 0.998;
    const BASE_INCLINATION_DEG = 9.0;
    const BASE_ROLL_DEG = -4.5;
    const QUAD_W = 13.2;
    const QUAD_H = 8.8;
    const CAM_DIST = 24.0;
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

    /* 256x256 Seamless Tileable Multi-Channel FBM Noise Texture (replaces per-pixel 3D FBM loops) */
    function hash2D(ix, iy, seed) {
        const n = Math.sin(ix * 127.1 + iy * 311.7 + seed * 74.7) * 43758.5453123;
        return n - Math.floor(n);
    }

    function periodicValueNoise(u, v, period, seed) {
        const x = u * period;
        const y = v * period;
        const ix0 = Math.floor(x) % period;
        const iy0 = Math.floor(y) % period;
        const ix1 = (ix0 + 1) % period;
        const iy1 = (iy0 + 1) % period;
        const fx = x - Math.floor(x);
        const fy = y - Math.floor(y);
        const ux = fx * fx * (3.0 - 2.0 * fx);
        const uy = fy * fy * (3.0 - 2.0 * fy);
        const a = hash2D(ix0, iy0, seed);
        const b = hash2D(ix1, iy0, seed);
        const c = hash2D(ix0, iy1, seed);
        const d = hash2D(ix1, iy1, seed);
        const nx0 = a + (b - a) * ux;
        const nx1 = c + (d - c) * ux;
        return nx0 + (nx1 - nx0) * uy;
    }

    function tileableFbm(u, v, basePeriod, octaves, seed) {
        let sum = 0.0;
        let amp = 0.5;
        let norm = 0.0;
        let p = basePeriod;
        for (let o = 0; o < octaves; o++) {
            sum += amp * periodicValueNoise(u, v, p, seed + o * 19.3);
            norm += amp;
            amp *= 0.5;
            p *= 2;
        }
        return sum / norm;
    }

    function buildSeamlessNoiseTexture(THREE) {
        const size = 256;
        const data = new Uint8Array(size * size * 4);
        const inv = 1.0 / size;
        for (let y = 0; y < size; y++) {
            const v = y * inv;
            for (let x = 0; x < size; x++) {
                const u = x * inv;
                const idx = (y * size + x) * 4;
                data[idx] = Math.round(tileableFbm(u, v, 6, 5, 1.0) * 255);
                data[idx + 1] = Math.round(tileableFbm(u, v, 8, 5, 37.0) * 255);
                data[idx + 2] = Math.round(tileableFbm(u, v, 10, 4, 73.0) * 255);
                data[idx + 3] = Math.round(tileableFbm(u, v, 18, 4, 113.0) * 255);
            }
        }
        const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
        tex.wrapS = THREE.RepeatWrapping;
        tex.wrapT = THREE.RepeatWrapping;
        tex.minFilter = THREE.LinearFilter;
        tex.magFilter = THREE.LinearFilter;
        tex.generateMipmaps = false;
        tex.needsUpdate = true;
        return tex;
    }

    /* 2048x2048 HiDPI Micro-Callouts Texture (1.0px horizontal-then-45-deg leaders + aspect-compensated JetBrains Mono) */
    function buildCalloutTexture(THREE) {
        if (typeof document === "undefined") return null;
        const size = 2048;
        const canvas = document.createElement("canvas");
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext("2d");
        if (!ctx) return null;

        ctx.clearRect(0, 0, size, size);

        const glyphAspectScale = QUAD_H / QUAD_W;
        const drawLeader = (x0, y0, x1, y1, x2, y2, label) => {
            ctx.strokeStyle = "rgba(226, 232, 240, 0.45)"; // #E2E8F0
            ctx.lineWidth = 2.0;
            ctx.beginPath();
            ctx.moveTo(x0, y0);
            ctx.lineTo(x1, y1);
            ctx.lineTo(x2, y2);
            ctx.stroke();

            ctx.save();
            ctx.translate(x2 - 14, y2);
            ctx.scale(glyphAspectScale, 1.0);
            ctx.font = '600 22px "JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, monospace';
            ctx.fillStyle = "rgba(203, 213, 225, 0.62)"; // #CBD5E1
            ctx.textBaseline = "middle";
            ctx.textAlign = "right";
            ctx.fillText(label, 0, 0);
            ctx.restore();
        };

        // 3 frameless horizontal-then-45-deg world-space leaders cleanly on the left (clear of 390px edge)
        drawLeader(931, 904, 835, 760, 740, 760, "ERGOSPHERE");
        drawLeader(995, 1024, 835, 1024, 740, 1024, "r₊ · EVENT HORIZON");
        drawLeader(947, 1120, 835, 1288, 740, 1288, "r_ISCO · PROGRADE ORBIT");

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
uniform sampler2D uNoiseTex;

varying vec2 vUv;

vec4 evalDiskSample(vec3 hit, vec3 rayDir, float weight, float rIscoSim, float bend) {
    float rHit = length(hit.xz);
    if (rHit < rIscoSim * 0.94 || rHit > 13.6) return vec4(0.0);

    float phi = atan(hit.z, hit.x);
    float omega = 1.8 / (pow(rHit, 1.45) + uSpin);
    float swirl = phi - uTime * omega + 4.2 / sqrt(max(rHit, 0.25));

    // Seam-free cylindrical-log coordinates sampled from tileable 256x256 RGBA FBM texture
    vec2 uvCloud = vec2(log(rHit) * 0.42, swirl * 0.15915494309);
    vec3 warpSample = texture2D(uNoiseTex, uvCloud + vec2(uTime * 0.004, 0.0)).rgb;
    vec2 warpedUv = uvCloud + (warpSample.rg - 0.5) * 0.30;
    float turb = pow(clamp(texture2D(uNoiseTex, warpedUv).r, 0.0, 1.0), 1.65);
    float striation = pow(clamp(texture2D(uNoiseTex, vec2(uvCloud.x * 3.1 + turb * 0.22, uvCloud.y * 2.0)).a, 0.0, 1.0), 1.45);
    float dustLanes = smoothstep(0.24, 0.80, turb * 0.54 + striation * 0.46);

    float outerFbm = 0.5;
    if (rHit > 5.5) {
        float outerAng = phi - uTime * 0.02;
        outerFbm = texture2D(uNoiseTex, vec2(rHit * 0.055, outerAng * 0.15915494309)).b;
    }

    float innerEnv = smoothstep(rIscoSim, rIscoSim + 0.35, rHit);
    float outerEnv = 1.0 - smoothstep(8.5, 13.5, rHit + outerFbm * 2.2);
    float frontBridge = smoothstep(0.15, 1.35, hit.z) * (1.0 - smoothstep(2.6, 5.4, rHit)) * smoothstep(0.85, 0.25, bend);
    float lowerArchWindow = smoothstep(2.6, 0.8, abs(hit.x)) * smoothstep(2.0, 4.2, hit.z) * smoothstep(3.5, 6.0, rHit);
    float midThinning = mix(1.0, 0.42, lowerArchWindow);
    float bridgeFloor = mix(dustLanes, 1.0, 0.22 * frontBridge);
    float density = bridgeFloor * innerEnv * outerEnv * midThinning * weight * (1.0 + 0.85 * frontBridge);
    if (density <= 0.002) return vec4(0.0);

    // Relativistic Doppler beaming: prograde +Y angular momentum -> left limb approaches (+Z)
    float vOrb = min(0.68, 1.0 / sqrt(max(rHit, 1.05)));
    vec3 vel = normalize(vec3(hit.z, 0.0, -hit.x)) * vOrb;
    float g = sqrt(max(0.05, 1.0 - dot(vel, vel))) / max(0.25, 1.0 - dot(vel, -rayDir));
    float flux = pow(clamp(g, 0.35, 2.2), 3.0);

    // Blackbody + Doppler Palette:
    // - Approaching left outer tendrils: electric sapphire-cyan (#38BDF8 -> #7DD3FC, LDR <= 0.70)
    // - Approaching inner bridge & hot inner core: blazing incandescent white-gold (HDR > 0.85)
    // - Upper/lower lensed arches (gated by geodesic bend, zero hit.z=0 cliff): white-gold -> warm amber (#F59E0B)
    // - Receding right limb: molten amber -> burnt orange -> dark crimson-copper (LDR <= 0.65)
    float approachT = smoothstep(0.92, 1.40, g);
    float outerWing = smoothstep(2.4, 6.2, rHit);
    float leftCyanMask = outerWing * smoothstep(-0.8, -3.2, hit.x);
    float innerCore = 1.0 - smoothstep(rIscoSim, rIscoSim + 2.35, rHit);
    float isLensed = smoothstep(0.45, 1.25, bend) * (1.0 - smoothstep(2.6, 5.6, rHit));

    vec3 leftCyan = mix(vec3(0.14, 0.52, 0.70), vec3(0.34, 0.63, 0.70), striation);
    vec3 rightCopper = vec3(0.38, 0.08, 0.018);   // #7C2D12 linear
    vec3 rightBurnt = vec3(0.56, 0.20, 0.022);    // #B45309 linear
    vec3 warmAmber = vec3(0.65, 0.35, 0.028);     // #F59E0B linear
    vec3 rightCol = mix(rightCopper, rightBurnt, dustLanes);
    rightCol = mix(rightCol, warmAmber, innerCore * 0.82);

    vec3 whiteGold = vec3(2.35, 2.05, 1.45);
    vec3 approachCol = mix(whiteGold, leftCyan, leftCyanMask * 0.94);
    vec3 col = mix(rightCol, approachCol, approachT);

    vec3 archCol = mix(warmAmber, whiteGold, innerCore * 0.88);
    col = mix(col, archCol, isLensed * 0.85);
    vec3 bridgeCol = mix(vec3(1.55, 1.15, 0.55), whiteGold, dustLanes);
    col = mix(col, bridgeCol, frontBridge * 0.85);

    float beam = mix(0.64, 1.38, clamp((flux - 0.15) / 1.8, 0.0, 1.0));
    col *= beam;

    float hdrAllow = clamp(max(frontBridge * 0.95, max(innerCore * approachT, isLensed * innerCore * 0.90)), 0.0, 1.0);
    float ldrCap = mix(0.65, 0.70, approachT * leftCyanMask);
    col = mix(min(col, vec3(ldrCap)), min(col, vec3(2.35)), hdrAllow);

    return vec4(col, clamp(density * 1.12, 0.0, 0.96));
}

void main() {
    vec2 screen = vUv * vec2(uAspect, 1.0) * uFovScale;

    // Evaluate derivative for 1.0px Platinum-Silver event horizon outline in uniform control flow
    vec2 horizonCenter = vec2(0.025 * uSpin, 0.002 * uSpin);
    float rHorizonScreen = length(screen - horizonCenter);
    float fwHorizon = max(fwidth(rHorizonScreen), 1e-4);
    float horizonTarget = 0.76 * mix(0.103, 0.1045, uSpin);
    float horizonLine = 1.0 - smoothstep(0.0, fwHorizon * 1.15, abs(rHorizonScreen - horizonTarget));

    if (uOpacity <= 0.002) discard;

    float quadEdge = max(abs(vUv.x), abs(vUv.y));
    float quadMask = 1.0 - smoothstep(0.84, 0.99, quadEdge);
    if (quadMask <= 0.002) discard;

    float shipDim = 1.0;
    if (uShipScreenPos.z > 0.5) {
        vec2 fragCss = gl_FragCoord.xy / max(uDpr, 0.5);
        float distToShip = length(fragCss - uShipScreenPos.xy);
        shipDim = mix(0.45, 1.0, smoothstep(25.0, 95.0, distToShip));
    }

    vec3 rayDir = normalize(uCamFwd + screen.x * uCamRight + screen.y * uCamUp);
    vec3 p = uCamPos;
    vec3 v = rayDir;

    float rPlusSim = 0.5 * uRPlus;
    float rIscoSim = 0.5 * uRIsco;

    vec3 accumRgb = vec3(0.0);
    float transmittance = 1.0;
    bool captured = false;
    float rMin = 1e4;
    float totalBend = 0.0;

    for (int i = 0; i < 72; i++) {
        if (transmittance <= 0.02) {
            break;
        }
        float r = length(p);
        if (r <= rPlusSim * 1.04) {
            captured = true;
            break;
        }
        if (r > 16.0 && dot(p, v) > 0.0) {
            break;
        }

        float stepSize = clamp(0.095 * (r - rPlusSim * 0.45), 0.042, 0.95);

        vec3 hVec = cross(p, v);
        float h2 = dot(hVec, hVec);
        vec3 acc = -1.5 * h2 * p / pow(max(r, 0.1), 5.0);
        vec3 drag = -cross(vec3(0.0, 1.0, 0.0), p) * (0.24 * uSpin / (r * r * r + 0.12));
        vec3 vNext = normalize(v + (acc + drag) * stepSize);
        totalBend += length(vNext - v);
        v = vNext;

        vec3 pNext = p + v * stepSize;

        // Exact segment closest-approach for photon ring refinement
        vec3 seg = pNext - p;
        float segLen2 = max(dot(seg, seg), 1e-8);
        float tSeg = clamp(-dot(p, seg) / segLen2, 0.0, 1.0);
        float segMinR = length(p + seg * tSeg);
        if (segMinR < rMin) rMin = segMinR;

        // Exact equatorial plane-crossing sample (strictly front-to-back)
        if (p.y * pNext.y <= 0.0) {
            float tCross = p.y / (p.y - pNext.y);
            vec3 hit = mix(p, pNext, tCross);
            float rHit = length(hit.xz);
            if (rHit >= rIscoSim * 0.85 && rHit <= 14.0) {
                vec4 disk = evalDiskSample(hit, v, 0.92, rIscoSim, totalBend);
                if (disk.a > 0.002) {
                    accumRgb += transmittance * disk.rgb * disk.a;
                    transmittance *= (1.0 - disk.a);
                }
            }
        }

        p = pNext;
    }

    // Close sub-step photon-sphere trapping boundary cleanly without distorting shadow rim
    if (!captured && length(p) < 1.28) {
        captured = true;
    }

    if (!captured) {
        // Razor-thin (1-2px) concentric pale-gold photon ring hugging shadow rim
        float bendPeak = exp(-pow((totalBend - 3.85) / 0.30, 2.0)) * smoothstep(3.22, 3.55, totalBend);
        float rPhEff = mix(1.58, 1.62, uSpin);
        float rMinPeak = exp(-pow((rMin - rPhEff) / 0.045, 2.0));
        float photonRing = 0.55 * bendPeak + 0.55 * bendPeak * rMinPeak;
        if (photonRing > 0.006) {
            float phAlpha = clamp(photonRing * 0.62, 0.0, 0.65);
            accumRgb += transmittance * vec3(2.15, 1.72, 1.02) * phAlpha;
            transmittance *= (1.0 - phAlpha);
        }
    } else if (horizonLine > 0.004) {
        // Single 1.0px Platinum-Silver inner horizon outline composited behind front bridge
        float hoAlpha = horizonLine * 0.35;
        accumRgb += transmittance * vec3(0.886, 0.910, 0.941) * hoAlpha;
        transmittance *= (1.0 - hoAlpha);
    }

    // Never make the black shadow semi-transparent; apply shipDim to accumRgb only
    float maskVis = quadMask * uMorph * uOpacity;
    float finalAlpha = captured ? maskVis : clamp((1.0 - transmittance) * maskVis, 0.0, 1.0);
    if (finalAlpha <= 0.002) discard;

    vec3 outRgb = (accumRgb * shipDim * maskVis) / max(finalAlpha, 1e-4);
    gl_FragColor = vec4(outRgb, finalAlpha);
}
`;

    /* Shader 2: 2048x2048 HiDPI Micro-Callout Overlay (LDR <= 0.65, premultiplied a=1.0) */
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
    vec3 outCol = min(tex.rgb, vec3(0.65)) * tex.a * uMorph * uOpacity;
    gl_FragColor = vec4(outCol, 1.0);
}
`;

    class KerrBlackHoleStage {
        constructor() {
            this.THREE = null;
            this.scene = null;
            this.rootGroup = null;
            this.bloomThreshold = 0.85;
            this.bloomStrength = 0.52;
            this.maxDpr = 1.25;

            this.kerrGeo = null;
            this.kerrMat = null;
            this.kerrMesh = null;
            this.noiseTex = null;

            this.calloutTex = null;
            this.calloutMat = null;
            this.calloutMesh = null;

            this._targetSpin = EXTREMAL_SPIN;
            this._morphProgress = 0.0; // 0 = extremal Kerr, 1 = Schwarzschild
            this._spin = EXTREMAL_SPIN;
            this._bl = computeBoyerLindquist(EXTREMAL_SPIN);
            this._edgeOnMode = false;
            this._baseIncDeg = BASE_INCLINATION_DEG;
            this._targetIncDeg = BASE_INCLINATION_DEG;

            this._unfoldElapsed = 0.0;
            this._elapsedTime = 0.0;
            this._parallaxX = 0.0;
            this._parallaxY = 0.0;

            this._vpWidth = 1440;
            this._vpHeight = 900;
            this._isNarrow = false;
            this._scale = 0.82;
            this._posX = 2.45;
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
            this._planeNormal = null;
            this._hoverRayDir = null;
            this._hitVec = null;
            this._ndcVec = null;
            this._domListeners = [];
            this._tagEl = null;
            this._eqVw = 0;
            this._eqDw = 0;
            this._cursorHit = { active: false, r: 0, g: 1 };
            this._screenCenterVec = null;
            this._projVec = null;
            this._projRings = null;
            this._projLandmarks = null;
            this._screenCenter = { x: 860, y: 450, radiusPx: 220 };
            this._initialized = false;
        }

        _projectEquatorial(rBL, phiRad, outPt) {
            if (!this._camera || !this._camPos || !this.rootGroup || !this.THREE) return null;
            if (!this._projVec) this._projVec = new this.THREE.Vector3();
            const px = rBL * Math.cos(phiRad);
            const pz = rBL * Math.sin(phiRad);
            const dx = px - this._camPos.x;
            const dy = -this._camPos.y;
            const dz = pz - this._camPos.z;
            const depth = dx * this._camFwd.x + dy * this._camFwd.y + dz * this._camFwd.z;
            if (depth <= 0.1) return null;
            const sx = (dx * this._camRight.x + dy * this._camRight.y + dz * this._camRight.z) / depth;
            const sy = (dx * this._camUp.x + dy * this._camUp.y + dz * this._camUp.z) / depth;
            const lx = sx / FOV_SCALE * (QUAD_H * 0.5);
            const ly = sy / FOV_SCALE * (QUAD_H * 0.5);
            this._projVec.set(lx, ly, 0.0).applyMatrix4(this.rootGroup.matrixWorld).project(this._camera);
            const x = (this._projVec.x * 0.5 + 0.5) * this._vpWidth;
            const y = (-this._projVec.y * 0.5 + 0.5) * this._vpHeight;
            if (outPt) {
                outPt.x = x;
                outPt.y = y;
                outPt.front = depth <= CAM_DIST;
                return outPt;
            }
            return { x, y, front: depth <= CAM_DIST };
        }

        _updateProjected3D() {
            if (!this._camera || !this._camPos || !this.rootGroup) return;
            const N_RING = 36;
            const RING_KEYS = ["rPlus", "rIsco", "rErgo", "r5", "r10"];
            if (!this._projRings) {
                this._projRings = {};
                for (let rk = 0; rk < RING_KEYS.length; rk++) {
                    const arr = [];
                    for (let i = 0; i < N_RING; i++) arr.push({ x: 0, y: 0, front: true });
                    this._projRings[RING_KEYS[rk]] = arr;
                }
            }
            const radii = [this._bl.rPlus, this._bl.rIsco, this._bl.rErgo, 5.0, 9.2];
            for (let rk = 0; rk < RING_KEYS.length; rk++) {
                const pts = this._projRings[RING_KEYS[rk]];
                const rVal = radii[rk];
                for (let i = 0; i < N_RING; i++) {
                    const a = (i / N_RING) * Math.PI * 2.0;
                    this._projectEquatorial(rVal, a, pts[i]);
                }
            }
            if (!this._projLandmarks) {
                this._projLandmarks = [
                    { key: "horizon", title: "EVENT HORIZON", sub: "", x: 0, y: 0 },
                    { key: "isco", title: "ISCO ORBIT", sub: "", x: 0, y: 0 },
                    { key: "ergo", title: "ERGOSPHERE", sub: "", x: 0, y: 0 },
                    { key: "photon", title: "PHOTON SPHERE", sub: "", x: 0, y: 0 },
                    { key: "dopplerBoost", title: "APPROACHING LIMB", sub: "", x: 0, y: 0 },
                    { key: "dopplerRecede", title: "RECEDING LIMB", sub: "", x: 0, y: 0 }
                ];
            }
            const rPh = 1.0 + Math.sqrt(Math.max(0.0, 1.0 - this._spin));
            const specs = [
                [this._bl.rPlus, -0.55, `r₊ = ${this._bl.rPlus.toFixed(2)}M · black hole boundary`],
                [this._bl.rIsco, 0.92, `r = ${this._bl.rIsco.toFixed(2)}M · marginally stable`],
                [2.0, -2.05, `r_E = 2.00M · frame-dragging`],
                [rPh, 2.35, `r_ph = ${rPh.toFixed(2)}M · unstable light ring`],
                [3.6, 2.85, "g > 1 · Doppler flux boost"],
                [4.0, -0.15, "g < 1 · gravitational redshift"]
            ];
            for (let i = 0; i < specs.length; i++) {
                const lm = this._projLandmarks[i];
                lm.sub = specs[i][2];
                this._projectEquatorial(specs[i][0], specs[i][1], lm);
            }
        }

        init(ctx) {
            if (this._initialized) return;
            const THREE = (ctx && ctx.THREE) || root.THREE;
            if (!THREE) throw new Error("[KerrBlackHoleStage] THREE not available.");
            this.THREE = THREE;
            this._camera = (ctx && ctx.camera) || null;

            this.scene = new THREE.Scene();
            this.scene.background = null;
            this.bloomThreshold = 0.85;
            this.bloomStrength = 0.52;

            this.rootGroup = new THREE.Group();
            const w = (ctx && ctx.width) || (typeof window !== "undefined" ? window.innerWidth : 1440);
            const h = (ctx && ctx.height) || (typeof window !== "undefined" ? window.innerHeight : 900);
            const dpr = (ctx && ctx.dpr) || (typeof window !== "undefined" ? Math.min(window.devicePixelRatio || 1, 2) : 1);

            this._vpWidth = w;
            this._vpHeight = h;
            this._isNarrow = w < 760 || w < h * 0.95;
            this._scale = computeScale(w, h);
            this._posX = this._isNarrow ? 0.0 : 2.45;
            this.rootGroup.position.set(this._posX, this._posY, this._isNarrow ? -3.4 : -2.95);
            this.rootGroup.scale.setScalar(this._scale);
            this.scene.add(this.rootGroup);

            this._camPos = new THREE.Vector3(0, 3.75, CAM_DIST);
            this._camRight = new THREE.Vector3(1, 0, 0);
            this._camUp = new THREE.Vector3(0, 1, 0);
            this._camFwd = new THREE.Vector3(0, 0, -1);
            this._shipPosUniform = new THREE.Vector3(0, 0, 0);
            this._raycaster = new THREE.Raycaster();
            this._quadPlane = new THREE.Plane(new THREE.Vector3(0, 0, 1), 0);
            this._planeNormal = new THREE.Vector3(0, 0, 1);
            this._hoverRayDir = new THREE.Vector3();
            this._hitVec = new THREE.Vector3();
            this._ndcVec = new THREE.Vector2();

            const aspect = QUAD_W / QUAD_H;
            this.kerrGeo = new THREE.PlaneGeometry(QUAD_W, QUAD_H, 1, 1);
            this.noiseTex = buildSeamlessNoiseTexture(THREE);

            // 1. Relativistic Kerr Raymarcher + Volumetric Accretion Disk + 1px Inner Horizon Outline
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
                    uAspect: { value: aspect },
                    uNoiseTex: { value: this.noiseTex }
                },
                extensions: { derivatives: true },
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

            // 2. 2048x2048 HiDPI Micro-Callouts (z = +0.025)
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
        }

        _updateEquatorialHover(ptrX, ptrY) {
            const holdingLens = this._isHolding && (performance.now() - this._holdDownAt >= 200);
            const active = this._cursorScreen.active && !holdingLens && Number.isFinite(ptrX) && Number.isFinite(ptrY);

            let hitR = -1.0;
            let hitG = 1.0;
            let outsideShadow = false;
            if (active && this._camera && this._raycaster && this._quadPlane && this.rootGroup) {
                this._ndcVec.set(ptrX, -ptrY);
                this._raycaster.setFromCamera(this._ndcVec, this._camera);
                this._planeNormal.set(0, 0, 1).applyQuaternion(this.rootGroup.quaternion);
                this._quadPlane.setFromNormalAndCoplanarPoint(this._planeNormal, this.rootGroup.position);
                if (this._raycaster.ray.intersectPlane(this._quadPlane, this._hitVec)) {
                    this.rootGroup.worldToLocal(this._hitVec);
                    const vUvX = this._hitVec.x / (QUAD_W * 0.5);
                    const vUvY = this._hitVec.y / (QUAD_H * 0.5);
                    if (Math.abs(vUvX) < 1.0 && Math.abs(vUvY) < 1.0) {
                        const sx = vUvX * (QUAD_W / QUAD_H) * FOV_SCALE;
                        const sy = vUvY * FOV_SCALE;
                        outsideShadow = Math.hypot(sx - 0.025 * this._spin, sy) >= 0.114;
                        this._hoverRayDir
                            .copy(this._camFwd)
                            .addScaledVector(this._camRight, sx)
                            .addScaledVector(this._camUp, sy)
                            .normalize();
                        if (Math.abs(this._hoverRayDir.y) > 1e-4) {
                            const tHit = -this._camPos.y / this._hoverRayDir.y;
                            if (tHit > 0.0) {
                                const hx = this._camPos.x + this._hoverRayDir.x * tHit;
                                const hz = this._camPos.z + this._hoverRayDir.z * tHit;
                                hitR = Math.hypot(hx, hz);
                                const vOrb = Math.min(0.68, 1.0 / Math.sqrt(Math.max(hitR, 1.05)));
                                const invR = 1.0 / Math.max(hitR, 1e-4);
                                const tx = hz * invR;
                                const tz = -hx * invR;
                                const dop = -(tx * this._hoverRayDir.x + tz * this._hoverRayDir.z) * vOrb;
                                const gam = Math.sqrt(Math.max(0.05, 1.0 - vOrb * vOrb));
                                hitG = Math.max(0.35, Math.min(2.35, gam / Math.max(0.25, 1.0 - dop)));
                            }
                        }
                    }
                }
            }

            const minHoverR = Math.max(0.5 * this._bl.rIsco, 2.45);
            let overUi = false;
            const activeSim = typeof window !== "undefined" ? window.__ACTIVE_HUB_SIM__ : "";
            const wrongSim = Boolean(activeSim && activeSim !== "hub:domain-physics");
            if (active && typeof document !== "undefined" && document.elementFromPoint) {
                const hitEl = document.elementFromPoint(this._cursorScreen.x, this._cursorScreen.y);
                overUi = Boolean(hitEl && hitEl.closest && hitEl.closest("a, button, .home-card, .home-proj-row, .home-domain-row, .home-list-item, .contact-card, .contact-row, .kw-editorial-col, .home-head, .section-head, .tags, .kw-eq-hud, .nav"));
            }
            const isValidHit = !wrongSim && !overUi && active && outsideShadow && hitR >= minHoverR && hitR <= 13.5;
            this._cursorHit.active = isValidHit;
            this._cursorHit.r = hitR;
            this._cursorHit.g = hitG;
        }

        _isCleanHost() {
            return (
                typeof document !== "undefined" &&
                document.documentElement &&
                document.documentElement.dataset.page === "hub" &&
                Boolean(document.querySelector('.home-clean[data-sim="hub:domain-physics"]'))
            );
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
                inclinationDeg: this._baseIncDeg + this._parallaxY * 12.0,
                viewLabel: this._edgeOnMode ? "Edge-On 6°" : "Oblique 17°",
                modeLabel: this._targetSpin > 0.5 ? "Extremal Kerr" : "Schwarzschild",
                cursorHit: this._cursorHit.active ? { active: true, r: this._cursorHit.r, g: this._cursorHit.g } : null,
                screenCenter: {
                    x: this._screenCenter.x,
                    y: this._screenCenter.y,
                    radiusPx: this._screenCenter.radiusPx
                },
                proj3D: this._projRings ? {
                    rings: this._projRings,
                    landmarks: this._projLandmarks
                } : null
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

        toggleInclination() {
            if (!this._initialized) return false;
            this._edgeOnMode = !this._edgeOnMode;
            this._targetIncDeg = this._edgeOnMode ? 6.5 : BASE_INCLINATION_DEG;
            this._syncSimTag();
            return this._edgeOnMode;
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
            const eqObj = (typeof window !== "undefined") && window.__SECTION_EQ_MODE__;
            const eqMode = (eqObj && eqObj.sim === "hub:domain-physics") ? (eqObj.mode || 0) : 0;
            const eqK = Math.min(1.0, stepDt * 6.0);
            this._eqDw += ((eqMode === 1 ? 1.0 : 0.0) - this._eqDw) * eqK;
            this._eqVw += ((eqMode === 2 ? 1.0 : 0.0) - this._eqVw) * eqK;
            const eqAlpha = Math.max(this._eqVw, this._eqDw);

            this._elapsedTime += stepDt * motion * (1.0 + 1.25 * this._eqVw + 0.55 * this._eqDw);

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

            // 3. Damped pointer parallax (lerp 0.05): +-12 deg tilt, +-9 deg azimuth, -4.5 deg roll
            const ptrX = typeof st.pointerX === "number" ? st.pointerX : (this._pointerNDC.active ? this._pointerNDC.x : 0.0);
            const ptrY = typeof st.pointerY === "number" ? st.pointerY : (this._pointerNDC.active ? this._pointerNDC.y : 0.0);
            const pLerp = st.reducedMotion ? 1.0 : 0.05;
            this._parallaxX += (ptrX - this._parallaxX) * pLerp;
            this._parallaxY += (ptrY - this._parallaxY) * pLerp;

            this._baseIncDeg += (this._targetIncDeg - this._baseIncDeg) * Math.min(1.0, stepDt * 3.8);
            const incRad = (this._baseIncDeg + this._parallaxY * 12.0) * (Math.PI / 180.0);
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

            const rollRad = BASE_ROLL_DEG * (Math.PI / 180.0);
            const cr = Math.cos(rollRad);
            const sr = Math.sin(rollRad);
            const rx = this._camRight.x, ry = this._camRight.y, rz = this._camRight.z;
            const ux = this._camUp.x, uy = this._camUp.y, uz = this._camUp.z;
            this._camRight.set(rx * cr + ux * sr, ry * cr + uy * sr, rz * cr + uz * sr);
            this._camUp.set(ux * cr - rx * sr, uy * cr - ry * sr, uz * cr - rz * sr);

            // 4. Desktop right-shift framing
            const isNarrow = Boolean(st.isMobile || this._isNarrow);
            const targetX = isNarrow ? 0.0 : 2.45;
            this._posX += (targetX - this._posX) * Math.min(1.0, stepDt * 8.0);
            const ingScale = typeof st.ingressScale === "number" ? st.ingressScale : 1.0;
            const rawIngZ = typeof st.ingressZ === "number" ? st.ingressZ : 0.0;
            const ingZ = rawIngZ > 0.0 ? Math.min(rawIngZ, 5.2) : rawIngZ;
            const baseZ = isNarrow ? -3.4 : -2.95;

            this.rootGroup.position.set(this._posX, this._posY, baseZ + ingZ);
            this.rootGroup.scale.setScalar(this._scale * ingScale);
            this.rootGroup.updateMatrixWorld(true);

            if (this._camera && this.THREE) {
                if (!this._screenCenterVec) this._screenCenterVec = new this.THREE.Vector3();
                const halfH = QUAD_H * 0.5;
                const shadowLocalX = (0.025 * this._spin / FOV_SCALE) * halfH;
                const shadowLocalY = (0.002 * this._spin / FOV_SCALE) * halfH;
                this._screenCenterVec.set(shadowLocalX, shadowLocalY, 0.0).applyMatrix4(this.rootGroup.matrixWorld).project(this._camera);
                const sx = (this._screenCenterVec.x * 0.5 + 0.5) * this._vpWidth;
                const sy = (-this._screenCenterVec.y * 0.5 + 0.5) * this._vpHeight;
                const dist = Math.max(1.0, this._camera.position.z - this.rootGroup.position.z);
                const pxPerUnit = this._vpHeight / (2.0 * dist * Math.tan(22.5 * Math.PI / 180.0));
                this._screenCenter.x = sx;
                this._screenCenter.y = sy;
                this._screenCenter.radiusPx = Math.max(120, this._scale * ingScale * 1.95 * pxPerUnit);
            }

            // 5. Spacecraft dimming halo + equatorial cursor hover (skip raycast when clean-hosted)
            const cleanHost = this._isCleanHost();
            const ship = st.shipScreenPos;
            if (ship && ship.active && Number.isFinite(ship.x) && Number.isFinite(ship.y)) {
                const vpH = (typeof window !== "undefined" && window.innerHeight) ? window.innerHeight : this._vpHeight;
                this._shipPosUniform.set(ship.x, vpH - ship.y, 1.0);
            } else {
                this._shipPosUniform.set(0.0, 0.0, 0.0);
            }
            this._updateEquatorialHover(ptrX, ptrY);
            this._updateProjected3D();
            this._syncSimTag();

            // 6. Push uniforms
            if (this.calloutMesh) {
                this.calloutMesh.visible = !cleanHost;
            }
            const opacity = typeof st.ingressOpacity === "number" ? st.ingressOpacity : 1.0;
            const calloutOp = cleanHost ? 0.0 : opacity;
            const uK = this.kerrMat.uniforms;
            uK.uTime.value = this._elapsedTime;
            uK.uSpin.value = this._spin;
            uK.uRPlus.value = this._bl.rPlus;
            uK.uRIsco.value = this._bl.rIsco;
            uK.uMorph.value = morph;
            uK.uOpacity.value = opacity;

            if (this.calloutMat) {
                this.calloutMat.uniforms.uMorph.value = morph;
                this.calloutMat.uniforms.uOpacity.value = calloutOp;
            }
        }

        dispose() {
            if (!this._initialized) return;
            if (this.scene && this.rootGroup) {
                this.scene.remove(this.rootGroup);
            }
            if (this.kerrGeo) { this.kerrGeo.dispose(); this.kerrGeo = null; }
            if (this.kerrMat) { this.kerrMat.dispose(); this.kerrMat = null; }
            if (this.noiseTex) { this.noiseTex.dispose(); this.noiseTex = null; }
            if (this.calloutTex) { this.calloutTex.dispose(); this.calloutTex = null; }
            if (this.calloutMat) { this.calloutMat.dispose(); this.calloutMat = null; }
            if (this._domListeners && this._domListeners.length) {
                for (let i = 0; i < this._domListeners.length; i++) {
                    const [tgt, ev, fn] = this._domListeners[i];
                    tgt.removeEventListener(ev, fn);
                }
                this._domListeners = [];
            }
            this._tagEl = null;
            this._projVec = null;
            this._projRings = null;
            this._projLandmarks = null;
            this.kerrMesh = null;
            this.calloutMesh = null;
            this.rootGroup = null;
            this.scene = null;
            this._camera = null;
            this._planeNormal = null;
            this._hoverRayDir = null;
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
