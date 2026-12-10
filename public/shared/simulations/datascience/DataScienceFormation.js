(function (root) {
    "use strict";
    const TM = root.THREAD_MATH || (typeof require === "function" ? require("../core/thread-math.js") : null);
    const TF = root.THREAD_FORMATIONS || (typeof require === "function" ? require("../core/gpu-thread-formations.js") : null);
    const { Vector3, Formation, clamp, smoothstep } = TM;
    const { registerFormation } = TF;

    const NUM_SHAPES = 4;
    const PHI_INV = 0.6180339887498949;

    /* ============================================================================
       DATA SCIENCE FORMATION — Enhanced Score-Based Reverse-Time Diffusion VP-SDE
       Uses low-discrepancy golden-ratio sampling so every active particle prefix
       (0 .. buffer.count) renders 100% closed 360° manifolds:
         0: 4-Arm Barred Spiral Galaxy
         1: Braided Trefoil Knot (Frenet-framed 3-strand helix)
         2: Twisted Clifford / Hopf Torus ((3,5) braided geodesic fibres)
         3: RK4 Lorenz Strange Attractor
       ============================================================================ */
    class DataScienceFormation extends Formation {
        constructor(origin, simKey = "hub:domain-datascience", params = {}, sectionIndex = 3) {
            super(origin, simKey);
            this.params = params || {};
            this.sectionIndex = sectionIndex;
            this.targets = null;      // Array of 4 Float32Array(N * 3)
            this.radialMeta = null;   // Float32Array(N * 4) normalized radius [0..1] per shape
            this.accentMeta = null;   // Float32Array(N * 4) filament/lobe iridescence [0..1] per shape
            this.livePos = null;      // Float32Array(N * 3)
            this.priorNoise = null;   // Float32Array(N * 3) standard Gaussian noise z ~ N(0, I)
            this.shapeIdx = 0;
            this.odeMode = false;
            this.cycleTime = 3.2;     // Start mid-crystallisation so structure forms dramatically on arrival
            this.cycleDuration = 12.2;
            this.cameraDistance = 13.5;
            this._anchorIndices = null;
            this._streamBuf = null;
            this._walkBuf = null;
            this._shellBuf = null;
        }

        _buildTelemetryAnchors() {
            if (!this.targets) return;
            const SECTORS = 20;
            const totalPts = (this.targets[0].length / 3) | 0;
            const limit = Math.min(totalPts, 4096);
            if (!this._anchorIndices) {
                this._anchorIndices = [
                    new Int32Array(SECTORS),
                    new Int32Array(SECTORS),
                    new Int32Array(SECTORS),
                    new Int32Array(SECTORS)
                ];
            }
            for (let m = 0; m < NUM_SHAPES; m++) {
                const tgt = this.targets[m];
                const anchors = this._anchorIndices[m];
                const bestScore = new Float32Array(SECTORS);
                anchors.fill(-1);
                bestScore.fill(-1e9);

                for (let i = 1; i < limit; i++) {
                    const i3 = i * 3;
                    const x = tgt[i3], y = tgt[i3 + 1], z = tgt[i3 + 2];
                    const radNorm = this.radialMeta ? this.radialMeta[i * NUM_SHAPES + m] : 0.5;
                    const ang = Math.atan2(z, x);
                    const sec = clamp(Math.floor(((ang + Math.PI) / (Math.PI * 2.0)) * SECTORS), 0, SECTORS - 1) | 0;
                    const inBand = (radNorm >= 0.35 && radNorm <= 0.95) ? 1.0 : 0.35;
                    const score = inBand * 10.0 + Math.hypot(x, y, z) - Math.abs(radNorm - 0.68) * 2.0;
                    if (score > bestScore[sec]) {
                        bestScore[sec] = score;
                        anchors[sec] = i;
                    }
                }
                const span = Math.max(1, totalPts - 1);
                for (let s = 0; s < SECTORS; s++) {
                    if (anchors[s] < 1) {
                        anchors[s] = ((s * 97 + 13) % span) + 1;
                    }
                }
            }
        }

        applyPreset(preset) {
            this.localePreset = preset;
            if (preset && typeof preset.shape === "number") {
                this.shapeIdx = ((preset.shape | 0) % NUM_SHAPES + NUM_SHAPES) % NUM_SHAPES;
            }
        }

        init(buffer, _ctx) {
            const N = buffer.maxCount;
            const seeds = buffer.seeds;

            this.targets = [
                new Float32Array(N * 3), // 0: 4-Arm Barred Spiral Galaxy
                new Float32Array(N * 3), // 1: Braided Trefoil Knot
                new Float32Array(N * 3), // 2: Twisted Clifford Torus
                new Float32Array(N * 3)  // 3: Lorenz Strange Attractor
            ];
            this.radialMeta = new Float32Array(N * NUM_SHAPES);
            this.accentMeta = new Float32Array(N * NUM_SHAPES);
            this.livePos = new Float32Array(N * 3);
            this.priorNoise = new Float32Array(N * 3);

            // Pre-integrate a long, dense Lorenz trajectory so golden-ratio sampling
            // guarantees 100% coverage of both butterfly wings for any buffer.count
            const TRAJ_LEN = 12000;
            const trajPts = new Float32Array(TRAJ_LEN * 3);
            const trajEyeDist = new Float32Array(TRAJ_LEN);
            const trajAccent = new Float32Array(TRAJ_LEN);
            {
                const sigma = 10.0, rho = 28.0, beta = 8.0 / 3.0;
                const lDt = 0.0054;
                let lx = 1.1, ly = -1.4, lz = 21.5;
                for (let b = 0; b < 320; b++) {
                    const k1x = sigma * (ly - lx), k1y = lx * (rho - lz) - ly, k1z = lx * ly - beta * lz;
                    const mx1 = lx + 0.5 * lDt * k1x, my1 = ly + 0.5 * lDt * k1y, mz1 = lz + 0.5 * lDt * k1z;
                    const k2x = sigma * (my1 - mx1), k2y = mx1 * (rho - mz1) - my1, k2z = mx1 * my1 - beta * mz1;
                    const mx2 = lx + 0.5 * lDt * k2x, my2 = ly + 0.5 * lDt * k2y, mz2 = lz + 0.5 * lDt * k2z;
                    const k3x = sigma * (my2 - mx2), k3y = mx2 * (rho - mz2) - my2, k3z = mx2 * my2 - beta * mz2;
                    const ex = lx + lDt * k3x, ey = ly + lDt * k3y, ez = lz + lDt * k3z;
                    const k4x = sigma * (ey - ex), k4y = ex * (rho - ez) - ey, k4z = ex * ey - beta * ez;
                    lx += (lDt / 6.0) * (k1x + 2 * k2x + 2 * k3x + k4x);
                    ly += (lDt / 6.0) * (k1y + 2 * k2y + 2 * k3y + k4y);
                    lz += (lDt / 6.0) * (k1z + 2 * k2z + 2 * k3z + k4z);
                }
                for (let step = 0; step < TRAJ_LEN; step++) {
                    const k1x = sigma * (ly - lx), k1y = lx * (rho - lz) - ly, k1z = lx * ly - beta * lz;
                    const mx1 = lx + 0.5 * lDt * k1x, my1 = ly + 0.5 * lDt * k1y, mz1 = lz + 0.5 * lDt * k1z;
                    const k2x = sigma * (my1 - mx1), k2y = mx1 * (rho - mz1) - my1, k2z = mx1 * my1 - beta * mz1;
                    const mx2 = lx + 0.5 * lDt * k2x, my2 = ly + 0.5 * lDt * k2y, mz2 = lz + 0.5 * lDt * k2z;
                    const k3x = sigma * (my2 - mx2), k3y = mx2 * (rho - mz2) - my2, k3z = mx2 * my2 - beta * mz2;
                    const ex = lx + lDt * k3x, ey = ly + lDt * k3y, ez = lz + lDt * k3z;
                    const k4x = sigma * (ey - ex), k4y = ex * (rho - ez) - ey, k4z = ex * ey - beta * ez;
                    lx += (lDt / 6.0) * (k1x + 2 * k2x + 2 * k3x + k4x);
                    ly += (lDt / 6.0) * (k1y + 2 * k2y + 2 * k3y + k4y);
                    lz += (lDt / 6.0) * (k1z + 2 * k2z + 2 * k3z + k4z);

                    const t3 = step * 3;
                    trajPts[t3]     = lx * 0.112;
                    trajPts[t3 + 1] = (lz - 25.0) * 0.112;
                    trajPts[t3 + 2] = ly * 0.112;

                    const eyeDist = Math.min(
                        Math.hypot(lx - 8.485, ly - 8.485, lz - 27.0),
                        Math.hypot(lx + 8.485, ly + 8.485, lz - 27.0)
                    );
                    trajEyeDist[step] = clamp(eyeDist / 18.5, 0.0, 1.0);
                    trajAccent[step] = clamp(0.5 + 0.5 * Math.tanh(lx * 0.16), 0.0, 1.0);
                }
            }

            const lorenzPts = this.targets[3];

            for (let i = 0; i < N; i++) {
                const i3 = i * 3, i4 = i * 4, m4 = i * NUM_SHAPES;
                const u1 = Math.max(1e-6, seeds[i4]);
                const u2 = seeds[i4 + 1];
                const u3 = Math.max(1e-6, seeds[i4 + 2]);
                const u4 = seeds[i4 + 3];
                const phiFrac = (i * PHI_INV) % 1.0;

                // Box–Muller standard normal draws for prior noise z ~ N(0, I_3)
                const rA = Math.sqrt(-2.0 * Math.log(u1));
                const thA = 6.2831853 * u2;
                const rB = Math.sqrt(-2.0 * Math.log(u3));
                const thB = 6.2831853 * u4;
                this.priorNoise[i3]     = clamp(rA * Math.cos(thA), -3.2, 3.2);
                this.priorNoise[i3 + 1] = clamp(rA * Math.sin(thA), -3.2, 3.2);
                this.priorNoise[i3 + 2] = clamp(rB * Math.cos(thB), -3.2, 3.2);

                // 0: 4-Arm Barred Spiral Galaxy
                let gx, gy, gz, gRad, gAcc;
                const galZone = i % 100;
                if (galZone < 18) {
                    const br = 0.44 * Math.pow(u1, 0.62);
                    const bTh = u2 * Math.PI * 2.0;
                    const bPhi = Math.acos(2.0 * u3 - 1.0);
                    gx = br * Math.sin(bPhi) * Math.cos(bTh) * 1.45;
                    gy = br * Math.cos(bPhi) * 0.48;
                    gz = br * Math.sin(bPhi) * Math.sin(bTh) * 0.85;
                    gRad = clamp(br / 1.45, 0.0, 0.25);
                    gAcc = 0.25;
                } else if (galZone < 90) {
                    const arm = i % 4;
                    const r = 0.24 + 1.18 * Math.pow(u1, 0.68);
                    const spread = (u2 - 0.5) * (0.16 + 0.14 * (r / 1.42)) * (0.45 + 0.55 * Math.cos(u3 * 6.283));
                    const theta = (arm * Math.PI * 0.5) + 3.35 * Math.pow(r / 1.42, 0.82) + spread;
                    gx = r * Math.cos(theta) * 2.15;
                    gy = (u4 - 0.5) * 0.34 * Math.exp(-r * 0.72);
                    gz = r * Math.sin(theta) * 2.15;
                    gRad = clamp(r / 1.42, 0.08, 1.0);
                    gAcc = (arm % 2 === 0) ? 0.15 : 0.85;
                } else {
                    const hr = 0.65 + 0.85 * Math.sqrt(u1);
                    const hTh = u2 * Math.PI * 2.0;
                    const hPhi = Math.acos(2.0 * u3 - 1.0);
                    gx = hr * Math.sin(hPhi) * Math.cos(hTh) * 2.05;
                    gy = hr * Math.cos(hPhi) * 0.85;
                    gz = hr * Math.sin(hPhi) * Math.sin(hTh) * 2.05;
                    gRad = clamp(hr / 1.5, 0.5, 1.0);
                    gAcc = 0.92;
                }
                this.targets[0][i3]     = gx;
                this.targets[0][i3 + 1] = gy;
                this.targets[0][i3 + 2] = gz;
                this.radialMeta[m4] = gRad;
                this.accentMeta[m4] = gAcc;

                // 1: Braided Trefoil Knot (golden-ratio sKnot so every prefix closes 360°)
                const sKnot = phiFrac * Math.PI * 2.0;
                const kx = Math.sin(sKnot) + 2.0 * Math.sin(2.0 * sKnot);
                const ky = Math.cos(sKnot) - 2.0 * Math.cos(2.0 * sKnot);
                const kz = -Math.sin(3.0 * sKnot);

                let tx = Math.cos(sKnot) + 4.0 * Math.cos(2.0 * sKnot);
                let ty = -Math.sin(sKnot) + 4.0 * Math.sin(2.0 * sKnot);
                let tz = -3.0 * Math.cos(3.0 * sKnot);
                const tLen = Math.hypot(tx, ty, tz) || 1.0;
                tx /= tLen; ty /= tLen; tz /= tLen;

                let nx = -ty, ny = tx, nz = 0.0;
                const nLen = Math.hypot(nx, ny, nz) || 1.0;
                nx /= nLen; ny /= nLen;
                const bx = ty * nz - tz * ny;
                const by = tz * nx - tx * nz;
                const bz = tx * ny - ty * nx;

                const isSpine = (i % 5 === 0);
                const strand = i % 3;
                const twistAngle = 4.0 * sKnot + strand * (Math.PI * 2.0 / 3.0) + (u2 - 0.5) * 0.32;
                const tubeR = isSpine ? (0.09 * Math.sqrt(u1)) : (0.28 + 0.09 * (u1 - 0.5));
                const offN = Math.cos(twistAngle) * tubeR;
                const offB = Math.sin(twistAngle) * tubeR;

                this.targets[1][i3]     = (kx * 0.88 + nx * offN + bx * offB) * 1.18;
                this.targets[1][i3 + 1] = (ky * 0.88 + ny * offN + by * offB) * 1.18;
                this.targets[1][i3 + 2] = (kz * 0.88 + nz * offN + bz * offB) * 1.18;
                this.radialMeta[m4 + 1] = isSpine ? 0.10 : clamp(0.42 + 0.58 * u1, 0.2, 1.0);
                this.accentMeta[m4 + 1] = isSpine ? 0.15 : (strand / 2.0);

                // 2: Twisted Clifford / Hopf Torus (golden-ratio uTor so all 360° fibres close seamlessly)
                const torZone = i % 20;
                const uTor = phiFrac * Math.PI * 2.0;
                const Rmaj = 2.02;
                let rMin = 0.80, vTor, tRad, tAcc;
                if (torZone < 13) {
                    const fibre = i % 5;
                    vTor = 3.0 * uTor + fibre * (Math.PI * 2.0 / 5.0) + (u1 - 0.5) * 0.20;
                    tRad = clamp(0.18 + 0.60 * Math.abs(Math.sin(vTor * 0.5)), 0.15, 0.86);
                    tAcc = fibre / 4.0;
                } else if (torZone < 17) {
                    rMin = 0.42;
                    vTor = u2 * Math.PI * 2.0;
                    tRad = 0.12;
                    tAcc = 0.12;
                } else {
                    vTor = u2 * Math.PI * 2.0;
                    tRad = 0.92;
                    tAcc = 0.5 + 0.5 * Math.sin(uTor * 2.0 - vTor);
                }
                this.targets[2][i3]     = (Rmaj + rMin * Math.cos(vTor)) * Math.cos(uTor);
                this.targets[2][i3 + 1] = (Rmaj + rMin * Math.cos(vTor)) * Math.sin(uTor);
                this.targets[2][i3 + 2] = rMin * Math.sin(vTor) + (u4 - 0.5) * 0.04;
                this.radialMeta[m4 + 2] = tRad;
                this.accentMeta[m4 + 2] = tAcc;

                // 3: Lorenz Attractor (golden-ratio lookup into pre-integrated 12k trajectory)
                const lIdx = Math.min(TRAJ_LEN - 1, Math.floor(phiFrac * TRAJ_LEN));
                const lt3 = lIdx * 3;
                const jTube = (u4 - 0.5) * 0.055;
                lorenzPts[i3]     = trajPts[lt3]     + (u1 - 0.5) * 0.045;
                lorenzPts[i3 + 1] = trajPts[lt3 + 1] + jTube;
                lorenzPts[i3 + 2] = trajPts[lt3 + 2] + (u2 - 0.5) * 0.045;
                this.radialMeta[m4 + 3] = trajEyeDist[lIdx];
                this.accentMeta[m4 + 3] = trajAccent[lIdx];
            }

            this._buildTelemetryAnchors();
            this.initialized = true;
        }

        applyPermutation(perm, count) {
            if (!this.targets) return;
            const N = count | 0;
            if (!this._scratchTgt || this._scratchTgt.length < N * 3) {
                this._scratchTgt = new Float32Array(N * 3);
                this._scratchNoise = new Float32Array(N * 3);
                this._scratchMeta = new Float32Array(N * NUM_SHAPES);
                this._scratchAccent = new Float32Array(N * NUM_SHAPES);
            }
            const tmpT = this._scratchTgt;
            const tmpNoise = this._scratchNoise;
            const tmpMeta = this._scratchMeta;
            const tmpAccent = this._scratchAccent;
            for (let m = 0; m < NUM_SHAPES; m++) {
                const tgt = this.targets[m];
                for (let i = 0; i < N; i++) {
                    const s = perm[i];
                    const i3 = i * 3, s3 = s * 3;
                    tmpT[i3]     = tgt[s3];
                    tmpT[i3 + 1] = tgt[s3 + 1];
                    tmpT[i3 + 2] = tgt[s3 + 2];
                    if (m === 0) {
                        tmpNoise[i3]     = this.priorNoise[s3];
                        tmpNoise[i3 + 1] = this.priorNoise[s3 + 1];
                        tmpNoise[i3 + 2] = this.priorNoise[s3 + 2];
                        const im = i * NUM_SHAPES, sm = s * NUM_SHAPES;
                        for (let k = 0; k < NUM_SHAPES; k++) {
                            tmpMeta[im + k] = this.radialMeta[sm + k];
                            tmpAccent[im + k] = this.accentMeta[sm + k];
                        }
                    }
                }
                tgt.set(tmpT);
            }
            this.priorNoise.set(tmpNoise);
            this.radialMeta.set(tmpMeta);
            this.accentMeta.set(tmpAccent);
            this._buildTelemetryAnchors();
        }

        onClick() {
            this.shapeIdx = (this.shapeIdx + 1) % NUM_SHAPES;
            this.cycleTime = 0.55; // Brief warm burst -> curved reverse SDE collapse to next manifold
        }

        onKeyDown(e) {
            if (e.key === "m" || e.key === "M") {
                this.toggleOdeMode();
            }
        }

        toggleOdeMode() {
            this.odeMode = !this.odeMode;
            return this.odeMode;
        }

        _evalDiffusionPoint(i, tDiff, cosY, sinY, cosP, sinP, offsetX, tSim, outPos, outOffset, outCol, outSz, seeds) {
            const tgt = this.targets[this.shapeIdx];
            const src3 = i * 3;
            const x0 = tgt[src3], y0 = tgt[src3 + 1], z0 = tgt[src3 + 2];
            const zx = this.priorNoise[src3], zy = this.priorNoise[src3 + 1], zz = this.priorNoise[src3 + 2];
            const radNorm = this.radialMeta ? this.radialMeta[i * NUM_SHAPES + this.shapeIdx] : 0.5;
            const accent = this.accentMeta ? this.accentMeta[i * NUM_SHAPES + this.shapeIdx] : 0.5;
            const dw = this._dw || 0;
            const vw = this._vw || 0;

            // Radial denoising wavefront: inner core crystallises earlier than outer filaments
            const tLocal = clamp(tDiff * 1.18 - (1.0 - radNorm) * 0.22 * (1.0 - tDiff), 0.01, 1.0);
            const alphaLocal = Math.sqrt(Math.max(0.0, 1.0 - tLocal * tLocal));
            const sigmaLocal = tLocal;

            // Stochastic Langevin Wiener jitter (suppressed in probability-flow ODE mode)
            const baseJit = this.odeMode ? 0.0 : (sigmaLocal * 0.24);
            const jitScale = baseJit * (1.0 + 2.0 * dw) + (dw > 0.01 ? dw * 0.12 : 0.0);
            const tJit = tSim + (this._dwPhase || 0);
            const jx = Math.sin(tJit * 3.1 + i * 0.13) * jitScale;
            const jy = Math.cos(tJit * 2.9 + i * 0.17) * jitScale;
            const jz = Math.sin(tJit * 2.5 + i * 0.19) * jitScale;

            let lx = alphaLocal * x0 + sigmaLocal * zx * 1.65 + jx;
            let ly = alphaLocal * y0 + sigmaLocal * zy * 1.65 + jy;
            let lz = alphaLocal * z0 + sigmaLocal * zz * 1.65 + jz;

            // Helical score-field curl rotation during reverse-SDE collapse
            const curlAngle = sigmaLocal * (1.0 - sigmaLocal) * 2.65 * (0.65 + 0.35 * (1.0 - radNorm));
            if (curlAngle > 1e-4) {
                const cCurl = Math.cos(curlAngle);
                const sCurl = Math.sin(curlAngle);
                const nx = lx * cCurl - lz * sCurl;
                const nz = lx * sCurl + lz * cCurl;
                lx = nx;
                lz = nz;
            }

            const rx = lx * cosY - lz * sinY;
            const rz = lx * sinY + lz * cosY;
            const ry = ly * cosP - rz * sinP;
            const rz2 = ly * sinP + rz * cosP;

            const scale = 1.40 * (1.0 + 0.85 * (this.insideness || 0));
            const offsetY = (offsetX > 0.1) ? 0.12 : 0.0;
            outPos[outOffset]     = this.origin.x + offsetX + rx * scale;
            outPos[outOffset + 1] = this.origin.y + offsetY + ry * scale;
            outPos[outOffset + 2] = this.origin.z + rz2 * scale;

            if (outCol) {
                const structureProgress = 1.0 - tLocal;
                const wave = 4.0 * tLocal * (1.0 - tLocal); // Peaks at the active denoising wavefront
                const coreGlow = Math.pow(1.0 - radNorm, 2.2) * structureProgress;
                const s4 = seeds ? seeds[i * 4 + 3] : 0.5;
                const b = 0.34 + 0.46 * s4 * s4 + 0.24 * structureProgress;

                // Jewel-tone iridescence across converged filaments:
                // glacial cyan (0.08, 0.90, 0.98) <-> emerald sage (0.36, 0.96, 0.56) <-> iris-violet-teal (0.44, 0.56, 1.00)
                const cMix = clamp(accent, 0.0, 1.0);
                let manR, manG, manB;
                if (cMix < 0.5) {
                    const k = cMix * 2.0;
                    manR = 0.08 + (0.36 - 0.08) * k;
                    manG = 0.90 + (0.96 - 0.90) * k;
                    manB = 0.98 + (0.56 - 0.98) * k;
                } else {
                    const k = (cMix - 0.5) * 2.0;
                    manR = 0.36 + (0.44 - 0.36) * k;
                    manG = 0.96 + (0.56 - 0.96) * k;
                    manB = 0.56 + (1.00 - 0.56) * k;
                }

                // Prior noise: warm amber-gold; Converged manifold: jewel-tone iridescent filaments
                let rCol = ((1.0 - structureProgress) * 1.08 + structureProgress * manR) * b;
                let gCol = ((1.0 - structureProgress) * 0.62 + structureProgress * manG) * b;
                let bCol = ((1.0 - structureProgress) * 0.18 + structureProgress * manB) * b;

                // Active denoising wavefront shimmer (sage chartreuse & gold)
                if (wave > 0.04) {
                    const wBoost = wave * (0.34 + 0.36 * s4);
                    rCol += wBoost * 0.78;
                    gCol += wBoost * 0.96;
                    bCol += wBoost * 0.32;
                }

                // Luminous HDR ivory-cyan / gold core highlights on spines, bulges, and attractor eyes
                if (coreGlow > 0.05) {
                    const cBoost = coreGlow * (0.72 + 0.68 * s4 * s4);
                    rCol += cBoost * 0.76;
                    gCol += cBoost * 1.18;
                    bCol += cBoost * 1.08;
                }

                if (vw > 0.01) {
                    const dim = 1.0 - 0.24 * vw * tLocal;
                    rCol *= dim;
                    gCol *= dim;
                    bCol *= dim;
                    const cyanBoost = vw * (0.14 + 0.44 * structureProgress);
                    rCol += cyanBoost * 0.24;
                    gCol += cyanBoost * 0.96;
                    bCol += cyanBoost * 1.22;
                }
                if (dw > 0.01) {
                    const dim = 1.0 - 0.18 * dw * structureProgress;
                    rCol *= dim;
                    gCol *= dim;
                    bCol *= dim;
                    const flash = 0.72 + 0.28 * Math.sin(tJit * 4.5 + i * 0.31);
                    const amberBoost = dw * (0.20 + 0.44 * tLocal) * flash;
                    rCol += amberBoost * 1.32;
                    gCol += amberBoost * 0.78;
                    bCol += amberBoost * 0.14;
                }

                const maxCol = (vw > 0.01 || dw > 0.01) ? 1.65 : 1.60;
                outCol[outOffset]     = clamp(rCol, 0.06, maxCol);
                outCol[outOffset + 1] = clamp(gCol, 0.06, maxCol);
                outCol[outOffset + 2] = clamp(bCol, 0.06, maxCol);
            }
            if (outSz && seeds) {
                const wave = 4.0 * tLocal * (1.0 - tLocal);
                const s4 = seeds[i * 4 + 3];
                outSz[i] = 1.05 + 0.72 * (1.0 - tLocal) + 0.85 * s4 * s4 + 0.32 * wave + 0.35 * vw * (1.0 - tLocal) + 0.30 * dw;
            }
            if (i === 0) {
                const scale0 = 1.32 * (1.0 + 0.85 * (this.insideness || 0));
                const offsetY0 = (offsetX > 0.1) ? 0.12 : 0.0;
                const rx0 = x0 * cosY - z0 * sinY;
                const rz0 = x0 * sinY + z0 * cosY;
                const ry0 = y0 * cosP - rz0 * sinP;
                const rz20 = y0 * sinP + rz0 * cosP;
                outPos[outOffset]     = this.origin.x + offsetX + rx0 * scale0;
                outPos[outOffset + 1] = this.origin.y + offsetY0 + ry0 * scale0;
                outPos[outOffset + 2] = this.origin.z + rz20 * scale0;
                if (outCol) {
                    outCol[outOffset]     = 1.65;
                    outCol[outOffset + 1] = 2.25;
                    outCol[outOffset + 2] = 1.95;
                }
                if (outSz) outSz[0] = 6.2;
            }
        }

        update(dt, t, buffer, ctx) {
            if (!this.initialized || !this.targets) this.init(buffer, ctx);
            const DM = root.DiffusionMath || (typeof require === "function" ? require("../math/diffusion-math.js") : null);

            const dtSec = dt || 0.016;
            const eqObj = (typeof window !== "undefined") && window.__SECTION_EQ_MODE__;
            const eqMode = (eqObj && (!eqObj.sim || eqObj.sim === this.id)) ? (eqObj.mode || 0) : 0;
            this._dw = (this._dw || 0) + (((eqMode === 1 ? 1 : 0) - (this._dw || 0)) * Math.min(1, dtSec * 6));
            this._vw = (this._vw || 0) + (((eqMode === 2 ? 1 : 0) - (this._vw || 0)) * Math.min(1, dtSec * 6));
            this._dwPhase = (this._dwPhase || 0) + dtSec * this._dw * 2.4;

            this.cycleTime += dtSec * (1.0 + 0.85 * this._vw);
            if (this.cycleTime >= this.cycleDuration) {
                this.cycleTime -= this.cycleDuration;
                this.shapeIdx = (this.shapeIdx + 1) % NUM_SHAPES;
            }

            // Improved pacing: [0..0.7s] prior burst, [0.7..4.9s] curved collapse, [4.9..10.9s] crisp showcase hold, [10.9..12.2s] forward re-noising
            let tDiff = 0.01;
            const ct = this.cycleTime;
            if (ct < 0.7) {
                tDiff = 1.0;
            } else if (ct < 4.9) {
                tDiff = 1.0 - 0.99 * smoothstep(0.7, 4.9, ct);
            } else if (ct < 10.9) {
                tDiff = 0.01;
            } else {
                tDiff = 0.01 + 0.99 * smoothstep(10.9, 12.2, ct);
            }
            if (this._vw > 1e-3) {
                tDiff = Math.max(0.01, tDiff * (1.0 - 0.45 * this._vw));
            }

            const alphaT = (DM && DM.alpha) ? DM.alpha(tDiff) : Math.sqrt(1.0 - tDiff * tDiff);
            const sigma2T = (DM && DM.sigma2) ? DM.sigma2(tDiff) : (tDiff * tDiff);
            const sigmaT = Math.sqrt(Math.max(1e-5, sigma2T));

            const ptrX = (ctx && ctx.pointerX) || 0;
            const ptrY = (ctx && ctx.pointerY) || 0;
            const yaw = t * 0.24 + 0.34 * Math.sin(t * 0.11) + ptrX * 0.55;
            const pitch = -0.28 + 0.16 * Math.sin(t * 0.083 + 1.0) + ptrY * 0.30;
            const cosY = Math.cos(yaw), sinY = Math.sin(yaw);
            const cosP = Math.cos(pitch), sinP = Math.sin(pitch);
            const offsetX = ((ctx && (ctx.isMobile || ctx.centred)) ? 0.0 : 2.25) * (1.0 - 0.85 * (this.insideness || 0));
            const lens = (ctx && ctx.cursorLens) ? ctx.cursorLens(this.origin.x + offsetX, this.origin.y, this.origin.z) : null;

            if (typeof window !== "undefined") {
                const shapeNames = ["Spiral Galaxy", "Braided Trefoil", "Clifford Torus", "Lorenz Attractor"];
                const snrLinear = (alphaT * alphaT) / Math.max(1e-4, sigmaT * sigmaT);
                const snrDb = clamp(10.0 * Math.log10(Math.max(1e-4, snrLinear)), -24.0, 34.0);
                const phaseLabel = ct < 0.7
                    ? "Prior Noise"
                    : (ct < 4.9 ? (this.odeMode ? "Prob-Flow ODE" : "Reverse Collapse") : (ct < 10.9 ? "Manifold Hold" : "Forward Noising"));

                let screenCenter = null;
                let ambientAnchors = null;
                let streamlines = null;
                let wienerWalks = null;
                let gaussianShells = null;

                if (ctx && typeof ctx.project === "function") {
                    const scale = 1.40 * (1.0 + 0.85 * (this.insideness || 0));
                    const offsetY = (offsetX > 0.1) ? 0.12 : 0.0;
                    const ox = this.origin.x + offsetX;
                    const oy = this.origin.y + offsetY;
                    const oz = this.origin.z;

                    const projLocal = (lx, ly, lz, outPt) => {
                        const rx = lx * cosY - lz * sinY;
                        const rz = lx * sinY + lz * cosY;
                        const ry = ly * cosP - rz * sinP;
                        const rz2 = ly * sinP + rz * cosP;
                        const sp = ctx.project(ox + rx * scale, oy + ry * scale, oz + rz2 * scale);
                        if (!sp) return null;
                        if (outPt) {
                            outPt.x = sp[0];
                            outPt.y = sp[1];
                            outPt.zNorm = clamp(rz2 / 3.4, -1.0, 1.0);
                            return outPt;
                        }
                        return { x: sp[0], y: sp[1], zNorm: clamp(rz2 / 3.4, -1.0, 1.0) };
                    };

                    const scPt = projLocal(0, 0, 0);
                    let maxDx = 0, maxDy = 0;
                    if (scPt) {
                        const vpMin = Math.min(window.innerWidth || 1440, window.innerHeight || 900);
                        let maxR = 0;
                        const cardinals = [
                            [2.65, 0, 0], [-2.65, 0, 0],
                            [0, 2.65, 0], [0, -2.65, 0],
                            [0, 0, 2.65], [0, 0, -2.65]
                        ];
                        for (let ci = 0; ci < 6; ci++) {
                            const c = cardinals[ci];
                            const cp = projLocal(c[0], c[1], c[2]);
                            if (cp) {
                                const dx = Math.abs(cp.x - scPt.x);
                                const dy = Math.abs(cp.y - scPt.y);
                                const d = Math.hypot(dx, dy);
                                if (d > maxR) maxR = d;
                                if (dx > maxDx) maxDx = dx;
                                if (dy > maxDy) maxDy = dy;
                            }
                        }
                        const ux = projLocal(1.0, 0, 0);
                        const uy = projLocal(0, 1.0, 0);
                        const dux = ux ? Math.hypot(ux.x - scPt.x, ux.y - scPt.y) : (vpMin * 0.08);
                        const duy = uy ? Math.hypot(uy.x - scPt.x, uy.y - scPt.y) : dux;
                        const pxPerLocalUnit = Math.max(12, (dux + duy) * 0.5);
                        const radiusPx = clamp(maxR || pxPerLocalUnit * 2.55, 95, vpMin * 0.42);
                        screenCenter = {
                            x: scPt.x,
                            y: scPt.y,
                            radiusPx,
                            radiusX: clamp(maxDx || radiusPx * 0.85, 85, vpMin * 0.44),
                            radiusY: clamp(maxDy || radiusPx * 0.85, 85, vpMin * 0.44),
                            sigma1Px: pxPerLocalUnit * 1.15,
                            sigma2Px: pxPerLocalUnit * 2.15,
                            sigma3Px: pxPerLocalUnit * 3.15
                        };
                    }

                    if (!this._anchorIndices) this._buildTelemetryAnchors();
                    const anchors = this._anchorIndices ? this._anchorIndices[this.shapeIdx] : null;
                    const tgt = this.targets ? this.targets[this.shapeIdx] : null;

                    if (anchors && tgt) {
                        const evalAnchor3D = (aIdx, radScale = 1.0) => {
                            const s3 = aIdx * 3;
                            const ax0 = tgt[s3], ay0 = tgt[s3 + 1], az0 = tgt[s3 + 2];
                            if (radScale !== 1.0) {
                                const len = Math.hypot(ax0, ay0, az0) || 1.0;
                                const rTarget = 3.15;
                                return projLocal((ax0 / len) * rTarget, (ay0 / len) * rTarget * 0.72, (az0 / len) * rTarget);
                            }
                            return projLocal(ax0, ay0, az0);
                        };
                        ambientAnchors = {
                            manifoldPt: evalAnchor3D(anchors[2], 1.0),
                            flowPt: evalAnchor3D(anchors[8], 1.0),
                            priorPt: evalAnchor3D(anchors[14], 3.15)
                        };
                        const SHAPE_LM = [
                            [["GALACTIC BAR", "Triaxial core"], ["LEADING SPIRAL ARM", "Logarithmic pitch"], ["TRAILING ARM", "Density wave"], ["STELLAR HALO", "Outer envelope"]],
                            [["TREFOIL LOBE α", "(2,3) torus knot"], ["TREFOIL LOBE β", "Braided crossing"], ["3-STRAND HELIX", "Torsion filament"], ["FRENET SPINE", "Closed geodesic"]],
                            [["HOPF FIBRE (3,5)", "Linked circle"], ["INNER CORE RING", "r_min = 0.42"], ["TOROIDAL SHELL", "R_maj = 2.02"], ["GEODESIC TWIST", "S³ projection"]],
                            [["ATTRACTOR WING C⁺", "Unstable focus"], ["ATTRACTOR WING C⁻", "Conjugate lobe"], ["SADDLE ORIGIN", "Homoclinic switch"], ["CHAOTIC FILAMENT", "RK4 trajectory"]]
                        ];
                        if (!this._proxBuf) {
                            this._proxBuf = [
                                { key: "ds0", title: "", sub: "", x: 0, y: 0 },
                                { key: "ds1", title: "", sub: "", x: 0, y: 0 },
                                { key: "ds2", title: "", sub: "", x: 0, y: 0 },
                                { key: "ds3", title: "", sub: "", x: 0, y: 0 }
                            ];
                        }
                        const proxIndices = [1, 6, 11, 16];
                        const lmDefs = SHAPE_LM[this.shapeIdx] || SHAPE_LM[0];
                        for (let pi = 0; pi < 4; pi++) {
                            const s3 = anchors[proxIndices[pi]] * 3;
                            const pt = projLocal(tgt[s3], tgt[s3 + 1], tgt[s3 + 2]);
                            const lm = this._proxBuf[pi];
                            lm.title = lmDefs[pi][0];
                            lm.sub = lmDefs[pi][1];
                            if (pt) { lm.x = pt.x; lm.y = pt.y; }
                        }

                        // 3D curved reverse-SDE streamlines (cyan Score Drift hover)
                        if (this._vw > 0.01) {
                            const NUM_SL = 20;
                            const STEPS = 11;
                            if (!this._streamBuf) {
                                this._streamBuf = [];
                                for (let k = 0; k < NUM_SL; k++) {
                                    const pts = [];
                                    for (let s = 0; s < STEPS; s++) pts.push({ x: 0, y: 0, zNorm: 0 });
                                    this._streamBuf.push({ pts, tailPt: pts[0], midPt: pts[5], headPt: pts[STEPS - 1], avgZ: 0 });
                                }
                            }
                            streamlines = [];
                            for (let k = 0; k < NUM_SL; k++) {
                                const idx = anchors[k];
                                const s3 = idx * 3;
                                const x0 = tgt[s3], y0 = tgt[s3 + 1], z0 = tgt[s3 + 2];
                                const radNorm = this.radialMeta ? this.radialMeta[idx * NUM_SHAPES + this.shapeIdx] : 0.5;
                                let zx = this.priorNoise[s3], zy = this.priorNoise[s3 + 1], zz = this.priorNoise[s3 + 2];
                                // Bias outer prior slightly along the outward target direction so trajectories sweep smoothly inward
                                const tLen = Math.hypot(x0, y0, z0) || 1.0;
                                const bx = zx * 0.65 + (x0 / tLen) * 1.45;
                                const by = zy * 0.65 + (y0 / tLen) * 1.45;
                                const bz = zz * 0.65 + (z0 / tLen) * 1.45;
                                const bLen = Math.hypot(bx, by, bz) || 1.0;
                                const targetOutR = 2.55 + 0.85 * ((k * PHI_INV) % 1.0);
                                const zxOut = (bx / bLen) * targetOutR;
                                const zyOut = (by / bLen) * targetOutR;
                                const zzOut = (bz / bLen) * targetOutR;

                                const sl = this._streamBuf[k];
                                let valid = true;
                                let zSum = 0;
                                for (let s = 0; s < STEPS; s++) {
                                    const tau = 1.0 - s / (STEPS - 1);
                                    const aL = Math.sqrt(Math.max(0.0, 1.0 - tau * tau));
                                    const sL = tau;
                                    let lx = aL * x0 + sL * zxOut;
                                    let ly = aL * y0 + sL * zyOut;
                                    let lz = aL * z0 + sL * zzOut;
                                    const curlAngle = sL * (1.0 - sL) * 2.65 * (0.65 + 0.35 * (1.0 - radNorm));
                                    if (curlAngle > 1e-4) {
                                        const cCurl = Math.cos(curlAngle);
                                        const sCurl = Math.sin(curlAngle);
                                        const nx = lx * cCurl - lz * sCurl;
                                        const nz = lx * sCurl + lz * cCurl;
                                        lx = nx;
                                        lz = nz;
                                    }
                                    const p = projLocal(lx, ly, lz, sl.pts[s]);
                                    if (!p) { valid = false; break; }
                                    zSum += p.zNorm;
                                }
                                if (valid) {
                                    sl.avgZ = zSum / STEPS;
                                    streamlines.push(sl);
                                }
                            }
                        }

                        // 3D Brownian random-walk paths + perspective Gaussian shells (amber Wiener Diffusion hover)
                        if (this._dw > 0.01) {
                            const NUM_WK = 18;
                            const WALK_STEPS = 8;
                            const WALK_VERTS = WALK_STEPS + 1;
                            if (!this._walkBuf) {
                                this._walkBuf = [];
                                for (let k = 0; k < NUM_WK; k++) {
                                    const pts = [];
                                    for (let s = 0; s < WALK_VERTS; s++) pts.push({ x: 0, y: 0, zNorm: 0 });
                                    this._walkBuf.push({ pts, originPt: pts[0], tipPt: pts[WALK_STEPS], avgZ: 0 });
                                }
                            }
                            wienerWalks = [];
                            const tWalk = t * 2.1 + (this._dwPhase || 0);
                            const alphaBlend = Math.sqrt(Math.max(0.0, 1.0 - tDiff * tDiff));
                            for (let k = 0; k < NUM_WK; k++) {
                                const idx = anchors[k];
                                const s3 = idx * 3;
                                const x0 = tgt[s3], y0 = tgt[s3 + 1], z0 = tgt[s3 + 2];
                                const zx = this.priorNoise[s3], zy = this.priorNoise[s3 + 1], zz = this.priorNoise[s3 + 2];
                                let wx = alphaBlend * x0 + tDiff * zx * 1.15;
                                let wy = alphaBlend * y0 + tDiff * zy * 1.15;
                                let wz = alphaBlend * z0 + tDiff * zz * 1.15;

                                const radLen = Math.hypot(wx, wy, wz) || 1.0;
                                const ux = wx / radLen, uy = wy / radLen, uz = wz / radLen;
                                const stepAmp = (0.14 + 0.24 * sigmaT) * (0.80 + 0.35 * ((k * PHI_INV) % 1.0));

                                const wk = this._walkBuf[k];
                                let valid = true;
                                const p0 = projLocal(wx, wy, wz, wk.pts[0]);
                                if (!p0) continue;
                                let zSum = p0.zNorm;

                                for (let m = 1; m <= WALK_STEPS; m++) {
                                    const ph = tWalk + k * 1.93 + m * 2.41;
                                    const dx = Math.sin(ph * 1.17 + m * 0.7) + 0.55 * Math.cos(ph * 2.03 - k);
                                    const dy = Math.cos(ph * 1.31 - m * 0.9) + 0.55 * Math.sin(ph * 1.87 + k);
                                    const dz = Math.sin(ph * 1.49 + m * 1.2) - 0.55 * Math.cos(ph * 2.19 + m);
                                    const dLen = Math.hypot(dx, dy, dz) || 1.0;
                                    wx += (dx / dLen) * stepAmp + ux * (0.38 * stepAmp);
                                    wy += (dy / dLen) * stepAmp + uy * (0.38 * stepAmp);
                                    wz += (dz / dLen) * stepAmp + uz * (0.38 * stepAmp);
                                    const pm = projLocal(wx, wy, wz, wk.pts[m]);
                                    if (!pm) { valid = false; break; }
                                    zSum += pm.zNorm;
                                }
                                if (valid) {
                                    wk.avgZ = zSum / WALK_VERTS;
                                    wienerWalks.push(wk);
                                }
                            }

                            const RING_PTS = 36;
                            const SHELL_RADII = [1.15, 2.15, 3.15];
                            const SHELL_LABELS = ["1σ", "2σ", "3σ"];
                            const breath = 0.94 + 0.14 * sigmaT;
                            if (!this._shellBuf) {
                                this._shellBuf = SHELL_RADII.map((_, si) => {
                                    const eqPts = [];
                                    const merPts = si > 0 ? [] : null;
                                    for (let p = 0; p < RING_PTS; p++) {
                                        eqPts.push({ x: 0, y: 0, zNorm: 0 });
                                        if (merPts) merPts.push({ x: 0, y: 0, zNorm: 0 });
                                    }
                                    return {
                                        label: SHELL_LABELS[si],
                                        eqPts,
                                        merPts,
                                        labelAnchor: { x: 0, y: 0, zNorm: 0 }
                                    };
                                });
                            }
                            gaussianShells = [];
                            const tilt = 1.08;
                            const cosT = Math.cos(tilt), sinT = Math.sin(tilt);
                            const az = 0.55;
                            const cosA = Math.cos(az), sinA = Math.sin(az);
                            for (let si = 0; si < SHELL_RADII.length; si++) {
                                const rS = SHELL_RADII[si] * breath;
                                const sh = this._shellBuf[si];
                                let valid = true;
                                let bestScore = -1e9;
                                let bestPt = sh.eqPts[0];
                                for (let p = 0; p < RING_PTS; p++) {
                                    const a = (p / RING_PTS) * Math.PI * 2.0;
                                    const ex = rS * Math.cos(a), ez = rS * Math.sin(a);
                                    const ep = projLocal(ex, 0, ez, sh.eqPts[p]);
                                    if (!ep) { valid = false; break; }
                                    if (ep.zNorm > -0.25) {
                                        const sc = ep.x - 0.55 * ep.y;
                                        if (sc > bestScore) { bestScore = sc; bestPt = ep; }
                                    }
                                    if (sh.merPts) {
                                        const mx0 = rS * Math.cos(a);
                                        const my0 = rS * Math.sin(a);
                                        const my = my0 * cosT;
                                        const mz0 = my0 * sinT;
                                        const mx = mx0 * cosA - mz0 * sinA;
                                        const mz = mx0 * sinA + mz0 * cosA;
                                        const mp = projLocal(mx, my, mz, sh.merPts[p]);
                                        if (!mp) { valid = false; break; }
                                    }
                                }
                                if (valid) {
                                    sh.labelAnchor.x = bestPt.x;
                                    sh.labelAnchor.y = bestPt.y;
                                    sh.labelAnchor.zNorm = bestPt.zNorm;
                                    gaussianShells.push(sh);
                                }
                            }
                        }
                    }
                }

                window.__DS_READOUT__ = {
                    tDiff,
                    alphaT,
                    sigmaT,
                    snrDb,
                    odeMode: this.odeMode,
                    phaseLabel,
                    shapeIdx: this.shapeIdx,
                    shapeName: shapeNames[this.shapeIdx] || "Manifold",
                    screenCenter,
                    proj3D: {
                        ambientAnchors,
                        proximityLandmarks: this._proxBuf || null,
                        streamlines,
                        wienerWalks,
                        gaussianShells
                    }
                };
            }

            const N = buffer.count;
            const pos = buffer.positions;
            const col = buffer.colours;
            const sz = buffer.sizes;
            const seeds = buffer.seeds;

            for (let i = 0; i < N; i++) {
                this._evalDiffusionPoint(i, tDiff, cosY, sinY, cosP, sinP, offsetX, t, pos, i * 3, col, sz, seeds);
                if (lens && lens.active && i > 0) ctx.applyLens(pos, i * 3, lens);
            }
        }

        targetFor(i, out = new Vector3()) {
            if (!this.initialized || !this.targets) return out.copy(this.origin);
            const idx = clamp(i | 0, 0, (this.targets[0].length / 3) - 1);
            const tmp = [0, 0, 0];
            this._evalDiffusionPoint(idx, 0.05, Math.cos(0.3), Math.sin(0.3), Math.cos(-0.28), Math.sin(-0.28), 2.15, 0.0, tmp, 0, null, null, null);
            return out.set(tmp[0], tmp[1], tmp[2]);
        }
    }

    registerFormation("hub:domain-datascience", DataScienceFormation);
    registerFormation("domain:datascience:0", DataScienceFormation);
    TF.DataScienceFormation = DataScienceFormation;
}(typeof self !== "undefined" ? self : globalThis));
