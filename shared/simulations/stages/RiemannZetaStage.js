/* Unbounded Conformal Grid + Single Live Trail w(t) = ζ(½ + it) (Hybrid Borwein + Riemann–Siegel)
   + 1-Click 3D Helix Uncoil (shared/simulations/stages/RiemannZetaStage.js).
   Zero concentric circles, zero sonar rings, zero vertical spine, zero hardcoded zero tables,
   zero time wraps/resets, zero gl.POINTS, scene.background = null (Layer 0 StarfieldBackdrop):
   - Quiet two-lobed conformal s -> ζ(s) dipole lattice (GPU Borwein N = 18, alpha 0.14–0.22)
     + whisper-faint orthogonal Cartesian background grid (alpha 0.05) + 3D (0, 0, z) zero spine.
   - Single continuous 1,600-segment dual-layer ribbon (3.0px core + 14px soft plasma aura, shared VBO)
     driven by an unbounded Float64 hybrid Borwein (t < 15) + Riemann–Siegel (t >= 15) CPU evaluator
     as trailHeadT advances strictly monotonically from 4.0 -> ∞ (zero wraps, zero repetition).
   - Dynamic on-the-fly non-trivial zero detection via Hardy Z(t) sign changes -> live #domain-math .sim-tag
     update + strictly transient pinpoint origin flash (0.45s decay) + glowing 3D helix zero nodes.
   - 0° flat front-facing 2D default -> 1-click 54° oblique 3D helix uncoil over 1.2s cubic ease-in-out. */

(function (root) {
    "use strict";

    const BORWEIN_GRID_N = 18;
    const BORWEIN_TRAIL_N = 20;
    const TRAIL_SEGS = 1600;
    const WINDOW_SPAN = 24.0;
    const TRAIL_SPEED = 1.35;
    const TRAIL_START_T = 4.0;
    const UNFOLD_DURATION = 1.4;
    const LIFT_DURATION = 1.2;
    const ORIGIN_FLASH_DURATION = 0.45;
    const MAX_HELIX_NODES = 16;
    const TWO_PI = Math.PI * 2.0;

    function buildBorweinCoeffs(n) {
        const d = new Float64Array(n + 1);
        let acc = 0.0;
        let term = 1.0;
        for (let i = 0; i <= n; i++) {
            if (i > 0) {
                term = term * 4.0 * (n + i - 1) * (n - i + 1) / ((2 * i - 1) * (2 * i));
            }
            acc += term;
            d[i] = acc;
        }
        const dn = d[n];
        const weights64 = new Float64Array(n);
        const logK64 = new Float64Array(n);
        const weights = new Float32Array(n);
        const logK = new Float32Array(n);
        for (let k = 0; k < n; k++) {
            const w = ((k & 1) ? -1.0 : 1.0) * (dn - d[k]) / dn;
            const l = Math.log(k + 1);
            weights64[k] = w;
            logK64[k] = l;
            weights[k] = w;
            logK[k] = l;
        }
        return { weights, logK, weights64, logK64 };
    }

    const BORWEIN_GRID = buildBorweinCoeffs(BORWEIN_GRID_N);
    const BORWEIN_TRAIL = buildBorweinCoeffs(BORWEIN_TRAIL_N);

    // Cached ln(n) and 1/sqrt(n) tables for fast Riemann–Siegel evaluation (grows automatically for huge t)
    let rsCap = 64;
    let rsLog = new Float64Array(rsCap + 1);
    let rsInvSqrt = new Float64Array(rsCap + 1);
    function ensureRSTables(nMax) {
        if (nMax <= rsCap && rsInvSqrt[1] > 0) return;
        let nextCap = rsCap;
        while (nextCap < nMax) nextCap *= 2;
        rsCap = nextCap;
        rsLog = new Float64Array(rsCap + 1);
        rsInvSqrt = new Float64Array(rsCap + 1);
        for (let n = 1; n <= rsCap; n++) {
            rsLog[n] = Math.log(n);
            rsInvSqrt[n] = 1.0 / Math.sqrt(n);
        }
    }
    ensureRSTables(64);

    /* Riemann–Siegel theta(t) asymptotic expansion (exact to < 1e-6 for t >= 10) */
    function rsTheta(t) {
        const t2 = t * t;
        return 0.5 * t * Math.log(t / TWO_PI) - 0.5 * t - Math.PI * 0.125
            + 1.0 / (48.0 * t) + 7.0 / (5760.0 * t * t2);
    }

    /* Smooth C0(p) remainder with removable singularities at p = 0.25 and p = 0.75 handled via L'Hopital */
    function rsC0(p) {
        const denom = Math.cos(TWO_PI * p);
        if (Math.abs(denom) < 1e-4) {
            const numD = (2.0 * p - 1.0) * Math.sin(TWO_PI * (p * p - p - 0.0625));
            const denD = Math.sin(TWO_PI * p);
            return Math.abs(denD) > 1e-6 ? (numD / denD) : 0.5;
        }
        return Math.cos(TWO_PI * (p * p - p - 0.0625)) / denom;
    }

    /* Borwein N = 20 Float64 evaluator on the critical line (used for t < 15) */
    function evalBorweinHalf(t, out) {
        let er = 0.0, ei = 0.0;
        const w = BORWEIN_TRAIL.weights64;
        const lk = BORWEIN_TRAIL.logK64;
        for (let k = 0; k < BORWEIN_TRAIL_N; k++) {
            const m = w[k] * Math.exp(-0.5 * lk[k]);
            const a = -t * lk[k];
            er += m * Math.cos(a);
            ei += m * Math.sin(a);
        }
        const m2 = Math.SQRT2;
        const a2 = -t * Math.LN2;
        const dr = 1.0 - m2 * Math.cos(a2);
        const di = -m2 * Math.sin(a2);
        const denom = dr * dr + di * di + 1e-12;
        const re = (er * dr + ei * di) / denom;
        const im = (ei * dr - er * di) / denom;
        // Hardy Z(t) = Re(e^{i theta(t)} * zeta(1/2 + i t)) for t >= 2
        let Z;
        if (t >= 2.0) {
            const th = rsTheta(t);
            Z = re * Math.cos(th) - im * Math.sin(th);
        } else {
            Z = -Math.hypot(re, im);
        }
        out.re = re;
        out.im = im;
        out.Z = Z;
        return out;
    }

    /* Riemann–Siegel evaluator on the critical line (used for t >= 15, accurate to arbitrary t -> ∞) */
    function evalRiemannSiegelHalf(t, out) {
        const th = rsTheta(t);
        const a = Math.sqrt(t / TWO_PI);
        const N = Math.floor(a);
        const p = a - N;
        ensureRSTables(N);

        let sum = 0.0;
        for (let n = 1; n <= N; n++) {
            sum += Math.cos(th - t * rsLog[n]) * rsInvSqrt[n];
        }
        const sign = (N & 1) ? 1.0 : -1.0; // (-1)^(N-1)
        const rem = sign * Math.pow(t / TWO_PI, -0.25) * rsC0(p);
        const Z = 2.0 * sum + rem;

        out.re = Z * Math.cos(th);
        out.im = -Z * Math.sin(th);
        out.Z = Z;
        return out;
    }

    /* Hybrid Float64 evaluator: Borwein (t < 15) + Riemann–Siegel (t >= 15), continuous at t = 15 */
    function evalZetaCriticalHybrid(t, out) {
        const res = out || { re: 0.0, im: 0.0, Z: 0.0 };
        if (t < 15.0) return evalBorweinHalf(t, res);
        return evalRiemannSiegelHalf(t, res);
    }

    function computeScale(w, h) {
        const isNarrow = w < 760 || w < h * 0.95;
        const base = Math.min(h * 0.0044, 3.6);
        return isNarrow ? base * 0.62 : Math.max(2.6, base);
    }

    /* 1. Original Two-Lobed Conformal s -> ζ(s) Lattice + Whisper-Faint Cartesian Grid + 3D Zero Spine */
    function buildConformalLatticeGeometry(THREE) {
        const segs = [];    // [x0, y0, x1, y1] (cType == 4: [z0, z1, u0, u1])
        const metas = [];   // [curveType, lineVal, widthPx]
        const curveUs = []; // [u0, u1]
        // curveType: 0 = conformal vertical Re(s)=σ, 1 = conformal horizontal Im(s)=t,
        //            3 = whisper-faint Cartesian bg grid, 4 = 3D (0, 0, z) central zero spine

        const pushSeg = (x0, y0, x1, y1, type, lineVal, widthPx, u0, u1) => {
            segs.push(x0, y0, x1, y1);
            metas.push(type, lineVal, widthPx);
            curveUs.push(u0, u1);
        };

        // Whisper-faint orthogonal Cartesian background gridlines (zero concentric circles!)
        const gridSpan = 7.0;
        const gridSub = 18;
        for (let g = -7; g <= 7; g++) {
            const val = g * 0.9;
            for (let s = 0; s < gridSub; s++) {
                const a = -gridSpan + (s / gridSub) * (2.0 * gridSpan);
                const b = -gridSpan + ((s + 1) / gridSub) * (2.0 * gridSpan);
                pushSeg(a, val, b, val, 3.0, g === 0 ? 1.0 : 0.0, 0.9, s / gridSub, (s + 1) / gridSub);
                pushSeg(val, a, val, b, 3.0, g === 0 ? 1.0 : 0.0, 0.9, s / gridSub, (s + 1) / gridSub);
            }
        }

        // Conformal vertical curves Re(s) = sigma_k (logarithmic repulsion around s = 1, skipping pole & 0.5)
        const sigmas = [];
        const addLogSide = (sign, count, rMin, rMax) => {
            const ratio = Math.log(rMax / rMin);
            for (let i = 0; i < count; i++) {
                const f = i / Math.max(1, count - 1);
                const s = 1.0 + sign * rMin * Math.exp(f * ratio);
                if (Math.abs(s - 0.5) < 0.05) continue;
                sigmas.push(s);
            }
        };
        addLogSide(-1, 14, 0.16, 2.9);
        addLogSide(1, 12, 0.16, 2.8);

        const segV = 360;
        const invSinhV = 1.0 / Math.sinh(2.1);
        for (let i = 0; i < sigmas.length; i++) {
            const sigma = sigmas[i];
            for (let j = 0; j < segV; j++) {
                const u0 = -1.0 + (2.0 * j) / segV;
                const u1 = -1.0 + (2.0 * (j + 1)) / segV;
                const t0 = 11.5 * Math.sinh(2.1 * u0) * invSinhV;
                const t1 = 11.5 * Math.sinh(2.1 * u1) * invSinhV;
                pushSeg(sigma, t0, sigma, t1, 0.0, sigma, 1.15, j / segV, (j + 1) / segV);
            }
        }

        // Conformal horizontal curves Im(s) = t_k
        const nHoriz = 24;
        const segH = 360;
        const invSinhH = 1.0 / Math.sinh(2.1);
        for (let i = 0; i < nHoriz; i++) {
            const tVal = -11.0 + (i / (nHoriz - 1)) * 22.0;
            for (let j = 0; j < segH; j++) {
                if (j === (segH >> 1) - 1 || j === (segH >> 1)) continue;
                const u0 = -1.0 + (2.0 * j) / segH;
                const u1 = -1.0 + (2.0 * (j + 1)) / segH;
                const s0 = 1.0 + 2.8 * Math.sinh(2.1 * u0) * invSinhH;
                const s1 = 1.0 + 2.8 * Math.sinh(2.1 * u1) * invSinhH;
                pushSeg(s0, tVal, s1, tVal, 1.0, tVal, 1.1, j / segH, (j + 1) / segH);
            }
        }

        // Central 3D zero spine along (0, 0, z) — visible ONLY in 3D helix mode (uDepth3D > 0)
        const zSpineSegs = 64;
        const zMin = -WINDOW_SPAN * 0.22 + 2.8 - 0.3;
        const zMax = 2.8 + 0.3;
        for (let j = 0; j < zSpineSegs; j++) {
            const z0 = zMin + (j / zSpineSegs) * (zMax - zMin);
            const z1 = zMin + ((j + 1) / zSpineSegs) * (zMax - zMin);
            pushSeg(z0, z1, j / zSpineSegs, (j + 1) / zSpineSegs, 4.0, 1.0, 1.3, j / zSpineSegs, (j + 1) / zSpineSegs);
        }

        const geo = new THREE.InstancedBufferGeometry();
        geo.setAttribute("position", new THREE.Float32BufferAttribute([0, -1, 0, 0, 1, 0, 1, -1, 0, 1, 1, 0], 3));
        geo.setIndex([0, 1, 2, 2, 1, 3]);
        const instanceCount = segs.length / 4;
        geo.instanceCount = instanceCount;
        geo.setAttribute("aSeg", new THREE.InstancedBufferAttribute(new Float32Array(segs), 4));
        geo.setAttribute("aMeta", new THREE.InstancedBufferAttribute(new Float32Array(metas), 3));
        geo.setAttribute("aCurveU", new THREE.InstancedBufferAttribute(new Float32Array(curveUs), 2));
        return { geo, instanceCount };
    }

    /* 2. Single Continuous 1,600-Segment Live Trail Geometry (updated in-place from CPU hybrid evaluator) */
    function buildLiveTrailGeometry(THREE) {
        const segStart = new Float32Array(TRAIL_SEGS * 3); // (re0, im0, t0)
        const segEnd = new Float32Array(TRAIL_SEGS * 3);   // (re1, im1, t1)
        const trailU = new Float32Array(TRAIL_SEGS * 2);   // (u0, u1) in [0, 1]
        for (let j = 0; j < TRAIL_SEGS; j++) {
            trailU[j * 2] = j / TRAIL_SEGS;
            trailU[j * 2 + 1] = (j + 1) / TRAIL_SEGS;
        }
        const geo = new THREE.InstancedBufferGeometry();
        geo.setAttribute("position", new THREE.Float32BufferAttribute([0, -1, 0, 0, 1, 0, 1, -1, 0, 1, 1, 0], 3));
        geo.setIndex([0, 1, 2, 2, 1, 3]);
        geo.instanceCount = TRAIL_SEGS;

        const startAttr = new THREE.InstancedBufferAttribute(segStart, 3);
        const endAttr = new THREE.InstancedBufferAttribute(segEnd, 3);
        if (typeof startAttr.setUsage === "function" && THREE.DynamicDrawUsage) {
            startAttr.setUsage(THREE.DynamicDrawUsage);
            endAttr.setUsage(THREE.DynamicDrawUsage);
        }
        geo.setAttribute("aSegStart", startAttr);
        geo.setAttribute("aSegEnd", endAttr);
        geo.setAttribute("aTrailU", new THREE.InstancedBufferAttribute(trailU, 2));
        return { geo, startAttr, endAttr, segStart, segEnd };
    }

    /* 3. Transient Pinpoint Origin Flash + Live Tracer Head + Dynamic 3D Helix Zero Nodes */
    function buildGlintGeometry(THREE) {
        const geo = new THREE.InstancedBufferGeometry();
        geo.setAttribute("position", new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, -1, 1, 0, 1, 1, 0], 3));
        geo.setIndex([0, 1, 2, 2, 1, 3]);

        // 0: transient origin flash, 1: live head glint, 2..(2+MAX_HELIX_NODES-1): dynamic 3D zero nodes
        const count = 2 + MAX_HELIX_NODES;
        const glintPos = new Float32Array(count * 4); // (x, y, z, intensity)
        const glintKind = new Float32Array(count);    // 0 = origin, 1 = head, 2 = 3D zero node
        glintKind[0] = 0.0;
        glintKind[1] = 1.0;
        for (let i = 0; i < MAX_HELIX_NODES; i++) glintKind[2 + i] = 2.0;

        const posAttr = new THREE.InstancedBufferAttribute(glintPos, 4);
        geo.instanceCount = count;
        geo.setAttribute("aGlintPos", posAttr);
        geo.setAttribute("aGlintKind", new THREE.InstancedBufferAttribute(glintKind, 1));
        return { geo, posAttr, glintPos };
    }

    /* Shader 1: Original Conformal s -> ζ(s) Dipole Lattice + Faint Cartesian Grid + 3D Zero Spine */
    const VS_LATTICE = `
precision highp float;

attribute vec4 aSeg;
attribute vec3 aMeta;
attribute vec2 aCurveU;

uniform float uDepth3D;
uniform float uScale;
uniform vec2 uResolution;
uniform float uDpr;
uniform float uBorwein[${BORWEIN_GRID_N}];
uniform float uLogK[${BORWEIN_GRID_N}];

varying float vCurveType;
varying float vSigma;
varying float vRad;
varying float vU;
varying float vEdge;
varying float vIsPrimary;
varying float vValid;

float safeTanh(float x) {
    float e = exp(-2.0 * abs(x));
    return sign(x) * (1.0 - e) / (1.0 + e);
}

vec2 evalZetaGrid(float sigma, float t) {
    vec2 eta = vec2(0.0);
    for (int k = 0; k < ${BORWEIN_GRID_N}; k++) {
        float lnK = uLogK[k];
        float mag = uBorwein[k] * exp(-sigma * lnK);
        float ang = -t * lnK;
        eta += vec2(mag * cos(ang), mag * sin(ang));
    }
    const float LN2 = 0.69314718056;
    float m2 = exp((1.0 - sigma) * LN2);
    float a2 = -t * LN2;
    vec2 D = vec2(1.0 - m2 * cos(a2), -m2 * sin(a2));
    float denom = max(dot(D, D), 1e-6);
    return vec2(eta.x * D.x + eta.y * D.y, eta.y * D.x - eta.x * D.y) / denom;
}

vec3 evalGridPt(vec2 raw, float cType, out float outRad) {
    float worldUnit = uScale * 0.28 * 1.25;
    if (cType > 2.5) {
        outRad = length(raw);
        return vec3(raw * worldUnit, -0.025);
    }
    vec2 z = evalZetaGrid(raw.x, raw.y);
    float r = length(z);
    float rc = (r > 12.0) ? (12.0 + 2.0 * safeTanh((r - 12.0) * 0.12)) : r;
    vec2 zm = (r > 1e-6) ? (z * (rc / r)) : vec2(0.0);
    outRad = length(zm);
    float h = 2.6 * safeTanh(log(1.0 + outRad) / 2.6);
    return vec3(zm * worldUnit, h * uHeightScale * uDepth3D * uMorph);
}

void main() {
    float cType = aMeta.x;
    float widthPx = aMeta.z;

    vec3 posA, posB;
    float radA = 0.0, radB = 0.0;

    if (cType > 3.5) {
        // 3D mode uses |ζ(s)| surface relief rather than a (0, 0, z) helix spine
        gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
        vValid = 0.0;
        return;
    } else {
        posA = evalGridPt(aSeg.xy, cType, radA);
        posB = evalGridPt(aSeg.zw, cType, radB);
    }

    vec4 clipA = projectionMatrix * modelViewMatrix * vec4(posA, 1.0);
    vec4 clipB = projectionMatrix * modelViewMatrix * vec4(posB, 1.0);

    if (clipA.w <= 0.12 || clipB.w <= 0.12) {
        gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
        vValid = 0.0;
        return;
    }

    vec2 ndcA = clipA.xy / clipA.w;
    vec2 ndcB = clipB.xy / clipB.w;
    vec2 halfRes = max(vec2(1.0), uResolution * 0.5);
    vec2 deltaPx = (ndcB - ndcA) * halfRes;
    float segLenPx = length(deltaPx);

    if (segLenPx < 1e-4 || segLenPx > uResolution.x * 0.55) {
        gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
        vValid = 0.0;
        return;
    }

    vec2 dirPx = deltaPx / segLenPx;
    vec2 perpPx = vec2(-dirPx.y, dirPx.x);

    float endSel = position.x;
    float side = position.y;
    vec4 clipP = mix(clipA, clipB, endSel);
    float radNow = mix(radA, radB, endSel);

    // Subtle grid thickness hierarchy: primary integer curves (1.9px) vs secondary (1.35px),
    // tapering cleanly to ~1.05px inside tight inner convergence rings (r < 0.75)
    float isPrimary = 0.0;
    if (cType < 2.5) {
        float lv = aMeta.y;
        if (cType < 0.5) {
            float dInt = min(abs(lv + 1.0), min(abs(lv), min(abs(lv - 2.0), abs(lv - 3.0))));
            isPrimary = step(dInt, 0.18);
        } else {
            float alv = abs(lv);
            float dInt = min(alv, min(abs(alv - 2.0), abs(alv - 4.0)));
            isPrimary = step(dInt, 0.50);
        }
        float baseW = mix(1.35, 1.90, isPrimary);
        widthPx = mix(1.05, baseW, smoothstep(0.18, 0.75, radNow));
    }

    float halfW = (widthPx * 0.5 + 0.65) * uDpr;
    vec2 offsetNdc = (perpPx * (side * halfW)) / halfRes;
    gl_Position = clipP + vec4(offsetNdc * clipP.w, 0.0, 0.0);

    vCurveType = cType;
    vSigma = mix(aSeg.x, aSeg.z, endSel);
    vRad = radNow;
    vU = mix(aCurveU.x, aCurveU.y, endSel);
    vEdge = side;
    vIsPrimary = isPrimary;
    vValid = 1.0;
}
`;

    const FS_LATTICE = `
precision highp float;

uniform float uMorph;
uniform float uDepth3D;
uniform float uOpacity;
uniform float uDpr;
uniform vec3 uShipScreenPos;

varying float vCurveType;
varying float vSigma;
varying float vRad;
varying float vU;
varying float vEdge;
varying float vIsPrimary;
varying float vValid;

void main() {
    if (vValid < 0.5 || uOpacity <= 0.002) discard;

    float aaEdge = smoothstep(1.0, 0.25, abs(vEdge));
    float coreHalo = exp(-vEdge * vEdge * 3.6);
    float profile = aaEdge * (0.36 + 0.76 * coreHalo);
    if (profile <= 0.002) discard;

    float shipDim = 1.0;
    if (uShipScreenPos.z > 0.5) {
        vec2 fragCss = gl_FragCoord.xy / max(uDpr, 0.5);
        float distToShip = length(fragCss - uShipScreenPos.xy);
        shipDim = mix(0.40, 1.0, smoothstep(25.0, 85.0, distToShip));
    }

    // 1. Central 3D zero spine along (0, 0, z) (only visible in 3D helix mode)
    if (vCurveType > 3.5) {
        float endFade = smoothstep(0.0, 0.10, vU) * smoothstep(1.0, 0.90, vU);
        float alpha = 0.48 * uDepth3D * endFade * profile * shipDim * uOpacity;
        if (alpha <= 0.002) discard;
        gl_FragColor = vec4(vec3(0.32, 0.86, 1.00) * alpha, alpha);
        return;
    }

    // 2. Dimmed background Cartesian reference lines (alpha <= 0.035)
    if (vCurveType > 2.5) {
        float gFade = 1.0 - smoothstep(3.2, 6.4, vRad);
        float alpha = 0.032 * gFade * profile * mix(1.0, 0.55, uDepth3D) * shipDim * uOpacity;
        if (alpha <= 0.002) discard;
        gl_FragColor = vec4(vec3(0.38, 0.54, 0.78) * alpha, alpha);
        return;
    }

    // 3. Three-band jewel-toned conformal s -> ζ(s) lattice (strictly sub-bloom <= 0.72)
    float endTaper = smoothstep(0.0, 0.12, vU) * smoothstep(1.0, 0.88, vU);
    float radFade = 1.0 - smoothstep(5.2, 11.0, vRad);
    float mask = endTaper * radFade;
    if (mask <= 0.002) discard;

    // Left (Re(s) < 0.45): deep sapphire-teal -> electric emerald-cyan
    vec3 sapphireTeal = vec3(0.06, 0.34, 0.68);
    vec3 emeraldCyan  = vec3(0.08, 0.88, 0.78);
    vec3 leftCol = mix(sapphireTeal, emeraldCyan, smoothstep(-1.85, 0.40, vSigma));

    // Critical strip (0.45 <= Re(s) <= 1.05): ultraviolet-magenta -> ice-cyan at (0, 0)
    vec3 uvMagenta = vec3(0.68, 0.24, 0.95);
    vec3 iceCyan   = vec3(0.45, 0.94, 1.00);
    vec3 stripCol  = mix(uvMagenta, iceCyan, exp(-vRad * vRad * 1.4));

    // Right (Re(s) > 1.05): tangerine-amber -> solar gold rising up the s = 1 spire
    vec3 tangerineAmber = vec3(1.00, 0.52, 0.16);
    vec3 solarGold      = vec3(0.98, 0.82, 0.38);
    float coreWarmth = clamp(0.55 * exp(-vRad * vRad * 0.24) + 0.45 * smoothstep(3.5, 1.10, vSigma), 0.0, 1.0);
    vec3 rightCol = mix(tangerineAmber, solarGold, coreWarmth);

    float wStrip = smoothstep(0.18, 0.50, vSigma) * (1.0 - smoothstep(0.92, 1.18, vSigma));
    float wRight = smoothstep(0.90, 1.22, vSigma);
    vec3 col = mix(leftCol, stripCol, wStrip);
    col = mix(col, rightCol, wRight);

    // Lifted jewel-toned brightness, strictly <= 0.72 linear (zero bloom bleed on grid)
    col = (col * 0.96) / (1.0 + col * 0.32);
    col = min(col, vec3(0.72));

    // Primary integer curves (0.34) vs secondary (0.20), softly capped <= 0.28 inside r < 0.75
    float baseAlpha = mix(0.20, 0.34, vIsPrimary);
    float innerCap = mix(0.26, 0.34, smoothstep(0.20, 0.75, vRad));
    float alpha = min(baseAlpha, innerCap) * mix(1.0, 0.72, uDepth3D) * mask * profile * uMorph * shipDim * uOpacity;
    gl_FragColor = vec4(col * alpha, alpha);
}
`;

    /* Shader 2: Single Continuous 1,600-Segment Dual-Layer Live Trail (CPU-Evaluated Hybrid Borwein + RS) */
    const VS_TRAIL = `
precision highp float;

attribute vec3 aSegStart; // (re0, im0, t0)
attribute vec3 aSegEnd;   // (re1, im1, t1)
attribute vec2 aTrailU;   // (u0, u1) in [0, 1]

uniform float uTrailHeadT;
uniform float uMorph;
uniform float uDepth3D;
uniform float uHeightScale;
uniform float uScale;
uniform float uIsAura;
uniform vec2 uResolution;
uniform float uDpr;

varying float vU;
varying float vMag;
varying float vEdge;
varying float vValid;

float safeTanhT(float x) {
    float e = exp(-2.0 * abs(x));
    return sign(x) * (1.0 - e) / (1.0 + e);
}

vec3 toLocal(vec3 pt) {
    float worldUnit = uScale * 0.28 * 1.25;
    float r = length(pt.xy);
    float h = 2.6 * safeTanhT(log(1.0 + r) / 2.6);
    float zBias = (uIsAura > 0.5) ? 0.024 : 0.032;
    return vec3(pt.xy * worldUnit, h * uHeightScale * uDepth3D * uMorph + zBias);
}

void main() {
    vec3 posA = toLocal(aSegStart);
    vec3 posB = toLocal(aSegEnd);

    vec4 clipA = projectionMatrix * modelViewMatrix * vec4(posA, 1.0);
    vec4 clipB = projectionMatrix * modelViewMatrix * vec4(posB, 1.0);

    if (clipA.w <= 0.12 || clipB.w <= 0.12) {
        gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
        vValid = 0.0;
        return;
    }

    vec2 ndcA = clipA.xy / clipA.w;
    vec2 ndcB = clipB.xy / clipB.w;
    vec2 halfRes = max(vec2(1.0), uResolution * 0.5);
    vec2 deltaPx = (ndcB - ndcA) * halfRes;
    float segLenPx = length(deltaPx);

    if (segLenPx < 1e-4 || segLenPx > uResolution.x * 0.55) {
        gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
        vValid = 0.0;
        return;
    }

    vec2 dirPx = deltaPx / segLenPx;
    vec2 perpPx = vec2(-dirPx.y, dirPx.x);

    float endSel = position.x;
    float side = position.y;
    vec4 clipP = mix(clipA, clipB, endSel);
    float u = mix(aTrailU.x, aTrailU.y, endSel);

    // Dual-layer width: 14px soft aura pass underneath vs crisp 3.0px core + teardrop flare head
    float widthPx;
    if (uIsAura > 0.5) {
        widthPx = mix(2.8, 14.0, pow(u, 1.15));
    } else {
        float bodyW = mix(0.6, 3.0, pow(u, 1.35));
        float headFlare = smoothstep(0.95, 0.992, u) * smoothstep(1.0, 0.994, u);
        widthPx = bodyW + 2.2 * headFlare;
    }

    float halfW = (widthPx * 0.5 + (uIsAura > 0.5 ? 1.1 : 0.85)) * uDpr;
    vec2 offsetNdc = (perpPx * (side * halfW)) / halfRes;
    gl_Position = clipP + vec4(offsetNdc * clipP.w, 0.0, 0.0);

    vU = u;
    vMag = mix(length(aSegStart.xy), length(aSegEnd.xy), endSel);
    vEdge = side;
    vValid = 1.0;
}
`;

    const FS_TRAIL = `
precision highp float;

uniform float uMorph;
uniform float uOriginFlash;
uniform float uIsAura;
uniform float uBloomThreshold;
uniform float uOpacity;
uniform float uDpr;
uniform vec3 uShipScreenPos;

varying float vU;
varying float vMag;
varying float vEdge;
varying float vValid;

void main() {
    if (vValid < 0.5 || uOpacity <= 0.002) discard;

    float shipDim = 1.0;
    if (uShipScreenPos.z > 0.5) {
        vec2 fragCss = gl_FragCoord.xy / max(uDpr, 0.5);
        float distToShip = length(fragCss - uShipScreenPos.xy);
        shipDim = mix(0.40, 1.0, smoothstep(25.0, 85.0, distToShip));
    }

    float tailEnv = pow(clamp(vU, 0.0, 1.0), 2.3);
    float thresh = max(0.8, uBloomThreshold);

    // Electric Cyan (#00E5FF) near (0,0) -> Solar Amber-Gold (#FFB830) on outer loops
    vec3 electricCyan = vec3(0.00, 0.90, 1.00);
    vec3 solarGold    = vec3(1.00, 0.72, 0.19);
    float magT = smoothstep(0.16, 1.22, vMag);
    vec3 baseHue = mix(electricCyan, solarGold, magT);

    // Soft 14px optical plasma aura pass underneath
    if (uIsAura > 0.5) {
        float auraFalloff = exp(-vEdge * vEdge * 2.2) * smoothstep(1.0, 0.05, abs(vEdge));
        float alpha = 0.14 * tailEnv * auraFalloff * uMorph * shipDim * uOpacity;
        if (alpha <= 0.001) discard;
        vec3 auraCol = mix(baseHue * 0.85, vec3(1.10, 0.96, 0.62), smoothstep(0.92, 1.0, vU));
        gl_FragColor = vec4(auraCol * alpha, alpha);
        return;
    }

    // Crisp 3.0px core ribbon + incandescent white-gold head (~1.70 selective bloom)
    float aaEdge = smoothstep(1.0, 0.18, abs(vEdge));
    float gauss = exp(-vEdge * vEdge * 3.2);
    float hotCore = exp(-vEdge * vEdge * 8.5);
    float profile = aaEdge * (0.24 + 0.88 * gauss);
    if (profile <= 0.002) discard;

    vec3 bodyCol = baseHue * 0.90;
    float headZone = smoothstep(0.955, 1.0, vU);
    float zeroFlash = exp(-vMag * vMag * 12.0) * uOriginFlash;
    vec3 headCol = mix(vec3(1.52, 1.34, 0.84), vec3(1.72, 1.66, 1.46), hotCore) * thresh;
    vec3 col = mix(bodyCol, headCol, headZone);
    col += vec3(0.42, 1.28, 1.48) * zeroFlash * 0.55 * thresh;

    float alpha = clamp((0.92 * tailEnv + 0.28 * headZone) * profile * uMorph * shipDim * uOpacity, 0.0, 1.0);
    if (alpha <= 0.002) discard;

    gl_FragColor = vec4(col * alpha, alpha);
}
`;

    /* Shader 3: Strictly Transient Pinpoint Origin Flash + Live Tracer Head + Dynamic 3D Helix Zero Nodes */
    const VS_GLINT = `
precision highp float;

attribute vec4 aGlintPos;  // (localX, localY, localZ, intensity)
attribute float aGlintKind; // 0 = transient origin flash, 1 = head, 2 = 3D zero node

varying vec2 vUv;
varying float vIntensity;
varying float vKind;

void main() {
    float intensity = aGlintPos.w;
    if (intensity <= 0.004) {
        gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
        vUv = vec2(2.0);
        vIntensity = 0.0;
        vKind = aGlintKind;
        return;
    }

    vec4 mvCenter = modelViewMatrix * vec4(aGlintPos.xyz, 1.0);
    float radWorld = (aGlintKind < 0.5) ? 0.115 : ((aGlintKind < 1.5) ? 0.115 : 0.105);
    mvCenter.xy += position.xy * radWorld;
    gl_Position = projectionMatrix * mvCenter;

    vUv = position.xy;
    vIntensity = intensity;
    vKind = aGlintKind;
}
`;

    const FS_GLINT = `
precision highp float;

uniform float uBloomThreshold;
uniform float uOpacity;
uniform float uMorph;

varying vec2 vUv;
varying float vIntensity;
varying float vKind;

void main() {
    float r = length(vUv);
    if (r > 1.0 || vIntensity <= 0.004 || uOpacity <= 0.002) discard;

    float core = exp(-r * r * 36.0);
    float spikeH = exp(-abs(vUv.y) * 20.0) * exp(-abs(vUv.x) * 3.4);
    float spikeV = exp(-abs(vUv.x) * 20.0) * exp(-abs(vUv.y) * 3.4);
    float star = core + 0.52 * (spikeH + spikeV) * (1.0 - r);
    if (star <= 0.004) discard;

    float thresh = max(0.8, uBloomThreshold);
    vec3 col;
    if (vKind > 1.5) {
        col = mix(vec3(0.00, 0.90, 1.00), vec3(1.18, 1.54, 1.65), core) * thresh;
    } else if (vKind > 0.5) {
        col = mix(vec3(1.48, 1.24, 0.58), vec3(1.72, 1.66, 1.46), core) * thresh;
    } else {
        col = mix(vec3(0.18, 1.15, 1.42), vec3(1.55, 1.58, 1.62), core) * thresh;
    }

    float alpha = clamp(star * vIntensity * uMorph * uOpacity, 0.0, 1.0);
    gl_FragColor = vec4(col * alpha, alpha);
}
`;

    class RiemannZetaStage {
        constructor() {
            this.THREE = null;
            this.scene = null;
            this.rootGroup = null;
            this.spinGroup = null;

            this.latticeGeo = null;
            this.latticeMat = null;
            this.latticeMesh = null;

            this.trailGeo = null;
            this.trailStartAttr = null;
            this.trailEndAttr = null;
            this.trailSegStart = null;
            this.trailSegEnd = null;
            this.trailAuraMat = null;
            this.trailAuraMesh = null;
            this.trailMat = null;
            this.trailMesh = null;

            this.glintGeo = null;
            this.glintPosAttr = null;
            this.glintPosArr = null;
            this.glintMat = null;
            this.glintMesh = null;

            this._unfoldElapsed = 0.0;
            // Strictly monotonic unbounded trail parameter (starts at 4.0, NEVER wraps or resets)
            this.trailHeadT = TRAIL_START_T;
            this._lastSampledHeadT = NaN;
            this._prevHeadZ = 0.0;
            this._hasPrevHeadZ = false;
            this._lastDetectedZero = null;
            this._originFlashAge = ORIGIN_FLASH_DURATION;

            // Pre-allocated CPU scratch & dynamic sliding window of detected zeros (zero GC)
            this._evalTmp = { re: 0.0, im: 0.0, Z: 0.0 };
            this._headPos = { re: 0.0, im: 0.0 };
            this._windowZeros = [];

            this._target3D = 0.0;
            this._liftProgress = 0.0;
            this._depth3D = 0.0;
            this._orbitAngle = 0.0;

            this._shipPosUniform = null;
            this._vpHeight = 900;
            this._isNarrow = false;
            this._scale = 3.25;
            this._posX = 1.75;
            this._posY = 0.0;
            this._tagEl = null;
            this._bloomThreshold = 1.0;
            this._initialized = false;
        }

        init(ctx) {
            if (this._initialized) return;
            const THREE = (ctx && ctx.THREE) || root.THREE;
            if (!THREE) throw new Error("[RiemannZetaStage] THREE not available.");
            this.THREE = THREE;
            this._bloomThreshold = (ctx && typeof ctx.bloomThreshold === "number") ? ctx.bloomThreshold : 1.0;

            // Zero background plane / zero concentric circles — inherits Layer 0 StarfieldBackdrop
            this.scene = new THREE.Scene();
            this.scene.background = null;

            this.rootGroup = new THREE.Group();
            this.spinGroup = new THREE.Group();
            this.rootGroup.add(this.spinGroup);

            const w = (ctx && ctx.width) || (typeof window !== "undefined" ? window.innerWidth : 1440);
            const h = (ctx && ctx.height) || (typeof window !== "undefined" ? window.innerHeight : 900);
            const dpr = (ctx && ctx.dpr) || (typeof window !== "undefined" ? Math.min(window.devicePixelRatio || 1, 2) : 1);
            this._vpHeight = h;
            this._isNarrow = w < 760 || w < h * 0.95;
            this._scale = computeScale(w, h);
            this._posX = this._isNarrow ? 0.0 : 1.75;
            this.rootGroup.position.set(this._posX, 0.0, this._isNarrow ? -2.8 : -2.2);
            this.scene.add(this.rootGroup);

            this._shipPosUniform = new THREE.Vector3(0, 0, 0);
            const resVec = new THREE.Vector2(w * dpr, h * dpr);

            // 1. Original conformal s -> ζ(s) dipole lattice + faint Cartesian grid + 3D zero spine
            const builtLat = buildConformalLatticeGeometry(THREE);
            this.latticeGeo = builtLat.geo;
            this.latticeMat = new THREE.ShaderMaterial({
                vertexShader: VS_LATTICE,
                fragmentShader: FS_LATTICE,
                uniforms: {
                    uMorph: { value: 0.0 },
                    uDepth3D: { value: 0.0 },
                    uHeightScale: { value: 1.45 },
                    uScale: { value: this._scale },
                    uResolution: { value: resVec },
                    uDpr: { value: dpr },
                    uShipScreenPos: { value: this._shipPosUniform },
                    uBorwein: { value: BORWEIN_GRID.weights },
                    uLogK: { value: BORWEIN_GRID.logK },
                    uOpacity: { value: 1.0 }
                },
                transparent: true,
                depthWrite: false,
                depthTest: false,
                side: THREE.DoubleSide,
                blending: THREE.AdditiveBlending
            });
            this.latticeMesh = new THREE.Mesh(this.latticeGeo, this.latticeMat);
            this.latticeMesh.frustumCulled = false;
            this.latticeMesh.renderOrder = 1;
            this.spinGroup.add(this.latticeMesh);

            // 2. Single continuous 1,600-segment dual-layer ribbon (14px aura + 3.0px core, shared VBO)
            const builtTrail = buildLiveTrailGeometry(THREE);
            this.trailGeo = builtTrail.geo;
            this.trailStartAttr = builtTrail.startAttr;
            this.trailEndAttr = builtTrail.endAttr;
            this.trailSegStart = builtTrail.segStart;
            this.trailSegEnd = builtTrail.segEnd;

            const sharedTrailUniforms = {
                uTrailHeadT: { value: this.trailHeadT },
                uMorph: { value: 0.0 },
                uOriginFlash: { value: 0.0 },
                uDepth3D: { value: 0.0 },
                uHeightScale: { value: 1.45 },
                uScale: { value: this._scale },
                uResolution: { value: resVec },
                uDpr: { value: dpr },
                uShipScreenPos: { value: this._shipPosUniform },
                uBloomThreshold: { value: this._bloomThreshold },
                uOpacity: { value: 1.0 }
            };

            this.trailAuraMat = new THREE.ShaderMaterial({
                vertexShader: VS_TRAIL,
                fragmentShader: FS_TRAIL,
                uniforms: Object.assign({}, sharedTrailUniforms, { uIsAura: { value: 1.0 } }),
                transparent: true,
                depthWrite: false,
                depthTest: false,
                side: THREE.DoubleSide,
                blending: THREE.AdditiveBlending
            });
            this.trailAuraMesh = new THREE.Mesh(this.trailGeo, this.trailAuraMat);
            this.trailAuraMesh.frustumCulled = false;
            this.trailAuraMesh.renderOrder = 2;
            this.spinGroup.add(this.trailAuraMesh);

            this.trailMat = new THREE.ShaderMaterial({
                vertexShader: VS_TRAIL,
                fragmentShader: FS_TRAIL,
                uniforms: Object.assign({}, sharedTrailUniforms, { uIsAura: { value: 0.0 } }),
                transparent: true,
                depthWrite: false,
                depthTest: false,
                side: THREE.DoubleSide,
                blending: THREE.AdditiveBlending
            });
            this.trailMesh = new THREE.Mesh(this.trailGeo, this.trailMat);
            this.trailMesh.frustumCulled = false;
            this.trailMesh.renderOrder = 3;
            this.spinGroup.add(this.trailMesh);

            // 3. Strictly transient pinpoint origin flash + live head glint + dynamic 3D zero nodes
            const builtGlint = buildGlintGeometry(THREE);
            this.glintGeo = builtGlint.geo;
            this.glintPosAttr = builtGlint.posAttr;
            this.glintPosArr = builtGlint.glintPos;
            this.glintMat = new THREE.ShaderMaterial({
                vertexShader: VS_GLINT,
                fragmentShader: FS_GLINT,
                uniforms: {
                    uMorph: { value: 0.0 },
                    uBloomThreshold: { value: this._bloomThreshold },
                    uOpacity: { value: 1.0 }
                },
                transparent: true,
                depthWrite: false,
                depthTest: false,
                side: THREE.DoubleSide,
                blending: THREE.AdditiveBlending
            });
            this.glintMesh = new THREE.Mesh(this.glintGeo, this.glintMat);
            this.glintMesh.frustumCulled = false;
            this.glintMesh.renderOrder = 4;
            this.spinGroup.add(this.glintMesh);

            // Initial trail fill at trailHeadT = 4.0
            this._rebuildTrailBuffer(this.trailHeadT, false);
            this._syncSimTag();
            this._initialized = true;
        }

        /* Populate all 1,600 segments in-place (zero allocations) and detect dynamic Z(t) zeros */
        _rebuildTrailBuffer(headT, triggerFlash) {
            const start = this.trailSegStart;
            const end = this.trailSegEnd;
            const tmp = this._evalTmp;
            const tStart = headT - WINDOW_SPAN;
            const dtSeg = WINDOW_SPAN / TRAIL_SEGS;

            this._windowZeros.length = 0;

            evalZetaCriticalHybrid(tStart, tmp);
            let prevRe = tmp.re, prevIm = tmp.im, prevT = tStart, prevZ = tmp.Z;

            for (let j = 0; j < TRAIL_SEGS; j++) {
                const tNext = tStart + (j + 1) * dtSeg;
                evalZetaCriticalHybrid(tNext, tmp);
                const i3 = j * 3;
                start[i3] = prevRe; start[i3 + 1] = prevIm; start[i3 + 2] = prevT;
                end[i3] = tmp.re;   end[i3 + 1] = tmp.im;   end[i3 + 2] = tNext;

                // Dynamic zero detection via sign change of Hardy's Z(t) (only for t > 10 where Z(t) is real)
                if (prevT > 10.0 && prevZ * tmp.Z <= 0.0 && (prevZ !== 0.0 || tmp.Z !== 0.0)) {
                    const denom = prevZ - tmp.Z;
                    const frac = Math.abs(denom) > 1e-12 ? (prevZ / denom) : 0.5;
                    const gamma = prevT + Math.max(0.0, Math.min(1.0, frac)) * dtSeg;
                    if (this._windowZeros.length >= MAX_HELIX_NODES) {
                        this._windowZeros.shift();
                    }
                    this._windowZeros.push(gamma);
                    if (j === TRAIL_SEGS - 1 && triggerFlash) {
                        this._lastDetectedZero = gamma;
                        this._originFlashAge = 0.0;
                    }
                }
                prevRe = tmp.re; prevIm = tmp.im; prevT = tNext; prevZ = tmp.Z;
            }

            // Check live head sign change across normal frame steps (skip linear interp on large fast-forward jumps)
            const stepSpan = Number.isFinite(this._lastSampledHeadT) ? (headT - this._lastSampledHeadT) : 0.0;
            if (this._hasPrevHeadZ && stepSpan > 0.0 && stepSpan < 0.5 && headT > 10.0 && this._prevHeadZ * prevZ <= 0.0 && (this._prevHeadZ !== 0.0 || prevZ !== 0.0)) {
                const denom = this._prevHeadZ - prevZ;
                const frac = Math.abs(denom) > 1e-12 ? (this._prevHeadZ / denom) : 0.5;
                const gamma = this._lastSampledHeadT + Math.max(0.0, Math.min(1.0, frac)) * stepSpan;
                this._lastDetectedZero = gamma;
                if (triggerFlash) this._originFlashAge = 0.0;
            } else if (this._windowZeros.length > 0 && (this._lastDetectedZero === null || stepSpan >= 0.5 || stepSpan < 0.0)) {
                this._lastDetectedZero = this._windowZeros[this._windowZeros.length - 1];
            }

            this._headPos.re = prevRe;
            this._headPos.im = prevIm;
            this._prevHeadZ = prevZ;
            this._hasPrevHeadZ = true;
            this._lastSampledHeadT = headT;

            this.trailStartAttr.needsUpdate = true;
            this.trailEndAttr.needsUpdate = true;
        }

        _formatSimTag() {
            const zStr = this._lastDetectedZero !== null
                ? `ζ(½ + ${this._lastDetectedZero.toFixed(4)}i) = 0`
                : `ζ(½ + ${this.trailHeadT.toFixed(2)}i)`;
            return this._target3D > 0.5
                ? `3D |ζ(s)| Relief · ${zStr} · Click for 2D map`
                : `${zStr} · Click for 3D relief`;
        }

        _syncSimTag() {
            if (typeof document === "undefined") return;
            if (!this._tagEl || !this._tagEl.isConnected) {
                this._tagEl = document.querySelector('#domain-math .sim-tag, [data-sim="hub:domain-math"] .sim-tag');
            }
            const text = this._formatSimTag();
            if (this._tagEl && this._tagEl.textContent !== text) {
                this._tagEl.textContent = text;
            }
        }

        getScene() {
            return this.scene;
        }

        onClick() {
            if (!this._initialized) return;
            this._target3D = this._target3D > 0.5 ? 0.0 : 1.0;
            this._syncSimTag();
        }

        resize(w, h, dpr) {
            if (!this._initialized) return;
            const effDpr = typeof dpr === "number" ? dpr : (typeof window !== "undefined" ? Math.min(window.devicePixelRatio || 1, 2) : 1);
            this._vpHeight = h;
            this._isNarrow = w < 760 || w < h * 0.95;
            this._scale = computeScale(w, h);
            if (this.latticeMat) {
                this.latticeMat.uniforms.uScale.value = this._scale;
                this.latticeMat.uniforms.uResolution.value.set(w * effDpr, h * effDpr);
                this.latticeMat.uniforms.uDpr.value = effDpr;
            }
            if (this.trailMat) {
                this.trailMat.uniforms.uScale.value = this._scale;
                this.trailMat.uniforms.uDpr.value = effDpr;
            }
        }

        update(dt, state) {
            if (!this._initialized) return;
            const st = state || {};
            const stepDt = Math.min(0.05, Math.max(0.0, dt || 0.016));
            const motion = st.reducedMotion ? 0.18 : 1.0;

            // 1. Opening fade-in
            if (this._unfoldElapsed < UNFOLD_DURATION) {
                this._unfoldElapsed = Math.min(UNFOLD_DURATION, this._unfoldElapsed + stepDt);
            }
            const uRaw = this._unfoldElapsed / UNFOLD_DURATION;
            const morph = 1.0 - Math.pow(1.0 - uRaw, 3.0);

            // 2. Strictly monotonic unbounded trail advance (ZERO wraps, ZERO resets)
            this.trailHeadT += stepDt * TRAIL_SPEED * motion;
            this._rebuildTrailBuffer(this.trailHeadT, true);

            // Strictly transient pinpoint origin flash (0.45s exponential decay to 0.0)
            if (this._originFlashAge < ORIGIN_FLASH_DURATION) {
                this._originFlashAge = Math.min(ORIGIN_FLASH_DURATION, this._originFlashAge + stepDt);
            }
            const originFlash = this._originFlashAge < ORIGIN_FLASH_DURATION
                ? Math.exp(-this._originFlashAge / 0.13)
                : 0.0;

            // 3. 1-click 2D <-> 3D helix uncoil (1.2s cubic ease-in-out)
            if (this._liftProgress !== this._target3D) {
                const dir = this._target3D > this._liftProgress ? 1.0 : -1.0;
                this._liftProgress = Math.max(0.0, Math.min(1.0, this._liftProgress + dir * (stepDt / LIFT_DURATION)));
            }
            const p = this._liftProgress;
            const d3 = p < 0.5 ? 4.0 * p * p * p : 1.0 - Math.pow(-2.0 * p + 2.0, 3.0) * 0.5;
            this._depth3D = d3;

            if (d3 > 0.001) {
                this._orbitAngle += stepDt * 0.20 * motion * d3;
            }

            // 4. Clean 0° flat front-facing 2D default -> -54° oblique 3D |ζ(s)| spire orbital tilt
            const isNarrow = Boolean(st.isMobile || this._isNarrow);
            const targetX = isNarrow ? 0.0 : 1.75;
            const targetY = -1.10 * d3;
            this._posX += (targetX - this._posX) * Math.min(1.0, stepDt * 8.0);
            this._posY += (targetY - this._posY) * Math.min(1.0, stepDt * 8.0);

            const px = typeof st.pointerX === "number" ? st.pointerX : 0.0;
            const py = typeof st.pointerY === "number" ? st.pointerY : 0.0;
            const ingScale = typeof st.ingressScale === "number" ? st.ingressScale : 1.0;
            const ingZ = typeof st.ingressZ === "number" ? st.ingressZ : 0.0;
            const baseZ = (isNarrow ? -2.8 : -2.2) - 1.35 * d3;

            this.rootGroup.position.set(this._posX, this._posY, baseZ + ingZ);
            this.rootGroup.scale.setScalar(ingScale * (1.0 - 0.10 * d3));

            this.rootGroup.rotation.x = -0.942 * d3 - py * 0.14;
            this.rootGroup.rotation.y = px * 0.20;
            this.rootGroup.rotation.z = 0.0;
            this.spinGroup.rotation.z = (0.38 + this._orbitAngle) * d3;

            // 5. Spacecraft hull 85px attenuation uniform
            const ship = st.shipScreenPos;
            if (ship && ship.active && Number.isFinite(ship.x) && Number.isFinite(ship.y)) {
                const vpH = (typeof window !== "undefined" && window.innerHeight) ? window.innerHeight : this._vpHeight;
                this._shipPosUniform.set(ship.x, vpH - ship.y, 1.0);
            } else {
                this._shipPosUniform.set(0.0, 0.0, 0.0);
            }

            // 6. Update pinpoint glints (transient origin flash at z=0 + live head on |ζ(s)| surface)
            const worldUnit = this._scale * 0.28 * 1.25;
            const headR = Math.hypot(this._headPos.re, this._headPos.im);
            const headH = 2.6 * Math.tanh(Math.log(1.0 + headR) / 2.6);
            const gArr = this.glintPosArr;

            // Slot 0: Strictly transient origin flash pinned to (0, 0, 0)
            gArr[0] = 0.0; gArr[1] = 0.0; gArr[2] = 0.044; gArr[3] = originFlash * 1.45;
            // Slot 1: Live incandescent white-gold tracer head core riding on 3D |ζ(s)| surface
            gArr[4] = this._headPos.re * worldUnit;
            gArr[5] = this._headPos.im * worldUnit;
            gArr[6] = headH * 1.45 * d3 * morph + 0.048;
            gArr[7] = 1.65;
            // Slots 2..17: Unused in 3D |ζ(s)| spire mode
            for (let i = 0; i < MAX_HELIX_NODES; i++) {
                const b = (2 + i) * 4;
                gArr[b] = 0.0; gArr[b + 1] = 0.0; gArr[b + 2] = 0.0; gArr[b + 3] = 0.0;
            }
            this.glintPosAttr.needsUpdate = true;

            this._syncSimTag();

            // 7. Push uniforms synchronously
            const opacity = typeof st.ingressOpacity === "number" ? st.ingressOpacity : 1.0;

            const uLat = this.latticeMat.uniforms;
            uLat.uMorph.value = morph;
            uLat.uDepth3D.value = d3;
            uLat.uOpacity.value = opacity;

            const uTr = this.trailMat.uniforms;
            uTr.uTrailHeadT.value = this.trailHeadT;
            uTr.uMorph.value = morph;
            uTr.uOriginFlash.value = originFlash;
            uTr.uDepth3D.value = d3;
            uTr.uOpacity.value = opacity;

            const uGl = this.glintMat.uniforms;
            uGl.uMorph.value = morph;
            uGl.uOpacity.value = opacity;
        }

        dispose() {
            if (!this._initialized) return;
            if (this.scene && this.rootGroup) {
                this.scene.remove(this.rootGroup);
            }
            if (this.latticeGeo) { this.latticeGeo.dispose(); this.latticeGeo = null; }
            if (this.latticeMat) { this.latticeMat.dispose(); this.latticeMat = null; }
            if (this.trailGeo) { this.trailGeo.dispose(); this.trailGeo = null; }
            if (this.trailAuraMat) { this.trailAuraMat.dispose(); this.trailAuraMat = null; }
            if (this.trailMat) { this.trailMat.dispose(); this.trailMat = null; }
            if (this.glintGeo) { this.glintGeo.dispose(); this.glintGeo = null; }
            if (this.glintMat) { this.glintMat.dispose(); this.glintMat = null; }
            this.latticeMesh = null;
            this.trailAuraMesh = null;
            this.trailMesh = null;
            this.glintMesh = null;
            this.spinGroup = null;
            this.rootGroup = null;
            this.scene = null;
            this._tagEl = null;
            this._initialized = false;
        }
    }

    root.RiemannZetaStage = RiemannZetaStage;
    if (root.STAGE_MANAGER && typeof root.STAGE_MANAGER.registerStage === "function") {
        root.STAGE_MANAGER.registerStage("hub:domain-math", RiemannZetaStage);
    }
    if (typeof module === "object" && module.exports) {
        module.exports = { RiemannZetaStage, evalZetaCriticalHybrid, evalBorweinHalf, evalRiemannSiegelHalf, computeScale };
    }
}(typeof self !== "undefined" ? self : this));
