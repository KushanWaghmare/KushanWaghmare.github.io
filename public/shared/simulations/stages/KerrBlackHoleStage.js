/* Real-Time Relativistic Kerr Black Hole Raymarcher (shared/simulations/stages/KerrBlackHoleStage.js).
   - Registered on STAGE_MANAGER as "hub:domain-physics".
   - Full-viewport adaptive Kerr geodesic raymarcher (zero quad-edge clipping):
     * Hybrid 3D volumetric Gargantua accretion disc (razor-bright turbulent shearing inner filaments
       flaring into soft 3D volumetric plasma and dark dust lanes via 512x512 seamless RGBA noise).
     * Balanced cinematic relativistic Doppler beaming (incandescent white-gold approaching limb to
       molten amber/burnt-copper receding limb) that visibly relaxes during the Extremal Kerr (0.998M)
       <-> Schwarzschild (0.000M) morph.
     * Authentic convex Kerr D-shaped shadow asymmetry, razor-thin HDR golden photon ring, pure abyssal
       pitch-black shadow, true gravitational lensing of cubemap-grid deep-space stars (Einstein ring),
       and crisp multi-scale warm optical glow against velvety deep space.
     * Adaptive desktop/mobile fidelity targeting smooth 60 fps.
   - < 200ms click morphs spin a between 0.998M (Extremal Kerr) and 0.000M (Schwarzschild) over 1.1s. */

(function (root) {
    "use strict";

    const MORPH_DURATION = 1.1;
    const UNFOLD_DURATION = 1.2;
    const EXTREMAL_SPIN = 0.998;
    const BASE_INCLINATION_DEG = 10.5;
    const EDGE_ON_INCLINATION_DEG = 3.5;
    const BASE_ROLL_DEG = -6.0;
    const CAM_DIST = 26.0;
    const BASE_FOV_DESKTOP = 0.355;
    const BASE_FOV_MOBILE = 0.47;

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
        const base = Math.min(h * 0.00106, 1.0);
        return isNarrow ? Math.max(0.68, base * 0.82) : Math.max(0.84, base);
    }

    /* Fast integer bitwise 2D periodic hash for 512x512 seamless multi-channel FBM texture */
    function hash2DInt(ix, iy, seed) {
        let n = Math.imul(ix, 374761393) + Math.imul(iy, 668265263) + Math.imul(seed, 1442695041);
        n = (n ^ (n >>> 13)) | 0;
        n = Math.imul(n, 1274126177);
        return ((n ^ (n >>> 16)) >>> 0) * (1.0 / 4294967296.0);
    }

    function periodicValueNoise(u, v, px, py, seed) {
        const x = u * px;
        const y = v * py;
        const ix0 = Math.floor(x) % px;
        const iy0 = Math.floor(y) % py;
        const ix1 = (ix0 + 1) % px;
        const iy1 = (iy0 + 1) % py;
        const fx = x - Math.floor(x);
        const fy = y - Math.floor(y);
        const ux = fx * fx * (3.0 - 2.0 * fx);
        const uy = fy * fy * (3.0 - 2.0 * fy);
        const a = hash2DInt(ix0, iy0, seed);
        const b = hash2DInt(ix1, iy0, seed);
        const c = hash2DInt(ix0, iy1, seed);
        const d = hash2DInt(ix1, iy1, seed);
        const nx0 = a + (b - a) * ux;
        const nx1 = c + (d - c) * ux;
        return nx0 + (nx1 - nx0) * uy;
    }

    function tileableFbmAniso(u, v, basePx, basePy, octaves, seed, ridged) {
        let sum = 0.0;
        let amp = 0.5;
        let norm = 0.0;
        let px = basePx;
        let py = basePy;
        for (let o = 0; o < octaves; o++) {
            let val = periodicValueNoise(u, v, px, py, seed + o * 31);
            if (ridged) {
                val = 1.0 - Math.abs(val * 2.0 - 1.0);
                val = val * val;
            }
            sum += amp * val;
            norm += amp;
            amp *= 0.5;
            px <<= 1;
            py <<= 1;
        }
        return sum / norm;
    }

    function buildSeamlessNoiseTexture(THREE) {
        const size = 512;
        const data = new Uint8Array(size * size * 4);
        const inv = 1.0 / size;
        for (let y = 0; y < size; y++) {
            const v = y * inv;
            for (let x = 0; x < size; x++) {
                const u = x * inv;
                const idx = (y * size + x) * 4;
                // R: Billowing turbulent plasma clouds (5 octaves)
                data[idx] = Math.round(tileableFbmAniso(u, v, 6, 6, 5, 11, false) * 255);
                // G: Domain-warp turbulence & dark dust rifts
                data[idx + 1] = Math.round(tileableFbmAniso(u, v, 10, 8, 5, 47, false) * 255);
                // B: Ridged fiery Keplerian plasma filaments (high radial frequency, sheared azimuth)
                data[idx + 2] = Math.round(tileableFbmAniso(u, v, 20, 4, 5, 97, true) * 255);
                // A: Ultra-fine incandescent streaks & micro-wisps
                data[idx + 3] = Math.round(tileableFbmAniso(u, v, 36, 6, 4, 163, true) * 255);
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

    const VS_FULLSCREEN = `
precision highp float;

varying vec2 vNdc;

void main() {
    vNdc = position.xy;
    gl_Position = vec4(position.xy, 0.0, 1.0);
}
`;

    /* Full-Viewport Relativistic Kerr Geodesic Raymarcher (Gargantua Hybrid Volumetric Disc + Lensed Starfield) */
    const FS_KERR = `
precision highp float;

uniform float uTime;
uniform float uSpin;
uniform float uRPlus;
uniform float uRIsco;
uniform float uMorph;
uniform float uOpacity;
uniform float uDpr;
uniform float uQuality;
uniform vec2 uCenterNdc;
uniform vec3 uShipScreenPos;
uniform vec3 uCamPos;
uniform vec3 uCamRight;
uniform vec3 uCamUp;
uniform vec3 uCamFwd;
uniform float uFovScale;
uniform float uAspect;
uniform sampler2D uNoiseTex;

varying vec2 vNdc;

const float INV_2PI = 0.15915494309;

// 2D hash for crisp cubemap-face starfield
vec3 hash23(vec2 p, float faceId) {
    vec3 p3 = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973) + faceId * 0.1731);
    p3 += dot(p3, p3.yzx + 33.33);
    return fract((p3.xxy + p3.yzz) * p3.zyx);
}

// Project unit direction onto seamless 6-face cubemap coordinates (zero polar pinching or 3D slicing)
vec3 dirToCubeUv(vec3 d) {
    vec3 ad = abs(d);
    vec2 uv;
    float face;
    if (ad.x >= ad.y && ad.x >= ad.z) {
        uv = d.yz / ad.x;
        face = d.x > 0.0 ? 0.0 : 1.0;
    } else if (ad.y >= ad.x && ad.y >= ad.z) {
        uv = d.xz / ad.y;
        face = d.y > 0.0 ? 2.0 : 3.0;
    } else {
        uv = d.xy / ad.z;
        face = d.z > 0.0 ? 4.0 : 5.0;
    }
    return vec3(uv, face);
}

// Single crisp pinpoint star tier on cubemap face
vec3 starCubeLayer(vec2 uv, float faceId, float scale, float threshold, float brightness, float bendMag) {
    vec2 g = uv * scale;
    vec2 cell = floor(g);
    vec2 f = fract(g) - 0.5;
    vec3 rnd = hash23(cell, faceId);
    if (rnd.x < threshold) return vec3(0.0);

    vec2 offset = (rnd.yz - 0.5) * 0.66;
    float dist = length(f - offset);
    float radius = mix(0.030, 0.056, fract(rnd.x * 29.3));
    float core = exp(-(dist * dist) / (radius * radius));
    float halo = exp(-(dist * dist) / (radius * radius * 5.8)) * 0.16;
    float mag = pow(fract(rnd.y * 41.7 + rnd.z * 13.1), 1.85) * brightness;
    float lum = (core + halo) * mag * bendMag;

    float temp = fract(rnd.z * 53.7);
    vec3 warmStar = vec3(1.00, 0.82, 0.58);
    vec3 whiteStar = vec3(0.97, 0.98, 1.00);
    vec3 coolStar = vec3(0.74, 0.86, 1.00);
    vec3 tint = temp < 0.48
        ? mix(warmStar, whiteStar, temp / 0.48)
        : mix(whiteStar, coolStar, (temp - 0.48) / 0.52);

    return tint * lum;
}

// Gravitationally lensed deep-space starfield (genuine Einstein-ring star arcs around silhouette)
vec3 evalLensedBackground(vec3 dir, float totalBend) {
    float ca = 0.92, sa = 0.39;
    vec3 d = vec3(dir.x * ca - dir.z * sa, dir.y, dir.x * sa + dir.z * ca);
    vec3 cube = dirToCubeUv(d);

    // Subtle Einstein-ring magnification near strong lensing angles
    float bendMag = 1.0 + 0.65 * smoothstep(0.32, 1.95, totalBend);

    vec3 stars = vec3(0.0);
    stars += starCubeLayer(cube.xy, cube.z, 34.0, 0.915, 0.68, bendMag);
    stars += starCubeLayer(cube.xy, cube.z + 7.0, 68.0, 0.885, 0.44, bendMag);
    if (uQuality > 0.5) {
        stars += starCubeLayer(cube.xy, cube.z + 13.0, 128.0, 0.860, 0.24, bendMag);
    }

    // Ultra-subtle cosmic dust band (velvety deep space, never muddy)
    float galPlane = exp(-pow(d.y * 3.4 + d.x * 0.55, 2.0));
    float dustN = texture2D(uNoiseTex, vec2(atan(d.z, d.x) * INV_2PI * 2.0, d.y * 1.1 + 0.5)).r;
    vec3 dust = vec3(0.012, 0.009, 0.007) * galPlane * dustN * bendMag;

    // Strictly below HDR bloom threshold so stars stay pinpoint sharp
    return min(stars + dust, vec3(0.70));
}

// Saturated cinematic Gargantua blackbody palette (designed to stay richly golden under ACES filmic)
vec3 gargantuaBlackbody(float t) {
    vec3 deepEmber  = vec3(0.14, 0.014, 0.001);
    vec3 darkCopper = vec3(0.52, 0.092, 0.006);
    vec3 fieryAmber = vec3(1.25, 0.36, 0.025);
    vec3 brightGold = vec3(2.25, 1.05, 0.16);
    vec3 incandGold = vec3(3.25, 2.05, 0.68);
    vec3 whiteGold  = vec3(4.20, 3.35, 1.85);

    vec3 col = mix(deepEmber, darkCopper, smoothstep(0.00, 0.24, t));
    col = mix(col, fieryAmber, smoothstep(0.18, 0.46, t));
    col = mix(col, brightGold, smoothstep(0.42, 0.72, t));
    col = mix(col, incandGold, smoothstep(0.68, 1.02, t));
    col = mix(col, whiteGold,  smoothstep(0.98, 1.38, t));
    return col;
}

// Hybrid disc vertical thickness: razor-thin blazing core -> softly flared 3D volumetric outer halo
float discHalfHeight(float r, float rIn) {
    float dr = max(0.0, r - rIn);
    return 0.032 + 0.036 * pow(dr, 0.70);
}

// Evaluate turbulent 3D Gargantua plasma emission & optical density
vec4 evalDiscSample(vec3 p, vec3 rayDir, float rIn, float rPlusSim, float bend, float weight, bool isEquatorialSheet) {
    float r = length(p.xz);
    if (r < rIn * 0.94 || r > 14.5) return vec4(0.0);

    float phi = atan(p.z, p.x);
    float omega = 1.65 / (pow(max(r, 0.8), 1.45) + 0.45 * uSpin);

    // Differentially shearing multi-scale spiral coordinates (no artificial sine rings)
    float logR = log(max(r, 0.35));
    float swirlA = phi - uTime * omega + 5.6 / sqrt(max(r, 0.45));
    float swirlB = phi - uTime * (omega * 0.62) + 3.4 / sqrt(max(r, 0.45));

    vec2 uvA = vec2(logR * 0.62, swirlA * INV_2PI);
    vec2 uvB = vec2(logR * 1.18, swirlB * INV_2PI * 2.0);

    // 2-stage domain warp creates organic fiery plasma eddies and shredded dust rifts
    vec4 nBase = texture2D(uNoiseTex, uvA + vec2(uTime * 0.0032, 0.0));
    vec2 warp1 = (nBase.rg - 0.5) * 0.24;
    vec4 nMid = texture2D(uNoiseTex, uvA + warp1);
    vec2 warp2 = (nMid.rg - 0.5) * 0.14;
    vec4 nFine = texture2D(uNoiseTex, uvB + warp1 * 0.55 + warp2);

    // High-contrast ridged plasma filaments + billowing clouds + dark turbulent dust lanes
    float clouds = pow(clamp(nMid.r, 0.0, 1.0), 1.45);
    float filaments = pow(clamp(nMid.b, 0.0, 1.0), 1.25);
    float microStreaks = pow(clamp(nFine.a * 0.60 + nFine.b * 0.40, 0.0, 1.0), 1.35);
    float darkRift = smoothstep(0.20, 0.74, nMid.g * 0.58 + nFine.r * 0.42);

    float plasmaStruct = (clouds * 0.34 + filaments * 0.42 + microStreaks * 0.24) * mix(0.28, 1.25, darkRift);

    // Crisp hot inner cutoff near rIn, wispy organic outer fade
    float innerEdge = smoothstep(rIn * 0.95, rIn + 0.28, r);
    float outerEdge = 1.0 - smoothstep(7.2, 13.8, r + nBase.g * 2.8);
    float radialEnv = innerEdge * outerEdge;
    if (radialEnv <= 0.001) return vec4(0.0);

    float hDisc = discHalfHeight(r, rIn);
    float vertMask = isEquatorialSheet
        ? 1.0
        : exp(-pow(p.y / max(hDisc, 0.025), 2.0));

    // Inner incandescent core stays concentrated & dense; outer halo becomes wispy & translucent
    float innerZone = 1.0 - smoothstep(rIn, rIn + 2.4, r);
    float density = smoothstep(0.12, 0.82, plasmaStruct);
    density = mix(density * 0.85, max(density, 0.38 * filaments + 0.22), innerZone * 0.72);
    density *= radialEnv * vertMask * weight;

    // Emphasise crisp lensed upper/lower arches slightly so they shine majestically over the shadow
    float isLensed = smoothstep(0.65, 1.75, bend);
    density *= (1.0 + 0.32 * isLensed * innerZone);

    if (density <= 0.0015) return vec4(0.0);

    // Novikov-Thorne radial temperature profile with blazing inner plunge rim
    float rRel = max(0.0, r - rIn);
    float ntTemp = pow(max(0.06, (rIn + 0.35) / max(r, rIn + 0.12)), 0.76) * smoothstep(0.0, 0.45, rRel + 0.16);
    float iscoRim = exp(-pow((r - (rIn + 0.18)) / 0.34, 2.0)) * (0.48 + 0.52 * filaments);

    // Balanced cinematic relativistic Doppler beaming:
    // Prograde +Y spin -> left limb (-X) approaches observer (+Z), right limb (+X) recedes
    float vOrb = min(0.60, 0.88 / sqrt(max(r, 1.05)));
    vec3 vel = normalize(vec3(p.z, 0.0, -p.x)) * vOrb;
    float gammaInv = sqrt(max(0.10, 1.0 - dot(vel, vel)));
    float doppler = gammaInv / max(0.32, 1.0 - dot(vel, -rayDir));
    float gravRed = sqrt(max(0.28, 1.0 - (rPlusSim * 0.72) / max(r, rPlusSim * 0.85)));
    float gPhys = clamp(doppler * gravRed, 0.40, 1.95);

    // Keeps both sides richly glowing gold/amber, with a natural ~2.2x-2.6x approaching boost
    // that softens noticeably when morphing Extremal Kerr -> Schwarzschild
    float dopplerStrength = 0.46 + 0.28 * uSpin;
    float gEff = mix(1.0, gPhys, dopplerStrength);
    float flux = pow(clamp(gEff, 0.58, 1.62), 2.25);

    float temp = (ntTemp * 0.82 + iscoRim * 0.56 + microStreaks * 0.24 * innerZone)
               * mix(0.76, 1.22, clamp((gEff - 0.58) / 0.88, 0.0, 1.0));
    temp *= mix(0.58, 1.15, darkRift);

    vec3 col = gargantuaBlackbody(temp) * flux;

    // Cooler dark-amber absorption silhouettes in outer dust lanes for deep 3D layering
    float outerDustMask = smoothstep(rIn + 1.8, 7.6, r) * (1.0 - darkRift);
    col *= mix(1.0, 0.36, outerDustMask * 0.72);

    // Controlled HDR dynamic range so bloom lifts only incandescent inner plasma & bright filaments
    float hdrCap = mix(1.30, 4.10, clamp(innerZone + iscoRim + isLensed * 0.45, 0.0, 1.0));
    col = min(col, vec3(hdrCap));

    float alpha = clamp(density, 0.0, 0.90);
    return vec4(col, alpha);
}

void main() {
    if (uOpacity <= 0.002) discard;

    vec2 screen = (vNdc - uCenterNdc) * vec2(uAspect, 1.0) * uFovScale;
    vec3 rayDir = normalize(uCamFwd + screen.x * uCamRight + screen.y * uCamUp);

    // Interleaved gradient noise dither removes volumetric slab banding seamlessly
    float dither = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));

    // Preserve spacecraft proximity dimming halo
    float shipDim = 1.0;
    if (uShipScreenPos.z > 0.5) {
        vec2 fragCss = gl_FragCoord.xy / max(uDpr, 0.5);
        float distToShip = length(fragCss - uShipScreenPos.xy);
        shipDim = mix(0.45, 1.0, smoothstep(25.0, 95.0, distToShip));
    }

    vec3 p = uCamPos;
    vec3 v = rayDir;

    // Simulation units: M_sim = 0.5 (1 sim unit = 2M)
    // Visual inner disc plunge radius: hugs right outside the photon sphere in Extremal Kerr (~1.85),
    // and recedes cleanly outward in Schwarzschild (~2.85) so the ISCO gap opens dramatically on spin morph.
    float rPlusSim = 0.5 * uRPlus;
    float rDiskIn = mix(2.85, 1.82, uSpin);
    float rCap = mix(1.02, 0.92, uSpin);

    // Fast analytic skip to outer bounding sphere (r = 18.5)
    float bDot = dot(p, v);
    float cSph = dot(p, p) - 18.5 * 18.5;
    if (cSph > 0.0) {
        float disc = bDot * bDot - cSph;
        if (disc > 0.0) {
            float tEntry = max(0.0, -bDot - sqrt(disc));
            p += v * (tEntry + dither * 0.22);
        }
    }

    vec3 accumRgb = vec3(0.0);
    float transmittance = 1.0;
    bool captured = false;
    float rMin = 1e4;
    float totalBend = 0.0;
    int maxSteps = (uQuality > 0.5) ? 108 : 74;
    float minStep = (uQuality > 0.5) ? 0.020 : 0.034;

    for (int i = 0; i < 108; i++) {
        if (i >= maxSteps) break;
        if (transmittance <= 0.015) break;

        float r = length(p);
        if (r <= rCap) {
            captured = true;
            break;
        }
        if (r > 19.5 && dot(p, v) > 0.0) {
            break;
        }

        float rXZ = length(p.xz);
        float hSlab = discHalfHeight(rXZ, rDiskIn);
        bool inDiscBox = (rXZ >= rDiskIn * 0.90 && rXZ <= 14.8 && abs(p.y) <= hSlab * 2.4);

        float stepBase = 0.068 * max(r - rCap * 0.72, 0.14);
        float stepSize = clamp(stepBase, minStep, inDiscBox ? 0.26 : 1.05);
        if (i == 0) stepSize *= (0.45 + 0.55 * dither);

        // Convex Kerr null geodesic integration:
        // Exact Schwarzschild -1.5 h^2 p / r^5 modulated by smooth Kerr spin-orbit coupling
        // Produces an authentic convex D-shaped Kerr shadow (flattened left edge, shifted right)
        // that morphs smoothly into a symmetric Schwarzschild circle at uSpin = 0.
        vec3 hVec = cross(p, v);
        float h2 = dot(hVec, hVec);
        float hLen = max(sqrt(h2), 1e-4);
        float lzNorm = -hVec.y / hLen; // +1 prograde (left), -1 retrograde (right)
        float nearField = smoothstep(7.5, 1.35, r);
        float kerrFactor = mix(1.0, clamp(1.0 - 0.30 * uSpin * lzNorm, 0.68, 1.34), nearField);

        float invR = 1.0 / max(r, 0.15);
        float invR2 = invR * invR;
        float invR5 = invR2 * invR2 * invR;
        vec3 acc = -1.5 * (h2 * kerrFactor) * p * invR5;

        // Subtle Lense-Thirring frame-dragging twist near the ergosphere
        vec3 drag = -cross(vec3(0.0, 1.0, 0.0), p) * (0.14 * uSpin * invR2 * invR);

        vec3 vNext = normalize(v + (acc + drag) * stepSize);
        totalBend += length(vNext - v);
        v = vNext;

        vec3 pNext = p + v * stepSize;

        // Segment closest-approach to origin
        vec3 seg = pNext - p;
        float segLen2 = max(dot(seg, seg), 1e-8);
        float tSeg = clamp(-dot(p, seg) / segLen2, 0.0, 1.0);
        float segMinR = length(p + seg * tSeg);
        if (segMinR < rMin) rMin = segMinR;

        // 1) Razor-sharp equatorial filament core (crisp inner rings & n=1,2 lensed arches)
        if (p.y * pNext.y <= 0.0) {
            float tCross = p.y / (p.y - pNext.y);
            vec3 hit = mix(p, pNext, tCross);
            float rHit = length(hit.xz);
            if (rHit >= rDiskIn * 0.94 && rHit <= 14.5) {
                float sheetW = mix(0.84, 0.30, smoothstep(rDiskIn + 0.5, 6.2, rHit));
                vec4 sheet = evalDiscSample(hit, v, rDiskIn, rPlusSim, totalBend, sheetW, true);
                if (sheet.a > 0.002) {
                    accumRgb += transmittance * sheet.rgb * sheet.a;
                    transmittance *= (1.0 - sheet.a);
                }
            }
        }

        // 2) Continuous 3D volumetric plasma slab integration
        if (inDiscBox) {
            vec3 pMid = 0.5 * (p + pNext);
            float volWeight = stepSize * 1.10;
            vec4 vol = evalDiscSample(pMid, v, rDiskIn, rPlusSim, totalBend, volWeight, false);
            if (vol.a > 0.002) {
                accumRgb += transmittance * vol.rgb * vol.a;
                transmittance *= (1.0 - vol.a);
            }
        }

        p = pNext;
    }

    // Close photon-sphere trapped rays cleanly into pure abyssal shadow
    if (!captured && length(p) < rCap * 1.24) {
        captured = true;
    }

    // Razor-thin blazing HDR golden photon ring hugging the shadow rim
    if (!captured) {
        float bendRing = exp(-pow((totalBend - 3.45) / 0.11, 2.0)) * smoothstep(2.98, 3.30, totalBend);
        float innerSubRing = exp(-pow((totalBend - 2.68) / 0.16, 2.0)) * smoothstep(2.25, 2.55, totalBend) * 0.28;
        float phSignal = bendRing + innerSubRing;
        if (phSignal > 0.004) {
            float leftBias = smoothstep(0.16, -0.18, screen.x);
            float phBoost = mix(0.82, 1.72, leftBias * (0.40 + 0.60 * uSpin));
            vec3 phCol = mix(vec3(2.80, 1.42, 0.30), vec3(5.00, 3.75, 1.85), clamp(bendRing * 1.35 + leftBias * 0.25, 0.0, 1.0)) * phBoost;
            float phAlpha = clamp(phSignal * 0.92, 0.0, 0.95);
            accumRgb += transmittance * phCol * phAlpha;
            transmittance *= (1.0 - phAlpha);
        }

        // Gravitationally lensed deep-space starfield (Einstein ring)
        vec3 bgStars = evalLensedBackground(v, totalBend);
        accumRgb += transmittance * bgStars;
    }
    // Pure abyssal pitch-black event horizon shadow (no inner silver outline)

    // Concentrated, clean warm golden optical scattering around the bright inner ring
    // Fades rapidly into velvety pure-black deep space so contrast stays theatrical
    float shadowMask = captured ? 0.0 : 1.0;
    float rScreen = length(screen - vec2(0.018 * uSpin, 0.0));
    float tightGlow = exp(-pow(max(0.0, rScreen - 0.10) / 0.075, 1.6)) * shadowMask;
    float midHalo = exp(-pow(rScreen / 0.22, 1.75)) * shadowMask;
    float leftGlowBias = mix(0.78, 1.38, smoothstep(0.15, -0.18, screen.x));
    vec3 hazeRgb = (vec3(1.45, 0.68, 0.12) * tightGlow * 0.11 + vec3(0.72, 0.28, 0.04) * midHalo * 0.055) * leftGlowBias;
    float leftTextProtect = mix(1.0, smoothstep(-0.75, -0.05, vNdc.x), step(1.15, uAspect) * 0.65);
    accumRgb += hazeRgb * leftTextProtect * uMorph;

    vec3 outRgb = accumRgb * shipDim * mix(0.15, 1.0, uMorph);
    gl_FragColor = vec4(outRgb, uOpacity);
}
`;

    class KerrBlackHoleStage {
        constructor() {
            this.THREE = null;
            this.scene = null;
            this.rootGroup = null;
            this.bloomThreshold = 0.86;
            this.bloomStrength = 0.68;
            this.bloomIterations = 3;
            this.maxDpr = 1.5;

            this.kerrGeo = null;
            this.kerrMat = null;
            this.kerrMesh = null;
            this.noiseTex = null;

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
            this._aspect = 1440 / 900;
            this._isNarrow = false;
            this._scale = 1.0;
            this._centerNdcX = 0.28;
            this._centerNdcY = 0.0;
            this._fovScale = BASE_FOV_DESKTOP;

            this._camera = null;
            this._camPos = null;
            this._camRight = null;
            this._camUp = null;
            this._camFwd = null;
            this._centerNdcVec = null;
            this._shipPosUniform = null;

            this._cursorScreen = { x: 0, y: 0, active: false };
            this._pointerNDC = { x: 0, y: 0, active: false };
            this._isHolding = false;
            this._holdDownAt = 0;
            this._hoverRayDir = null;
            this._domListeners = [];
            this._tagEl = null;
            this._eqVw = 0;
            this._eqDw = 0;
            this._cursorHit = { active: false, r: 0, g: 1 };
            this._projRings = null;
            this._projLandmarks = null;
            this._screenCenter = { x: 920, y: 450, radiusPx: 260 };
            this._initialized = false;
        }

        _projectEquatorial(rBL, phiRad, outPt) {
            if (!this._camPos || !this._camFwd || !this._camRight || !this._camUp) return null;
            const rSim = 0.5 * rBL;
            const px = rSim * Math.cos(phiRad);
            const pz = rSim * Math.sin(phiRad);
            const dx = px - this._camPos.x;
            const dy = -this._camPos.y;
            const dz = pz - this._camPos.z;
            const depth = dx * this._camFwd.x + dy * this._camFwd.y + dz * this._camFwd.z;
            if (depth <= 0.1) return null;
            const sx = (dx * this._camRight.x + dy * this._camRight.y + dz * this._camRight.z) / depth;
            const sy = (dx * this._camUp.x + dy * this._camUp.y + dz * this._camUp.z) / depth;
            const ndcX = this._centerNdcX + sx / Math.max(1e-4, this._aspect * this._fovScale);
            const ndcY = this._centerNdcY + sy / Math.max(1e-4, this._fovScale);
            const x = (ndcX * 0.5 + 0.5) * this._vpWidth;
            const y = (-ndcY * 0.5 + 0.5) * this._vpHeight;
            if (outPt) {
                outPt.x = x;
                outPt.y = y;
                outPt.front = depth <= CAM_DIST;
                return outPt;
            }
            return { x, y, front: depth <= CAM_DIST };
        }

        _updateProjected3D() {
            if (!this._camPos) return;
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
                [7.2, 2.85, "g > 1 · Doppler flux boost"],
                [8.0, -0.15, "g < 1 · gravitational redshift"]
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
            this.bloomThreshold = 0.86;
            this.bloomStrength = 0.68;
            this.bloomIterations = 3;

            this.rootGroup = new THREE.Group();
            const w = (ctx && ctx.width) || (typeof window !== "undefined" ? window.innerWidth : 1440);
            const h = (ctx && ctx.height) || (typeof window !== "undefined" ? window.innerHeight : 900);
            const isMobile = w <= 768;
            this.maxDpr = isMobile ? 1.15 : 1.5;
            const dpr = (ctx && ctx.dpr) || (typeof window !== "undefined" ? Math.min(window.devicePixelRatio || 1, this.maxDpr) : 1);

            this._vpWidth = Math.max(1, w);
            this._vpHeight = Math.max(1, h);
            this._aspect = this._vpWidth / this._vpHeight;
            this._isNarrow = w < 760 || w < h * 0.95;
            this._scale = computeScale(w, h);
            this._centerNdcX = this._isNarrow ? 0.0 : 0.28;
            this._centerNdcY = this._isNarrow ? 0.02 : 0.0;
            this.scene.add(this.rootGroup);

            this._camPos = new THREE.Vector3(0, 4.7, CAM_DIST);
            this._camRight = new THREE.Vector3(1, 0, 0);
            this._camUp = new THREE.Vector3(0, 1, 0);
            this._camFwd = new THREE.Vector3(0, 0, -1);
            this._centerNdcVec = new THREE.Vector2(this._centerNdcX, this._centerNdcY);
            this._shipPosUniform = new THREE.Vector3(0, 0, 0);
            this._hoverRayDir = new THREE.Vector3();

            this.kerrGeo = new THREE.PlaneGeometry(2, 2, 1, 1);
            this.noiseTex = buildSeamlessNoiseTexture(THREE);

            this.kerrMat = new THREE.ShaderMaterial({
                vertexShader: VS_FULLSCREEN,
                fragmentShader: FS_KERR,
                uniforms: {
                    uTime: { value: 0.0 },
                    uSpin: { value: this._spin },
                    uRPlus: { value: this._bl.rPlus },
                    uRIsco: { value: this._bl.rIsco },
                    uMorph: { value: 0.0 },
                    uOpacity: { value: 1.0 },
                    uDpr: { value: dpr },
                    uQuality: { value: isMobile ? 0.0 : 1.0 },
                    uCenterNdc: { value: this._centerNdcVec },
                    uShipScreenPos: { value: this._shipPosUniform },
                    uCamPos: { value: this._camPos },
                    uCamRight: { value: this._camRight },
                    uCamUp: { value: this._camUp },
                    uCamFwd: { value: this._camFwd },
                    uFovScale: { value: this._fovScale },
                    uAspect: { value: this._aspect },
                    uNoiseTex: { value: this.noiseTex }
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
            if (active && this._hoverRayDir && this._camPos) {
                const ndcX = ptrX;
                const ndcY = -ptrY;
                const sx = (ndcX - this._centerNdcX) * this._aspect * this._fovScale;
                const sy = (ndcY - this._centerNdcY) * this._fovScale;
                outsideShadow = Math.hypot(sx - 0.018 * this._spin, sy) >= 0.102;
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
                        const rSim = Math.hypot(hx, hz);
                        hitR = rSim * 2.0; // Boyer-Lindquist M
                        const vOrb = Math.min(0.60, 0.88 / Math.sqrt(Math.max(rSim, 1.05)));
                        const invR = 1.0 / Math.max(rSim, 1e-4);
                        const tx = hz * invR;
                        const tz = -hx * invR;
                        const dop = -(tx * this._hoverRayDir.x + tz * this._hoverRayDir.z) * vOrb;
                        const gam = Math.sqrt(Math.max(0.10, 1.0 - vOrb * vOrb));
                        const grav = Math.sqrt(Math.max(0.28, 1.0 - (0.5 * this._bl.rPlus * 0.72) / Math.max(rSim, 0.45)));
                        hitG = Math.max(0.40, Math.min(2.15, (gam * grav) / Math.max(0.32, 1.0 - dop)));
                    }
                }
            }

            const minHoverR = Math.max(this._bl.rIsco, 3.4);
            let overUi = false;
            const activeSim = typeof window !== "undefined" ? window.__ACTIVE_HUB_SIM__ : "";
            const wrongSim = Boolean(activeSim && activeSim !== "hub:domain-physics");
            if (active && typeof document !== "undefined" && document.elementFromPoint) {
                const hitEl = document.elementFromPoint(this._cursorScreen.x, this._cursorScreen.y);
                overUi = Boolean(hitEl && hitEl.closest && hitEl.closest("a, button, .home-card, .home-proj-row, .home-domain-row, .home-list-item, .contact-card, .contact-row, .kw-editorial-col, .home-head, .section-head, .tags, .kw-eq-hud, .nav"));
            }
            const isValidHit = !wrongSim && !overUi && active && outsideShadow && hitR >= minHoverR && hitR <= 28.0;
            this._cursorHit.active = isValidHit;
            this._cursorHit.r = hitR;
            this._cursorHit.g = hitG;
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
                inclinationDeg: this._baseIncDeg + this._parallaxY * 9.0,
                viewLabel: this._edgeOnMode ? "Edge-On 3.5°" : "Oblique 10.5°",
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
            this._targetIncDeg = this._edgeOnMode ? EDGE_ON_INCLINATION_DEG : BASE_INCLINATION_DEG;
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
            const isMobile = w <= 768;
            this.maxDpr = isMobile ? 1.15 : 1.5;
            const effDpr = typeof dpr === "number" ? dpr : (typeof window !== "undefined" ? Math.min(window.devicePixelRatio || 1, this.maxDpr) : 1);
            this._vpWidth = Math.max(1, w);
            this._vpHeight = Math.max(1, h);
            this._aspect = this._vpWidth / this._vpHeight;
            this._isNarrow = w < 760 || w < h * 0.95;
            this._scale = computeScale(w, h);
            if (this.kerrMat) {
                this.kerrMat.uniforms.uDpr.value = effDpr;
                this.kerrMat.uniforms.uAspect.value = this._aspect;
                this.kerrMat.uniforms.uQuality.value = isMobile ? 0.0 : 1.0;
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

            this._elapsedTime += stepDt * motion * (1.0 + 1.15 * this._eqVw + 0.5 * this._eqDw);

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

            // 3. Damped pointer parallax (lerp 0.05): +-9 deg tilt, +-8 deg azimuth, -6.0 deg roll
            const ptrX = typeof st.pointerX === "number" ? st.pointerX : (this._pointerNDC.active ? this._pointerNDC.x : 0.0);
            const ptrY = typeof st.pointerY === "number" ? st.pointerY : (this._pointerNDC.active ? this._pointerNDC.y : 0.0);
            const pLerp = st.reducedMotion ? 1.0 : 0.05;
            this._parallaxX += (ptrX - this._parallaxX) * pLerp;
            this._parallaxY += (ptrY - this._parallaxY) * pLerp;

            this._baseIncDeg += (this._targetIncDeg - this._baseIncDeg) * Math.min(1.0, stepDt * 3.8);
            const incRad = (this._baseIncDeg + this._parallaxY * 9.0) * (Math.PI / 180.0);
            const azRad = (this._parallaxX * 8.0) * (Math.PI / 180.0);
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

            // 4. Full-viewport theatrical right-shifted framing & smooth hyperspace ingress zoom
            const isNarrow = Boolean(st.isMobile || this._isNarrow);
            const targetCenterX = isNarrow ? 0.0 : 0.28;
            const targetCenterY = isNarrow ? 0.02 : 0.0;
            this._centerNdcX += (targetCenterX - this._centerNdcX) * Math.min(1.0, stepDt * 8.0);
            this._centerNdcY += (targetCenterY - this._centerNdcY) * Math.min(1.0, stepDt * 8.0);
            this._centerNdcVec.set(this._centerNdcX, this._centerNdcY);

            const ingScale = typeof st.ingressScale === "number" ? Math.max(0.25, st.ingressScale) : 1.0;
            const rawIngZ = typeof st.ingressZ === "number" ? st.ingressZ : 0.0;
            const ingZ = rawIngZ > 0.0 ? Math.min(rawIngZ, 5.2) : rawIngZ;
            const ingZoom = 10.15 / Math.max(2.2, 10.15 - ingZ);
            const baseFov = isNarrow ? BASE_FOV_MOBILE : BASE_FOV_DESKTOP;
            this._fovScale = baseFov / Math.max(0.35, this._scale * ingScale * ingZoom);

            const shadowNdcX = this._centerNdcX + (0.018 * this._spin) / Math.max(1e-4, this._aspect * this._fovScale);
            const shadowNdcY = this._centerNdcY;
            this._screenCenter.x = (shadowNdcX * 0.5 + 0.5) * this._vpWidth;
            this._screenCenter.y = (-shadowNdcY * 0.5 + 0.5) * this._vpHeight;
            this._screenCenter.radiusPx = Math.max(140, (0.14 / Math.max(0.12, this._fovScale)) * this._vpHeight * 0.5);

            // 5. Spacecraft dimming halo + equatorial cursor hover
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
            const opacity = typeof st.ingressOpacity === "number" ? st.ingressOpacity : 1.0;
            const uK = this.kerrMat.uniforms;
            uK.uTime.value = this._elapsedTime;
            uK.uSpin.value = this._spin;
            uK.uRPlus.value = this._bl.rPlus;
            uK.uRIsco.value = this._bl.rIsco;
            uK.uMorph.value = morph;
            uK.uOpacity.value = opacity;
            uK.uFovScale.value = this._fovScale;
            uK.uAspect.value = this._aspect;
            uK.uQuality.value = isNarrow ? 0.0 : 1.0;
        }

        dispose() {
            if (!this._initialized) return;
            if (this.scene && this.rootGroup) {
                this.scene.remove(this.rootGroup);
            }
            if (this.kerrGeo) { this.kerrGeo.dispose(); this.kerrGeo = null; }
            if (this.kerrMat) { this.kerrMat.dispose(); this.kerrMat = null; }
            if (this.noiseTex) { this.noiseTex.dispose(); this.noiseTex = null; }
            if (this._domListeners && this._domListeners.length) {
                for (let i = 0; i < this._domListeners.length; i++) {
                    const [tgt, ev, fn] = this._domListeners[i];
                    tgt.removeEventListener(ev, fn);
                }
                this._domListeners = [];
            }
            this._tagEl = null;
            this._projRings = null;
            this._projLandmarks = null;
            this.kerrMesh = null;
            this.rootGroup = null;
            this.scene = null;
            this._camera = null;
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
