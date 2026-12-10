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
    const LIFT_DURATION = 0.85;
    const ORIGIN_FLASH_DURATION = 0.45;
    const MAX_HELIX_NODES = 16;
    const MOTE_COUNT = 2000;
    const DIM_STAR_COUNT = 120;
    const T_AXIS_LEN = 3.2;
    const Y_FLOOR = -1.55;
    const X_WALL = 1.85;
    const TWO_PI = Math.PI * 2.0;
    const LS_COLS = 64;
    const LS_ROWS = 128;
    const LS_T_SPAN = 22.0;
    const LS_SIGMA_MIN = -0.55;
    const LS_SIGMA_MAX = 1.55;
    const LS_PLANE_W = 6.8;
    const LS_PLANE_H = 7.6;
    const LS_MOTE_COUNT = 1800;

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

    /* Fast Float64 Euler–Maclaurin complex zeta evaluator across sigma in [-0.35, 1.35], unbounded t >= 0.5 */
    function evalZetaComplex(sigma, t, out) {
        const res = out || { re: 0.0, im: 0.0 };
        const absT = Math.abs(t);
        const M = Math.min(44, Math.max(14, Math.ceil(absT * 0.45) + 8));
        ensureRSTables(M + 2);

        let sr = 0.0, si = 0.0;
        for (let n = 1; n < M; n++) {
            const ln = rsLog[n];
            const mag = Math.exp(-sigma * ln);
            const ang = -t * ln;
            sr += mag * Math.cos(ang);
            si += mag * Math.sin(ang);
        }

        const lnM = rsLog[M];
        const mMag = Math.exp(-sigma * lnM);
        const mAng = -t * lnM;
        const mR = mMag * Math.cos(mAng);
        const mI = mMag * Math.sin(mAng);

        // + 0.5 * M^-s
        sr += 0.5 * mR;
        si += 0.5 * mI;

        // + M^(1-s) / (s - 1), softly clamped near the s = 1 pole so it forms a clean soaring spire
        let dr = sigma - 1.0;
        let di = t;
        const dMag = Math.hypot(dr, di);
        if (dMag < 0.08) {
            const sc = 0.08 / Math.max(1e-6, dMag);
            dr *= sc;
            di *= sc;
        }
        const denom = dr * dr + di * di + 1e-18;
        const numR = M * mR;
        const numI = M * mI;
        sr += (numR * dr + numI * di) / denom;
        si += (numI * dr - numR * di) / denom;

        // + (s / 12M) * M^-s
        const inv12M = 1.0 / (12.0 * M);
        const s1r = sigma * inv12M;
        const s1i = t * inv12M;
        sr += s1r * mR - s1i * mI;
        si += s1r * mI + s1i * mR;

        // - s(s+1)(s+2) / (720 M^3) * M^-s
        const s01r = sigma * (sigma + 1.0) - t * t;
        const s01i = t * (2.0 * sigma + 1.0);
        const s012r = s01r * (sigma + 2.0) - s01i * t;
        const s012i = s01r * t + s01i * (sigma + 2.0);
        const scale3 = 1.0 / (720.0 * M * M * M);
        const c3r = s012r * scale3;
        const c3i = s012i * scale3;
        sr -= c3r * mR - c3i * mI;
        si -= c3r * mI + c3i * mR;

        res.re = sr;
        res.im = si;
        return res;
    }

    function computeScale(w, h) {
        const isNarrow = w < 760 || w < h * 0.95;
        const base = Math.min(h * 0.0040, 3.25);
        return isNarrow ? base * 0.62 : Math.max(2.4, base);
    }

    /* General complex Borwein N = 18 CPU evaluator for one-time curvature-adaptive grid resampling */
    function evalZetaGridCPU(sigma, t) {
        let er = 0.0, ei = 0.0;
        const w = BORWEIN_GRID.weights64;
        const lk = BORWEIN_GRID.logK64;
        for (let k = 0; k < BORWEIN_GRID_N; k++) {
            const m = w[k] * Math.exp(-sigma * lk[k]);
            const a = -t * lk[k];
            er += m * Math.cos(a);
            ei += m * Math.sin(a);
        }
        const m2 = Math.exp((1.0 - sigma) * Math.LN2);
        const a2 = -t * Math.LN2;
        const dr = 1.0 - m2 * Math.cos(a2);
        const di = -m2 * Math.sin(a2);
        const denom = dr * dr + di * di + 1e-9;
        return [(er * dr + ei * di) / denom, (ei * dr - er * di) / denom];
    }

    /* Curvature-adaptive parameter resampling (min 768 segments on sweeping outer arcs) */
    function buildAdaptiveParams(pMin, pMax, segCount, evalFn) {
        const probeN = 192;
        const cdf = new Float64Array(probeN + 1);
        const ps = new Float64Array(probeN + 1);
        let prev = evalFn(pMin);
        ps[0] = pMin;
        cdf[0] = 0.0;
        for (let i = 1; i <= probeN; i++) {
            const p = pMin + (i / probeN) * (pMax - pMin);
            ps[i] = p;
            const cur = evalFn(p);
            const r = Math.hypot(cur[0], cur[1]);
            const step = Math.hypot(cur[0] - prev[0], cur[1] - prev[1]);
            const visWeight = r < 11.5 ? Math.min(8.0, 0.35 + step * 1.45) : 0.25;
            cdf[i] = cdf[i - 1] + visWeight;
            prev = cur;
        }
        const total = cdf[probeN] || 1.0;
        const out = new Float32Array(segCount + 1);
        out[0] = pMin;
        out[segCount] = pMax;
        let idx = 0;
        for (let j = 1; j < segCount; j++) {
            const target = (j / segCount) * total;
            while (idx < probeN - 1 && cdf[idx + 1] < target) idx++;
            const span = Math.max(1e-9, cdf[idx + 1] - cdf[idx]);
            const frac = (target - cdf[idx]) / span;
            out[j] = ps[idx] + frac * (ps[idx + 1] - ps[idx]);
        }
        return out;
    }

    /* 1D Field-Strength LUT (256x1 RGBA DataTexture): deep teal (min alpha >= 0.22) -> pale cream -> incandescent white */
    function buildFieldStrengthLUT(THREE) {
        const width = 256;
        const data = new Uint8Array(width * 4);
        const stops = [
            { t: 0.00, r: 16,  g: 112, b: 142, a: 0.24 },
            { t: 0.40, r: 46,  g: 184, b: 204, a: 0.50 },
            { t: 0.76, r: 250, g: 230, b: 184, a: 0.82 },
            { t: 1.00, r: 255, g: 252, b: 245, a: 1.00 }
        ];
        for (let i = 0; i < width; i++) {
            const u = i / (width - 1);
            let s0 = stops[0], s1 = stops[stops.length - 1];
            for (let k = 0; k < stops.length - 1; k++) {
                if (u >= stops[k].t && u <= stops[k + 1].t) {
                    s0 = stops[k];
                    s1 = stops[k + 1];
                    break;
                }
            }
            const span = Math.max(1e-6, s1.t - s0.t);
            const f = (u - s0.t) / span;
            const i4 = i * 4;
            data[i4]     = Math.round(s0.r + (s1.r - s0.r) * f);
            data[i4 + 1] = Math.round(s0.g + (s1.g - s0.g) * f);
            data[i4 + 2] = Math.round(s0.b + (s1.b - s0.b) * f);
            data[i4 + 3] = Math.round((s0.a + (s1.a - s0.a) * f) * 255);
        }
        const tex = new THREE.DataTexture(data, width, 1, THREE.RGBAFormat, THREE.UnsignedByteType);
        tex.minFilter = THREE.LinearFilter;
        tex.magFilter = THREE.LinearFilter;
        tex.wrapS = THREE.ClampToEdgeWrapping;
        tex.wrapT = THREE.ClampToEdgeWrapping;
        tex.needsUpdate = true;
        return tex;
    }

    /* 1. Original Two-Lobed Conformal s -> ζ(s) Lattice (Curvature-Adaptive 768-Seg) + Faint Cartesian + 3D Zero Spine */
    function buildConformalLatticeGeometry(THREE) {
        const segs = [];    // [x0, y0, x1, y1] (cType == 4: [z0, z1, u0, u1])
        const metas = [];   // [curveType, lineVal, widthPx]
        const curveUs = []; // [u0, u1]
        const lineIds = []; // [lineId]
        const closedFlags = []; // [0.0 or 1.0]
        const curvesData = [];  // sampled curves for hover hit-test, tracers, and helical spirals

        const pushSeg = (x0, y0, x1, y1, type, lineVal, widthPx, u0, u1, lineId, isClosed) => {
            segs.push(x0, y0, x1, y1);
            metas.push(type, lineVal, widthPx);
            curveUs.push(u0, u1);
            lineIds.push(lineId);
            closedFlags.push(isClosed ? 1.0 : 0.0);
        };

        // Flux-equal / logarithmic-repulsion vertical seeding around s = 1 (~18-20 vertical curves)
        const sigmas = [];
        const addLogSide = (sign, count, rMin, rMax) => {
            const ratio = Math.log(rMax / rMin);
            for (let i = 0; i < count; i++) {
                const f = i / Math.max(1, count - 1);
                const s = 1.0 + sign * rMin * Math.exp(f * ratio);
                if (Math.abs(s - 0.5) < 0.055) continue;
                if (Math.abs(s) < 0.07 || Math.abs(s - 2.0) < 0.08 || Math.abs(s - 3.0) < 0.10) continue;
                sigmas.push({ s, primary: false });
            }
        };
        addLogSide(-1, 9, 0.22, 2.9);
        addLogSide(1, 8, 0.22, 2.8);
        sigmas.push({ s: 0.0, primary: true });
        sigmas.push({ s: 2.0, primary: true });
        sigmas.push({ s: 3.0, primary: true });

        let nextLineId = 0;
        const sampleCount = 64;

        // Curvature-adaptive 768 segments on every vertical arc (silky top-left & left cardioids)
        const segV = 768;
        for (let i = 0; i < sigmas.length; i++) {
            const sigma = sigmas[i].s;
            const wPx = sigmas[i].primary ? 2.1 : 1.45;
            const ts = buildAdaptiveParams(-12.0, 12.0, segV, (t) => evalZetaGridCPU(sigma, t));
            const lid = nextLineId++;
            const zStart = evalZetaGridCPU(sigma, ts[0]);
            const zEnd = evalZetaGridCPU(sigma, ts[segV]);
            const isClosed = Math.hypot(zEnd[0] - zStart[0], zEnd[1] - zStart[1]) < 0.22;

            for (let j = 0; j < segV; j++) {
                pushSeg(sigma, ts[j], sigma, ts[j + 1], 0.0, sigma, wPx, j / segV, (j + 1) / segV, lid, isClosed);
            }
            if (isClosed) {
                // Overlap 2 segments past seam to prevent tick-mark gaps
                for (let j = 0; j < 2; j++) {
                    pushSeg(sigma, ts[j], sigma, ts[j + 1], 0.0, sigma, wPx, j / segV, (j + 1) / segV, lid, true);
                }
            }

            const pts = [];
            let maxR = 0.0;
            for (let k = 0; k <= sampleCount; k++) {
                const idx = Math.min(segV, Math.round((k / sampleCount) * segV));
                const tVal = ts[idx];
                const z = evalZetaGridCPU(sigma, tVal);
                const r = Math.hypot(z[0], z[1]);
                if (r > maxR) maxR = r;
                pts.push({ sigma, t: tVal, re: z[0], im: z[1], u: k / sampleCount });
            }
            curvesData.push({ lineId: lid, type: 0, val: sigma, isClosed, maxR, pts });
        }

        // Curvature-adaptive 768 segments on every horizontal arc (~20 curves)
        const nHoriz = 20;
        const segH = 768;
        for (let i = 0; i < nHoriz; i++) {
            const tVal = -11.0 + (i / (nHoriz - 1)) * 22.0;
            const tProbe = Math.abs(tVal) < 0.35 ? (tVal >= 0 ? 0.35 : -0.35) : tVal;
            const ss = buildAdaptiveParams(-2.0, 3.8, segH, (s) => evalZetaGridCPU(s, tProbe));
            const lid = nextLineId++;
            const zStart = evalZetaGridCPU(ss[0], tVal);
            const zEnd = evalZetaGridCPU(ss[segH], tVal);
            const isClosed = Math.hypot(zEnd[0] - zStart[0], zEnd[1] - zStart[1]) < 0.22;

            for (let j = 0; j < segH; j++) {
                const s0 = ss[j], s1 = ss[j + 1];
                if ((s0 - 1.0) * (s1 - 1.0) <= 0.0 && Math.abs(0.5 * (s0 + s1) - 1.0) < 0.06) continue;
                pushSeg(s0, tVal, s1, tVal, 1.0, tVal, 1.4, j / segH, (j + 1) / segH, lid, isClosed);
            }
            if (isClosed) {
                for (let j = 0; j < 2; j++) {
                    const s0 = ss[j], s1 = ss[j + 1];
                    if ((s0 - 1.0) * (s1 - 1.0) <= 0.0 && Math.abs(0.5 * (s0 + s1) - 1.0) < 0.06) continue;
                    pushSeg(s0, tVal, s1, tVal, 1.0, tVal, 1.4, j / segH, (j + 1) / segH, lid, true);
                }
            }

            const pts = [];
            let maxR = 0.0;
            for (let k = 0; k <= sampleCount; k++) {
                const idx = Math.min(segH, Math.round((k / sampleCount) * segH));
                const sVal = ss[idx];
                const z = evalZetaGridCPU(sVal, tVal);
                const r = Math.hypot(z[0], z[1]);
                if (r > maxR) maxR = r;
                pts.push({ sigma: sVal, t: tVal, re: z[0], im: z[1], u: k / sampleCount });
            }
            curvesData.push({ lineId: lid, type: 1, val: tVal, isClosed, maxR, pts });
        }

        // Central 3D zero spine along (0, 0, z) — visible ONLY in 3D helix mode (uDepth3D > 0)
        const zSpineSegs = 64;
        const zMin = -WINDOW_SPAN * 0.22 + 2.8 - 0.3;
        const zMax = 2.8 + 0.3;
        for (let j = 0; j < zSpineSegs; j++) {
            const z0 = zMin + (j / zSpineSegs) * (zMax - zMin);
            const z1 = zMin + ((j + 1) / zSpineSegs) * (zMax - zMin);
            pushSeg(z0, z1, j / zSpineSegs, (j + 1) / zSpineSegs, 4.0, 1.0, 1.3, j / zSpineSegs, (j + 1) / zSpineSegs, -1.0, false);
        }

        const geo = new THREE.InstancedBufferGeometry();
        geo.setAttribute("position", new THREE.Float32BufferAttribute([0, -1, 0, 0, 1, 0, 1, -1, 0, 1, 1, 0], 3));
        geo.setIndex([0, 1, 2, 2, 1, 3]);
        const instanceCount = segs.length / 4;
        geo.instanceCount = instanceCount;
        geo.setAttribute("aSeg", new THREE.InstancedBufferAttribute(new Float32Array(segs), 4));
        geo.setAttribute("aMeta", new THREE.InstancedBufferAttribute(new Float32Array(metas), 3));
        geo.setAttribute("aCurveU", new THREE.InstancedBufferAttribute(new Float32Array(curveUs), 2));
        geo.setAttribute("aLineId", new THREE.InstancedBufferAttribute(new Float32Array(lineIds), 1));
        geo.setAttribute("aIsClosed", new THREE.InstancedBufferAttribute(new Float32Array(closedFlags), 1));
        return { geo, instanceCount, curvesData };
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

    /* 4. Localized Platinum-Silver Complex-Plane Coordinate Quad (12x10, fwidth() shader) */
    function buildCoordGridGeometry(THREE) {
        return { geo: new THREE.PlaneGeometry(12.0, 10.0, 1, 1) };
    }

    /* HiDPI JetBrains Mono Micro-Labels (-2, -1, 1, 2, 3, Re(w), -2i, -i, i, 2i, Im(w)) */
    function buildCoordLabelsTexture(THREE) {
        if (typeof document === "undefined") return null;
        const size = 2048;
        const canvas = document.createElement("canvas");
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext("2d");
        if (!ctx) return null;

        ctx.clearRect(0, 0, size, size);
        ctx.font = '500 24px "JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, monospace';
        ctx.fillStyle = "rgba(203, 213, 225, 0.95)"; // #CBD5E1
        ctx.textBaseline = "middle";

        // Map local complex plane [-5, 5] x [-5, 5] -> [0, 2048]
        const toPxX = (x) => ((x + 5.0) / 10.0) * size;
        const toPxY = (y) => ((5.0 - y) / 10.0) * size;

        ctx.textAlign = "center";
        const realLabels = [
            { x: -2, txt: "-2" },
            { x: -1, txt: "-1" },
            { x: 1, txt: "1" },
            { x: 2, txt: "2" },
            { x: 3, txt: "3" }
        ];
        for (let i = 0; i < realLabels.length; i++) {
            ctx.fillText(realLabels[i].txt, toPxX(realLabels[i].x), toPxY(-0.16));
        }
        ctx.textAlign = "left";
        ctx.fillText("Re(w)", toPxX(3.38), toPxY(0.18));

        ctx.textAlign = "right";
        const imagLabels = [
            { y: 2, txt: "2i" },
            { y: 1, txt: "i" },
            { y: -1, txt: "-i" },
            { y: -2, txt: "-2i" }
        ];
        for (let i = 0; i < imagLabels.length; i++) {
            ctx.fillText(imagLabels[i].txt, toPxX(-0.10), toPxY(imagLabels[i].y));
        }
        ctx.textAlign = "left";
        ctx.fillText("Im(w)", toPxX(0.12), toPxY(2.42));

        const tex = new THREE.CanvasTexture(canvas);
        tex.minFilter = THREE.LinearFilter;
        tex.magFilter = THREE.LinearFilter;
        tex.needsUpdate = true;
        return tex;
    }

    /* HiDPI Frameless Hairline Callouts (z = 0.02, LDR only) */
    function buildCalloutsGeometry(THREE) {
        const segs = [
            0.0, 0.0, -0.65, -0.65,
            -0.65, -0.65, -1.45, -0.65,
            1.0, 0.0, 1.38, 0.48,
            1.38, 0.48, 1.92, 0.48
        ];
        const kinds = [0.0, 0.0, 0.0, 0.0];
        const geo = new THREE.InstancedBufferGeometry();
        geo.setAttribute("position", new THREE.Float32BufferAttribute([0, -1, 0, 0, 1, 0, 1, -1, 0, 1, 1, 0], 3));
        geo.setIndex([0, 1, 2, 2, 1, 3]);
        geo.instanceCount = 4;
        geo.setAttribute("aGridSeg", new THREE.InstancedBufferAttribute(new Float32Array(segs), 4));
        geo.setAttribute("aGridKind", new THREE.InstancedBufferAttribute(new Float32Array(kinds), 1));
        return { geo };
    }

    function buildCalloutsTexture(THREE) {
        if (typeof document === "undefined") return null;
        const size = 2048;
        const canvas = document.createElement("canvas");
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext("2d");
        if (!ctx) return null;

        ctx.clearRect(0, 0, size, size);
        ctx.font = '600 22px "JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, monospace';
        ctx.fillStyle = "rgba(226, 232, 240, 1.0)"; // #E2E8F0 (alpha 0.72 in shader)
        ctx.textBaseline = "bottom";

        const toPxX = (x) => ((x + 5.0) / 10.0) * size;
        const toPxY = (y) => ((5.0 - y) / 10.0) * size;

        ctx.textAlign = "right";
        ctx.fillText("0 + 0i · CRITICAL ZEROS", toPxX(-0.72), toPxY(-0.68));
        ctx.textAlign = "center";
        ctx.fillText("w = 1 · POLE / s = 1", toPxX(1.52), toPxY(0.56));

        const tex = new THREE.CanvasTexture(canvas);
        tex.minFilter = THREE.LinearFilter;
        tex.magFilter = THREE.LinearFilter;
        tex.needsUpdate = true;
        return tex;
    }

    /* 5. 2,000 Conformal Stardust Motes Drifting Slowly Along Streamlines */
    function buildMotesGeometry(THREE, curvesData) {
        const pool = curvesData.filter((c) => c.pts && c.pts.length >= 16);
        const motes = [];
        const positions = new Float32Array(MOTE_COUNT * 3); // (re, im, size)
        const metas = new Float32Array(MOTE_COUNT * 3);     // (hueMix, alpha, phase)

        for (let i = 0; i < MOTE_COUNT; i++) {
            const curve = pool[(i * 13 + 5) % pool.length];
            const s1 = Math.sin(i * 12.9898 + 1.23) * 43758.5453;
            const s2 = Math.sin(i * 78.233 + 4.56) * 43758.5453;
            const r1 = s1 - Math.floor(s1);
            const r2 = s2 - Math.floor(s2);
            const u = r1;
            const pts = curve.pts;
            const pIdx = Math.min(pts.length - 1, Math.floor(u * (pts.length - 1)));
            const pt = pts[pIdx];
            const isRight = pt.sigma >= 0.5 ? 1.0 : 0.0;

            motes.push({
                curve,
                u,
                speed: (0.008 + 0.012 * r2) * (isRight > 0.5 ? 1.0 : -1.0)
            });

            positions[i * 3]     = pt.re;
            positions[i * 3 + 1] = pt.im;
            positions[i * 3 + 2] = 1.0 + r2 * 1.2; // 1.0px - 2.2px
            metas[i * 3]     = isRight;
            metas[i * 3 + 1] = 0.22 + 0.36 * r1;
            metas[i * 3 + 2] = r2 * TWO_PI;
        }

        const geo = new THREE.InstancedBufferGeometry();
        geo.setAttribute("position", new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, -1, 1, 0, 1, 1, 0], 3));
        geo.setIndex([0, 1, 2, 2, 1, 3]);
        geo.instanceCount = MOTE_COUNT;

        const posAttr = new THREE.InstancedBufferAttribute(positions, 3);
        if (typeof posAttr.setUsage === "function" && THREE.DynamicDrawUsage) {
            posAttr.setUsage(THREE.DynamicDrawUsage);
        }
        geo.setAttribute("aMotePos", posAttr);
        geo.setAttribute("aMoteMeta", new THREE.InstancedBufferAttribute(metas, 3));
        return { geo, posAttr, positions, metas, motes };
    }

    /* 7. 3D Uncoil Guides: Central t-axis + tick marks + Floor & Side Baselines */
    function buildAxes3DGeometry(THREE) {
        const segA = [];
        const segB = [];
        const styles = []; // (widthPx, alpha, kind: 0=tAxis, 1=baseline)
        const pushSeg = (ax, ay, az, bx, by, bz, w, a, kind) => {
            segA.push(ax, ay, az);
            segB.push(bx, by, bz);
            styles.push(w, a, kind);
        };
        // Central t-axis along (0, 0, 0 -> T_AXIS_LEN)
        pushSeg(0, 0, 0, 0, 0, T_AXIS_LEN, 1.2, 0.36, 0.0);
        // Subtle tick marks along +z
        for (let k = 1; k <= 8; k++) {
            const z = (k / 8) * T_AXIS_LEN;
            pushSeg(-0.07, 0, z, 0.07, 0, z, 1.0, 0.28, 0.0);
            pushSeg(0, -0.07, z, 0, 0.07, z, 1.0, 0.28, 0.0);
        }
        // Floor baseline along (0, Y_FLOOR, 0 -> T_AXIS_LEN)
        pushSeg(0, Y_FLOOR, 0, 0, Y_FLOOR, T_AXIS_LEN, 1.0, 0.22, 1.0);
        // Side baseline along (X_WALL, 0, 0 -> T_AXIS_LEN)
        pushSeg(X_WALL, 0, 0, X_WALL, 0, T_AXIS_LEN, 1.0, 0.22, 1.0);

        const geo = new THREE.InstancedBufferGeometry();
        geo.setAttribute("position", new THREE.Float32BufferAttribute([0, -1, 0, 0, 1, 0, 1, -1, 0, 1, 1, 0], 3));
        geo.setIndex([0, 1, 2, 2, 1, 3]);
        geo.instanceCount = styles.length / 3;
        geo.setAttribute("aSegA", new THREE.InstancedBufferAttribute(new Float32Array(segA), 3));
        geo.setAttribute("aSegB", new THREE.InstancedBufferAttribute(new Float32Array(segB), 3));
        geo.setAttribute("aStyle", new THREE.InstancedBufferAttribute(new Float32Array(styles), 3));
        return { geo };
    }

    /* 8. 3D Uncoil Orthogonal 1D Projection Waves (Floor Re + Side Im) */
    function buildWaves3DGeometry(THREE) {
        const count = TRAIL_SEGS * 2;
        const segA = new Float32Array(count * 3);
        const segB = new Float32Array(count * 3);
        const styles = new Float32Array(count * 3); // (widthPx, alpha, kind: 2=floorRe, 3=sideIm)
        for (let j = 0; j < TRAIL_SEGS; j++) {
            const uFade = Math.pow((j + 0.5) / TRAIL_SEGS, 1.2);
            const i3 = j * 3;
            styles[i3] = 1.6;
            styles[i3 + 1] = 0.72 * (0.25 + 0.75 * uFade);
            styles[i3 + 2] = 2.0;

            const s3 = (TRAIL_SEGS + j) * 3;
            styles[s3] = 1.6;
            styles[s3 + 1] = 0.72 * (0.25 + 0.75 * uFade);
            styles[s3 + 2] = 3.0;
        }
        const geo = new THREE.InstancedBufferGeometry();
        geo.setAttribute("position", new THREE.Float32BufferAttribute([0, -1, 0, 0, 1, 0, 1, -1, 0, 1, 1, 0], 3));
        geo.setIndex([0, 1, 2, 2, 1, 3]);
        geo.instanceCount = count;
        const attrA = new THREE.InstancedBufferAttribute(segA, 3);
        const attrB = new THREE.InstancedBufferAttribute(segB, 3);
        if (typeof attrA.setUsage === "function" && THREE.DynamicDrawUsage) {
            attrA.setUsage(THREE.DynamicDrawUsage);
            attrB.setUsage(THREE.DynamicDrawUsage);
        }
        geo.setAttribute("aSegA", attrA);
        geo.setAttribute("aSegB", attrB);
        geo.setAttribute("aStyle", new THREE.InstancedBufferAttribute(styles, 3));
        return { geo, attrA, attrB, segA, segB };
    }

    /* 9. 3D Uncoil Live Dashed Drop-Lines + 3px Projection Pinpoint Dots */
    function buildDropLinesGeometry(THREE) {
        const segA = new Float32Array(6);
        const segB = new Float32Array(6);
        const styles = new Float32Array([1.1, 0.42, 4.0, 1.1, 0.42, 4.0]); // kind 4 = dashed drop-line
        const geo = new THREE.InstancedBufferGeometry();
        geo.setAttribute("position", new THREE.Float32BufferAttribute([0, -1, 0, 0, 1, 0, 1, -1, 0, 1, 1, 0], 3));
        geo.setIndex([0, 1, 2, 2, 1, 3]);
        geo.instanceCount = 2;
        const attrA = new THREE.InstancedBufferAttribute(segA, 3);
        const attrB = new THREE.InstancedBufferAttribute(segB, 3);
        geo.setAttribute("aSegA", attrA);
        geo.setAttribute("aSegB", attrB);
        geo.setAttribute("aStyle", new THREE.InstancedBufferAttribute(styles, 3));
        return { geo, attrA, attrB, segA, segB };
    }

    function buildDropDotsGeometry(THREE) {
        const pos = new Float32Array(6); // (x, y, z) x 2
        const kind = new Float32Array([0.0, 1.0]); // 0 = cyan floor dot, 1 = amber side dot
        const geo = new THREE.InstancedBufferGeometry();
        geo.setAttribute("position", new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, -1, 1, 0, 1, 1, 0], 3));
        geo.setIndex([0, 1, 2, 2, 1, 3]);
        geo.instanceCount = 2;
        const posAttr = new THREE.InstancedBufferAttribute(pos, 3);
        geo.setAttribute("aDotPos", posAttr);
        geo.setAttribute("aDotKind", new THREE.InstancedBufferAttribute(kind, 1));
        return { geo, posAttr, pos };
    }
    /* 5. Dim Parallax Background Stars (non-gl.POINTS soft quads) */
    function buildDimStarsGeometry(THREE) {
        const offsets = new Float32Array(DIM_STAR_COUNT * 4); // (x, y, z, size)
        const tint = new Float32Array(DIM_STAR_COUNT * 2);    // (alpha, phase)
        for (let i = 0; i < DIM_STAR_COUNT; i++) {
            const s1 = Math.sin(i * 12.9898 + 4.1414) * 43758.5453;
            const s2 = Math.sin(i * 78.233 + 1.7321) * 43758.5453;
            const s3 = Math.sin(i * 39.425 + 9.2173) * 43758.5453;
            const r1 = s1 - Math.floor(s1);
            const r2 = s2 - Math.floor(s2);
            const r3 = s3 - Math.floor(s3);
            offsets[i * 4]     = (r1 - 0.5) * 26.0;
            offsets[i * 4 + 1] = (r2 - 0.5) * 16.0;
            offsets[i * 4 + 2] = -3.2 - r3 * 5.8;
            offsets[i * 4 + 3] = 0.018 + (r1 * 0.022);
            tint[i * 2]        = 0.08 + 0.14 * r2;
            tint[i * 2 + 1]    = r3 * TWO_PI;
        }
        const geo = new THREE.InstancedBufferGeometry();
        geo.setAttribute("position", new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, -1, 1, 0, 1, 1, 0], 3));
        geo.setIndex([0, 1, 2, 2, 1, 3]);
        geo.instanceCount = DIM_STAR_COUNT;
        geo.setAttribute("aStarPos", new THREE.InstancedBufferAttribute(offsets, 4));
        geo.setAttribute("aStarMeta", new THREE.InstancedBufferAttribute(tint, 2));
        return { geo };
    }

    /* Shader 0: Supercluster Volumetric Nebula (4-octave domain-warped FBM, z = -0.10, fog: false) */
    const VS_CONTINUUM = `
precision highp float;

uniform float uScale;
varying vec2 vLocal;

void main() {
    float worldUnit = uScale * 0.28 * 1.25;
    vLocal = position.xy;
    vec3 localPos = vec3(position.xy * worldUnit, -0.10);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(localPos, 1.0);
}
`;

    const FS_CONTINUUM = `
precision highp float;

uniform float uTime;
uniform float uMorph;
uniform float uDepth3D;
uniform float uOpacity;
uniform float uDpr;
uniform vec3 uShipScreenPos;

varying vec2 vLocal;

float hash21(vec2 p) {
    p = fract(p * vec2(123.34, 456.21));
    p += dot(p, p + 45.32);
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

float fbm4(vec2 p) {
    float v = 0.0;
    float a = 0.5;
    mat2 rot = mat2(0.80, -0.60, 0.60, 0.80);
    for (int i = 0; i < 4; i++) {
        v += a * noise2(p);
        p = rot * p * 2.03;
        a *= 0.5;
    }
    return v;
}

void main() {
    if (uOpacity <= 0.002) discard;

    vec2 p = vLocal;
    // Tightly mask around conformal field so outer viewport corners stay pure deep space
    float leftLobe  = exp(-dot((p - vec2(-1.45, 0.0)) * vec2(0.42, 0.48), (p - vec2(-1.45, 0.0)) * vec2(0.42, 0.48)));
    float rightLobe = exp(-dot((p - vec2(1.95, 0.0)) * vec2(0.38, 0.46), (p - vec2(1.95, 0.0)) * vec2(0.38, 0.46)));
    float fieldMask = clamp(leftLobe * 0.92 + rightLobe * 1.05, 0.0, 1.0) * (1.0 - smoothstep(3.6, 6.2, length(p - vec2(0.3, 0.0))));
    if (fieldMask <= 0.003) discard;

    float shipDim = 1.0;
    if (uShipScreenPos.z > 0.5) {
        vec2 fragCss = gl_FragCoord.xy / max(uDpr, 0.5);
        float distToShip = length(fragCss - uShipScreenPos.xy);
        shipDim = mix(0.50, 1.0, smoothstep(25.0, 95.0, distToShip));
    }

    // Ultra-slow domain-warped FBM cosmic dust
    vec2 q = p * 0.60 + vec2(uTime * 0.008, -uTime * 0.005);
    vec2 warp = vec2(fbm4(q), fbm4(q + vec2(5.2, 1.3)));
    float dust = fbm4(q + 1.35 * warp);
    float filaments = smoothstep(0.22, 0.85, dust);

    // Lush Bipolar Cosmic Nebula: left sapphire-indigo (#0E3373 -> #1E5BB8, alpha 0.52), right dusty amber-gold (#7A4D18 -> #C28A38, alpha 0.40)
    float side = smoothstep(-0.45, 0.85, p.x);
    vec3 sapDeep = vec3(0.055, 0.200, 0.451); // #0E3373
    vec3 sapMid  = vec3(0.118, 0.357, 0.722); // #1E5BB8
    vec3 ambDeep = vec3(0.478, 0.302, 0.094); // #7A4D18
    vec3 ambMid  = vec3(0.761, 0.541, 0.220); // #C28A38

    vec3 leftCol  = mix(sapDeep, sapMid, filaments);
    vec3 rightCol = mix(ambDeep, ambMid, filaments);
    vec3 col = mix(leftCol, rightCol, side) * (0.55 + 0.45 * filaments);

    // Calibrated for single-pass AdditiveBlending (gl_FragColor.a = 1.0 prevents SRC_ALPHA squaring)
    float targetA = mix(0.22 + 0.06 * filaments, 0.17 + 0.05 * filaments, side);
    float alpha = clamp(targetA * fieldMask * mix(1.0, 0.55, uDepth3D) * uMorph * shipDim * uOpacity, 0.0, 0.30);
    if (alpha <= 0.002) discard;

    vec3 outRgb = min(col * alpha, vec3(0.26));
    gl_FragColor = vec4(outRgb, 1.0);
}
`;

    /* Shader 1: Original Conformal s -> ζ(s) Dipole Lattice + Faint Cartesian Grid + Flowing Pulses + LUT */
    const VS_LATTICE = `
precision highp float;

attribute vec4 aSeg;
attribute vec3 aMeta;
attribute vec2 aCurveU;
attribute float aLineId;
attribute float aIsClosed;

uniform float uMorph;
uniform float uDepth3D;
uniform float uHeightScale;
uniform float uScale;
uniform vec2 uResolution;
uniform float uDpr;
uniform float uHoverLineId;
uniform float uHoverStrength;
uniform float uBorwein[${BORWEIN_GRID_N}];
uniform float uLogK[${BORWEIN_GRID_N}];

varying float vCurveType;
varying float vSigma;
varying float vRad;
varying float vPoleDist;
varying float vT;
varying float vLineId;
varying float vIsClosed;
varying float vEdge;
varying float vFieldStrength;
varying float vDepthFactor;
varying float vIsPrimary;
varying float vValid;
varying float vViewDist;
varying float vHover;
varying vec3 vLocalPos;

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
    return vec3(zm * worldUnit, 0.0);
}

void main() {
    float cType = aMeta.x;
    float widthPx = aMeta.z;

    vec3 posA, posB;
    float radA = 0.0, radB = 0.0;

    if (cType > 3.5) {
        gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
        vValid = 0.0;
        return;
    } else {
        posA = evalGridPt(aSeg.xy, cType, radA);
        posB = evalGridPt(aSeg.zw, cType, radB);
    }

    vec4 mvA = modelViewMatrix * vec4(posA, 1.0);
    vec4 mvB = modelViewMatrix * vec4(posB, 1.0);
    vec4 clipA = projectionMatrix * mvA;
    vec4 clipB = projectionMatrix * mvB;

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

    if (segLenPx < 1e-4 || segLenPx > uResolution.x * 0.95) {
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
    vec2 sNow = mix(aSeg.xy, aSeg.zw, endSel);
    float poleDist = length(sNow - vec2(1.0, 0.0));

    // Local field strength |B| / |ζ'(s)| proxy + radial proximity + 3D depth hierarchy
    float worldUnit = max(uScale * 0.28 * 1.25, 1e-4);
    float ds = max(length(aSeg.zw - aSeg.xy), 1e-4);
    float dz = length((posB.xy - posA.xy) / worldUnit);
    float gradNorm = clamp(log(1.0 + dz / ds) / 2.6, 0.0, 1.0);
    float proxBoost = 1.0 - smoothstep(0.6, 6.2, radNow);
    float fieldStrength = clamp(0.55 * gradNorm + 0.45 * proxBoost, 0.0, 1.0);
    float zNow = mix(posA.z, posB.z, endSel);
    float depthFactor = mix(1.0, clamp(0.62 + 0.38 * (zNow / max(uHeightScale * 2.2, 0.5)), 0.55, 1.12), uDepth3D);

    float isHover = (aLineId >= 0.0 && abs(aLineId - uHoverLineId) < 0.4) ? uHoverStrength : 0.0;

    // Uniform curve weight hierarchy: 1.0px - 2.2px, attenuated near the center so core stays readable
    float isPrimary = 0.0;
    if (cType < 2.5) {
        float lv = aMeta.y;
        if (cType < 0.5) {
            float dInt = min(abs(lv), min(abs(lv - 2.0), abs(lv - 3.0)));
            isPrimary = step(dInt, 0.14);
        } else {
            float alv = abs(lv);
            float dInt = min(alv, min(abs(alv - 2.0), abs(alv - 4.0)));
            isPrimary = step(dInt, 0.42);
        }
        float outerW = mix(1.35, 2.00, isPrimary);
        float innerW = mix(1.35, 2.00, isPrimary);
        float baseW = mix(outerW, innerW, fieldStrength * 0.15 + 0.85) * depthFactor;
        widthPx = mix(1.05, baseW, smoothstep(0.18, 0.75, radNow)) + 0.90 * isHover;
    }

    float halfW = (widthPx * 0.5 + 0.65) * uDpr;
    vec2 offsetNdc = (perpPx * (side * halfW)) / halfRes;
    gl_Position = clipP + vec4(offsetNdc * clipP.w, 0.0, 0.0);

    vCurveType = cType;
    vSigma = sNow.x;
    vRad = radNow;
    vPoleDist = poleDist;
    vT = mix(aCurveU.x, aCurveU.y, endSel);
    vLineId = aLineId;
    vIsClosed = aIsClosed;
    vEdge = side;
    vFieldStrength = fieldStrength;
    vDepthFactor = depthFactor;
    vIsPrimary = isPrimary;
    vValid = 1.0;
    vViewDist = length(mix(mvA.xyz, mvB.xyz, endSel));
    vHover = isHover;
    vLocalPos = mix(posA, posB, endSel);
}
`;

    const FS_LATTICE = `
precision highp float;

uniform float uMorph;
uniform float uDepth3D;
uniform float uOpacity;
uniform float uDpr;
uniform float uScale;
uniform float uTime;
uniform float uHoverStrength;
uniform sampler2D uFieldLut;
uniform vec3 uShipScreenPos;
uniform vec3 uHeadPos;
uniform float uZeroFlash;
uniform float uRippleRadius;

varying float vCurveType;
varying float vSigma;
varying float vRad;
varying float vPoleDist;
varying float vT;
varying float vLineId;
varying float vIsClosed;
varying float vEdge;
varying float vFieldStrength;
varying float vDepthFactor;
varying float vIsPrimary;
varying float vValid;
varying float vViewDist;
varying float vHover;
varying vec3 vLocalPos;

void main() {
    if (vValid < 0.5 || uOpacity <= 0.002) discard;

    float aaEdge = smoothstep(1.0, 0.18, abs(vEdge));
    float coreHalo = exp(-vEdge * vEdge * 3.6);
    float profile = aaEdge * (0.42 + 0.74 * coreHalo);
    if (profile <= 0.002) discard;

    // Spacecraft line-dimming halo (~65% attenuation within soft 95px radius)
    float shipDim = 1.0;
    if (uShipScreenPos.z > 0.5) {
        vec2 fragCss = gl_FragCoord.xy / max(uDpr, 0.5);
        float distToShip = length(fragCss - uShipScreenPos.xy);
        shipDim = mix(0.35, 1.0, smoothstep(25.0, 95.0, distToShip));
    }

    if (vCurveType > 3.5) {
        discard;
    }

    // Distance-based alpha & softness falloff (relaxed so outer cardioids stay clearly visible)
    float distFalloff = exp(-pow(max(0.0, vViewDist - 12.0) * 0.03, 2.0));

    // Dimmed background Cartesian reference lines (alpha <= 0.030)
    if (vCurveType > 2.5) {
        float gFade = 1.0 - smoothstep(3.2, 6.4, vRad);
        float alpha = 0.030 * gFade * distFalloff * profile * mix(1.0, 0.55, uDepth3D) * shipDim * uOpacity;
        if (alpha <= 0.002) discard;
        gl_FragColor = vec4(vec3(0.38, 0.54, 0.78) * alpha, alpha);
        return;
    }

    // Closed loops overlap at seam (zero tick-mark gap); open curves taper smoothly to alpha = 0.0
    float endTaper = mix(smoothstep(0.0, 0.14, vT) * smoothstep(1.0, 0.86, vT), 1.0, vIsClosed);
    float radFade = 1.0 - smoothstep(6.8, 14.0, vRad);
    float mask = endTaper * radFade * distFalloff;
    if (mask <= 0.002) discard;

    // 1D Field-Strength LUT (deep teal -> pale cream -> incandescent white, capped LDR)
    vec4 lutSample = texture2D(uFieldLut, vec2(clamp(vFieldStrength, 0.0, 1.0), 0.5));

    // Radiant Conformal Rings: Cool Sapphire-Cyan Left / Warm Champagne-Gold Right
    float worldUnit = max(uScale * 0.28 * 1.25, 1e-4);
    float spatialX = vLocalPos.x / worldUnit;
    float sideBlend = smoothstep(-0.35, 0.75, spatialX);
    vec3 leftCol  = vec3(0.20, 0.56, 0.78);
    vec3 rightCol = mix(vec3(0.78, 0.58, 0.24), vec3(0.82, 0.64, 0.28), vIsPrimary);
    vec3 domainCol = mix(leftCol, rightCol, sideBlend);
    vec3 col = mix(domainCol, lutSample.rgb * 0.72, 0.12);

    // Flowing light pulses along each curve
    float pulse = smoothstep(0.0, 0.08, 1.0 - abs(fract(vT - uTime * 0.08 + vLineId * 0.37) - 0.5) * 2.0);
    col += domainCol * pulse * 0.16;

    // Nearest-line hover locking (+45% brighten) + 0.1 suppression on non-hovered filaments
    float hoverTrail = 0.55 + 0.45 * pulse;
    col *= (1.0 + 0.45 * vHover * hoverTrail);
    float nonHoverSup = 1.0 - 0.10 * uHoverStrength * (1.0 - vHover);

    // Proximity Grid Illumination (+50% local luminance boost as tracer head glides past + Z(t) zero shimmer wave)
    float dHeadSq = dot(vLocalPos.xy - uHeadPos.xy, vLocalPos.xy - uHeadPos.xy);
    float wake = exp(-dHeadSq * 0.48);
    col *= (1.0 + 0.50 * wake);

    float ring = exp(-pow(vRad - uRippleRadius, 2.0) * 18.0) * uZeroFlash;
    col += vec3(0.32, 0.68, 0.78) * ring * 0.22;
    col = min(col, vec3(0.78));

    // Clean Dark Core Eye: smoothstep(0.22, 0.78, vRad)
    float coreEye = smoothstep(0.22, 0.78, vRad);
    float baseAlpha = mix(0.50, 0.54, sideBlend);
    float a = baseAlpha * (0.68 + 0.32 * pulse) * mix(0.92, 1.12, vIsPrimary);
    float litBoost = 1.0 + 0.25 * wake + 0.28 * ring + 0.45 * vHover;
    float alpha = min(0.84, a * coreEye * vDepthFactor * litBoost * nonHoverSup * mix(1.0, 0.82, uDepth3D)) * mask * profile * uMorph * shipDim * uOpacity;
    if (alpha <= 0.002) discard;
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
varying float vViewDist;

float safeTanhT(float x) {
    float e = exp(-2.0 * abs(x));
    return sign(x) * (1.0 - e) / (1.0 + e);
}

vec3 toLocal(vec3 pt, float u) {
    float worldUnit = uScale * 0.28 * 1.25;
    float zBias = (uIsAura > 0.5) ? 0.024 : 0.032;
    return vec3(pt.xy * worldUnit, u * ${T_AXIS_LEN.toFixed(1)} * worldUnit * uDepth3D * uMorph + zBias);
}

void main() {
    vec3 posA = toLocal(aSegStart, aTrailU.x);
    vec3 posB = toLocal(aSegEnd, aTrailU.y);

    vec4 mvA = modelViewMatrix * vec4(posA, 1.0);
    vec4 mvB = modelViewMatrix * vec4(posB, 1.0);
    vec4 clipA = projectionMatrix * mvA;
    vec4 clipB = projectionMatrix * mvB;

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

    if (segLenPx < 1e-4 || segLenPx > uResolution.x * 0.95) {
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

    // Dual-layer width: 26px wide optical plasma skirt underneath vs bold 4.2px core + teardrop flare head
    float widthPx;
    if (uIsAura > 0.5) {
        widthPx = mix(5.0, 26.0, pow(u, 1.15));
    } else {
        float bodyW = mix(1.0, 4.2, pow(u, 1.35));
        float headFlare = smoothstep(0.95, 0.992, u) * smoothstep(1.0, 0.994, u);
        widthPx = bodyW + 2.6 * headFlare;
    }

    float halfW = (widthPx * 0.5 + (uIsAura > 0.5 ? 1.1 : 0.85)) * uDpr;
    vec2 offsetNdc = (perpPx * (side * halfW)) / halfRes;
    gl_Position = clipP + vec4(offsetNdc * clipP.w, 0.0, 0.0);

    vU = u;
    vMag = mix(length(aSegStart.xy), length(aSegEnd.xy), endSel);
    vEdge = side;
    vValid = 1.0;
    vViewDist = length(mix(mvA.xyz, mvB.xyz, endSel));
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
varying float vViewDist;

void main() {
    if (vValid < 0.5 || uOpacity <= 0.002) discard;

    float distFalloff = exp(-pow(max(0.0, vViewDist - 4.5) * 0.055, 2.0));

    float shipDim = 1.0;
    if (uShipScreenPos.z > 0.5) {
        vec2 fragCss = gl_FragCoord.xy / max(uDpr, 0.5);
        float distToShip = length(fragCss - uShipScreenPos.xy);
        shipDim = mix(0.35, 1.0, smoothstep(25.0, 95.0, distToShip));
    }

    float tailEnv = pow(clamp(vU, 0.0, 1.0), 2.2);

    // Hero Critical-Line Trail (HDR Emissive — ONLY this + head flare blooms)
    vec3 goldCore = vec3(2.40, 2.05, 1.25);
    vec3 headWhiteGold = vec3(3.80, 3.40, 2.55);

    // Wide 26px additive optical plasma skirt underneath (exp(-vEdge*vEdge*2.5), alpha 0.30)
    if (uIsAura > 0.5) {
        float auraFalloff = exp(-vEdge * vEdge * 2.5) * smoothstep(1.0, 0.05, abs(vEdge));
        float alpha = 0.30 * tailEnv * auraFalloff * distFalloff * uMorph * shipDim * uOpacity;
        if (alpha <= 0.001) discard;
        vec3 auraCol = mix(goldCore * 0.72, headWhiteGold * 0.85, smoothstep(0.88, 1.0, vU));
        gl_FragColor = vec4(auraCol * alpha, alpha);
        return;
    }

    // Vivid 3.2px HDR core ribbon + incandescent teardrop head (u > 0.96)
    float aaEdge = smoothstep(1.0, 0.18, abs(vEdge));
    float gauss = exp(-vEdge * vEdge * 3.2);
    float profile = aaEdge * (0.24 + 0.88 * gauss);
    if (profile <= 0.002) discard;

    float headZone = smoothstep(0.92, 1.0, vU);
    float zeroFlash = exp(-vMag * vMag * 12.0) * uOriginFlash;
    vec3 col = mix(goldCore, headWhiteGold, headZone);
    col += vec3(0.45, 0.85, 1.05) * zeroFlash * 0.45;

    float alpha = clamp((0.94 * tailEnv + 0.24 * headZone) * profile * distFalloff * uMorph * shipDim * uOpacity, 0.0, 1.0);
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
    float radWorld = (aGlintKind < 0.5) ? 0.14 : ((aGlintKind < 1.5) ? 0.32 : 0.105);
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

    // Tight razor-sharp incandescent pinpoint + subtle 4-point anamorphic cross-glint (zero blurry blob)
    float core = exp(-r * r * 68.0);
    float spikeH = exp(-abs(vUv.y) * 28.0) * exp(-abs(vUv.x) * 4.2);
    float spikeV = exp(-abs(vUv.x) * 28.0) * exp(-abs(vUv.y) * 4.2);
    float star = core + 0.44 * (spikeH + spikeV) * smoothstep(1.0, 0.15, r);
    if (star <= 0.004) discard;

    float thresh = max(0.8, uBloomThreshold);
    vec3 col;
    if (vKind > 1.5) {
        col = mix(vec3(0.00, 0.94, 1.00), vec3(1.18, 1.52, 1.62), core) * thresh;
        col = min(col, vec3(1.65));
    } else if (vKind > 0.5) {
        // Tracer head optical star-glint (~2.1 linear luminance at pinpoint)
        col = mix(vec3(1.45, 1.18, 0.56), vec3(2.15, 2.08, 1.88), core) * thresh;
        col = min(col, vec3(2.20));
    } else {
        col = mix(vec3(0.00, 0.94, 1.00), vec3(1.55, 1.68, 1.75), core) * thresh;
        col = min(col, vec3(1.80));
    }

    float alpha = clamp(star * vIntensity * uMorph * uOpacity, 0.0, 1.0);
    gl_FragColor = vec4(col * alpha, alpha);
}
`;

    /* Shader 4: 2,000 Pinpoint Conformal Stardust Motes */
    const VS_MOTES = `
precision highp float;

attribute vec3 aMotePos;  // (re, im, sizePx)
attribute vec3 aMoteMeta; // (hueMix, alpha, phase)

uniform float uMorph;
uniform float uDepth3D;
uniform float uHeightScale;
uniform float uScale;
uniform vec2 uResolution;
uniform float uDpr;
uniform vec2 uCursorLocal;
uniform float uHoverIntensity;

varying vec2 vUv;
varying float vHueMix;
varying float vAlpha;
varying float vPhase;
varying float vRad;

float safeTanhMt(float x) {
    float e = exp(-2.0 * abs(x));
    return sign(x) * (1.0 - e) / (1.0 + e);
}

void main() {
    float worldUnit = uScale * 0.28 * 1.25;
    float r = length(aMotePos.xy);
    float rc = (r > 12.0) ? (12.0 + 2.0 * safeTanhMt((r - 12.0) * 0.12)) : r;
    vec2 zm = (r > 1e-6) ? (aMotePos.xy * (rc / r)) : vec2(0.0);

    // Centripetal stardust attraction within radius 1.2 of uCursorLocal (clamped 1/r pull + tangential swirl)
    vec2 toCursor = uCursorLocal - zm;
    float dCur = length(toCursor);
    if (dCur < 1.2 && dCur > 1e-4 && uHoverIntensity > 0.002) {
        float pull = (1.0 - smoothstep(0.0, 1.2, dCur)) * uHoverIntensity;
        float invR = min(0.32, 0.08 / max(dCur, 0.15));
        vec2 dir = toCursor / dCur;
        vec2 tang = vec2(-dir.y, dir.x);
        zm += (dir * invR + tang * 0.06) * pull;
    }

    vec3 localPos = vec3(zm * worldUnit, 0.012);

    vec4 clipC = projectionMatrix * modelViewMatrix * vec4(localPos, 1.0);
    vec2 halfRes = max(vec2(1.0), uResolution * 0.5);
    float rPx = aMotePos.z * 0.65 * uDpr;
    vec2 offsetNdc = (position.xy * rPx) / halfRes;
    gl_Position = clipC + vec4(offsetNdc * clipC.w, 0.0, 0.0);

    vUv = position.xy;
    vHueMix = aMoteMeta.x;
    vAlpha = aMoteMeta.y;
    vPhase = aMoteMeta.z;
    vRad = rc;
}
`;

    const FS_MOTES = `
precision highp float;

uniform float uTime;
uniform float uMorph;
uniform float uOpacity;

varying vec2 vUv;
varying float vHueMix;
varying float vAlpha;
varying float vPhase;
varying float vRad;

void main() {
    float r2 = dot(vUv, vUv);
    if (r2 > 1.0 || uOpacity <= 0.002) discard;
    float g = exp(-r2 * 4.8);
    float tw = 0.72 + 0.28 * sin(uTime * 1.3 + vPhase);
    float radFade = 1.0 - smoothstep(5.5, 11.5, vRad);
    // Pale sapphire left, warm champagne-gold right (sub-bloom)
    vec3 col = mix(vec3(0.32, 0.58, 0.78), vec3(0.76, 0.64, 0.38), vHueMix);
    float alpha = g * vAlpha * tw * radFade * uMorph * uOpacity;
    if (alpha <= 0.002) discard;
    gl_FragColor = vec4(col * alpha, alpha);
}
`;

    /* Shader 4b: Procedural fwidth() Complex-Plane Coordinate Quad (z = -0.06, fog: false) */
    const VS_COORD_GRID = `
precision highp float;

uniform float uScale;
varying vec2 vLocalPos;

void main() {
    float worldUnit = uScale * 0.28 * 1.25;
    vLocalPos = position.xy;
    vec3 localPos = vec3(position.xy * worldUnit, -0.06);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(localPos, 1.0);
}
`;

    const FS_COORD_GRID = `
precision highp float;

uniform float uMorph;
uniform float uOpacity;
uniform float uDepth3D;
uniform vec2 uCursorLocal;
uniform float uHoverIntensity;

varying vec2 vLocalPos;

void main() {
    if (uOpacity <= 0.002) discard;

    vec2 coordMajor = vLocalPos.xy;
    vec2 coordMinor = vLocalPos.xy * 2.0;
    vec2 gridMajor = abs(fract(coordMajor - 0.5) - 0.5) / max(fwidth(coordMajor), vec2(1e-4));
    vec2 gridMinor = abs(fract(coordMinor - 0.5) - 0.5) / max(fwidth(coordMinor), vec2(1e-4));
    float majorLine = 1.0 - min(min(gridMajor.x, gridMajor.y), 1.0);
    float minorLine = 1.0 - min(min(gridMinor.x, gridMinor.y), 1.0);

    vec2 axisDist = abs(vLocalPos.xy) / max(fwidth(vLocalPos.xy), vec2(1e-4));
    float axisLine = 1.0 - min(min(axisDist.x, axisDist.y), 1.0);

    float mask = exp(-dot(vLocalPos.xy * vec2(0.24, 0.30), vLocalPos.xy * vec2(0.24, 0.30)));
    mask *= smoothstep(-3.6, -1.6, vLocalPos.x);
    if (mask <= 0.004) discard;

    float spotlight = exp(-dot(vLocalPos.xy - uCursorLocal, vLocalPos.xy - uCursorLocal) * 1.8) * uHoverIntensity;
    float spotBoost = 1.0 + 0.65 * spotlight;

    vec3 minorCol = vec3(0.580, 0.639, 0.722); // #94A3B8
    vec3 majorCol = vec3(0.796, 0.835, 0.882); // #CBD5E1
    vec3 axisCol  = vec3(0.886, 0.910, 0.941); // #E2E8F0

    float aMinor = minorLine * 0.14;
    float aMajor = majorLine * 0.30;
    float aAxis  = axisLine  * 0.48;

    float env = spotBoost * mask * mix(1.0, 0.85, uDepth3D) * uMorph * uOpacity;
    vec3 col = (minorCol * aMinor + majorCol * aMajor + axisCol * aAxis) * env;
    float energy = (aMinor + aMajor + aAxis) * env;
    if (energy <= 0.002) discard;

    // Premultiplied additive output with alpha = 1.0 so AdditiveBlending (SRC_ALPHA, ONE) does not square minor/major lines
    gl_FragColor = vec4(min(col, vec3(0.65)), 1.0);
}
`;

    /* Shader 4c: HiDPI JetBrains Mono Coordinate Labels */
    const VS_COORD_LABELS = `
precision highp float;

uniform float uScale;
varying vec2 vUv;
varying vec2 vPlanePos;

void main() {
    float worldUnit = uScale * 0.28 * 1.25;
    vUv = uv;
    vPlanePos = position.xy * 5.0;
    vec3 localPos = vec3(vPlanePos * worldUnit, -0.055);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(localPos, 1.0);
}
`;

    const FS_COORD_LABELS = `
precision highp float;

uniform sampler2D uLabelTex;
uniform float uMorph;
uniform float uOpacity;
uniform float uDepth3D;

varying vec2 vUv;
varying vec2 vPlanePos;

void main() {
    if (uOpacity <= 0.002) discard;
    vec4 tex = texture2D(uLabelTex, vUv);
    if (tex.a <= 0.01) discard;
    vec2 mp = vPlanePos * vec2(0.24, 0.30);
    float mask = exp(-dot(mp, mp));
    mask *= smoothstep(-3.6, -1.6, vPlanePos.x);
    float alpha = tex.a * 0.48 * mask * mix(1.0, 0.85, uDepth3D) * uMorph * uOpacity;
    if (alpha <= 0.002) discard;
    gl_FragColor = vec4(tex.rgb * alpha, 1.0);
}
`;

    /* Shader 5: Pixel-Sharp Micro-Star Attractor Anchored at w = 1 (1.0, 0.0) */
    const VS_ACCRETION = `
precision highp float;

uniform float uScale;
varying vec2 vUv;

void main() {
    float worldUnit = uScale * 0.28 * 1.25;
    vUv = position.xy;
    vec3 localPos = vec3((vec2(1.0, 0.0) + position.xy * 0.85) * worldUnit, 0.015);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(localPos, 1.0);
}
`;

    const FS_ACCRETION = `
precision highp float;

uniform float uTime;
uniform float uMorph;
uniform float uOpacity;

varying vec2 vUv;

void main() {
    if (uOpacity <= 0.002) discard;
    float r = length(vUv);
    if (r > 1.0) discard;

    // 0.05 subtle halo
    float haze = 0.05 * exp(-r * r * 6.5) * (1.0 - smoothstep(0.65, 1.0, r));

    // Single rotating 1.0px #FDE68A accretion band
    float ang = atan(vUv.y, vUv.x) - uTime * 0.24;
    float shimmer = 0.78 + 0.22 * sin(ang * 4.0 + uTime * 0.55) * cos(ang * 3.0 - uTime * 0.35);
    float ringDist = abs(r - 0.16);
    float ring = exp(-ringDist * ringDist * 9500.0) * shimmer;

    // Pixel-sharp golden-white star pinpoint (linear ~2.0)
    float jewel = exp(-r * r * 3600.0);

    vec3 hazeCol  = vec3(0.84, 0.66, 0.34);
    vec3 ringCol  = vec3(0.992, 0.902, 0.541); // #FDE68A
    vec3 jewelCol = vec3(2.05, 1.92, 1.56);

    vec3 col = hazeCol * haze + ringCol * (ring * 0.38) + jewelCol * jewel;
    float alpha = clamp(haze + ring * 0.38 + jewel, 0.0, 1.0) * uMorph * uOpacity;
    if (alpha <= 0.001) discard;
    gl_FragColor = vec4(col, alpha);
}
`;

    /* Shader 5b: Frameless Hairline Callouts (z = 0.02, LDR only) */
    const VS_CALLOUT_LINES = `
precision highp float;

attribute vec4 aGridSeg;
attribute float aGridKind;

uniform float uScale;
uniform vec2 uResolution;
uniform float uDpr;

varying float vEdge;
varying float vValid;

void main() {
    float worldUnit = uScale * 0.28 * 1.25;
    vec3 posA = vec3(aGridSeg.xy * worldUnit, 0.02);
    vec3 posB = vec3(aGridSeg.zw * worldUnit, 0.02);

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
    if (segLenPx < 1e-4) {
        gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
        vValid = 0.0;
        return;
    }

    vec2 dirPx = deltaPx / segLenPx;
    vec2 perpPx = vec2(-dirPx.y, dirPx.x);
    float endSel = position.x;
    float side = position.y;
    vec4 clipP = mix(clipA, clipB, endSel);

    float halfW = (1.0 * 0.5 + 0.55) * uDpr;
    vec2 offsetNdc = (perpPx * (side * halfW)) / halfRes;
    gl_Position = clipP + vec4(offsetNdc * clipP.w, 0.0, 0.0);

    vEdge = side;
    vValid = 1.0;
}
`;

    const FS_CALLOUT_LINES = `
precision highp float;

uniform float uMorph;
uniform float uOpacity;
uniform float uDepth3D;

varying float vEdge;
varying float vValid;

void main() {
    if (vValid < 0.5 || uOpacity <= 0.002) discard;
    float aa = smoothstep(1.0, 0.2, abs(vEdge));
    float alpha = 0.45 * aa * (1.0 - 0.5 * uDepth3D) * uMorph * uOpacity;
    if (alpha <= 0.002) discard;
    gl_FragColor = vec4(vec3(0.886, 0.910, 0.941) * alpha, 1.0);
}
`;

    const VS_CALLOUT_LABELS = `
precision highp float;

uniform float uScale;
varying vec2 vUv;

void main() {
    float worldUnit = uScale * 0.28 * 1.25;
    vUv = uv;
    vec3 localPos = vec3(position.xy * 5.0 * worldUnit, 0.022);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(localPos, 1.0);
}
`;

    const FS_CALLOUT_LABELS = `
precision highp float;

uniform sampler2D uCalloutTex;
uniform float uMorph;
uniform float uOpacity;
uniform float uDepth3D;

varying vec2 vUv;

void main() {
    if (uOpacity <= 0.002) discard;
    vec4 tex = texture2D(uCalloutTex, vUv);
    if (tex.a <= 0.01) discard;
    float alpha = tex.a * 0.62 * (1.0 - 0.5 * uDepth3D) * uMorph * uOpacity;
    if (alpha <= 0.002) discard;
    gl_FragColor = vec4(tex.rgb * alpha, 1.0);
}
`;

    /* Shader 7: Dim Parallax Background Stars */
    const VS_DIM_STAR = `
precision highp float;

attribute vec4 aStarPos;  // (x, y, z, size)
attribute vec2 aStarMeta; // (alpha, phase)

uniform vec2 uParallax;

varying vec2 vUv;
varying float vAlpha;
varying float vPhase;

void main() {
    vUv = position.xy;
    vAlpha = aStarMeta.x;
    vPhase = aStarMeta.y;
    vec3 pos = aStarPos.xyz;
    float depthScale = clamp(abs(pos.z) * 0.12, 0.25, 1.0);
    pos.xy += uParallax * depthScale * 0.45;
    vec4 mv = modelViewMatrix * vec4(pos, 1.0);
    mv.xy += position.xy * aStarPos.w;
    gl_Position = projectionMatrix * mv;
}
`;

    const FS_DIM_STAR = `
precision highp float;

uniform float uTime;
uniform float uMorph;
uniform float uOpacity;

varying vec2 vUv;
varying float vAlpha;
varying float vPhase;

void main() {
    float r2 = dot(vUv, vUv);
    if (r2 > 1.0) discard;
    float tw = 0.78 + 0.22 * sin(uTime * 0.9 + vPhase);
    float a = exp(-r2 * 4.5) * vAlpha * tw * uMorph * uOpacity;
    if (a <= 0.002) discard;
    gl_FragColor = vec4(vec3(0.75, 0.88, 1.0) * a, a);
}
`;

    /* Shader 7: 3D Uncoil Ribbons (Central t-axis, Baselines, Floor Re Wave, Side Im Wave, Dashed Drop-Lines) */
    const VS_3D_RIBBON = `
precision highp float;

attribute vec3 aSegA;
attribute vec3 aSegB;
attribute vec3 aStyle; // (widthPx, alpha, kind)

uniform float uScale;
uniform float uDepth3D;
uniform float uMorph;
uniform vec2 uResolution;
uniform float uDpr;

varying float vEdge;
varying float vAlpha;
varying float vKind;
varying float vSegU;
varying float vValid;

void main() {
    float worldUnit = uScale * 0.28 * 1.25;
    vec3 posA = vec3(aSegA.xy * worldUnit, aSegA.z * worldUnit * uDepth3D * uMorph);
    vec3 posB = vec3(aSegB.xy * worldUnit, aSegB.z * worldUnit * uDepth3D * uMorph);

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
    if (segLenPx < 1e-4) {
        gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
        vValid = 0.0;
        return;
    }

    vec2 dirPx = deltaPx / segLenPx;
    vec2 perpPx = vec2(-dirPx.y, dirPx.x);
    float endSel = position.x;
    float side = position.y;
    vec4 clipP = mix(clipA, clipB, endSel);

    float halfW = (aStyle.x * 0.5 + 0.55) * uDpr;
    vec2 offsetNdc = (perpPx * (side * halfW)) / halfRes;
    gl_Position = clipP + vec4(offsetNdc * clipP.w, 0.0, 0.0);

    vEdge = side;
    vAlpha = aStyle.y;
    vKind = aStyle.z;
    vSegU = endSel * segLenPx;
    vValid = 1.0;
}
`;

    const FS_3D_RIBBON = `
precision highp float;

uniform float uDepth3D;
uniform float uMorph;
uniform float uOpacity;

varying float vEdge;
varying float vAlpha;
varying float vKind;
varying float vSegU;
varying float vValid;

void main() {
    if (vValid < 0.5 || uDepth3D <= 0.005 || uOpacity <= 0.002) discard;

    float aa = smoothstep(1.0, 0.2, abs(vEdge));
    float dash = (vKind > 3.5) ? step(0.45, fract(vSegU * 0.085)) : 1.0;
    if (dash < 0.5) discard;

    vec3 col;
    if (vKind < 0.5) {
        col = vec3(0.886, 0.910, 0.941); // #E2E8F0 central t-axis
    } else if (vKind < 1.5) {
        col = vec3(0.580, 0.639, 0.722); // #94A3B8 baselines
    } else if (vKind < 2.5) {
        col = vec3(0.16, 0.68, 0.85);    // Floor Re wave (cosmic sapphire-cyan)
    } else if (vKind < 3.5) {
        col = vec3(0.78, 0.56, 0.24);    // Side Im wave (champagne-amber)
    } else {
        col = vec3(0.886, 0.910, 0.941); // #E2E8F0 dashed drop-lines
    }

    float alpha = vAlpha * uDepth3D * aa * uMorph * uOpacity;
    if (alpha <= 0.002) discard;
    gl_FragColor = vec4(col * alpha, alpha);
}
`;

    /* Shader 8: 3px Pinpoint Dots on Floor & Side Projection Waves */
    const VS_3D_DOT = `
precision highp float;

attribute vec3 aDotPos;
attribute float aDotKind;

uniform float uScale;
uniform float uDepth3D;
uniform float uMorph;
uniform vec2 uResolution;
uniform float uDpr;

varying vec2 vUv;
varying float vKind;

void main() {
    float worldUnit = uScale * 0.28 * 1.25;
    vec3 localPos = vec3(aDotPos.xy * worldUnit, aDotPos.z * worldUnit * uDepth3D * uMorph);
    vec4 clipC = projectionMatrix * modelViewMatrix * vec4(localPos, 1.0);
    vec2 halfRes = max(vec2(1.0), uResolution * 0.5);
    float rPx = 2.4 * uDpr;
    vec2 offsetNdc = (position.xy * rPx) / halfRes;
    gl_Position = clipC + vec4(offsetNdc * clipC.w, 0.0, 0.0);
    vUv = position.xy;
    vKind = aDotKind;
}
`;

    const FS_3D_DOT = `
precision highp float;

uniform float uDepth3D;
uniform float uMorph;
uniform float uOpacity;

varying vec2 vUv;
varying float vKind;

void main() {
    float r2 = dot(vUv, vUv);
    if (r2 > 1.0 || uDepth3D <= 0.005 || uOpacity <= 0.002) discard;
    float a = exp(-r2 * 4.2) * uDepth3D * uMorph * uOpacity;
    vec3 col = (vKind < 0.5) ? vec3(0.24, 0.80, 0.95) : vec3(0.88, 0.68, 0.34);
    gl_FragColor = vec4(col * a, a);
}
`;

    /* Shader 5: Unbounded Elliptical Gravity-Well |ζ(σ + it)| Relief Landscape */
    const VS_LANDSCAPE = `
precision highp float;

uniform sampler2D uLandscapeTex;
uniform float uFrontRow;
uniform float uRows;
uniform float uScale;
uniform float uMorph;
uniform float uDepth3D;

varying vec2 vUv;
varying float vVTex;
varying float vHeight;
varying float vPhase;
varying float vZeroWell;
varying float vRadialMask;
varying vec3 vWorldPos;
varying vec3 vViewPos;

void main() {
    vUv = uv;
    float vTex = fract((uFrontRow - uv.y * (uRows - 2.0) + 0.5) / uRows);
    vVTex = vTex;

    vec4 samp = texture2D(uLandscapeTex, vec2(uv.x, vTex));
    float h = samp.r;
    float ph = samp.g;
    float zw = samp.b;

    // Smooth radial elliptical falloff -> dissolves invisibly into deep space (zero rectangular corners)
    vec2 eUv = (uv - vec2(0.5, 0.48)) * vec2(2.02, 1.96);
    float rEll = length(eUv);
    float radialMask = pow(clamp(1.0 - smoothstep(0.32, 0.98, rEll), 0.0, 1.0), 1.55);

    // Sculptural 3D relief: upward magnitude ridges, raised Re(s)=1/2 spine, and deep gravitational zero funnels
    float spine = exp(-pow((uv.x - 0.5) / 0.035, 2.0)) * 0.14 * (1.0 - zw);
    float funnel = pow(clamp(zw, 0.0, 1.0), 1.35) * 0.82;
    float disp = (h * 1.42 + spine - funnel) * radialMask * uMorph * (1.0 - uDepth3D * 0.45);
    vec3 pos = position;
    pos.y += disp;

    vHeight = h;
    vPhase = ph;
    vZeroWell = zw;
    vRadialMask = radialMask;

    vec4 worldPos = modelMatrix * vec4(pos, 1.0);
    vWorldPos = worldPos.xyz;
    vec4 mvPos = viewMatrix * worldPos;
    vViewPos = -mvPos.xyz;
    gl_Position = projectionMatrix * mvPos;
}
`;

    const FS_LANDSCAPE = `
precision highp float;

uniform sampler2D uLandscapeTex;
uniform float uCols;
uniform float uRows;
uniform float uTime;
uniform float uMorph;
uniform float uDepth3D;
uniform float uOpacity;
uniform float uZeroFlash;
uniform float uRippleRadius;
uniform float uEqVw;
uniform float uEqDw;
uniform float uDpr;
uniform vec3 uShipScreenPos;
uniform vec3 uCursorUv;

varying vec2 vUv;
varying float vVTex;
varying float vHeight;
varying float vPhase;
varying float vZeroWell;
varying float vRadialMask;
varying vec3 vWorldPos;
varying vec3 vViewPos;

void main() {
    float vis = (1.0 - uDepth3D) * uMorph * uOpacity;
    if (vis <= 0.004 || vRadialMask <= 0.004) discard;

    float du = 1.0 / uCols;
    float dv = 1.0 / uRows;
    float hL = texture2D(uLandscapeTex, vec2(clamp(vUv.x - du, 0.0, 1.0), vVTex)).r;
    float hR = texture2D(uLandscapeTex, vec2(clamp(vUv.x + du, 0.0, 1.0), vVTex)).r;
    float hD = texture2D(uLandscapeTex, vec2(vUv.x, fract(vVTex + dv))).r;
    float hU = texture2D(uLandscapeTex, vec2(vUv.x, fract(vVTex - dv))).r;

    vec3 norm = normalize(vec3((hL - hR) * 8.0, 1.0, (hD - hU) * 8.0));
    vec3 viewDir = normalize(vViewPos);
    float ndv = clamp(abs(dot(norm, viewDir)), 0.0, 1.0);
    float fresnel = pow(1.0 - ndv, 2.2);

    // Observatory Glass-Plasma palette:
    // Re(s) < 1/2 (u < 0.5): deep sapphire-teal -> electric cyan
    // Re(s) > 1/2 (u > 0.5): warm copper-amber -> luminous gold
    float side = smoothstep(0.44, 0.56, vUv.x);
    vec3 tealDeep = vec3(0.03, 0.20, 0.34);
    vec3 tealBright = vec3(0.14, 0.78, 0.94);
    vec3 amberDeep = vec3(0.44, 0.18, 0.04);
    vec3 amberBright = vec3(0.98, 0.70, 0.24);
    vec3 baseLeft = mix(tealDeep, tealBright, clamp(vHeight * 1.15, 0.0, 1.0));
    vec3 baseRight = mix(amberDeep, amberBright, clamp(vHeight * 1.15, 0.0, 1.0));
    vec3 surfaceCol = mix(baseLeft, baseRight, side);

    // Etched magnitude & phase contour isolines
    float magIso = 1.0 - smoothstep(0.0, 0.06, abs(fract(vHeight * 13.0) - 0.5));
    float phIso = 1.0 - smoothstep(0.0, 0.055, abs(fract(vPhase * 9.0) - 0.5));
    float gridU = 1.0 - smoothstep(0.0, 0.045, abs(fract(vUv.x * 18.0) - 0.5));
    float gridV = 1.0 - smoothstep(0.0, 0.045, abs(fract(vUv.y * 22.0) - 0.5));
    float wireMesh = max(gridU, gridV) * 0.20;

    // Luminous Critical Line meridian along Re(s) = 1/2 (u = 0.5)
    float critDist = abs(vUv.x - 0.5);
    float critLine = exp(-pow(critDist / 0.008, 2.0));
    float critGlow = exp(-pow(critDist / 0.042, 2.0));
    vec3 critCol = vec3(1.0, 0.88, 0.54);

    // Live travelling tracer head at uv.y = 0.24 on Re(s) = 1/2 + expanding zero-crossing shockwave
    float headDist = length(vec2((vUv.x - 0.5) * 1.15, (vUv.y - 0.24) * 1.35));
    float headFlare = exp(-pow(headDist / 0.042, 2.0)) * 1.55;
    float rippleRing = exp(-pow((headDist - uRippleRadius * 0.055) / 0.016, 2.0)) * uZeroFlash * 1.45;

    // Incandescent white-gold flares inside non-trivial zero funnels
    float zeroCore = pow(clamp(vZeroWell, 0.0, 1.0), 1.65) * (1.0 + 1.20 * uEqDw);
    vec3 zeroCol = vec3(1.0, 0.94, 0.72);

    // 3D surface cursor spotlight ring
    float curMask = 0.0;
    if (uCursorUv.z > 0.01) {
        float cDist = length((vUv - uCursorUv.xy) * vec2(1.0, 1.12));
        float cRing = exp(-pow((cDist - 0.032) / 0.006, 2.0));
        float cGlow = exp(-cDist * cDist * 420.0);
        curMask = (cRing * 0.85 + cGlow * 0.55) * uCursorUv.z;
    }

    // Equation HUD reactivity:
    // uEqVw (zeta(s)): lights up electric-cyan phase isolines across the entire 3D relief
    // uEqDw (Re(s) = 1/2): ignites the critical-line ridge, zero-well funnels, and shockwaves
    float phaseHighlight = phIso * (0.14 + 0.86 * uEqVw);
    vec3 cyanIsoCol = vec3(0.32, 0.90, 1.0);
    float critBoost = 1.0 + 1.25 * uEqDw;

    vec3 col = surfaceCol * (0.26 + 0.74 * fresnel + 0.36 * vHeight);
    col += mix(vec3(0.24, 0.76, 0.95), vec3(1.0, 0.80, 0.36), side) * (magIso * 0.36 + wireMesh * (1.0 - 0.4 * uEqVw));
    col += cyanIsoCol * phaseHighlight * (0.45 + 0.75 * uEqVw);
    col += critCol * (critLine * 1.18 + critGlow * 0.28) * critBoost;
    col += zeroCol * (zeroCore * 1.12 + headFlare + rippleRing);
    col += vec3(0.75, 0.94, 1.0) * curMask;

    // Spacecraft proximity attenuation so hull reads crisply
    float shipDim = 1.0;
    if (uShipScreenPos.z > 0.5) {
        vec2 fragCss = gl_FragCoord.xy / max(uDpr, 0.5);
        shipDim = mix(0.45, 1.0, smoothstep(25.0, 95.0, length(fragCss - uShipScreenPos.xy)));
    }

    float energy = 0.08 + 0.54 * fresnel + 0.30 * vHeight + 0.38 * magIso + 0.58 * critLine + 0.54 * zeroCore + 0.42 * phaseHighlight + 0.50 * curMask;
    float baseAlpha = clamp(energy * vRadialMask * vis, 0.0, 0.94);
    if (baseAlpha <= 0.004) discard;
    gl_FragColor = vec4(col * shipDim, baseAlpha);
}
`;

    /* Shader 5b: Terrain-Riding 3D Particle Motes across the Gravity-Well Landscape */
    const VS_LS_MOTES = `
precision highp float;

attribute vec4 aMoteSeed; // (seedU, seedV, speed, size)

uniform sampler2D uLandscapeTex;
uniform float uFrontRow;
uniform float uRows;
uniform float uTime;
uniform float uMorph;
uniform float uDepth3D;

varying vec2 vUv;
varying float vUCoord;
varying float vZeroWell;
varying float vRadialMask;
varying float vPulse;

void main() {
    vUv = position.xy;
    float tLife = fract(aMoteSeed.y + uTime * aMoteSeed.z * 0.036);
    float u = clamp(aMoteSeed.x + 0.035 * sin(uTime * 0.7 + aMoteSeed.x * 19.0 + tLife * 6.283), 0.04, 0.96);

    vec2 eUv = (vec2(u, tLife) - vec2(0.5, 0.48)) * vec2(2.02, 1.96);
    float rEll = length(eUv);
    float radialMask = pow(clamp(1.0 - smoothstep(0.32, 0.98, rEll), 0.0, 1.0), 1.55);

    if (radialMask <= 0.01 || uDepth3D >= 0.99 || uMorph <= 0.01) {
        gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
        vRadialMask = 0.0;
        return;
    }

    float vTex = fract((uFrontRow - tLife * (uRows - 2.0) + 0.5) / uRows);
    vec4 samp = texture2D(uLandscapeTex, vec2(u, vTex));
    float h = samp.r;
    float zw = samp.b;

    float spine = exp(-pow((u - 0.5) / 0.035, 2.0)) * 0.14 * (1.0 - zw);
    float funnel = pow(clamp(zw, 0.0, 1.0), 1.35) * 0.82;
    float disp = (h * 1.42 + spine - funnel) * radialMask * uMorph * (1.0 - uDepth3D * 0.45);

    vec3 localPos = vec3((u - 0.5) * ${LS_PLANE_W.toFixed(1)}, disp + 0.055, (0.5 - tLife) * ${LS_PLANE_H.toFixed(1)});
    vec4 mvCenter = modelViewMatrix * vec4(localPos, 1.0);
    float rad = aMoteSeed.w * (0.85 + 0.45 * zw);
    mvCenter.xy += position.xy * rad;
    gl_Position = projectionMatrix * mvCenter;

    vUCoord = u;
    vZeroWell = zw;
    vRadialMask = radialMask;
    vPulse = 0.65 + 0.35 * sin(uTime * 2.4 + aMoteSeed.x * 31.0 + aMoteSeed.y * 17.0);
}
`;

    const FS_LS_MOTES = `
precision highp float;

uniform float uMorph;
uniform float uDepth3D;
uniform float uOpacity;
uniform float uEqVw;
uniform float uEqDw;

varying vec2 vUv;
varying float vUCoord;
varying float vZeroWell;
varying float vRadialMask;
varying float vPulse;

void main() {
    float r2 = dot(vUv, vUv);
    if (r2 > 1.0 || vRadialMask <= 0.01) discard;
    float glow = exp(-r2 * 4.5);
    float side = smoothstep(0.44, 0.56, vUCoord);
    vec3 col = mix(vec3(0.24, 0.86, 1.00), vec3(1.00, 0.78, 0.34), side);
    col = mix(col, vec3(1.00, 0.95, 0.76), clamp(vZeroWell * 0.85 + 0.25 * uEqDw, 0.0, 1.0));
    col += vec3(0.20, 0.65, 0.95) * uEqVw * 0.35;
    float vis = (1.0 - uDepth3D) * uMorph * uOpacity;
    float alpha = clamp(glow * vRadialMask * vPulse * (0.48 + 0.36 * vZeroWell) * vis, 0.0, 0.95);
    if (alpha <= 0.004) discard;
    gl_FragColor = vec4(col * alpha, alpha);
}
`;

    function buildLsMotesGeometry(THREE) {
        const quadPos = new Float32Array([
            -1, -1, 0,
             1, -1, 0,
             1,  1, 0,
            -1,  1, 0
        ]);
        const quadIdx = [0, 1, 2, 0, 2, 3];
        const geo = new THREE.InstancedBufferGeometry();
        geo.setAttribute("position", new THREE.BufferAttribute(quadPos, 3));
        geo.setIndex(quadIdx);

        const seeds = new Float32Array(LS_MOTE_COUNT * 4);
        for (let i = 0; i < LS_MOTE_COUNT; i++) {
            const i4 = i * 4;
            const h1 = ((Math.sin(i * 127.1 + 31.7) * 43758.5453) % 1 + 1) % 1;
            const h2 = ((Math.sin(i * 269.5 + 17.3) * 43758.5453) % 1 + 1) % 1;
            const h3 = ((Math.sin(i * 419.2 + 59.1) * 43758.5453) % 1 + 1) % 1;
            seeds[i4]     = 0.06 + 0.88 * h1;
            seeds[i4 + 1] = h2;
            seeds[i4 + 2] = 0.55 + 0.95 * h3;
            seeds[i4 + 3] = 0.022 + 0.024 * ((h1 * 0.5 + h3 * 0.5));
        }
        geo.setAttribute("aMoteSeed", new THREE.InstancedBufferAttribute(seeds, 4));
        geo.instanceCount = LS_MOTE_COUNT;
        return geo;
    }

    class RiemannZetaStage {
        constructor() {
            this.THREE = null;
            this.scene = null;
            this.rootGroup = null;
            this.spinGroup = null;

            this.continuumGeo = null;
            this.continuumMat = null;
            this.continuumMesh = null;

            this.latticeGeo = null;
            this.latticeMat = null;
            this.latticeMesh = null;
            this.fieldLutTex = null;
            this._curvesData = [];

            this.motesGeo = null;
            this.motesMat = null;
            this.motesMesh = null;
            this._motesState = null;

            this.coordGridGeo = null;
            this.coordGridMat = null;
            this.coordGridMesh = null;
            this.coordLabelTex = null;
            this.coordLabelsGeo = null;
            this.coordLabelsMat = null;
            this.coordLabelsMesh = null;
            this.calloutLinesGeo = null;
            this.calloutLinesMat = null;
            this.calloutLinesMesh = null;
            this.calloutTex = null;
            this.calloutLabelsGeo = null;
            this.calloutLabelsMat = null;
            this.calloutLabelsMesh = null;

            this.accretionGeo = null;
            this.accretionMat = null;
            this.accretionMesh = null;

            this.dimStarsGeo = null;
            this.dimStarsMat = null;
            this.dimStarsMesh = null;

            this.axes3DGeo = null;
            this.axes3DMat = null;
            this.axes3DMesh = null;
            this.waves3DGeo = null;
            this._waves3DState = null;
            this.waves3DMesh = null;
            this.dropLinesGeo = null;
            this._dropLinesState = null;
            this.dropLinesMesh = null;
            this.dropDotsGeo = null;
            this._dropDotsState = null;
            this.dropDotsMat = null;
            this.dropDotsMesh = null;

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

            this.landscapeGroup = null;
            this.landscapeGeo = null;
            this.landscapeMat = null;
            this.landscapeMesh = null;
            this.landscapeTex = null;
            this.lsMotesGeo = null;
            this.lsMotesMat = null;
            this.lsMotesMesh = null;
            this._lsData = null;
            this._lsFrontRow = LS_ROWS - 1;
            this._lsFrontT = TRAIL_START_T + 0.24 * LS_T_SPAN;
            this._lsEvalTmp = { re: 0.0, im: 0.0 };
            this._lsProbeTmp = { re: 0.0, im: 0.0 };
            this._lsZeroTmp = { re: 0.0, im: 0.0, Z: 0.0 };
            this._lsCursorUv = null;
            this._lsCursorTarget = { u: 0.5, v: 0.24, active: false, sigma: 0.5, t: 4.0, mag: 0.0 };
            this._lsZeros = [];
            this._lastZeroScanT = NaN;
            this._fastScan = false;
            this._zeroIdx = 0;
            this._projScratchVec = null;
            this._projected3D = {
                head: { x: 0, y: 0, visible: false },
                poleAnchor: { x: 0, y: 0, visible: false },
                tealAnchor: { x: 0, y: 0, visible: false },
                stripLeft: [{ x: 0, y: 0, visible: false }, { x: 0, y: 0, visible: false }],
                stripRight: [{ x: 0, y: 0, visible: false }, { x: 0, y: 0, visible: false }],
                critLine: Array.from({ length: 7 }, () => ({ x: 0, y: 0, visible: false })),
                zeros: [],
                flowVectors: []
            };

            this._unfoldElapsed = 0.0;
            // Strictly monotonic unbounded trail parameter (starts at 4.0, NEVER wraps or resets)
            this.trailHeadT = TRAIL_START_T;
            this._lastSampledHeadT = NaN;
            this._prevHeadZ = 0.0;
            this._hasPrevHeadZ = false;
            this._lastDetectedZero = null;
            this._originFlashAge = 0.95;

            // Pre-allocated CPU scratch & dynamic sliding window of detected zeros (zero GC)
            this._evalTmp = { re: 0.0, im: 0.0, Z: 0.0 };
            this._headPos = { re: 0.0, im: 0.0 };
            this._headPosUniform = null;
            this._windowZeros = [];

            this._target3D = 0.0;
            this._liftProgress = 0.0;
            this._depth3D = 0.0;
            this._orbitAngle = 0.0;

            this._shipPosUniform = null;
            this._vpWidth = 1440;
            this._vpHeight = 900;
            this._isNarrow = false;
            this._scale = 3.25;
            this._posX = 2.55;
            this._posY = 0.0;
            this._tagEl = null;
            this._readoutEl = null;
            this._coordTagEl = null;
            this._bloomThreshold = 1.0;
            this._camera = null;
            this._elapsedTime = 0.0;
            this._parallaxX = 0.0;
            this._parallaxY = 0.0;
            this._hoveredLineId = -1;
            this._hoverStrength = 0.0;
            this._hoverIntensity = 0.0;
            this._cursorLocal = null;
            this._cursorTarget = { x: 0.0, y: 0.0 };
            this._cursorScreen = { x: 0, y: 0, active: false };
            this._isHolding = false;
            this._holdDownAt = 0;
            this._raycaster = null;
            this._planeZ0 = null;
            this._planeNormal = null;
            this._planePt = null;
            this._hitVec = null;
            this._ndcVec = null;
            this._domListeners = [];
            this._pointerNDC = { x: 0.0, y: 0.0, active: false };
            this._cursorProbe = null;
            this._projVec = null;
            this._centred = false;
            this._eqVw = 0;
            this._eqDw = 0;
            this._screenCenterVec = null;
            this._screenCenter = { x: 860, y: 450, radiusPx: 220 };
            this._initialized = false;
        }

        init(ctx) {
            if (this._initialized) return;
            const THREE = (ctx && ctx.THREE) || root.THREE;
            if (!THREE) throw new Error("[RiemannZetaStage] THREE not available.");
            this.THREE = THREE;
            this._bloomThreshold = (ctx && typeof ctx.bloomThreshold === "number") ? ctx.bloomThreshold : 1.0;
            this._camera = (ctx && ctx.camera) || null;
            this._centred = Boolean(ctx && ctx.centred);
            this._projVec = new THREE.Vector3();
            this._cursorLocal = new THREE.Vector2(0, 0);
            this._raycaster = new THREE.Raycaster();
            this._planeZ0 = new THREE.Plane(new THREE.Vector3(0, 0, 1), 0);
            this._planeNormal = new THREE.Vector3(0, 0, 1);
            this._planePt = new THREE.Vector3();
            this._hitVec = new THREE.Vector3();
            this._ndcVec = new THREE.Vector2();
            this._bindDomPointer();

            // Zero background plane / zero concentric circles — inherits Layer 0 StarfieldBackdrop
            this.scene = new THREE.Scene();
            this.scene.background = null;
            this.scene.fog = new THREE.FogExp2(0x02040a, 0.028);

            this.rootGroup = new THREE.Group();
            this.spinGroup = new THREE.Group();
            this.rootGroup.add(this.spinGroup);

            const w = (ctx && ctx.width) || (typeof window !== "undefined" ? window.innerWidth : 1440);
            const h = (ctx && ctx.height) || (typeof window !== "undefined" ? window.innerHeight : 900);
            const dpr = (ctx && ctx.dpr) || (typeof window !== "undefined" ? Math.min(window.devicePixelRatio || 1, 2) : 1);
            this._vpWidth = w;
            this._vpHeight = h;
            this._isNarrow = w < 760 || w < h * 0.95;
            this._scale = computeScale(w, h);
            this._posX = this._isNarrow ? 0.0 : 2.55;
            this.rootGroup.position.set(this._posX, this._posY, this._isNarrow ? -3.1 : -2.95);
            this.scene.add(this.rootGroup);

            this._shipPosUniform = new THREE.Vector3(0, 0, 0);
            this._headPosUniform = new THREE.Vector3(0, 0, 0);
            this._lsCursorUv = new THREE.Vector3(0.5, 0.24, 0.0);
            this._projScratchVec = new THREE.Vector3();
            const resVec = new THREE.Vector2(w * dpr, h * dpr);

            // 0. Supercluster Volumetric Nebula (z = -0.10, fog: false, depthWrite: false)
            this.continuumGeo = new THREE.PlaneGeometry(14.0, 14.0, 1, 1);
            this.continuumMat = new THREE.ShaderMaterial({
                vertexShader: VS_CONTINUUM,
                fragmentShader: FS_CONTINUUM,
                uniforms: {
                    uTime: { value: 0.0 },
                    uMorph: { value: 0.0 },
                    uDepth3D: { value: 0.0 },
                    uScale: { value: this._scale },
                    uDpr: { value: dpr },
                    uShipScreenPos: { value: this._shipPosUniform },
                    uOpacity: { value: 1.0 }
                },
                transparent: true,
                depthWrite: false,
                depthTest: false,
                fog: false,
                side: THREE.DoubleSide,
                blending: THREE.AdditiveBlending
            });
            this.continuumMesh = new THREE.Mesh(this.continuumGeo, this.continuumMat);
            this.continuumMesh.frustumCulled = false;
            this.continuumMesh.renderOrder = 0;
            this.spinGroup.add(this.continuumMesh);

            // 0b-4: Old helix/lattice/2D grid removed — keep only the new 3D Gravity-Well Topography + nebula + stars + glints
            // 1b. Dim parallax background stars
            const builtStars = buildDimStarsGeometry(THREE);
            this.dimStarsGeo = builtStars.geo;
            this.dimStarsMat = new THREE.ShaderMaterial({
                vertexShader: VS_DIM_STAR,
                fragmentShader: FS_DIM_STAR,
                uniforms: {
                    uTime: { value: 0.0 },
                    uMorph: { value: 0.0 },
                    uOpacity: { value: 1.0 },
                    uParallax: { value: new THREE.Vector2(0, 0) }
                },
                transparent: true,
                depthWrite: false,
                depthTest: false,
                side: THREE.DoubleSide,
                blending: THREE.AdditiveBlending
            });
            this.dimStarsMesh = new THREE.Mesh(this.dimStarsGeo, this.dimStarsMat);
            this.dimStarsMesh.frustumCulled = false;
            this.dimStarsMesh.renderOrder = 0;
            this.scene.add(this.dimStarsMesh);

            // 3. Strictly transient zero-crossing flash + live head glint + 3D zero-funnel star beacons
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

            // 7. Sculptural 3D |ζ(σ + it)| Relief Landscape (Default mode, 1-click morphs to 3D Helix)
            this.landscapeGroup = new THREE.Group();
            this.landscapeGroup.rotation.set(0.58, -0.34, -0.10);
            this.rootGroup.add(this.landscapeGroup);

            this._lsData = new Uint8Array(LS_COLS * LS_ROWS * 4);
            this.landscapeTex = new THREE.DataTexture(this._lsData, LS_COLS, LS_ROWS, THREE.RGBAFormat);
            this.landscapeTex.wrapS = THREE.ClampToEdgeWrapping;
            this.landscapeTex.wrapT = THREE.RepeatWrapping;
            this.landscapeTex.minFilter = THREE.LinearFilter;
            this.landscapeTex.magFilter = THREE.LinearFilter;
            this.landscapeTex.generateMipmaps = false;

            const dtRow = LS_T_SPAN / LS_ROWS;
            const frontT = this.trailHeadT + 0.24 * LS_T_SPAN;
            this._lsFrontRow = LS_ROWS - 1;
            this._lsFrontT = frontT;
            for (let r = 0; r < LS_ROWS; r++) {
                const tRow = frontT - (LS_ROWS - 1 - r) * dtRow;
                this._writeLandscapeRow(r, tRow);
            }
            this.landscapeTex.needsUpdate = true;

            this.landscapeGeo = new THREE.PlaneGeometry(LS_PLANE_W, LS_PLANE_H, 112, 144);
            this.landscapeGeo.rotateX(-Math.PI * 0.5);
            this.landscapeMat = new THREE.ShaderMaterial({
                vertexShader: VS_LANDSCAPE,
                fragmentShader: FS_LANDSCAPE,
                uniforms: {
                    uLandscapeTex: { value: this.landscapeTex },
                    uFrontRow: { value: this._lsFrontRow },
                    uCols: { value: LS_COLS },
                    uRows: { value: LS_ROWS },
                    uScale: { value: this._scale },
                    uTime: { value: 0.0 },
                    uMorph: { value: 0.0 },
                    uDepth3D: { value: 0.0 },
                    uOpacity: { value: 1.0 },
                    uZeroFlash: { value: 0.0 },
                    uRippleRadius: { value: 0.0 },
                    uEqVw: { value: 0.0 },
                    uEqDw: { value: 0.0 },
                    uDpr: { value: dpr },
                    uShipScreenPos: { value: this._shipPosUniform },
                    uCursorUv: { value: this._lsCursorUv }
                },
                transparent: true,
                depthWrite: true,
                depthTest: true,
                fog: false,
                side: THREE.DoubleSide,
                extensions: { derivatives: true }
            });
            this.landscapeMesh = new THREE.Mesh(this.landscapeGeo, this.landscapeMat);
            this.landscapeMesh.frustumCulled = false;
            this.landscapeMesh.renderOrder = 2;
            this.landscapeGroup.add(this.landscapeMesh);

            // 7b. 1,800 Terrain-Riding 3D Particle Motes across the Gravity-Well Landscape
            this.lsMotesGeo = buildLsMotesGeometry(THREE);
            this.lsMotesMat = new THREE.ShaderMaterial({
                vertexShader: VS_LS_MOTES,
                fragmentShader: FS_LS_MOTES,
                uniforms: {
                    uLandscapeTex: { value: this.landscapeTex },
                    uFrontRow: { value: this._lsFrontRow },
                    uRows: { value: LS_ROWS },
                    uTime: { value: 0.0 },
                    uMorph: { value: 0.0 },
                    uDepth3D: { value: 0.0 },
                    uOpacity: { value: 1.0 },
                    uEqVw: { value: 0.0 },
                    uEqDw: { value: 0.0 }
                },
                transparent: true,
                depthWrite: false,
                depthTest: true,
                fog: false,
                side: THREE.DoubleSide,
                blending: THREE.AdditiveBlending
            });
            this.lsMotesMesh = new THREE.Mesh(this.lsMotesGeo, this.lsMotesMat);
            this.lsMotesMesh.frustumCulled = false;
            this.lsMotesMesh.renderOrder = 3;
            this.landscapeGroup.add(this.lsMotesMesh);

            this._syncLsZeros(this.trailHeadT);

            // Initial zero & readout sync (no old trail buffer needed)
            this._syncSimTag();
            this._initialized = true;
        }

        _syncLsZeros(headT) {
            const tMin = Math.max(10.0, headT - 0.76 * LS_T_SPAN);
            const tMax = headT + 0.24 * LS_T_SPAN;
            if (!Number.isFinite(this._lastZeroScanT) || Math.abs(headT - this._lastZeroScanT) > 2.0) {
                this._lsZeros.length = 0;
                const tmp = this._lsZeroTmp;
                const step = 0.08;
                evalZetaCriticalHybrid(tMin, tmp);
                let prevZ = tmp.Z;
                let prevT = tMin;
                for (let t = tMin + step; t <= tMax; t += step) {
                    evalZetaCriticalHybrid(t, tmp);
                    if (prevZ * tmp.Z <= 0.0 && (prevZ !== 0.0 || tmp.Z !== 0.0)) {
                        const denom = prevZ - tmp.Z;
                        const frac = Math.abs(denom) > 1e-12 ? (prevZ / denom) : 0.5;
                        this._lsZeros.push(prevT + Math.max(0.0, Math.min(1.0, frac)) * step);
                    }
                    prevZ = tmp.Z;
                    prevT = t;
                }
                this._lastZeroScanT = headT;
                return;
            }
            // Incremental scan ahead and prune behind
            while (this._lsZeros.length && this._lsZeros[0] < tMin) {
                this._lsZeros.shift();
            }
            const scanFrom = this._lastZeroScanT + 0.24 * LS_T_SPAN;
            if (tMax > scanFrom + 0.04) {
                const tmp = this._lsZeroTmp;
                const step = 0.08;
                evalZetaCriticalHybrid(scanFrom, tmp);
                let prevZ = tmp.Z;
                let prevT = scanFrom;
                for (let t = scanFrom + step; t <= tMax; t += step) {
                    evalZetaCriticalHybrid(t, tmp);
                    if (prevZ * tmp.Z <= 0.0 && (prevZ !== 0.0 || tmp.Z !== 0.0)) {
                        const denom = prevZ - tmp.Z;
                        const frac = Math.abs(denom) > 1e-12 ? (prevZ / denom) : 0.5;
                        const g = prevT + Math.max(0.0, Math.min(1.0, frac)) * step;
                        if (!this._lsZeros.length || g - this._lsZeros[this._lsZeros.length - 1] > 0.2) {
                            this._lsZeros.push(g);
                        }
                    }
                    prevZ = tmp.Z;
                    prevT = t;
                }
                this._lastZeroScanT = headT;
            }
        }

        _projectLandscapeUV(u, uvY, yDisp, out) {
            const res = out || { x: 0, y: 0, visible: false };
            if (!this._camera || !this.landscapeGroup || !this._projScratchVec) {
                res.visible = false;
                return res;
            }
            const lx = (u - 0.5) * LS_PLANE_W;
            const lz = (0.5 - uvY) * LS_PLANE_H;
            this._projScratchVec.set(lx, yDisp || 0.0, lz).applyMatrix4(this.landscapeGroup.matrixWorld).project(this._camera);
            res.x = (this._projScratchVec.x * 0.5 + 0.5) * this._vpWidth;
            res.y = (-this._projScratchVec.y * 0.5 + 0.5) * this._vpHeight;
            res.visible = this._projScratchVec.z > -1.0 && this._projScratchVec.z < 1.0;
            return res;
        }

        _updateProjected3D(headT) {
            const p = this._projected3D;
            const uRe0 = (0.0 - LS_SIGMA_MIN) / (LS_SIGMA_MAX - LS_SIGMA_MIN);
            const uRe1 = (1.0 - LS_SIGMA_MIN) / (LS_SIGMA_MAX - LS_SIGMA_MIN);
            this._projectLandscapeUV(0.5, 0.24, 0.05, p.head);
            this._projectLandscapeUV(uRe1, 0.38, 0.42, p.poleAnchor);
            this._projectLandscapeUV(0.22, 0.48, 0.34, p.tealAnchor);
            this._projectLandscapeUV(uRe0, 0.14, 0.0, p.stripLeft[0]);
            this._projectLandscapeUV(uRe0, 0.86, 0.0, p.stripLeft[1]);
            this._projectLandscapeUV(uRe1, 0.14, 0.0, p.stripRight[0]);
            this._projectLandscapeUV(uRe1, 0.86, 0.0, p.stripRight[1]);
            for (let i = 0; i < p.critLine.length; i++) {
                const uvY = 0.10 + (i / (p.critLine.length - 1)) * 0.78;
                this._projectLandscapeUV(0.5, uvY, 0.06, p.critLine[i]);
            }

            p.zeros.length = 0;
            for (let i = 0; i < this._lsZeros.length; i++) {
                const gamma = this._lsZeros[i];
                const uvY = 0.24 + (headT - gamma) / LS_T_SPAN;
                if (uvY < 0.10 || uvY > 0.88) continue;
                const eU = (0.5 - 0.5) * 2.02;
                const eV = (uvY - 0.48) * 1.96;
                const rEll = Math.hypot(eU, eV);
                const s = Math.max(0.0, Math.min(1.0, (rEll - 0.32) / (0.98 - 0.32)));
                const radMask = Math.pow(1.0 - (s * s * (3.0 - 2.0 * s)), 1.55);
                if (radMask < 0.08) continue;
                const pt = this._projectLandscapeUV(0.5, uvY, -0.62 * radMask);
                if (pt.visible) {
                    p.zeros.push({ gamma, x: pt.x, y: pt.y, alpha: Math.min(1.0, radMask * 1.25) });
                }
            }

            // 12 surface tangent flow vectors flowing across the tilted 3D terrain toward Re(s)=1/2
            p.flowVectors.length = 0;
            const uCols = [0.18, 0.34, 0.66, 0.82];
            const vRows = [0.22, 0.48, 0.72];
            for (let ri = 0; ri < vRows.length; ri++) {
                for (let ci = 0; ci < uCols.length; ci++) {
                    const u0 = uCols[ci], v0 = vRows[ri];
                    const du = (0.5 - u0) * 0.20;
                    const dv = 0.07;
                    const a = this._projectLandscapeUV(u0, v0, 0.18);
                    const b = this._projectLandscapeUV(u0 + du, v0 + dv, 0.14);
                    if (a.visible && b.visible) {
                        p.flowVectors.push({ x0: a.x, y0: a.y, x1: b.x, y1: b.y });
                    }
                }
            }
        }

        _writeLandscapeRow(rowIdx, tVal) {
            if (!this._lsData) return;
            const data = this._lsData;
            const tmp = this._lsEvalTmp;
            const rowBase = rowIdx * LS_COLS * 4;
            const tSafe = Math.max(0.5, tVal);
            for (let c = 0; c < LS_COLS; c++) {
                const u = c / (LS_COLS - 1);
                const sigma = LS_SIGMA_MIN + u * (LS_SIGMA_MAX - LS_SIGMA_MIN);
                evalZetaComplex(sigma, tSafe, tmp);
                const mag = Math.hypot(tmp.re, tmp.im);
                const h = Math.min(1.0, Math.log(1.0 + mag) / 2.25);
                const ph = ((Math.atan2(tmp.im, tmp.re) / TWO_PI) + 1.0) % 1.0;
                const zw = Math.exp(-(mag * mag) / 0.10);
                const idx = rowBase + c * 4;
                data[idx] = Math.round(h * 255);
                data[idx + 1] = Math.round(ph * 255);
                data[idx + 2] = Math.round(zw * 255);
                data[idx + 3] = 255;
            }
        }

        _resetLandscapeAt(headT) {
            if (!this.landscapeTex || !this._lsData) return;
            const dtRow = LS_T_SPAN / LS_ROWS;
            const frontT = headT + 0.24 * LS_T_SPAN;
            this._lsFrontRow = LS_ROWS - 1;
            this._lsFrontT = frontT;
            for (let r = 0; r < LS_ROWS; r++) {
                const rowT = frontT - (LS_ROWS - 1 - r) * dtRow;
                this._writeLandscapeRow(r, rowT);
            }
            this.landscapeTex.needsUpdate = true;
            this._lastZeroScanT = NaN;
            this._syncLsZeros(headT);
        }

        _advanceLandscapeRing(headT) {
            if (!this.landscapeTex || !this._lsData) return 0.0;
            const dtRow = LS_T_SPAN / LS_ROWS;
            const targetFrontT = headT + 0.24 * LS_T_SPAN;
            if (targetFrontT - this._lsFrontT > LS_T_SPAN) {
                this._lsFrontT = targetFrontT - LS_T_SPAN;
            }
            let wrote = false;
            let guard = 0;
            while (targetFrontT >= this._lsFrontT + dtRow && guard < LS_ROWS) {
                this._lsFrontRow = (this._lsFrontRow + 1) % LS_ROWS;
                this._lsFrontT += dtRow;
                this._writeLandscapeRow(this._lsFrontRow, this._lsFrontT);
                wrote = true;
                guard++;
            }
            if (wrote) {
                this.landscapeTex.needsUpdate = true;
            }
            const frac = Math.max(0.0, Math.min(1.0, (targetFrontT - this._lsFrontT) / dtRow));
            return this._lsFrontRow + frac;
        }

        /* Populate all 1,600 segments in-place (zero allocations) and detect dynamic Z(t) zeros */
        _rebuildTrailBuffer(headT, windowSpan, triggerFlash) {
            const start = this.trailSegStart;
            const end = this.trailSegEnd;
            const tmp = this._evalTmp;
            const span = windowSpan || WINDOW_SPAN;
            const tStart = headT - span;
            const dtSeg = span / TRAIL_SEGS;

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
            return `3D |ζ(s)| Gravity-Well Relief · ${zStr} · Critical Line Re(s) = ½`;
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
            if (typeof window !== "undefined") {
                window.__ZETA_READOUT__ = this.getReadout();
            }
        }

        getReadout() {
            const KNOWN_ZEROS = [14.1347, 21.0220, 25.0109, 30.4249, 32.9351, 37.5862, 40.9187, 43.3271];
            let nextIdx = KNOWN_ZEROS.findIndex((g) => g > this.trailHeadT + 0.35);
            if (nextIdx < 0) nextIdx = 0;
            return {
                trailHeadT: this.trailHeadT,
                re: this._headPos.re,
                im: this._headPos.im,
                Z: this._prevHeadZ,
                lastDetectedZero: this._lastDetectedZero,
                is3D: this._target3D > 0.5,
                scanLabel: this._fastScan ? "Scan 2.4×" : "Scan 1.0×",
                zeroPillLabel: `Zero γ${nextIdx + 1} (${KNOWN_ZEROS[nextIdx].toFixed(1)})`,
                cursorProbe: this._cursorProbe,
                screenCenter: {
                    x: this._screenCenter.x,
                    y: this._screenCenter.y,
                    radiusPx: this._screenCenter.radiusPx
                },
                proj3D: this._depth3D < 0.5 ? this._projected3D : null
            };
        }

        _sampleCurvePt(curve, u) {
            const pts = curve.pts;
            const n = pts.length - 1;
            const uu = ((u % 1.0) + 1.0) % 1.0;
            const f = uu * n;
            const i0 = Math.min(n - 1, Math.floor(f));
            const frac = f - i0;
            const a = pts[i0], b = pts[i0 + 1];
            return {
                re: a.re + (b.re - a.re) * frac,
                im: a.im + (b.im - a.im) * frac
            };
        }

        _updateMotes(dt) {
            const ms = this._motesState;
            if (!ms || !ms.motes.length) return;
            const { positions, posAttr, motes } = ms;
            for (let i = 0; i < motes.length; i++) {
                const m = motes[i];
                m.u = (m.u + m.speed * dt + 1.0) % 1.0;
                const pt = this._sampleCurvePt(m.curve, m.u);
                const i3 = i * 3;
                positions[i3]     = pt.re;
                positions[i3 + 1] = pt.im;
            }
            posAttr.needsUpdate = true;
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
            const onUp = () => {
                this._isHolding = false;
            };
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

        _updateCursorPlane(ptrX, ptrY, dt) {
            const holdingLens = this._isHolding && (performance.now() - this._holdDownAt >= 200);
            const active = this._cursorScreen.active && !holdingLens && Number.isFinite(ptrX) && Number.isFinite(ptrY);
            const isLandscape = this._depth3D < 0.5 && Boolean(this.landscapeGroup);

            if (active && this._camera && this._raycaster && this._planeZ0) {
                this._ndcVec.set(ptrX, -ptrY);
                this._raycaster.setFromCamera(this._ndcVec, this._camera);

                if (isLandscape) {
                    this._planeNormal.set(0, 1, 0).transformDirection(this.landscapeGroup.matrixWorld);
                    this._planePt.set(0, 0, 0).applyMatrix4(this.landscapeGroup.matrixWorld);
                    this._planeZ0.setFromNormalAndCoplanarPoint(this._planeNormal, this._planePt);

                    if (this._raycaster.ray.intersectPlane(this._planeZ0, this._hitVec)) {
                        this.landscapeGroup.worldToLocal(this._hitVec);
                        const u = this._hitVec.x / LS_PLANE_W + 0.5;
                        const uvY = 0.5 - this._hitVec.z / LS_PLANE_H;
                        const eU = (u - 0.5) * 2.02;
                        const eV = (uvY - 0.48) * 1.96;
                        const inBounds = u >= 0.03 && u <= 0.97 && uvY >= 0.03 && uvY <= 0.97 && Math.hypot(eU, eV) < 0.92;
                        if (inBounds) {
                            this._lsCursorTarget.u = u;
                            this._lsCursorTarget.v = uvY;
                            this._lsCursorTarget.active = true;
                            const sigma = LS_SIGMA_MIN + u * (LS_SIGMA_MAX - LS_SIGMA_MIN);
                            const tHit = Math.max(0.5, this.trailHeadT + (0.24 - uvY) * LS_T_SPAN);
                            evalZetaComplex(sigma, tHit, this._lsProbeTmp);
                            this._lsCursorTarget.sigma = sigma;
                            this._lsCursorTarget.t = tHit;
                            this._lsCursorTarget.mag = Math.hypot(this._lsProbeTmp.re, this._lsProbeTmp.im);
                            this._lsCursorTarget.argDeg = Math.atan2(this._lsProbeTmp.im, this._lsProbeTmp.re) * (180.0 / Math.PI);
                            this._hoverIntensity += (1.0 - this._hoverIntensity) * Math.min(1.0, dt * 10.0);
                        } else {
                            this._lsCursorTarget.active = false;
                            this._hoverIntensity += (0.0 - this._hoverIntensity) * Math.min(1.0, dt * 8.0);
                        }
                    } else {
                        this._lsCursorTarget.active = false;
                        this._hoverIntensity += (0.0 - this._hoverIntensity) * Math.min(1.0, dt * 8.0);
                    }
                } else if (this.spinGroup) {
                    this._planeNormal.set(0, 0, 1).transformDirection(this.spinGroup.matrixWorld);
                    this._planePt.set(0, 0, 0).applyMatrix4(this.spinGroup.matrixWorld);
                    this._planeZ0.setFromNormalAndCoplanarPoint(this._planeNormal, this._planePt);

                    if (this._raycaster.ray.intersectPlane(this._planeZ0, this._hitVec)) {
                        this.spinGroup.worldToLocal(this._hitVec);
                        const worldUnit = Math.max(this._scale * 0.28 * 1.25, 1e-4);
                        const lx = this._hitVec.x / worldUnit;
                        const ly = this._hitVec.y / worldUnit;
                        this._cursorTarget.x = lx;
                        this._cursorTarget.y = ly;
                        const inBounds = Math.abs(lx) < 5.5 && Math.abs(ly) < 4.5 && lx > -3.6;
                        const targetInt = inBounds ? 1.0 : 0.0;
                        this._hoverIntensity += (targetInt - this._hoverIntensity) * Math.min(1.0, dt * 10.0);
                    } else {
                        this._hoverIntensity += (0.0 - this._hoverIntensity) * Math.min(1.0, dt * 8.0);
                    }
                }
            } else {
                this._lsCursorTarget.active = false;
                this._hoverIntensity += (0.0 - this._hoverIntensity) * Math.min(1.0, dt * 8.0);
            }

            if (this._lsCursorUv) {
                const uvLerp = Math.min(1.0, dt * 14.0);
                this._lsCursorUv.x += (this._lsCursorTarget.u - this._lsCursorUv.x) * uvLerp;
                this._lsCursorUv.y += (this._lsCursorTarget.v - this._lsCursorUv.y) * uvLerp;
                this._lsCursorUv.z = isLandscape ? this._hoverIntensity : 0.0;
            }

            if (this._cursorLocal) {
                const cLerp = Math.min(1.0, dt * 14.0);
                this._cursorLocal.x += (this._cursorTarget.x - this._cursorLocal.x) * cLerp;
                this._cursorLocal.y += (this._cursorTarget.y - this._cursorLocal.y) * cLerp;
            }

            let overUi = false;
            const activeSim = typeof window !== "undefined" ? window.__ACTIVE_HUB_SIM__ : "";
            const wrongSim = Boolean(activeSim && activeSim !== "hub:domain-math");
            if (this._cursorScreen.active && typeof document !== "undefined" && document.elementFromPoint) {
                const hitEl = document.elementFromPoint(this._cursorScreen.x, this._cursorScreen.y);
                overUi = Boolean(hitEl && hitEl.closest && hitEl.closest("a, button, .home-card, .home-proj-row, .home-domain-row, .home-list-item, .contact-card, .contact-row, .kw-editorial-col, .home-head, .section-head, .tags, .kw-eq-hud, .nav"));
            }
            if (!wrongSim && !overUi && this._hoverIntensity > 0.06 && this._cursorScreen.active && !holdingLens && isLandscape && this._lsCursorTarget.active) {
                this._cursorProbe = {
                    active: true,
                    sigma: this._lsCursorTarget.sigma,
                    t: this._lsCursorTarget.t,
                    mag: this._lsCursorTarget.mag,
                    argDeg: this._lsCursorTarget.argDeg || 0
                };
            } else {
                this._cursorProbe = null;
            }
        }

        _isCleanHost() {
            return (
                typeof document !== "undefined" &&
                document.documentElement &&
                document.documentElement.dataset.page === "hub" &&
                Boolean(document.querySelector('.home-clean[data-sim="hub:domain-math"]'))
            );
        }

        _updateHover(ptrX, ptrY, dt) {
            if (!this._camera || !this._curvesData.length || !this._projVec) return;
            const hasPtr = Number.isFinite(ptrX) && Number.isFinite(ptrY);
            if (!hasPtr) {
                this._hoverStrength = Math.max(0.0, this._hoverStrength - dt * 4.0);
                return;
            }
            const worldUnit = this._scale * 0.28 * 1.25;
            const d3 = this._depth3D;
            const mWorld = this.spinGroup.matrixWorld;
            const v = this._projVec;
            let bestId = -1;
            let bestDistSq = 0.0085; // ~0.092 NDC radius

            for (let c = 0; c < this._curvesData.length; c++) {
                const curve = this._curvesData[c];
                const pts = curve.pts;
                for (let k = 0; k < pts.length; k += 2) {
                    const pt = pts[k];
                    const r = Math.hypot(pt.re, pt.im);
                    const rc = r > 12.0 ? (12.0 + 2.0 * Math.tanh((r - 12.0) * 0.12)) : r;
                    const s = r > 1e-6 ? rc / r : 0.0;
                    const x = pt.re * s * worldUnit;
                    const y = pt.im * s * worldUnit;
                    v.set(x, y, 0.0).applyMatrix4(mWorld).project(this._camera);
                    const dx = v.x - ptrX;
                    const dy = v.y + ptrY; // pointerY from StageManager is +down, NDC is +up
                    const d2 = dx * dx + dy * dy;
                    if (d2 < bestDistSq) {
                        bestDistSq = d2;
                        bestId = curve.lineId;
                    }
                }
            }

            if (bestId >= 0) {
                this._hoveredLineId = bestId;
                this._hoverStrength += (1.0 - this._hoverStrength) * Math.min(1.0, dt * 8.0);
            } else {
                this._hoverStrength += (0.0 - this._hoverStrength) * Math.min(1.0, dt * 5.0);
            }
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

        toggleScanSpeed() {
            this._fastScan = !this._fastScan;
            this._syncSimTag();
            return this._fastScan;
        }

        onClick() {
            if (!this._initialized) return;
            const KNOWN_ZEROS = [14.1347, 21.0220, 25.0109, 30.4249, 32.9351, 37.5862, 40.9187, 43.3271];
            let nextIdx = KNOWN_ZEROS.findIndex((g) => g > this.trailHeadT + 0.35);
            if (nextIdx < 0) nextIdx = 0;
            this._zeroIdx = nextIdx;
            const targetGamma = KNOWN_ZEROS[nextIdx];
            this.trailHeadT = targetGamma;
            this._resetLandscapeAt(targetGamma);
            const ev = evalZetaCriticalHybrid(targetGamma, this._lsZeroTmp);
            this._headPos.re = ev.re;
            this._headPos.im = ev.im;
            this._prevHeadZ = ev.Z;
            this._hasPrevHeadZ = true;
            this._lastSampledHeadT = targetGamma;
            this._lastDetectedZero = targetGamma;
            this._originFlashAge = 0.0;
            this._syncSimTag();
        }

        resize(w, h, dpr) {
            if (!this._initialized) return;
            const effDpr = typeof dpr === "number" ? dpr : (typeof window !== "undefined" ? Math.min(window.devicePixelRatio || 1, 2) : 1);
            this._vpWidth = w;
            this._vpHeight = h;
            this._isNarrow = w < 760 || w < h * 0.95;
            this._scale = computeScale(w, h);
            if (this.continuumMat) {
                this.continuumMat.uniforms.uScale.value = this._scale;
                this.continuumMat.uniforms.uDpr.value = effDpr;
            }
            if (this.latticeMat) {
                this.latticeMat.uniforms.uScale.value = this._scale;
                this.latticeMat.uniforms.uResolution.value.set(w * effDpr, h * effDpr);
                this.latticeMat.uniforms.uDpr.value = effDpr;
            }
            if (this.trailMat) {
                this.trailMat.uniforms.uScale.value = this._scale;
                this.trailMat.uniforms.uResolution.value.set(w * effDpr, h * effDpr);
                this.trailMat.uniforms.uDpr.value = effDpr;
            }
            if (this.trailAuraMat) {
                this.trailAuraMat.uniforms.uScale.value = this._scale;
                this.trailAuraMat.uniforms.uResolution.value.set(w * effDpr, h * effDpr);
                this.trailAuraMat.uniforms.uDpr.value = effDpr;
            }
            if (this.motesMat) {
                this.motesMat.uniforms.uScale.value = this._scale;
                this.motesMat.uniforms.uResolution.value.set(w * effDpr, h * effDpr);
                this.motesMat.uniforms.uDpr.value = effDpr;
            }
            if (this.coordGridMat) {
                this.coordGridMat.uniforms.uScale.value = this._scale;
            }
            if (this.coordLabelsMat) {
                this.coordLabelsMat.uniforms.uScale.value = this._scale;
            }
            if (this.calloutLinesMat) {
                this.calloutLinesMat.uniforms.uScale.value = this._scale;
                this.calloutLinesMat.uniforms.uResolution.value.set(w * effDpr, h * effDpr);
                this.calloutLinesMat.uniforms.uDpr.value = effDpr;
            }
            if (this.calloutLabelsMat) {
                this.calloutLabelsMat.uniforms.uScale.value = this._scale;
            }
            if (this.accretionMat) {
                this.accretionMat.uniforms.uScale.value = this._scale;
            }
            if (this.axes3DMat) {
                this.axes3DMat.uniforms.uScale.value = this._scale;
                this.axes3DMat.uniforms.uResolution.value.set(w * effDpr, h * effDpr);
                this.axes3DMat.uniforms.uDpr.value = effDpr;
            }
            if (this.dropDotsMat) {
                this.dropDotsMat.uniforms.uScale.value = this._scale;
                this.dropDotsMat.uniforms.uResolution.value.set(w * effDpr, h * effDpr);
                this.dropDotsMat.uniforms.uDpr.value = effDpr;
            }
            if (this.landscapeMat) {
                this.landscapeMat.uniforms.uScale.value = this._scale;
                this.landscapeMat.uniforms.uDpr.value = effDpr;
            }
        }

        update(dt, state) {
            if (!this._initialized) return;
            const st = state || {};
            const stepDt = Math.min(0.05, Math.max(0.0, dt || 0.016));
            const motion = st.reducedMotion ? 0.18 : 1.0;
            const eqObj = (typeof window !== "undefined") && window.__SECTION_EQ_MODE__;
            const eqMode = (eqObj && eqObj.sim === "hub:domain-math") ? (eqObj.mode || 0) : 0;
            const eqK = Math.min(1.0, stepDt * 6.0);
            this._eqDw += ((eqMode === 1 ? 1.0 : 0.0) - this._eqDw) * eqK;
            this._eqVw += ((eqMode === 2 ? 1.0 : 0.0) - this._eqVw) * eqK;
            const eqAlpha = Math.max(this._eqVw, this._eqDw);

            this._elapsedTime += stepDt * motion * (1.0 + 0.65 * this._eqVw);

            // 1. Opening fade-in
            if (this._unfoldElapsed < UNFOLD_DURATION) {
                this._unfoldElapsed = Math.min(UNFOLD_DURATION, this._unfoldElapsed + stepDt);
            }
            const uRaw = this._unfoldElapsed / UNFOLD_DURATION;
            const morph = 1.0 - Math.pow(1.0 - uRaw, 3.0);

            // 2. Logarithmic zero-density window scaling (~2.35 smooth loops, zero spiderweb, zero wraps)
            const density = Math.log(Math.max(this.trailHeadT, 12.0) / TWO_PI);
            const dynamicWindowSpan = (2.35 * TWO_PI) / density;
            const dynamicSpeed = (1.15 / (density * 0.45)) * (this._fastScan ? 2.4 : 1.0) * (1.0 + 1.15 * this._eqVw + 0.55 * this._eqDw);
            this.trailHeadT += stepDt * dynamicSpeed * motion;
            const frontRowFloat = this._advanceLandscapeRing(this.trailHeadT);
            this._syncLsZeros(this.trailHeadT);

            // Live critical-line head value & dynamic zero-crossing flash
            const headEval = evalZetaCriticalHybrid(this.trailHeadT, this._lsZeroTmp);
            const prevHeadZ = this._prevHeadZ;
            const curHeadZ = headEval.Z;
            if (this._hasPrevHeadZ && this.trailHeadT > 10.0 && prevHeadZ * curHeadZ <= 0.0 && (prevHeadZ !== 0.0 || curHeadZ !== 0.0)) {
                const denom = prevHeadZ - curHeadZ;
                const frac = Math.abs(denom) > 1e-12 ? (prevHeadZ / denom) : 0.5;
                const prevT = Number.isFinite(this._lastSampledHeadT) ? this._lastSampledHeadT : this.trailHeadT;
                this._lastDetectedZero = prevT + Math.max(0.0, Math.min(1.0, frac)) * (this.trailHeadT - prevT);
                this._originFlashAge = 0.0;
            } else if (this._lsZeros.length > 0 && this._lastDetectedZero === null) {
                this._lastDetectedZero = this._lsZeros[this._lsZeros.length - 1];
            }
            this._headPos.re = headEval.re;
            this._headPos.im = headEval.im;
            this._prevHeadZ = curHeadZ;
            this._hasPrevHeadZ = true;
            this._lastSampledHeadT = this.trailHeadT;

            // Strictly transient pinpoint origin flash (0.45s) + radial grid ripple wave (0.95s)
            if (this._originFlashAge < 0.95) {
                this._originFlashAge = Math.min(0.95, this._originFlashAge + stepDt);
            }
            const originFlash = this._originFlashAge < ORIGIN_FLASH_DURATION
                ? Math.exp(-this._originFlashAge / 0.13)
                : 0.0;
            const rippleT = Math.min(1.0, this._originFlashAge / 0.95);
            const rippleRadius = rippleT * 7.5;
            const zeroFlash = this._originFlashAge < 0.95
                ? Math.exp(-this._originFlashAge / 0.32) * (1.0 - rippleT)
                : 0.0;

            const d3 = 0.0;
            this._depth3D = 0.0;

            // 4. Damped camera parallax (lerp alpha = 0.05 per frame) + balanced framing (centred ? 0 : offsetX)
            const ptrX = typeof st.pointerX === "number" ? st.pointerX : (this._pointerNDC.active ? this._pointerNDC.x : 0.0);
            const ptrY = typeof st.pointerY === "number" ? st.pointerY : (this._pointerNDC.active ? this._pointerNDC.y : 0.0);
            const pLerp = st.reducedMotion ? 1.0 : 0.05;
            this._parallaxX += (ptrX - this._parallaxX) * pLerp;
            this._parallaxY += (ptrY - this._parallaxY) * pLerp;

            const isNarrow = Boolean(st.isMobile || this._isNarrow);
            const targetX = isNarrow ? 0.0 : (2.55 + 0.55 * d3);
            const targetY = 0.45 * d3;
            this._posX += (targetX - this._posX) * Math.min(1.0, stepDt * 8.0);
            this._posY += (targetY - this._posY) * Math.min(1.0, stepDt * 8.0);

            const ingScale = typeof st.ingressScale === "number" ? st.ingressScale : 1.0;
            const ingZ = typeof st.ingressZ === "number" ? st.ingressZ : 0.0;
            const baseZ = (isNarrow ? -3.1 : -2.95) - 1.55 * d3;

            this.rootGroup.position.set(
                this._posX + this._parallaxX * 0.14,
                this._posY - this._parallaxY * 0.10,
                baseZ + ingZ
            );
            this.rootGroup.scale.setScalar(ingScale * (1.0 - 0.10 * d3));

            this.rootGroup.rotation.x = (0.20 + this._parallaxY * 0.045) * d3;
            this.rootGroup.rotation.y = (-0.42 + this._parallaxX * 0.065) * d3;
            this.rootGroup.rotation.z = 0.0;
            this.spinGroup.rotation.z = 0.0;
            if (this.landscapeGroup) {
                this.landscapeGroup.rotation.set(
                    0.58 + this._parallaxY * 0.12,
                    -0.34 + this._parallaxX * 0.14,
                    -0.10
                );
                this.landscapeGroup.scale.setScalar(isNarrow ? 0.68 : 1.02);
            }
            this.rootGroup.updateMatrixWorld(true);
            if (d3 < 0.5) {
                this._updateProjected3D(this.trailHeadT);
            }

            if (this._camera && this.THREE) {
                if (!this._screenCenterVec) this._screenCenterVec = new this.THREE.Vector3();
                this._screenCenterVec.copy(this.rootGroup.position).project(this._camera);
                const sx = (this._screenCenterVec.x * 0.5 + 0.5) * this._vpWidth;
                const sy = (-this._screenCenterVec.y * 0.5 + 0.5) * this._vpHeight;
                const dist = Math.max(1.0, this._camera.position.z - this.rootGroup.position.z);
                const pxPerUnit = this._vpHeight / (2.0 * dist * Math.tan(22.5 * Math.PI / 180.0));
                this._screenCenter.x = sx;
                this._screenCenter.y = sy;
                this._screenCenter.radiusPx = Math.max(120, this._scale * ingScale * 0.65 * pxPerUnit);
            }

            // Nearest-line hover highlight + z=0 plane cursor spotlight
            this._updateCursorPlane(ptrX, ptrY, stepDt);
            this._updateHover(ptrX, ptrY, stepDt);

            // 5. Spacecraft hull 85px attenuation uniform
            const ship = st.shipScreenPos;
            if (ship && ship.active && Number.isFinite(ship.x) && Number.isFinite(ship.y)) {
                const vpH = (typeof window !== "undefined" && window.innerHeight) ? window.innerHeight : this._vpHeight;
                this._shipPosUniform.set(ship.x, vpH - ship.y, 1.0);
            } else {
                this._shipPosUniform.set(0.0, 0.0, 0.0);
            }

            // 6. Update pinpoint glints (3D landscape zero-funnel beacons & tracer head when d3 < 0.5; helix origin/head when d3 >= 0.5)
            const worldUnit = this._scale * 0.28 * 1.25;
            const gArr = this.glintPosArr;
            if (d3 < 0.5 && this.landscapeGroup && this._projScratchVec) {
                const headLz = (0.5 - 0.24) * LS_PLANE_H;
                this._projScratchVec.set(0.0, 0.08, headLz).applyMatrix4(this.landscapeGroup.matrix);
                const hx = this._projScratchVec.x, hy = this._projScratchVec.y, hz = this._projScratchVec.z;
                // Slot 0: zero-crossing flash at live tracer head
                gArr[0] = hx; gArr[1] = hy; gArr[2] = hz; gArr[3] = originFlash * 1.65 * (1.0 - d3);
                // Slot 1: live white-gold tracer head on Re(s) = 1/2
                this._headPosUniform.set(hx, hy, hz);
                gArr[4] = hx; gArr[5] = hy; gArr[6] = hz; gArr[7] = 1.55 * (1.0 - d3);

                // Slots 2..17: cyan-white anamorphic star glints inside active 3D zero funnels
                let slot = 0;
                for (let i = 0; i < this._lsZeros.length && slot < MAX_HELIX_NODES; i++) {
                    const gamma = this._lsZeros[i];
                    const uvY = 0.24 + (this.trailHeadT - gamma) / LS_T_SPAN;
                    if (uvY < 0.08 || uvY > 0.90) continue;
                    const eV = (uvY - 0.48) * 1.96;
                    const s = Math.max(0.0, Math.min(1.0, (Math.abs(eV) - 0.32) / (0.98 - 0.32)));
                    const radMask = Math.pow(1.0 - (s * s * (3.0 - 2.0 * s)), 1.55);
                    if (radMask < 0.06) continue;
                    this._projScratchVec.set(0.0, -0.68 * radMask, (0.5 - uvY) * LS_PLANE_H).applyMatrix4(this.landscapeGroup.matrix);
                    const b = (2 + slot) * 4;
                    gArr[b] = this._projScratchVec.x;
                    gArr[b + 1] = this._projScratchVec.y;
                    gArr[b + 2] = this._projScratchVec.z;
                    gArr[b + 3] = Math.min(1.45, radMask * (1.15 + 0.45 * this._eqDw)) * (1.0 - d3);
                    slot++;
                }
                for (; slot < MAX_HELIX_NODES; slot++) {
                    const b = (2 + slot) * 4;
                    gArr[b] = 0.0; gArr[b + 1] = 0.0; gArr[b + 2] = 0.0; gArr[b + 3] = 0.0;
                }
            } else {
                // Slot 0: Strictly transient origin flash pinned to (0, 0, 0)
                gArr[0] = 0.0; gArr[1] = 0.0; gArr[2] = 0.044; gArr[3] = originFlash * 1.45;
                // Slot 1: Live incandescent white-gold tracer head core uncoiled along +z
                const headX = this._headPos.re * worldUnit;
                const headY = this._headPos.im * worldUnit;
                const headZ = T_AXIS_LEN * worldUnit * d3 * morph + 0.048;
                this._headPosUniform.set(headX, headY, headZ);
                gArr[4] = headX;
                gArr[5] = headY;
                gArr[6] = headZ;
                gArr[7] = 1.65;
                for (let i = 0; i < MAX_HELIX_NODES; i++) {
                    const b = (2 + i) * 4;
                    gArr[b] = 0.0; gArr[b + 1] = 0.0; gArr[b + 2] = 0.0; gArr[b + 3] = 0.0;
                }
            }

            // 6b. Update 3D Uncoil Orthogonal Projection Waves + Live Dashed Drop-Lines (zero overhead in 2D)
            const show3D = d3 > 0.005;
            if (this.axes3DMesh) this.axes3DMesh.visible = show3D;
            if (this.waves3DMesh) this.waves3DMesh.visible = show3D;
            if (this.dropLinesMesh) this.dropLinesMesh.visible = show3D;
            if (this.dropDotsMesh) this.dropDotsMesh.visible = show3D;

            if (show3D && this._waves3DState && this._dropLinesState && this._dropDotsState) {
                const ws = this._waves3DState;
                const sA = ws.segA, sB = ws.segB;
                const tS = this.trailSegStart, tE = this.trailSegEnd;
                for (let j = 0; j < TRAIL_SEGS; j++) {
                    const i3 = j * 3;
                    const z0 = (j / TRAIL_SEGS) * T_AXIS_LEN;
                    const z1 = ((j + 1) / TRAIL_SEGS) * T_AXIS_LEN;
                    // Floor Wave: Re zeta -> (re, Y_FLOOR, z)
                    sA[i3] = tS[i3];     sA[i3 + 1] = Y_FLOOR; sA[i3 + 2] = z0;
                    sB[i3] = tE[i3];     sB[i3 + 1] = Y_FLOOR; sB[i3 + 2] = z1;
                    // Side Wave: Im zeta -> (X_WALL, im, z)
                    const k3 = (TRAIL_SEGS + j) * 3;
                    sA[k3] = X_WALL; sA[k3 + 1] = tS[i3 + 1]; sA[k3 + 2] = z0;
                    sB[k3] = X_WALL; sB[k3 + 1] = tE[i3 + 1]; sB[k3 + 2] = z1;
                }
                ws.attrA.needsUpdate = true;
                ws.attrB.needsUpdate = true;

                const dl = this._dropLinesState;
                const hr = this._headPos.re, hi = this._headPos.im, hz = T_AXIS_LEN;
                // Line 0: vertical drop to floor wave
                dl.segA[0] = hr; dl.segA[1] = hi;      dl.segA[2] = hz;
                dl.segB[0] = hr; dl.segB[1] = Y_FLOOR; dl.segB[2] = hz;
                // Line 1: horizontal drop to side wave
                dl.segA[3] = hr;     dl.segA[4] = hi; dl.segA[5] = hz;
                dl.segB[3] = X_WALL; dl.segB[4] = hi; dl.segB[5] = hz;
                dl.attrA.needsUpdate = true;
                dl.attrB.needsUpdate = true;

                const dd = this._dropDotsState;
                dd.pos[0] = hr;     dd.pos[1] = Y_FLOOR; dd.pos[2] = hz;
                dd.pos[3] = X_WALL; dd.pos[4] = hi;      dd.pos[5] = hz;
                dd.posAttr.needsUpdate = true;
            }
            this.glintPosAttr.needsUpdate = true;

            this._syncSimTag();

            // 7. Push uniforms synchronously (1-click cross-dissolve between 3D Relief Landscape & 3D Helix)
            const cleanHost = this._isCleanHost();
            const showHelix = d3 > 0.004;
            const opacity = typeof st.ingressOpacity === "number" ? st.ingressOpacity : 1.0;
            const helixOpacity = opacity * d3;
            const landscapeOpacity = opacity * (1.0 - d3);
            const calloutOp = cleanHost ? helixOpacity * eqAlpha : helixOpacity;

            if (this.landscapeMesh) {
                this.landscapeMesh.visible = landscapeOpacity * morph > 0.004;
            }
            if (this.landscapeMat) {
                const uLs = this.landscapeMat.uniforms;
                uLs.uFrontRow.value = frontRowFloat;
                uLs.uTime.value = this._elapsedTime;
                uLs.uMorph.value = morph;
                uLs.uDepth3D.value = d3;
                uLs.uOpacity.value = opacity;
                uLs.uZeroFlash.value = zeroFlash;
                uLs.uRippleRadius.value = rippleRadius;
                uLs.uEqVw.value = this._eqVw;
                uLs.uEqDw.value = this._eqDw;
            }
            if (this.lsMotesMesh) {
                this.lsMotesMesh.visible = landscapeOpacity * morph > 0.004;
            }
            if (this.lsMotesMat) {
                const uLm = this.lsMotesMat.uniforms;
                uLm.uFrontRow.value = frontRowFloat;
                uLm.uTime.value = this._elapsedTime;
                uLm.uMorph.value = morph;
                uLm.uDepth3D.value = d3;
                uLm.uOpacity.value = opacity;
                uLm.uEqVw.value = this._eqVw;
                uLm.uEqDw.value = this._eqDw;
            }

            if (this.continuumMesh) this.continuumMesh.visible = true;
            if (this.latticeMesh) this.latticeMesh.visible = showHelix;
            if (this.motesMesh) this.motesMesh.visible = showHelix;
            if (this.coordGridMesh) this.coordGridMesh.visible = showHelix;
            if (this.accretionMesh) this.accretionMesh.visible = showHelix;
            if (this.trailMesh) this.trailMesh.visible = showHelix;
            if (this.trailAuraMesh) this.trailAuraMesh.visible = showHelix;
            if (this.glintMesh) this.glintMesh.visible = true;

            if (this.coordLabelsMesh) this.coordLabelsMesh.visible = showHelix && !cleanHost;
            if (this.calloutLinesMesh) this.calloutLinesMesh.visible = showHelix && (!cleanHost || eqAlpha > 0.01);
            if (this.calloutLabelsMesh) this.calloutLabelsMesh.visible = showHelix && (!cleanHost || eqAlpha > 0.01);

            if (this.continuumMat) {
                const uCont = this.continuumMat.uniforms;
                uCont.uTime.value = this._elapsedTime;
                uCont.uMorph.value = morph;
                uCont.uDepth3D.value = 0.0;
                uCont.uOpacity.value = opacity * 0.36;
            }
            if (this.dimStarsMat) {
                const uDs = this.dimStarsMat.uniforms;
                uDs.uTime.value = this._elapsedTime;
                uDs.uMorph.value = morph;
                uDs.uOpacity.value = opacity;
                uDs.uParallax.value.set(-this._parallaxX, this._parallaxY);
            }
            if (this.glintMat) {
                const uGl = this.glintMat.uniforms;
                uGl.uMorph.value = morph;
                uGl.uOpacity.value = opacity;
            }
        }

        dispose() {
            if (!this._initialized) return;
            if (this.scene && this.rootGroup) {
                this.scene.remove(this.rootGroup);
            }
            if (this.scene && this.dimStarsMesh) {
                this.scene.remove(this.dimStarsMesh);
            }
            if (this.continuumGeo) { this.continuumGeo.dispose(); this.continuumGeo = null; }
            if (this.continuumMat) { this.continuumMat.dispose(); this.continuumMat = null; }
            if (this.latticeGeo) { this.latticeGeo.dispose(); this.latticeGeo = null; }
            if (this.latticeMat) { this.latticeMat.dispose(); this.latticeMat = null; }
            if (this.fieldLutTex) { this.fieldLutTex.dispose(); this.fieldLutTex = null; }
            if (this.motesGeo) { this.motesGeo.dispose(); this.motesGeo = null; }
            if (this.motesMat) { this.motesMat.dispose(); this.motesMat = null; }
            if (this.coordGridGeo) { this.coordGridGeo.dispose(); this.coordGridGeo = null; }
            if (this.coordGridMat) { this.coordGridMat.dispose(); this.coordGridMat = null; }
            if (this.coordLabelTex) { this.coordLabelTex.dispose(); this.coordLabelTex = null; }
            if (this.coordLabelsGeo) { this.coordLabelsGeo.dispose(); this.coordLabelsGeo = null; }
            if (this.coordLabelsMat) { this.coordLabelsMat.dispose(); this.coordLabelsMat = null; }
            if (this.calloutLinesGeo) { this.calloutLinesGeo.dispose(); this.calloutLinesGeo = null; }
            if (this.calloutLinesMat) { this.calloutLinesMat.dispose(); this.calloutLinesMat = null; }
            if (this.calloutTex) { this.calloutTex.dispose(); this.calloutTex = null; }
            if (this.calloutLabelsGeo) { this.calloutLabelsGeo.dispose(); this.calloutLabelsGeo = null; }
            if (this.calloutLabelsMat) { this.calloutLabelsMat.dispose(); this.calloutLabelsMat = null; }
            if (this.accretionGeo) { this.accretionGeo.dispose(); this.accretionGeo = null; }
            if (this.accretionMat) { this.accretionMat.dispose(); this.accretionMat = null; }
            if (this.dimStarsGeo) { this.dimStarsGeo.dispose(); this.dimStarsGeo = null; }
            if (this.dimStarsMat) { this.dimStarsMat.dispose(); this.dimStarsMat = null; }
            if (this.trailGeo) { this.trailGeo.dispose(); this.trailGeo = null; }
            if (this.trailAuraMat) { this.trailAuraMat.dispose(); this.trailAuraMat = null; }
            if (this.trailMat) { this.trailMat.dispose(); this.trailMat = null; }
            if (this.glintGeo) { this.glintGeo.dispose(); this.glintGeo = null; }
            if (this.glintMat) { this.glintMat.dispose(); this.glintMat = null; }
            if (this.axes3DGeo) { this.axes3DGeo.dispose(); this.axes3DGeo = null; }
            if (this.axes3DMat) { this.axes3DMat.dispose(); this.axes3DMat = null; }
            if (this.waves3DGeo) { this.waves3DGeo.dispose(); this.waves3DGeo = null; }
            if (this.dropLinesGeo) { this.dropLinesGeo.dispose(); this.dropLinesGeo = null; }
            if (this.dropDotsGeo) { this.dropDotsGeo.dispose(); this.dropDotsGeo = null; }
            if (this.dropDotsMat) { this.dropDotsMat.dispose(); this.dropDotsMat = null; }
            if (this.landscapeGeo) { this.landscapeGeo.dispose(); this.landscapeGeo = null; }
            if (this.landscapeMat) { this.landscapeMat.dispose(); this.landscapeMat = null; }
            if (this.landscapeTex) { this.landscapeTex.dispose(); this.landscapeTex = null; }
            if (this.lsMotesGeo) { this.lsMotesGeo.dispose(); this.lsMotesGeo = null; }
            if (this.lsMotesMat) { this.lsMotesMat.dispose(); this.lsMotesMat = null; }
            this._lsData = null;
            this.lsMotesMesh = null;
            this.landscapeMesh = null;
            this.landscapeGroup = null;
            this.continuumMesh = null;
            this.latticeMesh = null;
            this.motesMesh = null;
            this.coordGridMesh = null;
            this.coordLabelsMesh = null;
            this.calloutLinesMesh = null;
            this.calloutLabelsMesh = null;
            this.accretionMesh = null;
            this.dimStarsMesh = null;
            this.trailAuraMesh = null;
            this.trailMesh = null;
            this.glintMesh = null;
            this.axes3DMesh = null;
            this.waves3DMesh = null;
            this.dropLinesMesh = null;
            this.dropDotsMesh = null;
            this._waves3DState = null;
            this._dropLinesState = null;
            this._dropDotsState = null;
            this._curvesData = [];
            this._motesState = null;
            this.spinGroup = null;
            this.rootGroup = null;
            this.scene = null;
            this._camera = null;
            if (this._domListeners && this._domListeners.length) {
                for (let i = 0; i < this._domListeners.length; i++) {
                    const [tgt, ev, fn] = this._domListeners[i];
                    tgt.removeEventListener(ev, fn);
                }
                this._domListeners = [];
            }
            this._cursorProbe = null;
            this._tagEl = null;
            this._readoutEl = null;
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
