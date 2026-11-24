/* Single Continuous Live Trail w(t) = ζ(½ + it) + Zero-Crossing Sonar Pulse + 1-Click 3D Helix Uncoil
   (shared/simulations/stages/RiemannZetaStage.js).
   Zero scattered hero arcs, zero background fog plane (scene.background = null, Layer 0 StarfieldBackdrop),
   zero gl.POINTS, zero gl.LINES:
   - Quiet structural conformal lattice (alpha 0.14–0.24) + dialled-back 1.4px golden reference spine
     + 3D central (0, 0, z) zero spine.
   - Single 1,600-segment AA screen-space ribbon evaluating w(t) = ζ(½ + it) in GLSL via N = 44
     Float64-precomputed Borwein weights (|ζ(½ + 56.446248i)| < 1e-4) over sliding window uWindowSpan = 26.0,
     tapering from 5.2px incandescent white-gold head to 0.6px ghostly tail (pow(u, 2.3)).
   - Crisp 1.6px expanding electric-cyan sonar ring at (0, 0) on every non-trivial zero crossing (1.1s)
     + pinpoint origin glint pulse (0.45s) + glowing 3D helix zero nodes along (0, 0, z).
   - Spacecraft hull 85px attenuation (~60%) via uShipScreenPos + 1-click uDepth3D (0 <-> 1, 1.2s) 52° helix uncoil. */

(function (root) {
    "use strict";

    const BORWEIN_N = 44;
    const UNFOLD_DURATION = 1.4;
    const LIFT_DURATION = 1.2;
    const WINDOW_SPAN = 26.0;
    const TRAIL_SPEED = 1.35;
    const TRAIL_START_T = 12.6;
    const TRAIL_MAX_T = 60.5;
    const SONAR_DURATION = 1.1;
    const ORIGIN_FLASH_DURATION = 0.45;
    const POLE_X = 0.30;
    const EYE_RAD = 0.235;

    const ZETA_ZEROS = [
        14.134725, 21.022040, 25.010858, 30.424876, 32.935062, 37.586178,
        40.918719, 43.327073, 48.005151, 49.773832, 52.970321, 56.446248
    ];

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
        const weights = new Float32Array(n);
        const logK = new Float32Array(n);
        for (let k = 0; k < n; k++) {
            weights[k] = ((k & 1) ? -1.0 : 1.0) * (dn - d[k]) / dn;
            logK[k] = Math.log(k + 1);
        }
        return { weights, logK };
    }

    const BORWEIN = buildBorweinCoeffs(BORWEIN_N);

    function evalZetaHalfCPU(t) {
        let er = 0.0, ei = 0.0;
        const w = BORWEIN.weights;
        const lk = BORWEIN.logK;
        for (let k = 0; k < BORWEIN_N; k++) {
            const m = w[k] * Math.exp(-0.5 * lk[k]);
            const a = -t * lk[k];
            er += m * Math.cos(a);
            ei += m * Math.sin(a);
        }
        const m2 = Math.SQRT2;
        const a2 = -t * Math.LN2;
        const dr = 1.0 - m2 * Math.cos(a2);
        const di = -m2 * Math.sin(a2);
        const denom = dr * dr + di * di + 1e-9;
        return [(er * dr + ei * di) / denom, (ei * dr - er * di) / denom];
    }

    function computeScale(w, h) {
        const isNarrow = w < 760 || w < h * 0.95;
        const base = Math.min(h * 0.0044, 3.6);
        return isNarrow ? base * 0.62 : Math.max(2.6, base);
    }

    /* 1. Quiet Structural Conformal Lattice + Soft 1.4px Vertical Golden Spine + 3D Central Zero Spine */
    function buildLatticeGeometry(THREE) {
        const segs = [];  // [x0, y0, x1, y1] (for cType == 4: [z0, z1, 0, 0] along (0, 0, z))
        const metas = []; // [curveType, sideHint, widthPx]
        // curveType: 0 = quiet bipolar circle, 1 = soft 1.4px vertical spine, 3 = rectilinear bg grid, 4 = 3D (0,0,z) zero spine

        const pushSeg = (x0, y0, x1, y1, type, sideHint, widthPx) => {
            segs.push(x0, y0, x1, y1);
            metas.push(type, sideHint, widthPx);
        };

        // Rectilinear background grid (whisper-thin)
        const gridSpan = 7.2;
        const gridSub = 20;
        for (let g = -7; g <= 7; g++) {
            const val = g * 0.85;
            const isAxis = (g === 0) ? 1.0 : 0.0;
            const wPx = isAxis > 0.5 ? 1.1 : 0.9;
            for (let s = 0; s < gridSub; s++) {
                const a = -gridSpan + (s / gridSub) * (2.0 * gridSpan);
                const b = -gridSpan + ((s + 1) / gridSub) * (2.0 * gridSpan);
                pushSeg(a, val, b, val, 3.0, isAxis, wPx);
                pushSeg(val, a, val, b, 3.0, isAxis, wPx);
            }
        }

        // Quiet bipolar conformal dipole circles around (POLE_X, 0)
        const circleSegs = 200;
        const nSide = 13;
        const rMinA = 0.42, rMaxA = 4.6;
        const logRatioA = Math.log(rMaxA / rMinA);
        for (let side = -1; side <= 1; side += 2) {
            const sideHint = side < 0 ? 0.0 : 1.0;
            for (let k = 0; k < nSide; k++) {
                const f = k / (nSide - 1);
                const R = rMinA * Math.exp(f * logRatioA);
                const cx = POLE_X + side * R;
                for (let j = 0; j < circleSegs; j++) {
                    const a0 = (j / circleSegs) * Math.PI * 2.0;
                    const a1 = ((j + 1) / circleSegs) * Math.PI * 2.0;
                    pushSeg(
                        cx + R * Math.cos(a0), R * Math.sin(a0),
                        cx + R * Math.cos(a1), R * Math.sin(a1),
                        0.0, sideHint, 1.1
                    );
                }
            }
        }

        const nVert = 10;
        const rMinB = 0.46, rMaxB = 4.8;
        const logRatioB = Math.log(rMaxB / rMinB);
        for (let sign = -1; sign <= 1; sign += 2) {
            for (let m = 0; m < nVert; m++) {
                const f = m / (nVert - 1);
                const R = rMinB * Math.exp(f * logRatioB);
                const cy = sign * R;
                for (let j = 0; j < circleSegs; j++) {
                    const a0 = (j / circleSegs) * Math.PI * 2.0;
                    const a1 = ((j + 1) / circleSegs) * Math.PI * 2.0;
                    pushSeg(
                        POLE_X + R * Math.cos(a0), cy + R * Math.sin(a0),
                        POLE_X + R * Math.cos(a1), cy + R * Math.sin(a1),
                        0.0, -1.0, 1.05
                    );
                }
            }
        }

        // Dialled-back vertical golden reference spine (x = 0.0, 1.4px, alpha 0.30–0.45)
        const spineSegs = 140;
        const spineSpan = 5.4;
        for (let j = 0; j < spineSegs; j++) {
            const y0 = -spineSpan + (j / spineSegs) * (2.0 * spineSpan);
            const y1 = -spineSpan + ((j + 1) / spineSegs) * (2.0 * spineSpan);
            pushSeg(0.0, y0, 0.0, y1, 1.0, 1.0, 1.4);
        }

        // Central 3D zero spine along (0, 0, z) matching z = (t - uTrailHeadT) * 0.22 + 2.8 for t-window [0, 26]
        const zSpineSegs = 64;
        const zMin = -WINDOW_SPAN * 0.22 + 2.8 - 0.35; // ~ -3.27
        const zMax = 2.8 + 0.35;                       // ~ +3.15
        for (let j = 0; j < zSpineSegs; j++) {
            const z0 = zMin + (j / zSpineSegs) * (zMax - zMin);
            const z1 = zMin + ((j + 1) / zSpineSegs) * (zMax - zMin);
            pushSeg(z0, z1, j / zSpineSegs, (j + 1) / zSpineSegs, 4.0, 1.0, 1.4);
        }

        const geo = new THREE.InstancedBufferGeometry();
        geo.setAttribute("position", new THREE.Float32BufferAttribute([0, -1, 0, 0, 1, 0, 1, -1, 0, 1, 1, 0], 3));
        geo.setIndex([0, 1, 2, 2, 1, 3]);
        const instanceCount = segs.length / 4;
        geo.instanceCount = instanceCount;
        geo.setAttribute("aSeg", new THREE.InstancedBufferAttribute(new Float32Array(segs), 4));
        geo.setAttribute("aMeta", new THREE.InstancedBufferAttribute(new Float32Array(metas), 3));
        return { geo, instanceCount };
    }

    /* 2. Single Continuous 1,600-Segment Live Trail w(t) = ζ(½ + it) */
    function buildLiveTrailGeometry(THREE) {
        const segCount = 1600;
        const trailU = new Float32Array(segCount * 2);
        for (let j = 0; j < segCount; j++) {
            trailU[j * 2] = j / segCount;
            trailU[j * 2 + 1] = (j + 1) / segCount;
        }
        const geo = new THREE.InstancedBufferGeometry();
        geo.setAttribute("position", new THREE.Float32BufferAttribute([0, -1, 0, 0, 1, 0, 1, -1, 0, 1, 1, 0], 3));
        geo.setIndex([0, 1, 2, 2, 1, 3]);
        geo.instanceCount = segCount;
        geo.setAttribute("aTrailU", new THREE.InstancedBufferAttribute(trailU, 2));
        return { geo, segCount };
    }

    /* 3. Pinpoint Origin Glint + Live Tracer Head Glint + 12 3D-Helix Zero Nodes along (0, 0, z) */
    function buildGlintGeometry(THREE) {
        const geo = new THREE.InstancedBufferGeometry();
        geo.setAttribute("position", new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, -1, 1, 0, 1, 1, 0], 3));
        geo.setIndex([0, 1, 2, 2, 1, 3]);

        // 0: Origin (0,0) glint, 1: Live tracer head glint, 2..13: 12 zero nodes on 3D spine
        const count = 2 + ZETA_ZEROS.length;
        const data = new Float32Array(count * 3); // [kind (0=origin, 1=head, 2=zeroNode), gamma, index]
        data[0] = 0.0; data[1] = 0.0; data[2] = 0.0;
        data[3] = 1.0; data[4] = 0.0; data[5] = 1.0;
        for (let i = 0; i < ZETA_ZEROS.length; i++) {
            const b = (2 + i) * 3;
            data[b] = 2.0;
            data[b + 1] = ZETA_ZEROS[i];
            data[b + 2] = i;
        }
        geo.instanceCount = count;
        geo.setAttribute("aGlint", new THREE.InstancedBufferAttribute(data, 3));
        return geo;
    }

    const GLSL_ZETA_HALF = `
vec2 evalZetaHalf(float t) {
    vec2 eta = vec2(0.0);
    for (int k = 0; k < ${BORWEIN_N}; k++) {
        float lnK = uLogK[k];
        float mag = uBorwein[k] * exp(-0.5 * lnK);
        float ang = -t * lnK;
        eta += vec2(mag * cos(ang), mag * sin(ang));
    }
    const float SQRT2 = 1.41421356237;
    const float LN2 = 0.69314718056;
    float a2 = -t * LN2;
    vec2 D = vec2(1.0 - SQRT2 * cos(a2), -SQRT2 * sin(a2));
    float denom = max(dot(D, D), 1e-6);
    return vec2(eta.x * D.x + eta.y * D.y, eta.y * D.x - eta.x * D.y) / denom;
}
`;

    /* Shader 1: Quiet Structural Lattice + Soft 1.4px Vertical Spine + 3D Central Zero Spine */
    const VS_LATTICE = `
precision highp float;

attribute vec4 aSeg;
attribute vec3 aMeta;

uniform float uDepth3D;
uniform float uScale;
uniform vec2 uResolution;
uniform float uDpr;

varying float vCurveType;
varying float vSideHint;
varying vec2 vPos2;
varying float vRad;
varying float vPoleDist;
varying float vSpineU;
varying float vEdge;
varying float vValid;

void main() {
    float cType = aMeta.x;
    float sideHint = aMeta.y;
    float widthPx = aMeta.z;
    float worldUnit = uScale * 0.28;

    vec3 posA, posB;
    vec2 p2A = aSeg.xy, p2B = aSeg.zw;
    float uA = 0.5, uB = 0.5;

    if (cType > 3.5) {
        // Central 3D zero spine along (0, 0, z)
        if (uDepth3D <= 0.005) {
            gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
            vValid = 0.0;
            return;
        }
        posA = vec3(0.0, 0.0, aSeg.x * uDepth3D);
        posB = vec3(0.0, 0.0, aSeg.y * uDepth3D);
        p2A = vec2(0.0);
        p2B = vec2(0.0);
        uA = aSeg.z;
        uB = aSeg.w;
    } else if (cType > 2.5) {
        posA = vec3(aSeg.xy * worldUnit, -0.025);
        posB = vec3(aSeg.zw * worldUnit, -0.025);
    } else {
        float zOff = (cType > 0.5) ? 0.015 : 0.0;
        posA = vec3(aSeg.xy * worldUnit, zOff);
        posB = vec3(aSeg.zw * worldUnit, zOff);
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

    if (segLenPx < 1e-4 || segLenPx > uResolution.x * 0.65) {
        gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
        vValid = 0.0;
        return;
    }

    vec2 dirPx = deltaPx / segLenPx;
    vec2 perpPx = vec2(-dirPx.y, dirPx.x);

    float endSel = position.x;
    float side = position.y;
    vec4 clipP = mix(clipA, clipB, endSel);
    vec2 p2 = mix(p2A, p2B, endSel);

    float halfW = (widthPx * 0.5 + 0.65) * uDpr;
    vec2 offsetNdc = (perpPx * (side * halfW)) / halfRes;
    gl_Position = clipP + vec4(offsetNdc * clipP.w, 0.0, 0.0);

    vCurveType = cType;
    vSideHint = sideHint;
    vPos2 = p2;
    vRad = length(p2);
    vPoleDist = length(p2 - vec2(${POLE_X.toFixed(3)}, 0.0));
    vSpineU = mix(uA, uB, endSel);
    vEdge = side;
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
varying float vSideHint;
varying vec2 vPos2;
varying float vRad;
varying float vPoleDist;
varying float vSpineU;
varying float vEdge;
varying float vValid;

void main() {
    if (vValid < 0.5 || uOpacity <= 0.002) discard;

    float aaEdge = smoothstep(1.0, 0.22, abs(vEdge));
    float coreHalo = exp(-vEdge * vEdge * 4.0);
    float profile = aaEdge * (0.34 + 0.80 * coreHalo);
    if (profile <= 0.002) discard;

    // Spacecraft hull attenuation (~60% within 85px)
    float shipDim = 1.0;
    if (uShipScreenPos.z > 0.5) {
        vec2 fragCss = gl_FragCoord.xy / max(uDpr, 0.5);
        float distToShip = length(fragCss - uShipScreenPos.xy);
        shipDim = mix(0.40, 1.0, smoothstep(25.0, 85.0, distToShip));
    }

    // 1. Central 3D zero spine along (0, 0, z)
    if (vCurveType > 3.5) {
        float endFade = smoothstep(0.0, 0.10, vSpineU) * smoothstep(1.0, 0.90, vSpineU);
        float alpha = 0.52 * uDepth3D * endFade * profile * shipDim * uOpacity;
        if (alpha <= 0.002) discard;
        vec3 col = vec3(0.32, 0.86, 1.00);
        gl_FragColor = vec4(col * alpha, alpha);
        return;
    }

    // 2. Whisper-thin rectilinear background grid
    if (vCurveType > 2.5) {
        float gFade = 1.0 - smoothstep(3.8, 7.2, vRad);
        float baseA = (vSideHint > 0.5 ? 0.075 : 0.055) * mix(1.0, 0.65, uDepth3D);
        float alpha = baseA * gFade * profile * shipDim * uOpacity;
        if (alpha <= 0.002) discard;
        gl_FragColor = vec4(vec3(0.30, 0.44, 0.66) * alpha, alpha);
        return;
    }

    // 3. Dialled-back 1.4px vertical golden reference spine (alpha 0.30–0.45, sub-bloom)
    if (vCurveType > 0.5) {
        float yFade = 1.0 - smoothstep(3.4, 5.3, abs(vPos2.y));
        float alpha = 0.38 * mix(1.0, 0.45, uDepth3D) * yFade * profile * uMorph * shipDim * uOpacity;
        if (alpha <= 0.002) discard;
        vec3 col = vec3(0.84, 0.66, 0.32);
        gl_FragColor = vec4(col * alpha, alpha);
        return;
    }

    // 4. Quiet structural conformal lattice (alpha 0.28 near core -> 0.06 outer, fades gently in 3D helix mode)
    float eyeMask = smoothstep(${EYE_RAD.toFixed(3)}, ${(EYE_RAD + 0.055).toFixed(3)}, vPoleDist);
    float radFade = 1.0 - smoothstep(4.6, 9.6, vRad);
    float mask = eyeMask * radFade;
    if (mask <= 0.002) discard;

    vec3 cyanCol = vec3(0.118, 0.784, 1.000);
    vec3 goldCol = vec3(0.902, 0.659, 0.298);
    float sideT = (vSideHint < -0.5) ? smoothstep(-0.08, 0.08, vPos2.x) : vSideHint;
    vec3 col = mix(cyanCol, goldCol, sideT);

    float coreSoft = clamp((vPoleDist - ${EYE_RAD.toFixed(3)}) * 1.15, 0.42, 1.0);
    col = (col * 0.62) / (1.0 + col * 0.50);
    col = min(col, vec3(0.48));

    float innerFocus = exp(-vRad * vRad * 0.18);
    float baseAlpha = mix(0.06, 0.28, innerFocus) * coreSoft;
    float alpha = clamp(baseAlpha * mix(1.0, 0.45, uDepth3D) * mask * profile * uMorph * shipDim * uOpacity, 0.0, 0.28);
    gl_FragColor = vec4(col * alpha, alpha);
}
`;

    /* Shader 1b: Origin (0,0) Astrolabe Crosshair (|w| = 0.5, 1.0, 2.0 + ticks) & Subtle Core Atmospheric Glow */
    const VS_ASTROLABE = `
precision highp float;

uniform float uScale;
varying vec2 vLocal;

void main() {
    float worldUnit = uScale * 0.28 * 1.25;
    vLocal = position.xy; // complex w-plane units matching live trail
    vec3 localPos = vec3(position.xy * worldUnit, -0.01);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(localPos, 1.0);
}
`;

    const FS_ASTROLABE = `
precision highp float;

uniform float uMorph;
uniform float uDepth3D;
uniform float uOpacity;
uniform float uScale;
uniform vec2 uResolution;
uniform float uDpr;
uniform vec3 uShipScreenPos;

varying vec2 vLocal;

void main() {
    if (uOpacity <= 0.002) discard;

    vec2 p = vLocal;
    float r = length(p);
    float outerVig = 1.0 - smoothstep(2.6, 4.8, r);
    if (outerVig <= 0.002) discard;

    float shipDim = 1.0;
    if (uShipScreenPos.z > 0.5) {
        vec2 fragCss = gl_FragCoord.xy / max(uDpr, 0.5);
        float distToShip = length(fragCss - uShipScreenPos.xy);
        shipDim = mix(0.40, 1.0, smoothstep(25.0, 85.0, distToShip));
    }

    // 1. Whisper-thin radially vignetted core glow (alpha 0.07, cyan-sapphire at (0,0), warm amber at (1,0))
    float gOrig = exp(-dot(p, p) * 0.55);
    vec2 dpPole = p - vec2(1.0, 0.0);
    float gPole = exp(-dot(dpPole, dpPole) * 0.55);
    vec3 glowCol = vec3(0.08, 0.52, 0.88) * gOrig + vec3(0.92, 0.58, 0.22) * gPole;
    float glowAlpha = 0.07 * max(gOrig, gPole) * outerVig * mix(1.0, 0.45, uDepth3D);

    // 2. Precision Astrolabe Reticle centred at (0, 0): 3 concentric magnitude rings (|w| = 0.5, 1.0, 2.0) + orthogonal ticks
    float pxPerLocal = max(20.0, (uResolution.y / max(uDpr, 0.5)) * 0.145 * (uScale * 0.28 * 1.25));
    float lw = 0.72 / pxPerLocal;

    float r05 = 1.0 - smoothstep(lw * 0.4, lw * 2.0, abs(r - 0.5));
    float r10 = 1.0 - smoothstep(lw * 0.4, lw * 2.0, abs(r - 1.0));
    float r20 = 1.0 - smoothstep(lw * 0.4, lw * 2.0, abs(r - 2.0));
    float rings = max(r05, max(r10, r20));

    // Orthogonal crosshair hairlines & crisp radial tick marks at |w| = 0.5, 1.0, 2.0
    float onX = 1.0 - smoothstep(lw * 0.4, lw * 1.8, abs(p.y));
    float onY = 1.0 - smoothstep(lw * 0.4, lw * 1.8, abs(p.x));
    float axisLine = max(onX, onY) * smoothstep(0.08, 0.20, r) * (1.0 - smoothstep(2.1, 2.6, r)) * 0.55;

    float tickZone = max(
        1.0 - smoothstep(0.03, 0.06, abs(r - 0.5)),
        max(1.0 - smoothstep(0.035, 0.07, abs(r - 1.0)), 1.0 - smoothstep(0.04, 0.08, abs(r - 2.0)))
    );
    float ticks = max(onX, onY) * tickZone;
    float astrolabe = clamp(max(rings, max(axisLine, ticks)), 0.0, 1.0);
    float astroAlpha = astrolabe * 0.14 * outerVig * mix(1.0, 0.55, uDepth3D);

    vec3 rgb = glowCol * glowAlpha + vec3(0.62, 0.84, 0.98) * astroAlpha;
    float alpha = clamp((glowAlpha + astroAlpha) * uMorph * shipDim * uOpacity, 0.0, 0.24);
    if (alpha <= 0.002) discard;

    gl_FragColor = vec4(rgb * uMorph * shipDim * uOpacity, alpha);
}
`;

    /* Shader 2: Single Continuous 1,600-Segment Live Trail w(t) = ζ(½ + it) + 3D Helix Uncoil */
    const VS_TRAIL = `
precision highp float;

attribute vec2 aTrailU; // (u0, u1) in [0, 1], u=1 is live head, u=0 is fading tail

uniform float uTrailHeadT;
uniform float uWindowSpan;
uniform float uMorph;
uniform float uDepth3D;
uniform float uScale;
uniform float uIsAura;
uniform vec2 uResolution;
uniform float uDpr;
uniform float uBorwein[${BORWEIN_N}];
uniform float uLogK[${BORWEIN_N}];

varying float vU;
varying float vMag;
varying float vEdge;
varying float vValid;

${GLSL_ZETA_HALF}

vec3 evalTrailPoint(float u, out float outMag) {
    float t = uTrailHeadT - (1.0 - u) * uWindowSpan;
    vec2 w = evalZetaHalf(t);
    outMag = length(w);
    float worldUnit = uScale * 0.28 * 1.25; // Prominent, spacious spiral scale
    float zUncoil = ((t - uTrailHeadT) * 0.22 + 2.8) * uDepth3D * uMorph;
    float zBias = (uIsAura > 0.5) ? 0.026 : 0.032;
    return vec3(w * worldUnit, zUncoil + zBias);
}

void main() {
    float magA, magB;
    vec3 posA = evalTrailPoint(aTrailU.x, magA);
    vec3 posB = evalTrailPoint(aTrailU.y, magB);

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

    // Dual-layer width: 16px soft optical aura pass underneath vs crisp ~3.0px core + teardrop flare head
    float widthPx;
    if (uIsAura > 0.5) {
        widthPx = mix(3.2, 16.0, pow(u, 1.15));
    } else {
        float bodyW = mix(0.6, 3.1, pow(u, 1.35));
        float headFlare = smoothstep(0.945, 0.992, u) * smoothstep(1.0, 0.993, u);
        widthPx = bodyW + 2.4 * headFlare;
    }

    float halfW = (widthPx * 0.5 + (uIsAura > 0.5 ? 1.2 : 0.90)) * uDpr;
    vec2 offsetNdc = (perpPx * (side * halfW)) / halfRes;
    gl_Position = clipP + vec4(offsetNdc * clipP.w, 0.0, 0.0);

    vU = u;
    vMag = mix(magA, magB, endSel);
    vEdge = side;
    vValid = 1.0;
}
`;

    const FS_TRAIL = `
precision highp float;

uniform float uMorph;
uniform float uLoopFade;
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

    // Spacecraft hull attenuation (~60% within 85px)
    float shipDim = 1.0;
    if (uShipScreenPos.z > 0.5) {
        vec2 fragCss = gl_FragCoord.xy / max(uDpr, 0.5);
        float distToShip = length(fragCss - uShipScreenPos.xy);
        shipDim = mix(0.40, 1.0, smoothstep(25.0, 85.0, distToShip));
    }

    float tailEnv = pow(clamp(vU, 0.0, 1.0), 2.3);
    float thresh = max(0.8, uBloomThreshold);

    // Magnitude-driven bipolar colour: Electric Cyan (#00E5FF) near (0,0) -> Solar Amber-Gold (#FFB830) outer loops
    vec3 electricCyan = vec3(0.00, 0.90, 1.00);
    vec3 solarGold    = vec3(1.00, 0.72, 0.19);
    float magT = smoothstep(0.16, 1.22, vMag);
    vec3 baseHue = mix(electricCyan, solarGold, magT);

    // Pass A: Wider 16px soft optical plasma aura (alpha 0.15, exp(-vEdge^2 * 2.2), additive)
    if (uIsAura > 0.5) {
        float auraFalloff = exp(-vEdge * vEdge * 2.2) * smoothstep(1.0, 0.05, abs(vEdge));
        float alpha = 0.15 * tailEnv * auraFalloff * uMorph * uLoopFade * shipDim * uOpacity;
        if (alpha <= 0.001) discard;
        vec3 auraCol = mix(baseHue * 0.85, vec3(1.10, 0.96, 0.62), smoothstep(0.92, 1.0, vU));
        gl_FragColor = vec4(auraCol * alpha, alpha);
        return;
    }

    // Pass B: Razor-sharp ~3.0px core ribbon + incandescent teardrop flare head (~1.70 linear)
    float aaEdge = smoothstep(1.0, 0.18, abs(vEdge));
    float gauss = exp(-vEdge * vEdge * 3.2);
    float hotCore = exp(-vEdge * vEdge * 8.5);
    float profile = aaEdge * (0.24 + 0.88 * gauss);
    if (profile <= 0.002) discard;

    vec3 bodyCol = baseHue * 0.90;
    float headZone = smoothstep(0.955, 1.0, vU);
    float zeroFlash = exp(-vMag * vMag * 12.0) * uOriginFlash;
    vec3 headCol = mix(vec3(1.52, 1.34, 0.84), vec3(1.74, 1.68, 1.48), hotCore) * thresh;
    vec3 col = mix(bodyCol, headCol, headZone);
    col += vec3(0.42, 1.28, 1.48) * zeroFlash * 0.55 * thresh;

    float alpha = clamp((0.92 * tailEnv + 0.28 * headZone) * profile * uMorph * uLoopFade * shipDim * uOpacity, 0.0, 1.0);
    if (alpha <= 0.002) discard;

    gl_FragColor = vec4(col * alpha, alpha);
}
`;

    /* Shader 3: Crisp 1.6px Expanding Electric-Cyan Sonar Ring at (0, 0) */
    const VS_SONAR = `
precision highp float;

uniform float uDepth3D;
uniform float uMorph;
uniform float uScale;

varying vec2 vLocal;

void main() {
    float worldUnit = uScale * 0.28 * 1.25;
    vLocal = position.xy; // [-4.0, +4.0]^2
    float zFront = 2.8 * uDepth3D * uMorph + 0.036;
    vec3 localPos = vec3(position.xy * worldUnit, zFront);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(localPos, 1.0);
}
`;

    const FS_SONAR = `
precision highp float;

uniform float uSonarT;
uniform float uBloomThreshold;
uniform float uOpacity;
uniform float uScale;
uniform vec2 uResolution;
uniform float uDpr;

varying vec2 vLocal;

void main() {
    if (uSonarT <= 0.0 || uSonarT >= 1.0 || uOpacity <= 0.002) discard;

    float r = length(vLocal);
    // Smooth ease-out expansion from r = 0.04 to r = 3.25
    float ease = 1.0 - pow(1.0 - uSonarT, 2.3);
    float ringR = mix(0.04, 3.25, ease);

    // Compute exact ~1.4px screen-space ring half-width using world->pixel ratio
    float pxPerLocal = max(20.0, (uResolution.y / max(uDpr, 0.5)) * 0.145 * (uScale * 0.28 * 1.25));
    float halfThick = (0.72 / pxPerLocal);
    float dist = abs(r - ringR);
    float ring = 1.0 - smoothstep(halfThick * 0.35, halfThick * 2.1, dist);
    if (ring <= 0.003) discard;

    float fade = smoothstep(0.0, 0.05, uSonarT) * pow(1.0 - uSonarT, 1.45);
    float thresh = max(0.8, uBloomThreshold);
    vec3 cyanCol = vec3(0.10, 1.28, 1.48) * thresh;
    float alpha = clamp(ring * fade * 0.92 * uOpacity, 0.0, 1.0);
    gl_FragColor = vec4(cyanCol * alpha, alpha);
}
`;

    /* Shader 4: Pinpoint Origin Glint, Live Tracer Head Glint, and 3D Helix Zero Nodes along (0, 0, z) */
    const VS_GLINT = `
precision highp float;

attribute vec3 aGlint; // (kind: 0=origin, 1=head, 2=zeroNode; gamma; index)

uniform float uTrailHeadT;
uniform float uWindowSpan;
uniform float uMorph;
uniform float uDepth3D;
uniform float uScale;
uniform float uOriginFlash;
uniform float uLoopFade;
uniform float uBorwein[${BORWEIN_N}];
uniform float uLogK[${BORWEIN_N}];

varying vec2 vUv;
varying float vIntensity;
varying float vKind;

${GLSL_ZETA_HALF}

void main() {
    float kind = aGlint.x;
    float gamma = aGlint.y;
    float worldUnit = uScale * 0.28 * 1.25;

    vec3 centerLocal = vec3(0.0);
    float radWorld = 0.0;
    float intensity = 0.0;

    if (kind < 0.5) {
        // Origin (0, 0) pinpoint glint: subtle at rest, +0.4 bloom boost over 0.45s on zero crossing
        centerLocal = vec3(0.0, 0.0, 2.8 * uDepth3D * uMorph + 0.044);
        radWorld = 0.115 * (1.0 + 0.32 * uOriginFlash);
        intensity = 0.95 + 0.55 * uOriginFlash;
    } else if (kind < 1.5) {
        // Live incandescent tracer head pinpoint core
        vec2 wHead = evalZetaHalf(uTrailHeadT);
        centerLocal = vec3(wHead * worldUnit, 2.8 * uDepth3D * uMorph + 0.048);
        radWorld = 0.115;
        intensity = 1.65 * uLoopFade;
    } else {
        // 3D Helix zero nodes threading through central (0, 0, z) spine when inside active window
        float inWin = step(uTrailHeadT - uWindowSpan, gamma) * step(gamma, uTrailHeadT);
        if (uDepth3D <= 0.02 || inWin < 0.5) {
            gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
            vUv = vec2(2.0);
            vIntensity = 0.0;
            vKind = kind;
            return;
        }
        float uAge = clamp((gamma - (uTrailHeadT - uWindowSpan)) / uWindowSpan, 0.0, 1.0);
        float zNode = ((gamma - uTrailHeadT) * 0.22 + 2.8) * uDepth3D * uMorph;
        centerLocal = vec3(0.0, 0.0, zNode + 0.042);
        radWorld = min(0.12, 0.075 + 0.042 * uAge);
        intensity = (0.85 + 0.55 * pow(uAge, 1.4)) * uDepth3D;
    }

    vec4 mvCenter = modelViewMatrix * vec4(centerLocal, 1.0);
    mvCenter.xy += position.xy * radWorld;
    gl_Position = projectionMatrix * mvCenter;

    vUv = position.xy;
    vIntensity = intensity;
    vKind = kind;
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
    if (r > 1.0 || vIntensity <= 0.002 || uOpacity <= 0.002) discard;

    float core = exp(-r * r * 34.0);
    float spikeH = exp(-abs(vUv.y) * 20.0) * exp(-abs(vUv.x) * 3.4);
    float spikeV = exp(-abs(vUv.x) * 20.0) * exp(-abs(vUv.y) * 3.4);
    float star = core + 0.55 * (spikeH + spikeV) * (1.0 - r);
    if (star <= 0.004) discard;

    float thresh = max(0.8, uBloomThreshold);
    vec3 col;
    if (vKind > 1.5) {
        // 3D helix cyan zero node
        col = mix(vec3(0.00, 0.90, 1.00), vec3(1.18, 1.54, 1.65), core) * thresh;
    } else if (vKind > 0.5) {
        // White-gold live tracer head core
        col = mix(vec3(1.48, 1.24, 0.58), vec3(1.72, 1.66, 1.46), core) * thresh;
    } else {
        // Origin pinpoint glint (cyan-white core)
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
            this.trailMat = null;
            this.trailMesh = null;

            this.sonarGeo = null;
            this.sonarMat = null;
            this.sonarMesh = null;

            this.glintGeo = null;
            this.glintMat = null;
            this.glintMesh = null;

            this._unfoldElapsed = 0.0;
            this._trailHeadT = TRAIL_START_T;
            this._lastZeroIdx = 0;
            this._sonarT = 1.0;
            this._originFlashAge = 1.0;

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

            // Zero background plane / fog — strictly inherits Layer 0 StarfieldBackdrop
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

            // 1. Quiet structural lattice + 1.4px golden spine + 3D central (0,0,z) zero spine
            const builtLat = buildLatticeGeometry(THREE);
            this.latticeGeo = builtLat.geo;
            this.latticeMat = new THREE.ShaderMaterial({
                vertexShader: VS_LATTICE,
                fragmentShader: FS_LATTICE,
                uniforms: {
                    uMorph: { value: 0.0 },
                    uDepth3D: { value: 0.0 },
                    uScale: { value: this._scale },
                    uResolution: { value: resVec },
                    uDpr: { value: dpr },
                    uShipScreenPos: { value: this._shipPosUniform },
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

            // 2. Single continuous 1,600-segment live trail w(t) = ζ(½ + it)
            const builtTrail = buildLiveTrailGeometry(THREE);
            this.trailGeo = builtTrail.geo;
            this.trailMat = new THREE.ShaderMaterial({
                vertexShader: VS_TRAIL,
                fragmentShader: FS_TRAIL,
                uniforms: {
                    uTrailHeadT: { value: this._trailHeadT },
                    uWindowSpan: { value: WINDOW_SPAN },
                    uMorph: { value: 0.0 },
                    uLoopFade: { value: 1.0 },
                    uOriginFlash: { value: 0.0 },
                    uDepth3D: { value: 0.0 },
                    uScale: { value: this._scale },
                    uResolution: { value: resVec },
                    uDpr: { value: dpr },
                    uShipScreenPos: { value: this._shipPosUniform },
                    uBorwein: { value: BORWEIN.weights },
                    uLogK: { value: BORWEIN.logK },
                    uBloomThreshold: { value: this._bloomThreshold },
                    uOpacity: { value: 1.0 }
                },
                transparent: true,
                depthWrite: false,
                depthTest: false,
                side: THREE.DoubleSide,
                blending: THREE.AdditiveBlending
            });
            this.trailMesh = new THREE.Mesh(this.trailGeo, this.trailMat);
            this.trailMesh.frustumCulled = false;
            this.trailMesh.renderOrder = 2;
            this.spinGroup.add(this.trailMesh);

            // 3. Crisp 1.6px expanding electric-cyan sonar ring at (0, 0)
            this.sonarGeo = new THREE.PlaneGeometry(8.0, 8.0, 1, 1);
            this.sonarMat = new THREE.ShaderMaterial({
                vertexShader: VS_SONAR,
                fragmentShader: FS_SONAR,
                uniforms: {
                    uSonarT: { value: 1.0 },
                    uDepth3D: { value: 0.0 },
                    uMorph: { value: 0.0 },
                    uScale: { value: this._scale },
                    uResolution: { value: resVec },
                    uDpr: { value: dpr },
                    uBloomThreshold: { value: this._bloomThreshold },
                    uOpacity: { value: 1.0 }
                },
                transparent: true,
                depthWrite: false,
                depthTest: false,
                side: THREE.DoubleSide,
                blending: THREE.AdditiveBlending
            });
            this.sonarMesh = new THREE.Mesh(this.sonarGeo, this.sonarMat);
            this.sonarMesh.frustumCulled = false;
            this.sonarMesh.renderOrder = 3;
            this.spinGroup.add(this.sonarMesh);

            // 4. Pinpoint origin glint + live tracer head + 12 3D-helix zero nodes
            this.glintGeo = buildGlintGeometry(THREE);
            this.glintMat = new THREE.ShaderMaterial({
                vertexShader: VS_GLINT,
                fragmentShader: FS_GLINT,
                uniforms: {
                    uTrailHeadT: { value: this._trailHeadT },
                    uWindowSpan: { value: WINDOW_SPAN },
                    uMorph: { value: 0.0 },
                    uDepth3D: { value: 0.0 },
                    uScale: { value: this._scale },
                    uOriginFlash: { value: 0.0 },
                    uLoopFade: { value: 1.0 },
                    uBorwein: { value: BORWEIN.weights },
                    uLogK: { value: BORWEIN.logK },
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

            this._syncSimTag();
            this._initialized = true;
        }

        _formatSimTag() {
            const gz = ZETA_ZEROS[this._lastZeroIdx].toFixed(4);
            return this._target3D > 0.5
                ? `3D Helix · ζ(½ + ${gz}i) = 0 · Click for 2D spiral`
                : `ζ(½ + ${gz}i) = 0 · Click for 3D helix`;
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
            if (this.sonarMat) {
                this.sonarMat.uniforms.uScale.value = this._scale;
                this.sonarMat.uniforms.uDpr.value = effDpr;
            }
            if (this.glintMat) {
                this.glintMat.uniforms.uScale.value = this._scale;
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

            // 2. Perpetual live trail head advance (~1.35 units/sec) & zero-crossing detection
            const prevT = this._trailHeadT;
            this._trailHeadT += stepDt * TRAIL_SPEED * motion;
            if (this._trailHeadT >= TRAIL_MAX_T) {
                this._trailHeadT = TRAIL_START_T;
            }
            // Seamless fade-out/in only at the very end of the 35s cycle (zero visual pop)
            const loopFade = Math.min(
                Math.min(1.0, (this._trailHeadT - TRAIL_START_T) / 1.2 + 0.25),
                Math.min(1.0, (TRAIL_MAX_T - this._trailHeadT) / 1.4)
            );

            for (let i = 0; i < ZETA_ZEROS.length; i++) {
                const gz = ZETA_ZEROS[i];
                if (prevT < gz && this._trailHeadT >= gz) {
                    this._lastZeroIdx = i;
                    this._sonarT = 0.0;
                    this._originFlashAge = 0.0;
                    break;
                }
            }

            if (this._sonarT < 1.0) {
                this._sonarT = Math.min(1.0, this._sonarT + stepDt / SONAR_DURATION);
            }
            if (this._originFlashAge < ORIGIN_FLASH_DURATION) {
                this._originFlashAge = Math.min(ORIGIN_FLASH_DURATION, this._originFlashAge + stepDt);
            }
            const originFlash = this._originFlashAge < ORIGIN_FLASH_DURATION
                ? Math.exp(-this._originFlashAge / 0.14)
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

            // 4. Desktop right-centre framing & oblique ~52° 3D helix pitch/orbit
            const isNarrow = Boolean(st.isMobile || this._isNarrow);
            const targetX = isNarrow ? 0.0 : 1.75;
            const targetY = -0.35 * d3;
            this._posX += (targetX - this._posX) * Math.min(1.0, stepDt * 8.0);
            this._posY += (targetY - this._posY) * Math.min(1.0, stepDt * 8.0);

            const px = typeof st.pointerX === "number" ? st.pointerX : 0.0;
            const py = typeof st.pointerY === "number" ? st.pointerY : 0.0;
            const ingScale = typeof st.ingressScale === "number" ? st.ingressScale : 1.0;
            const ingZ = typeof st.ingressZ === "number" ? st.ingressZ : 0.0;
            const baseZ = (isNarrow ? -2.8 : -2.2) - 1.35 * d3;

            this.rootGroup.position.set(this._posX, this._posY, baseZ + ingZ);
            this.rootGroup.scale.setScalar(ingScale * (1.0 - 0.10 * d3));

            // -0.908 rad ≈ -52° oblique analytical angle with gentle orbital yaw in 3D mode
            this.rootGroup.rotation.x = -0.908 * d3 - py * 0.14;
            this.rootGroup.rotation.y = (0.36 + 0.22 * Math.sin(this._orbitAngle)) * d3 + px * 0.20;
            this.rootGroup.rotation.z = 0.0;
            this.spinGroup.rotation.z = 0.0;

            // 5. Spacecraft hull 85px attenuation uniform
            const ship = st.shipScreenPos;
            if (ship && ship.active && Number.isFinite(ship.x) && Number.isFinite(ship.y)) {
                const vpH = (typeof window !== "undefined" && window.innerHeight) ? window.innerHeight : this._vpHeight;
                this._shipPosUniform.set(ship.x, vpH - ship.y, 1.0);
            } else {
                this._shipPosUniform.set(0.0, 0.0, 0.0);
            }

            this._syncSimTag();

            // 6. Push uniforms synchronously
            const opacity = typeof st.ingressOpacity === "number" ? st.ingressOpacity : 1.0;

            const uLat = this.latticeMat.uniforms;
            uLat.uMorph.value = morph;
            uLat.uDepth3D.value = d3;
            uLat.uOpacity.value = opacity;

            const uTr = this.trailMat.uniforms;
            uTr.uTrailHeadT.value = this._trailHeadT;
            uTr.uMorph.value = morph;
            uTr.uLoopFade.value = loopFade;
            uTr.uOriginFlash.value = originFlash;
            uTr.uDepth3D.value = d3;
            uTr.uOpacity.value = opacity;

            const uSon = this.sonarMat.uniforms;
            uSon.uSonarT.value = this._sonarT;
            uSon.uDepth3D.value = d3;
            uSon.uMorph.value = morph;
            uSon.uOpacity.value = opacity;

            const uGl = this.glintMat.uniforms;
            uGl.uTrailHeadT.value = this._trailHeadT;
            uGl.uMorph.value = morph;
            uGl.uDepth3D.value = d3;
            uGl.uOriginFlash.value = originFlash;
            uGl.uLoopFade.value = loopFade;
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
            if (this.trailMat) { this.trailMat.dispose(); this.trailMat = null; }
            if (this.sonarGeo) { this.sonarGeo.dispose(); this.sonarGeo = null; }
            if (this.sonarMat) { this.sonarMat.dispose(); this.sonarMat = null; }
            if (this.glintGeo) { this.glintGeo.dispose(); this.glintGeo = null; }
            if (this.glintMat) { this.glintMat.dispose(); this.glintMat = null; }
            this.latticeMesh = null;
            this.trailMesh = null;
            this.sonarMesh = null;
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
        module.exports = { RiemannZetaStage, ZETA_ZEROS, BORWEIN, evalZetaHalfCPU, computeScale };
    }
}(typeof self !== "undefined" ? self : this));
