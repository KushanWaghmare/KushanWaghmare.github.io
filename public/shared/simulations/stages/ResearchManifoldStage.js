/* Domain-Reactive 5-in-1 Research Manifold Stage (shared/simulations/stages/ResearchManifoldStage.js).
   - Registered on STAGE_MANAGER as "hub:domain-math" (Section 03: Domains & Research Areas).
   - scene.background = null (composites cleanly over Layer 0 StarfieldBackdrop + HDR selective bloom).
   - Hovering any domain row (#domains .home-domain-row) or clicking the canvas/HUD morphs a unified
     GPU-evaluated 3D obsidian-sapphire iridescent glass manifold + glowing geodesic filament network +
     luminous accent nodes between five authentic mathematical/physical structures:
       0: Mathematics      — Calabi-Yau / 4D Hopf Fibration Torus          (#F47280 Coral Vermilion)
       1: Physics          — Quantum Spherical Harmonic Orbital |Y_l^m|    (#48D6E8 Glacial Cyan)
       2: Data Science     — Non-Convex Loss Landscape & Gradient Streams  (#EEB04A Warm Ochre-Amber)
       3: Quant Finance    — Implied Volatility Surface sigma(K, T)        (#45D4A0 Jade Mint)
       4: Computer Science — Quantum Bloch-Sphere & Unitary State Lattice  (#B094FF Soft Iris-Violet)
   - Stays locked on the last hovered domain (no snap-back); click or HUD pill cycles all five forms;
     second HUD pill toggles Glass + Geodesics <-> Pure Lattice mode. */

(function (root) {
    "use strict";

    const UNFOLD_DURATION = 1.15;
    const MORPH_DURATION = 0.92;
    const MESH_SEGS_U = 96;
    const MESH_SEGS_V = 96;
    const FILAMENT_U_LINES = 22;
    const FILAMENT_V_LINES = 22;
    const FILAMENT_SAMPLES = 128;

    const DOMAINS = [
        {
            idx: 0,
            key: "math",
            href: "/math",
            label: "Mathematics",
            kicker: "03 // CALABI–YAU",
            accent: [244 / 255, 114 / 255, 128 / 255],      // Coral Vermilion
            accentAlt: [1.0, 0.62, 0.70],
            pitchDeg: 22.0,
            yawSpeed: 0.24,
            chip1: `<i>z</i><sub>1</sub><sup>5</sup> + <i>z</i><sub>2</sub><sup>5</sup> = 1`,
            chip1Tex: `z_1^5 + z_2^5 = 1`,
            chip1Title: "Quintic Calabi–Yau algebraic slice",
            op: ` ,   `,
            opTex: `,\\quad`,
            chip2: `<i>S</i><sup>3</sup> → <i>S</i><sup>2</sup>`,
            chip2Tex: `\\pi: S^3 \\to S^2`,
            chip2Title: "4D Hopf fibration stereographic projection",
            legend: `<div class="kw-eq-legend"><span><i class="kw-leg-dot" style="background:#f47280"></i>Hopf geodesic fibres</span><span><i class="kw-leg-dot kw-leg-cyan"></i>Calabi–Yau curvature</span></div>`,
            landmarks: [
                { key: "cy_fibre", title: "HOPF FIBRE", sub: "S¹ linked circle · S³ → S²", u: 0.18, v: 0.25 },
                { key: "cy_lobe", title: "QUINTIC LOBE", sub: "z₁⁵ + z₂⁵ = 1 · χ = −10", u: 0.62, v: 0.42 },
                { key: "cy_pole", title: "4D STEREO POLE", sub: "Clifford torus projection", u: 0.40, v: 0.78 }
            ],
            nodes: [
                [0.10, 0.20], [0.30, 0.40], [0.50, 0.60], [0.70, 0.80], [0.90, 0.00],
                [0.18, 0.72], [0.38, 0.12], [0.58, 0.52], [0.78, 0.32], [0.95, 0.88],
                [0.25, 0.50], [0.65, 0.15], [0.85, 0.65], [0.45, 0.85], [0.05, 0.45],
                [0.52, 0.28], [0.72, 0.68], [0.12, 0.88], [0.32, 0.08], [0.82, 0.18],
                [0.22, 0.34], [0.42, 0.74], [0.62, 0.94], [0.88, 0.48]
            ]
        },
        {
            idx: 1,
            key: "physics",
            href: "/physics",
            label: "Physics",
            kicker: "03 // QUANTUM Y₃²",
            accent: [72 / 255, 214 / 255, 232 / 255],       // Glacial Cyan
            accentAlt: [0.68, 0.96, 1.0],
            pitchDeg: 18.0,
            yawSpeed: 0.28,
            chip1: `|<i>Y</i><sub>3</sub><sup>2</sup>(<i>θ</i>, <i>φ</i>)|<sup>2</sup>`,
            chip1Tex: `\\bigl|Y_3^2(\\theta,\\phi)\\bigr|^2`,
            chip1Title: "Spherical harmonic angular probability density",
            op: ` · `,
            opTex: `\\propto`,
            chip2: `<i>P</i><sub>ℓ</sub><sup><i>m</i></sup>(cos <i>θ</i>) <i>e</i><sup><i>imφ</i></sup>`,
            chip2Tex: `P_\\ell^m(\\cos\\theta)\\,e^{im\\phi}`,
            chip2Title: "Associated Legendre harmonic & azimuthal phase",
            legend: `<div class="kw-eq-legend"><span><i class="kw-leg-dot" style="background:#48d6e8"></i>Probability current J</span><span><i class="kw-leg-dot kw-leg-amber"></i>Phase nodal lobes</span></div>`,
            landmarks: [
                { key: "qm_lobe", title: "HARMONIC LOBE", sub: "|Y₃²|² peak · ℓ = 3, m = 2", u: 0.12, v: 0.30 },
                { key: "qm_node", title: "NODAL PLANE", sub: "θ = π/2 · ψ = 0 phase flip", u: 0.50, v: 0.50 },
                { key: "qm_phase", title: "PHASE CURRENT", sub: "arg(ψ) = mφ − ωt", u: 0.74, v: 0.70 }
            ],
            nodes: [
                [0.00, 0.30], [0.25, 0.30], [0.50, 0.30], [0.75, 0.30],
                [0.00, 0.70], [0.25, 0.70], [0.50, 0.70], [0.75, 0.70],
                [0.125, 0.30], [0.375, 0.30], [0.625, 0.30], [0.875, 0.30],
                [0.125, 0.70], [0.375, 0.70], [0.625, 0.70], [0.875, 0.70],
                [0.06, 0.22], [0.31, 0.22], [0.56, 0.22], [0.81, 0.22],
                [0.19, 0.78], [0.44, 0.78], [0.69, 0.78], [0.94, 0.78]
            ]
        },
        {
            idx: 2,
            key: "datascience",
            href: "/datascience",
            label: "Data Science",
            kicker: "03 // LOSS MANIFOLD",
            accent: [238 / 255, 176 / 255, 74 / 255],       // Warm Ochre-Amber
            accentAlt: [1.0, 0.82, 0.45],
            pitchDeg: 32.0,
            yawSpeed: 0.17,
            chip1: `<i>θ</i><sub><i>t</i>+1</sub> = <i>θ</i><sub><i>t</i></sub> − <i>η</i>∇ℒ(<i>θ</i><sub><i>t</i></sub>)`,
            chip1Tex: `\\theta_{t+1} = \\theta_t - \\eta\\nabla\\mathcal{L}(\\theta_t)`,
            chip1Title: "Steepest-descent optimisation trajectory",
            op: ` ,   `,
            opTex: `,\\quad`,
            chip2: `<i>H</i> = ∇<sup>2</sup>ℒ`,
            chip2Tex: `\\mathbf{H} = \\nabla^2\\mathcal{L}(\\theta)`,
            chip2Title: "Hessian curvature spectrum & saddle escape",
            legend: `<div class="kw-eq-legend"><span><i class="kw-leg-dot" style="background:#eeb04a"></i>Gradient-flow geodesics</span><span><i class="kw-leg-dot kw-leg-cyan"></i>Attractor basins</span></div>`,
            landmarks: [
                { key: "ds_min", title: "GLOBAL MINIMUM", sub: "∇ℒ = 0 · λ_min(H) > 0", u: 0.32, v: 0.63 },
                { key: "ds_saddle", title: "SADDLE RIDGE", sub: "Indefinite Hessian · escape", u: 0.54, v: 0.47 },
                { key: "ds_local", title: "LOCAL BASIN", sub: "Metastable well · SGD noise", u: 0.72, v: 0.34 }
            ],
            nodes: [
                [0.32, 0.63], [0.72, 0.34], [0.54, 0.47], [0.22, 0.30], [0.78, 0.74],
                [0.42, 0.56], [0.62, 0.40], [0.28, 0.72], [0.68, 0.25], [0.50, 0.24],
                [0.48, 0.76], [0.18, 0.52], [0.82, 0.50], [0.36, 0.42], [0.64, 0.60],
                [0.30, 0.58], [0.70, 0.38], [0.52, 0.50], [0.44, 0.34], [0.58, 0.66],
                [0.25, 0.45], [0.75, 0.55], [0.38, 0.78], [0.62, 0.22]
            ]
        },
        {
            idx: 3,
            key: "quant",
            href: "/quant",
            label: "Quant Finance",
            kicker: "03 // VOL SURFACE",
            accent: [69 / 255, 212 / 255, 160 / 255],       // Jade Mint
            accentAlt: [0.58, 1.0, 0.82],
            pitchDeg: 28.0,
            yawSpeed: 0.16,
            chip1: `<i>σ</i><sub>imp</sub>(<i>K</i>, <i>T</i>)`,
            chip1Tex: `\\sigma_{\\mathrm{imp}}(K, T)`,
            chip1Title: "Implied volatility smile & term structure",
            op: ` ,   `,
            opTex: `,\\quad`,
            chip2: `<i>Γ</i> = ∂<sup>2</sup><i>V</i> / ∂<i>S</i><sup>2</sup>`,
            chip2Tex: `\\Gamma = \\tfrac{\\partial^2 V}{\\partial S^2}`,
            chip2Title: "Convexity Gamma ridge along at-the-money strike",
            legend: `<div class="kw-eq-legend"><span><i class="kw-leg-dot" style="background:#45d4a0"></i>Strike / maturity iso-contours</span><span><i class="kw-leg-dot kw-leg-amber"></i>ATM Gamma ridge</span></div>`,
            landmarks: [
                { key: "qf_skew", title: "PUT SKEW WING", sub: "OTM tail risk · steep short-T", u: 0.18, v: 0.20 },
                { key: "qf_gamma", title: "ATM GAMMA RIDGE", sub: "K = S₀ · peak convexity", u: 0.50, v: 0.24 },
                { key: "qf_term", title: "TERM STRUCTURE", sub: "Long-dated volatility decay", u: 0.78, v: 0.80 }
            ],
            nodes: [
                [0.50, 0.15], [0.50, 0.35], [0.50, 0.58], [0.50, 0.82],
                [0.18, 0.18], [0.18, 0.45], [0.18, 0.78], [0.82, 0.18],
                [0.82, 0.45], [0.82, 0.78], [0.34, 0.22], [0.66, 0.22],
                [0.34, 0.50], [0.66, 0.50], [0.34, 0.76], [0.66, 0.76],
                [0.24, 0.32], [0.76, 0.32], [0.42, 0.18], [0.58, 0.18],
                [0.26, 0.65], [0.74, 0.65], [0.42, 0.68], [0.58, 0.68]
            ]
        },
        {
            idx: 4,
            key: "cs",
            href: "/cs",
            label: "Computer Science",
            kicker: "03 // BLOCH LATTICE",
            accent: [176 / 255, 148 / 255, 255 / 255],      // Soft Iris-Violet
            accentAlt: [0.82, 0.70, 1.0],
            pitchDeg: 20.0,
            yawSpeed: 0.26,
            chip1: `|<i>ψ</i>⟩ = cos(<i>θ</i>/2)|0⟩ + <i>e</i><sup><i>iφ</i></sup>sin(<i>θ</i>/2)|1⟩`,
            chip1Tex: `|\\psi\\rangle = \\cos\\!\\tfrac{\\theta}{2}|0\\rangle + e^{i\\phi}\\sin\\!\\tfrac{\\theta}{2}|1\\rangle`,
            chip1Title: "Pure single-qubit state on the Bloch sphere",
            op: ` ,   `,
            opTex: `,\\quad`,
            chip2: `<i>U</i> ∈ SU(2)`,
            chip2Tex: `U(\\hat n,\\alpha) \\in \\mathrm{SU}(2)`,
            chip2Title: "Unitary gate rotation & interference lattice",
            legend: `<div class="kw-eq-legend"><span><i class="kw-leg-dot" style="background:#b094ff"></i>Unitary SU(2) geodesics</span><span><i class="kw-leg-dot kw-leg-cyan"></i>Basis eigenstates</span></div>`,
            landmarks: [
                { key: "cs_zero", title: "BASIS STATE · |0⟩", sub: "North pole · Z eigenstate", u: 0.25, v: 0.08 },
                { key: "cs_plus", title: "SUPERPOSITION · |+⟩", sub: "Equatorial Hadamard state", u: 0.12, v: 0.50 },
                { key: "cs_gate", title: "UNITARY ORBIT", sub: "SU(2) phase precession", u: 0.68, v: 0.66 }
            ],
            nodes: [
                [0.00, 0.06], [0.50, 0.94], [0.00, 0.50], [0.25, 0.50], [0.50, 0.50], [0.75, 0.50],
                [0.125, 0.28], [0.375, 0.28], [0.625, 0.28], [0.875, 0.28],
                [0.125, 0.72], [0.375, 0.72], [0.625, 0.72], [0.875, 0.72],
                [0.00, 0.28], [0.25, 0.28], [0.50, 0.28], [0.75, 0.28],
                [0.00, 0.72], [0.25, 0.72], [0.50, 0.72], [0.75, 0.72],
                [0.375, 0.50], [0.875, 0.50]
            ]
        }
    ];

    /* Shared GLSL parametric manifold evaluator (used identically across glass shell, filaments, and nodes) */
    const GLSL_MANIFOLD_COMMON = `
const float PI = 3.14159265359;
const float TAU = 6.28318530718;

// Evaluate one of the five domain manifolds at (u, v) in [0, 1]^2
// Returns vec4(pos.xyz, scalarField) where scalarField encodes curvature / phase / height for shading
vec4 evalDomainForm(int id, vec2 uv, float t) {
    float u = uv.x;
    float v = uv.y;

    if (id == 0) {
        // 0. MATHEMATICS: 4D Hopf Fibration / Quintic Calabi-Yau Torus
        float th = u * TAU;
        float ph = v * TAU;
        float quintic = 0.085 * sin(5.0 * th * 0.5 - 3.0 * ph * 0.5 + t * 0.35);
        float r1 = 0.73 + quintic;
        float r2 = sqrt(max(0.06, 1.0 - r1 * r1));

        // Point on Clifford torus in S^3 subset R^4
        float x4 = r1 * cos(th);
        float y4 = r1 * sin(th);
        float z4 = r2 * cos(ph + th);
        float w4 = r2 * sin(ph + th);

        // Smooth 4D isoclinic rotation
        float a4 = t * 0.24;
        float c4 = cos(a4), s4 = sin(a4);
        float rx = x4 * c4 - w4 * s4;
        float rw = x4 * s4 + w4 * c4;
        float ry = y4 * c4 - z4 * s4;
        float rz = y4 * s4 + z4 * c4;

        // Soft stereographic projection S^3 -> R^3
        float denom = max(0.62, 1.48 - rw * 0.54);
        vec3 p = vec3(rx, rz, ry) * (1.72 / denom);
        float field = 0.5 + 0.5 * sin(3.0 * th - 2.0 * ph + t * 0.6);
        return vec4(p, field);
    }

    if (id == 1) {
        // 1. PHYSICS: Quantum Spherical Harmonic Orbital |Y_3^2(theta, phi)| + harmonic breathing
        float th = clamp(v, 0.004, 0.996) * PI;
        float ph = u * TAU;
        float sinT = sin(th);
        float cosT = cos(th);

        // Real spherical harmonic Y_3^2 ~ sin^2(th)*cos(th)*cos(2*ph) blended softly with Y_4^2
        float y32 = (sinT * sinT * cosT) * cos(2.0 * ph - t * 0.55) * 2.598;
        float y42 = (sinT * sinT * (7.0 * cosT * cosT - 1.0)) * cos(2.0 * ph + t * 0.35) * 0.24;
        float breath = 0.5 + 0.5 * sin(t * 0.65);
        float psi = mix(y32, y32 * 0.82 + y42 * 0.45, breath * 0.55);

        float rad = 0.34 + 1.66 * abs(psi);
        vec3 p = vec3(
            rad * sinT * cos(ph),
            rad * cosT,
            rad * sinT * sin(ph)
        );
        float field = clamp(0.5 + 0.55 * psi, 0.0, 1.0);
        return vec4(p, field);
    }

    if (id == 2) {
        // 2. DATA SCIENCE: Non-Convex Loss Landscape with minima, saddle ridge & soft circular skirt
        vec2 q = (uv - 0.5) * 2.0; // [-1, 1]^2
        float rSq = max(abs(q.x), abs(q.y));
        float rEu = length(q);
        vec2 disc = q * mix(1.0, (rSq / max(rEu, 1e-4)), 0.58);
        float x = disc.x * 1.98;
        float z = disc.y * 1.98;

        float bowl = 0.28 * (x * x + z * z);
        float gMin = -1.55 * exp(-((x + 0.68) * (x + 0.68) + (z - 0.50) * (z - 0.50)) * 1.25);
        float lMin = -1.12 * exp(-((x - 0.86) * (x - 0.86) + (z + 0.58) * (z + 0.58)) * 1.38);
        float saddle = 0.96 * exp(-((x - 0.12) * (x - 0.12) + (z + 0.06) * (z + 0.06)) * 1.65);
        float ripple = 0.18 * sin(x * 2.5 + t * 0.45) * cos(z * 2.3 - t * 0.38);

        float loss = bowl + gMin + lMin + saddle + ripple;
        float edgeTaper = smoothstep(2.25, 1.35, length(vec2(x, z)));
        float y = (loss - 0.12) * (0.76 + 0.24 * edgeTaper);

        vec3 p = vec3(x, y * 0.92 - 0.08, z);
        float basinGlow = clamp((-gMin - lMin) * 0.65 + saddle * 0.45, 0.0, 1.0);
        return vec4(p, basinGlow);
    }

    if (id == 3) {
        // 3. QUANT FINANCE: Implied Volatility Smile & Term-Structure Surface sigma_imp(K, T)
        float k = (u - 0.5) * 2.0;    // log-moneyness [-1, 1]
        float tau = mix(0.07, 1.0, v); // maturity T
        float x = k * 1.96;
        float z = (v - 0.5) * 3.45;

        // SVI-inspired smile: steep convex smile & negative downside put skew at short maturities
        float invSqrtT = 1.0 / sqrt(tau + 0.11);
        float skewBreath = 1.0 + 0.14 * sin(t * 0.68);
        float smile = 0.54 * (k * k) * invSqrtT * skewBreath;
        float putSkew = -0.44 * k * exp(-tau * 1.25) * skewBreath;
        float atmGamma = 0.44 * exp(-k * k * 8.5) * exp(-tau * 1.85);
        float termSlope = -0.26 * sqrt(tau);
        float microVol = 0.05 * sin(k * 5.0 - t * 0.9) * exp(-tau * 1.1);

        float sigma = smile + putSkew + atmGamma + termSlope + microVol;
        float y = clamp(sigma, -0.88, 1.55) * 0.96 - 0.18;

        vec3 p = vec3(x, y, z);
        float ridgeGlow = clamp(0.22 + atmGamma * 1.95 + max(0.0, smile + putSkew) * 0.45, 0.0, 1.0);
        return vec4(p, ridgeGlow);
    }

    // 4. COMPUTER SCIENCE: Quantum Bloch-Sphere & SU(2) Unitary Interference Lattice
    float th = clamp(v, 0.004, 0.996) * PI;
    float ph = u * TAU;
    float sinT = sin(th);
    float cosT = cos(th);

    // Crisp geodesic crystalline interference ripples on unit Bloch sphere
    float unitaryWave = 0.075 * sin(4.0 * th) * cos(4.0 * ph - t * 1.15)
                      + 0.045 * cos(6.0 * ph + t * 0.85) * sinT * sinT;
    float rad = 1.66 + unitaryWave;

    vec3 p = vec3(
        rad * sinT * cos(ph),
        rad * cosT,
        rad * sinT * sin(ph)
    );
    float field = clamp(0.5 + 0.45 * sin(4.0 * th - 2.0 * ph + t * 1.2), 0.0, 1.0);
    return vec4(p, field);
}

// Smooth staggered morph between fromIdx and toIdx with sweeping phase-wave cascade across (u, v)
vec4 evalMorphedManifold(int fromIdx, int toIdx, vec2 uv, float morphT, float t) {
    if (fromIdx == toIdx || morphT >= 0.999) {
        return evalDomainForm(toIdx, uv, t);
    }
    if (morphT <= 0.001) {
        return evalDomainForm(fromIdx, uv, t);
    }
    // Sweeping organic wave stagger across the surface so vertices unfold fluidly
    float waveDelay = 0.16 * (0.5 + 0.5 * sin(uv.x * TAU + uv.y * PI));
    float localT = clamp((morphT - waveDelay * 0.55) / (1.0 - waveDelay * 0.55), 0.0, 1.0);
    // Smooth quintic S-curve
    float s = localT * localT * localT * (localT * (localT * 6.0 - 15.0) + 10.0);

    vec4 a = evalDomainForm(fromIdx, uv, t);
    vec4 b = evalDomainForm(toIdx, uv, t);

    // Subtle helical swirl impulse mid-morph so closed <-> open folding feels sculptural
    float mid = sin(s * PI);
    float twist = mid * 0.55;
    float ct = cos(twist), st = sin(twist);
    vec3 p = mix(a.xyz, b.xyz, s);
    p.xz = mat2(ct, -st, st, ct) * p.xz;
    p *= (1.0 + 0.06 * mid);

    return vec4(p, mix(a.w, b.w, s));
}
`;

    const VS_GLASS = `
precision highp float;
${GLSL_MANIFOLD_COMMON}

uniform float uTime;
uniform int uFromIdx;
uniform int uToIdx;
uniform float uMorphT;

varying vec3 vWorldPos;
varying vec3 vNormalView;
varying vec3 vViewPos;
varying vec2 vUv;
varying float vField;

void main() {
    vUv = uv;
    vec4 sample0 = evalMorphedManifold(uFromIdx, uToIdx, uv, uMorphT, uTime);
    vec3 pos = sample0.xyz;

    // Finite-difference tangent frame for smooth real-time normals across all morph states
    float eps = 0.0045;
    vec2 uvU = vec2(min(0.999, uv.x + eps), uv.y);
    vec2 uvV = vec2(uv.x, min(0.999, uv.y + eps));
    vec3 dU = evalMorphedManifold(uFromIdx, uToIdx, uvU, uMorphT, uTime).xyz - pos;
    vec3 dV = evalMorphedManifold(uFromIdx, uToIdx, uvV, uMorphT, uTime).xyz - pos;
    vec3 nLocal = cross(dU, dV);
    float nLen = length(nLocal);
    nLocal = (nLen > 1e-5) ? (nLocal / nLen) : normalize(pos + vec3(0.0, 0.001, 0.0));

    vec4 mvPos = modelViewMatrix * vec4(pos, 1.0);
    vViewPos = -mvPos.xyz;
    vNormalView = normalize(normalMatrix * nLocal);
    vWorldPos = (modelMatrix * vec4(pos, 1.0)).xyz;
    vField = sample0.w;

    gl_Position = projectionMatrix * mvPos;
}
`;

    const FS_GLASS = `
precision highp float;

uniform float uTime;
uniform float uOpacity;
uniform float uUnfold;
uniform float uLatticeMode;
uniform float uPassSide; // 0.0 = back face interior, 1.0 = front face Fresnel glass
uniform float uEqBoost;
uniform vec3 uAccent;
uniform vec3 uAccentAlt;

varying vec3 vWorldPos;
varying vec3 vNormalView;
varying vec3 vViewPos;
varying vec2 vUv;
varying float vField;

void main() {
    if (uOpacity <= 0.002) discard;

    vec3 N = normalize(vNormalView);
    if (!gl_FrontFacing) N = -N;
    vec3 V = normalize(vViewPos);
    float ndotv = clamp(dot(N, V), 0.0, 1.0);

    // Physical Fresnel rim & thin-film iridescent glass response
    float fresnel = pow(1.0 - ndotv, 2.75);
    float fresnelWide = pow(1.0 - ndotv, 1.35);

    // Dual studio key + cool deep-space rim lights
    vec3 L1 = normalize(vec3(0.58, 0.72, 0.55));
    vec3 L2 = normalize(vec3(-0.72, -0.35, 0.60));
    vec3 H1 = normalize(L1 + V);
    vec3 H2 = normalize(L2 + V);
    float spec1 = pow(max(dot(N, H1), 0.0), 42.0);
    float spec2 = pow(max(dot(N, H2), 0.0), 18.0);

    // Thin-film iridescent pearl/sapphire sheen modulated by view angle & curvature field
    float iridPhase = (1.0 - ndotv) * 4.2 + vField * 2.4 + uTime * 0.25;
    vec3 iridTint = 0.5 + 0.5 * cos(iridPhase + vec3(0.0, 1.1, 2.3));
    // Rich dark smoked obsidian-sapphire interior so jewel-tone rims & contours pop dramatically
    vec3 sapphireCore = mix(vec3(0.014, 0.032, 0.090), vec3(0.048, 0.105, 0.245), fresnelWide);
    vec3 pearlSheen = mix(vec3(0.42, 0.66, 0.98), iridTint * 0.78 + 0.22, 0.28);

    // Delicate embedded micro-contour grid on the glass surface (brightens in Pure Lattice mode)
    vec2 gridUv = vUv * vec2(22.0, 22.0);
    vec2 gf = abs(fract(gridUv - 0.5) - 0.5);
    float gLine = 1.0 - smoothstep(0.015, 0.046, min(gf.x, gf.y));

    vec3 col;
    float alpha;
    if (uPassSide < 0.5) {
        // Interior back-face pass: deep obsidian-sapphire internal volume & jewel-tone subsurface glow
        col = sapphireCore * 0.95 + uAccent * (0.28 * fresnel + 0.18 * vField);
        col += uAccent * gLine * mix(0.14, 0.30, uLatticeMode);
        alpha = mix(0.22 + 0.20 * fresnel, 0.04, uLatticeMode);
    } else {
        // Front-face pass: dark sapphire glass + vivid jewel-tone Fresnel rim + crisp specular
        col = sapphireCore * (0.58 + 0.28 * vField);
        col += pearlSheen * (fresnel * 0.22 + spec1 * 0.62);
        col += uAccent * (fresnel * (1.45 + 0.55 * uEqBoost) + spec2 * 0.52 + vField * 0.32);
        col += uAccentAlt * (pow(fresnel, 2.3) * 0.85 + spec1 * 0.45);
        // Subtle travelling specular sweep across glass contour lines
        float wave = 0.5 + 0.5 * sin((vUv.x + vUv.y) * 12.566 - uTime * 1.6);
        col += mix(uAccent, uAccentAlt, wave * 0.45) * gLine * mix(0.24, 0.58, uLatticeMode);
        alpha = mix(0.18 + 0.62 * fresnel + 0.14 * spec1, 0.04 + 0.16 * fresnel + 0.18 * gLine, uLatticeMode);
    }

    float vis = uUnfold * uOpacity;
    gl_FragColor = vec4(col * vis, clamp(alpha * vis, 0.0, 0.94));
}
`;

    const VS_FILAMENTS = `
precision highp float;
${GLSL_MANIFOLD_COMMON}

attribute vec2 aParamUv;
attribute float aLineMeta; // fractional line index & family (u-curve vs v-curve)

uniform float uTime;
uniform int uFromIdx;
uniform int uToIdx;
uniform float uMorphT;

varying float vAlong;
varying float vMeta;
varying float vField;
varying float vViewDepth;

void main() {
    vec4 s = evalMorphedManifold(uFromIdx, uToIdx, aParamUv, uMorphT, uTime);
    // Offset microscopically outward along approximate radial/normal direction to prevent z-fighting
    vec3 pos = s.xyz * 1.0035;
    vec4 mvPos = modelViewMatrix * vec4(pos, 1.0);
    vAlong = (aLineMeta >= 0.0) ? aParamUv.x : aParamUv.y;
    vMeta = abs(aLineMeta);
    vField = s.w;
    vViewDepth = clamp((-mvPos.z - 4.0) / 8.5, 0.0, 1.0);
    gl_Position = projectionMatrix * mvPos;
}
`;

    const FS_FILAMENTS = `
precision highp float;

uniform float uTime;
uniform float uOpacity;
uniform float uUnfold;
uniform float uLatticeMode;
uniform float uEqBoost;
uniform vec3 uAccent;
uniform vec3 uAccentAlt;

varying float vAlong;
varying float vMeta;
varying float vField;
varying float vViewDepth;

void main() {
    if (uOpacity <= 0.002) discard;

    // Travelling luminous HDR energy pulses along every geodesic filament
    float speed = 0.28 + 0.12 * fract(vMeta * 7.31);
    float phase = fract(vAlong - uTime * speed + vMeta * 1.6180339);
    float pulseHead = exp(-pow(min(phase, 1.0 - phase) / 0.055, 2.0));
    float pulseTail = exp(-phase * 5.5) * smoothstep(0.0, 0.02, phase) * 0.55;
    float pulse = pulseHead + pulseTail;

    // Depth cue keeps front filaments sharp & vivid while far-side filaments recede atmospherically
    float depthFade = mix(1.0, 0.36, vViewDepth);
    float baseIntensity = mix(0.46, 0.88, uLatticeMode) * depthFade;
    float hdrPulse = pulse * (1.75 + 0.60 * uEqBoost) * depthFade;

    vec3 baseCol = mix(vec3(0.28, 0.48, 0.88), uAccent, 0.88);
    vec3 col = baseCol * baseIntensity + mix(uAccent * 1.35, uAccentAlt * 1.15, 0.38 + 0.30 * vField) * hdrPulse;
    float alpha = clamp((baseIntensity * 0.84 + pulse * 0.94) * uUnfold * uOpacity, 0.0, 1.0);
    if (alpha <= 0.003) discard;

    gl_FragColor = vec4(col * uUnfold * uOpacity, alpha);
}
`;

    const VS_NODES = `
precision highp float;
${GLSL_MANIFOLD_COMMON}

attribute vec2 aNodeUv;
attribute float aNodeSeed;

uniform float uTime;
uniform float uDpr;
uniform int uFromIdx;
uniform int uToIdx;
uniform float uMorphT;

varying float vSeed;
varying float vField;

void main() {
    vec4 s = evalMorphedManifold(uFromIdx, uToIdx, aNodeUv, uMorphT, uTime);
    vec4 mvPos = modelViewMatrix * vec4(s.xyz * 1.012, 1.0);
    gl_Position = projectionMatrix * mvPos;
    float breathe = 0.85 + 0.25 * sin(uTime * 2.2 + aNodeSeed * 6.283);
    float dist = max(2.5, -mvPos.z);
    gl_PointSize = clamp((36.0 / dist) * uDpr * breathe * (0.78 + 0.42 * fract(aNodeSeed * 3.7)), 4.0, 26.0);
    vSeed = aNodeSeed;
    vField = s.w;
}
`;

    const FS_NODES = `
precision highp float;

uniform float uTime;
uniform float uOpacity;
uniform float uUnfold;
uniform vec3 uAccent;
uniform vec3 uAccentAlt;

varying float vSeed;
varying float vField;

void main() {
    vec2 p = gl_PointCoord * 2.0 - 1.0;
    float d2 = dot(p, p);
    if (d2 > 1.0) discard;

    float core = exp(-d2 * 12.0);
    float halo = exp(-d2 * 3.0);
    float tw = 0.78 + 0.22 * sin(uTime * 2.8 + vSeed * 19.0);
    vec3 col = mix(uAccent * 1.35, uAccentAlt * 1.45, smoothstep(0.18, 0.78, core)) * (halo * 0.92 + core * 2.45) * tw;
    float alpha = clamp(halo * uUnfold * uOpacity, 0.0, 1.0);
    gl_FragColor = vec4(col * uUnfold * uOpacity, alpha);
}
`;

    const VS_HALO = `
precision highp float;
varying float vAng;
void main() {
    vAng = atan(position.z, position.x);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

    const FS_HALO = `
precision highp float;
uniform float uTime;
uniform float uOpacity;
uniform float uUnfold;
uniform vec3 uAccent;
varying float vAng;
void main() {
    float sweep = 0.35 + 0.65 * pow(0.5 + 0.5 * sin(vAng * 2.0 - uTime * 0.45), 2.0);
    float alpha = 0.14 * sweep * uUnfold * uOpacity;
    gl_FragColor = vec4(uAccent * (0.65 + 0.35 * sweep), alpha);
}
`;

    /* CPU mirror of evalDomainForm used strictly for lightweight 3D projection of the 3 hover landmarks */
    function evalDomainPointCPU(id, u, v, t, out) {
        const TAU = Math.PI * 2.0;
        const PI = Math.PI;
        if (id === 0) {
            const th = u * TAU, ph = v * TAU;
            const r1 = 0.73 + 0.085 * Math.sin(2.5 * th - 1.5 * ph + t * 0.35);
            const r2 = Math.sqrt(Math.max(0.06, 1.0 - r1 * r1));
            const x4 = r1 * Math.cos(th), y4 = r1 * Math.sin(th);
            const z4 = r2 * Math.cos(ph + th), w4 = r2 * Math.sin(ph + th);
            const a4 = t * 0.24, c4 = Math.cos(a4), s4 = Math.sin(a4);
            const rx = x4 * c4 - w4 * s4, rw = x4 * s4 + w4 * c4;
            const ry = y4 * c4 - z4 * s4, rz = y4 * s4 + z4 * c4;
            const k = 1.72 / Math.max(0.62, 1.48 - rw * 0.54);
            return out.set(rx * k, rz * k, ry * k);
        }
        if (id === 1) {
            const th = Math.max(0.004, Math.min(0.996, v)) * PI;
            const ph = u * TAU;
            const sinT = Math.sin(th), cosT = Math.cos(th);
            const y32 = (sinT * sinT * cosT) * Math.cos(2.0 * ph - t * 0.55) * 2.598;
            const y42 = (sinT * sinT * (7.0 * cosT * cosT - 1.0)) * Math.cos(2.0 * ph + t * 0.35) * 0.24;
            const breath = 0.5 + 0.5 * Math.sin(t * 0.65);
            const psi = y32 + (y32 * 0.82 + y42 * 0.45 - y32) * (breath * 0.55);
            const rad = 0.34 + 1.66 * Math.abs(psi);
            return out.set(rad * sinT * Math.cos(ph), rad * cosT, rad * sinT * Math.sin(ph));
        }
        if (id === 2) {
            const qx = (u - 0.5) * 2.0, qy = (v - 0.5) * 2.0;
            const rSq = Math.max(Math.abs(qx), Math.abs(qy));
            const rEu = Math.hypot(qx, qy);
            const scale = 1.0 + (rSq / Math.max(rEu, 1e-4) - 1.0) * 0.42;
            const x = qx * scale * 2.25, z = qy * scale * 2.25;
            const bowl = 0.22 * (x * x + z * z);
            const gMin = -1.28 * Math.exp(-((x + 0.72) ** 2 + (z - 0.54) ** 2) * 1.12);
            const lMin = -0.94 * Math.exp(-((x - 0.92) ** 2 + (z + 0.64) ** 2) * 1.28);
            const saddle = 0.78 * Math.exp(-((x - 0.14) ** 2 + (z + 0.08) ** 2) * 1.48);
            const ripple = 0.16 * Math.sin(x * 2.4 + t * 0.45) * Math.cos(z * 2.2 - t * 0.38);
            const loss = bowl + gMin + lMin + saddle + ripple;
            const edgeTaper = Math.max(0.0, Math.min(1.0, (2.55 - Math.hypot(x, z)) / 1.0));
            const smoothEdge = edgeTaper * edgeTaper * (3.0 - 2.0 * edgeTaper);
            const y = (loss - 0.15) * (0.72 + 0.28 * smoothEdge);
            return out.set(x, y * 0.88 - 0.12, z);
        }
        if (id === 3) {
            const k = (u - 0.5) * 2.0;
            const tau = 0.08 + 0.92 * v;
            const x = k * 2.22, z = (v - 0.5) * 3.95;
            const invSqrtT = 1.0 / Math.sqrt(tau + 0.14);
            const skewBreath = 1.0 + 0.12 * Math.sin(t * 0.68);
            const smile = 0.46 * (k * k) * invSqrtT * skewBreath;
            const putSkew = -0.38 * k * Math.exp(-tau * 1.35) * skewBreath;
            const atmGamma = 0.34 * Math.exp(-k * k * 9.5) * Math.exp(-tau * 2.0);
            const termSlope = -0.22 * Math.sqrt(tau);
            const microVol = 0.045 * Math.sin(k * 5.0 - t * 0.9) * Math.exp(-tau * 1.2);
            const sigma = Math.max(-0.85, Math.min(1.45, smile + putSkew + atmGamma + termSlope + microVol));
            return out.set(x, sigma * 0.95 - 0.22, z);
        }
        const th = Math.max(0.004, Math.min(0.996, v)) * PI;
        const ph = u * TAU;
        const sinT = Math.sin(th), cosT = Math.cos(th);
        const wave = 0.075 * Math.sin(4.0 * th) * Math.cos(4.0 * ph - t * 1.15)
                   + 0.045 * Math.cos(6.0 * ph + t * 0.85) * sinT * sinT;
        const rad = 1.66 + wave;
        return out.set(rad * sinT * Math.cos(ph), rad * cosT, rad * sinT * Math.sin(ph));
    }

    function computeScale(w, h) {
        const isNarrow = w < 760;
        const base = Math.min(h * 0.00105, 0.96);
        return isNarrow ? Math.max(0.58, base * 0.70) : Math.max(0.76, base);
    }

    class ResearchManifoldStage {
        constructor() {
            this.THREE = null;
            this.scene = null;
            this.rootGroup = null;
            this.spinGroup = null;
            this.bloomThreshold = 0.76;
            this.bloomStrength = 0.58;
            this.bloomIterations = 3;
            this.maxDpr = 1.5;

            this._camera = null;
            this._vpWidth = 1440;
            this._vpHeight = 900;
            this._isNarrow = false;
            this._scale = 0.96;
            this._posX = 2.05;
            this._posY = 0.0;

            this._fromIdx = 0;
            this._toIdx = 0;
            this._morphElapsed = MORPH_DURATION;
            this._morphT = 1.0;

            this._latticeMode = false;
            this._latticeBlend = 0.0;
            this._unfoldElapsed = 0.0;
            this._elapsedTime = 0.0;
            this._yaw = 0.4;
            this._pitch = (DOMAINS[0].pitchDeg * Math.PI) / 180.0;
            this._parallaxX = 0.0;
            this._parallaxY = 0.0;
            this._eqBoost = 0.0;

            this._curAccent = null;
            this._curAccentAlt = null;
            this._targetAccent = null;
            this._targetAccentAlt = null;

            this._glassGeo = null;
            this._glassBackMat = null;
            this._glassFrontMat = null;
            this._filGeo = null;
            this._filMat = null;
            this._nodeGeo = null;
            this._nodeMat = null;
            this._haloGeo = null;
            this._haloMat = null;

            this._projVec = null;
            this._projLandmarks = [];
            this._screenCenter = { x: 940, y: 450, radiusPx: 240 };
            this._domListeners = [];
            this._initialized = false;
        }

        _buildManifoldGeometry(THREE) {
            const geo = new THREE.PlaneGeometry(1, 1, MESH_SEGS_U, MESH_SEGS_V);
            return geo;
        }

        _buildFilamentGeometry(THREE) {
            const totalSegs = (FILAMENT_U_LINES + FILAMENT_V_LINES) * FILAMENT_SAMPLES;
            const pos = new Float32Array(totalSegs * 2 * 3);
            const paramUv = new Float32Array(totalSegs * 2 * 2);
            const meta = new Float32Array(totalSegs * 2);

            let pIdx = 0;
            let uvIdx = 0;
            let mIdx = 0;

            // U-geodesics (constant v, sweeping u in [0, 1])
            for (let li = 0; li < FILAMENT_U_LINES; li++) {
                const vConst = (li + 0.5) / FILAMENT_U_LINES;
                const mVal = (li + 1) / (FILAMENT_U_LINES + 1);
                for (let s = 0; s < FILAMENT_SAMPLES; s++) {
                    const u0 = s / FILAMENT_SAMPLES;
                    const u1 = (s + 1) / FILAMENT_SAMPLES;
                    pos[pIdx++] = u0; pos[pIdx++] = vConst; pos[pIdx++] = 0;
                    pos[pIdx++] = u1; pos[pIdx++] = vConst; pos[pIdx++] = 0;
                    paramUv[uvIdx++] = u0; paramUv[uvIdx++] = vConst;
                    paramUv[uvIdx++] = u1; paramUv[uvIdx++] = vConst;
                    meta[mIdx++] = mVal;
                    meta[mIdx++] = mVal;
                }
            }

            // V-geodesics (constant u, sweeping v in [0, 1])
            for (let li = 0; li < FILAMENT_V_LINES; li++) {
                const uConst = li / FILAMENT_V_LINES;
                const mVal = -((li + 1) / (FILAMENT_V_LINES + 1));
                for (let s = 0; s < FILAMENT_SAMPLES; s++) {
                    const v0 = s / FILAMENT_SAMPLES;
                    const v1 = (s + 1) / FILAMENT_SAMPLES;
                    pos[pIdx++] = uConst; pos[pIdx++] = v0; pos[pIdx++] = 0;
                    pos[pIdx++] = uConst; pos[pIdx++] = v1; pos[pIdx++] = 0;
                    paramUv[uvIdx++] = uConst; paramUv[uvIdx++] = v0;
                    paramUv[uvIdx++] = uConst; paramUv[uvIdx++] = v1;
                    meta[mIdx++] = mVal;
                    meta[mIdx++] = mVal;
                }
            }

            const geo = new THREE.BufferGeometry();
            geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
            geo.setAttribute("aParamUv", new THREE.BufferAttribute(paramUv, 2));
            geo.setAttribute("aLineMeta", new THREE.BufferAttribute(meta, 1));
            return geo;
        }

        _buildNodeGeometry(THREE) {
            const count = DOMAINS[0].nodes.length;
            const pos = new Float32Array(count * 3);
            const nodeUv = new Float32Array(count * 2);
            const seeds = new Float32Array(count);
            for (let i = 0; i < count; i++) {
                nodeUv[i * 2] = DOMAINS[0].nodes[i][0];
                nodeUv[i * 2 + 1] = DOMAINS[0].nodes[i][1];
                seeds[i] = (i + 0.5) / count;
            }
            const geo = new THREE.BufferGeometry();
            geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
            geo.setAttribute("aNodeUv", new THREE.BufferAttribute(nodeUv, 2));
            geo.setAttribute("aNodeSeed", new THREE.BufferAttribute(seeds, 1));
            return geo;
        }

        _syncNodeUvs(domainIdx) {
            if (!this._nodeGeo) return;
            const attr = this._nodeGeo.getAttribute("aNodeUv");
            if (!attr) return;
            const list = DOMAINS[domainIdx].nodes;
            const arr = attr.array;
            for (let i = 0; i < list.length && i * 2 + 1 < arr.length; i++) {
                arr[i * 2] = list[i][0];
                arr[i * 2 + 1] = list[i][1];
            }
            attr.needsUpdate = true;
        }

        _buildHaloGeometry(THREE) {
            const segs = 128;
            const pts = new Float32Array(segs * 3);
            const r = 2.68;
            for (let i = 0; i < segs; i++) {
                const a = (i / segs) * Math.PI * 2.0;
                pts[i * 3] = Math.cos(a) * r;
                pts[i * 3 + 1] = -0.58;
                pts[i * 3 + 2] = Math.sin(a) * r;
            }
            const geo = new THREE.BufferGeometry();
            geo.setAttribute("position", new THREE.BufferAttribute(pts, 3));
            return geo;
        }

        init(ctx) {
            if (this._initialized) return;
            const THREE = (ctx && ctx.THREE) || root.THREE;
            if (!THREE) throw new Error("[ResearchManifoldStage] THREE not available.");
            this.THREE = THREE;
            this._camera = (ctx && ctx.camera) || null;

            const w = (ctx && ctx.width) || (typeof window !== "undefined" ? window.innerWidth : 1440);
            const h = (ctx && ctx.height) || (typeof window !== "undefined" ? window.innerHeight : 900);
            const isMobile = w <= 768;
            this.maxDpr = isMobile ? 1.25 : 1.75;
            const dpr = (ctx && ctx.dpr) || (typeof window !== "undefined" ? Math.min(window.devicePixelRatio || 1, this.maxDpr) : 1);

            this.scene = new THREE.Scene();
            this.scene.background = null;
            this.bloomThreshold = 0.76;
            this.bloomStrength = 0.58;
            this.bloomIterations = 3;

            this._vpWidth = Math.max(1, w);
            this._vpHeight = Math.max(1, h);
            this._isNarrow = w < 760;
            this._scale = computeScale(w, h);
            this._posX = this._isNarrow ? 0.0 : 2.35;

            this.rootGroup = new THREE.Group();
            this.rootGroup.position.set(this._posX, this._posY, this._isNarrow ? -1.4 : -0.6);
            this.rootGroup.scale.setScalar(this._scale);
            this.scene.add(this.rootGroup);

            this.spinGroup = new THREE.Group();
            this.rootGroup.add(this.spinGroup);

            const d0 = DOMAINS[0];
            this._curAccent = new THREE.Vector3(d0.accent[0], d0.accent[1], d0.accent[2]);
            this._curAccentAlt = new THREE.Vector3(d0.accentAlt[0], d0.accentAlt[1], d0.accentAlt[2]);
            this._targetAccent = this._curAccent.clone();
            this._targetAccentAlt = this._curAccentAlt.clone();
            this._projVec = new THREE.Vector3();

            // 1. Two-pass translucent obsidian-sapphire iridescent Fresnel glass shell
            this._glassGeo = this._buildManifoldGeometry(THREE);
            const sharedGlassUniforms = () => ({
                uTime: { value: 0.0 },
                uFromIdx: { value: 0 },
                uToIdx: { value: 0 },
                uMorphT: { value: 1.0 },
                uOpacity: { value: 1.0 },
                uUnfold: { value: 0.0 },
                uLatticeMode: { value: 0.0 },
                uPassSide: { value: 0.0 },
                uEqBoost: { value: 0.0 },
                uAccent: { value: this._curAccent },
                uAccentAlt: { value: this._curAccentAlt }
            });

            this._glassBackMat = new THREE.ShaderMaterial({
                vertexShader: VS_GLASS,
                fragmentShader: FS_GLASS,
                uniforms: sharedGlassUniforms(),
                transparent: true,
                depthWrite: false,
                depthTest: true,
                side: THREE.BackSide,
                blending: THREE.NormalBlending
            });
            const glassBackMesh = new THREE.Mesh(this._glassGeo, this._glassBackMat);
            glassBackMesh.frustumCulled = false;
            glassBackMesh.renderOrder = 1;
            this.spinGroup.add(glassBackMesh);

            const frontUniforms = sharedGlassUniforms();
            frontUniforms.uPassSide.value = 1.0;
            this._glassFrontMat = new THREE.ShaderMaterial({
                vertexShader: VS_GLASS,
                fragmentShader: FS_GLASS,
                uniforms: frontUniforms,
                transparent: true,
                depthWrite: false,
                depthTest: true,
                side: THREE.FrontSide,
                blending: THREE.AdditiveBlending
            });
            const glassFrontMesh = new THREE.Mesh(this._glassGeo, this._glassFrontMat);
            glassFrontMesh.frustumCulled = false;
            glassFrontMesh.renderOrder = 2;
            this.spinGroup.add(glassFrontMesh);

            // 2. Glowing Geodesic Contour Filaments with travelling HDR pulses
            this._filGeo = this._buildFilamentGeometry(THREE);
            this._filMat = new THREE.ShaderMaterial({
                vertexShader: VS_FILAMENTS,
                fragmentShader: FS_FILAMENTS,
                uniforms: {
                    uTime: { value: 0.0 },
                    uFromIdx: { value: 0 },
                    uToIdx: { value: 0 },
                    uMorphT: { value: 1.0 },
                    uOpacity: { value: 1.0 },
                    uUnfold: { value: 0.0 },
                    uLatticeMode: { value: 0.0 },
                    uEqBoost: { value: 0.0 },
                    uAccent: { value: this._curAccent },
                    uAccentAlt: { value: this._curAccentAlt }
                },
                transparent: true,
                depthWrite: false,
                depthTest: true,
                blending: THREE.AdditiveBlending
            });
            const filMesh = new THREE.LineSegments(this._filGeo, this._filMat);
            filMesh.frustumCulled = false;
            filMesh.renderOrder = 3;
            this.spinGroup.add(filMesh);

            // 3. Luminous Accent Nodes anchored on key domain coordinates
            this._nodeGeo = this._buildNodeGeometry(THREE);
            this._nodeMat = new THREE.ShaderMaterial({
                vertexShader: VS_NODES,
                fragmentShader: FS_NODES,
                uniforms: {
                    uTime: { value: 0.0 },
                    uDpr: { value: dpr },
                    uFromIdx: { value: 0 },
                    uToIdx: { value: 0 },
                    uMorphT: { value: 1.0 },
                    uOpacity: { value: 1.0 },
                    uUnfold: { value: 0.0 },
                    uAccent: { value: this._curAccent },
                    uAccentAlt: { value: this._curAccentAlt }
                },
                transparent: true,
                depthWrite: false,
                depthTest: false,
                blending: THREE.AdditiveBlending
            });
            const nodePts = new THREE.Points(this._nodeGeo, this._nodeMat);
            nodePts.frustumCulled = false;
            nodePts.renderOrder = 4;
            this.spinGroup.add(nodePts);

            // 4. Subtle equatorial orbital grounding ring
            this._haloGeo = this._buildHaloGeometry(THREE);
            this._haloMat = new THREE.ShaderMaterial({
                vertexShader: VS_HALO,
                fragmentShader: FS_HALO,
                uniforms: {
                    uTime: { value: 0.0 },
                    uOpacity: { value: 1.0 },
                    uUnfold: { value: 0.0 },
                    uAccent: { value: this._curAccent }
                },
                transparent: true,
                depthWrite: false,
                depthTest: true,
                blending: THREE.AdditiveBlending
            });
            const haloRing = new THREE.LineLoop(this._haloGeo, this._haloMat);
            haloRing.frustumCulled = false;
            haloRing.renderOrder = 0;
            this.rootGroup.add(haloRing);

            this._bindDomainRowHover();
            this._syncReadout();
            this._initialized = true;
        }

        _bindDomainRowHover() {
            if (typeof document === "undefined") return;
            const rows = document.querySelectorAll("#domains .home-domain-row");
            rows.forEach((row, idx) => {
                const href = (row.getAttribute("href") || "").replace(/\/+$/, "");
                const match = DOMAINS.find((d) => d.href === href) || DOMAINS[idx % DOMAINS.length];
                if (!match) return;
                const activate = () => { this.setDomain(match.key); };
                row.addEventListener("pointerenter", activate, { passive: true });
                row.addEventListener("focus", activate, { passive: true });
                this._domListeners.push([row, "pointerenter", activate], [row, "focus", activate]);
            });
        }

        setDomain(keyOrIndex) {
            if (!this._initialized) return false;
            let nextIdx = -1;
            if (typeof keyOrIndex === "number") {
                nextIdx = ((keyOrIndex % DOMAINS.length) + DOMAINS.length) % DOMAINS.length;
            } else if (typeof keyOrIndex === "string") {
                nextIdx = DOMAINS.findIndex((d) => d.key === keyOrIndex || d.href === keyOrIndex);
            }
            if (nextIdx < 0 || nextIdx === this._toIdx) return false;

            // Start smooth morph from current target (or current mid-morph) to nextIdx
            this._fromIdx = this._toIdx;
            this._toIdx = nextIdx;
            this._morphElapsed = 0.0;
            this._morphT = 0.0;
            const dom = DOMAINS[nextIdx];
            this._targetAccent.set(dom.accent[0], dom.accent[1], dom.accent[2]);
            this._targetAccentAlt.set(dom.accentAlt[0], dom.accentAlt[1], dom.accentAlt[2]);
            this._syncNodeUvs(nextIdx);
            this._syncReadout();
            return true;
        }

        onClick() {
            if (!this._initialized) return;
            this.setDomain((this._toIdx + 1) % DOMAINS.length);
        }

        toggleVisualMode() {
            if (!this._initialized) return false;
            this._latticeMode = !this._latticeMode;
            this._syncReadout();
            return this._latticeMode;
        }

        // Backwards-compatible alias if triggered from older HUD handler
        toggleScanSpeed() {
            return this.toggleVisualMode();
        }

        getScene() {
            return this.scene;
        }

        _buildLiveTelemetry(dom, t) {
            if (dom.idx === 0) {
                const rotDeg = ((t * 13.75) % 360).toFixed(1);
                return `χ = −10 · genus g = 6 · 4D phase θ₄ = ${rotDeg}°`;
            }
            if (dom.idx === 1) {
                const phaseDeg = ((t * 31.5) % 360).toFixed(0);
                const mixP = (0.5 + 0.5 * Math.sin(t * 0.65)).toFixed(2);
                return `(ℓ, m) = (3, 2) · arg ψ = ${phaseDeg}° · |⟨Y₃²|ψ⟩|² = ${mixP}`;
            }
            if (dom.idx === 2) {
                const grad = (0.14 + 0.09 * Math.abs(Math.sin(t * 0.85))).toFixed(3);
                const lossVal = (0.082 + 0.018 * Math.cos(t * 0.6)).toFixed(3);
                return `ℒ(θ) = ${lossVal} · ‖∇ℒ‖ = ${grad} · 2 minima · 1 saddle`;
            }
            if (dom.idx === 3) {
                const atm = (18.4 + 1.6 * Math.sin(t * 0.68)).toFixed(1);
                const skew = (-4.2 - 0.5 * Math.sin(t * 0.68)).toFixed(2);
                return `σ_ATM = ${atm}% · 25Δ skew = ${skew}% · T ∈ [1M, 2Y]`;
            }
            const thetaDeg = (54.0 + 18.0 * Math.sin(t * 0.72)).toFixed(1);
            const phiDeg = ((t * 48.0) % 360).toFixed(0);
            return `θ = ${thetaDeg}° · φ = ${phiDeg}° · F(|ψ⟩, U|0⟩) = 0.998`;
        }

        _updateProjectedLandmarks() {
            if (!this._camera || !this.spinGroup || !this._projVec) return;
            const dom = DOMAINS[this._toIdx];
            const specs = dom.landmarks;
            if (this._projLandmarks.length !== specs.length) {
                this._projLandmarks = specs.map((s) => ({ key: s.key, title: s.title, sub: s.sub, x: 0, y: 0 }));
            }
            for (let i = 0; i < specs.length; i++) {
                const s = specs[i];
                const lm = this._projLandmarks[i];
                lm.key = s.key;
                lm.title = s.title;
                lm.sub = s.sub;
                evalDomainPointCPU(dom.idx, s.u, s.v, this._elapsedTime, this._projVec);
                this._projVec.applyMatrix4(this.spinGroup.matrixWorld).project(this._camera);
                lm.x = (this._projVec.x * 0.5 + 0.5) * this._vpWidth;
                lm.y = (-this._projVec.y * 0.5 + 0.5) * this._vpHeight;
            }
        }

        getReadout() {
            const dom = DOMAINS[this._toIdx];
            const progressPct = ((this._toIdx + 1) / DOMAINS.length) * 100;
            return {
                domainKey: dom.key,
                domainIdx: dom.idx,
                domainLabel: dom.label,
                kicker: dom.kicker,
                chip1: dom.chip1,
                chip1Tex: dom.chip1Tex,
                chip1Title: dom.chip1Title,
                op: dom.op,
                opTex: dom.opTex,
                chip2: dom.chip2,
                chip2Tex: dom.chip2Tex,
                chip2Title: dom.chip2Title,
                legend: dom.legend,
                readout: this._buildLiveTelemetry(dom, this._elapsedTime),
                progressPct,
                modeLabel: this._latticeMode ? "Lattice" : "Glass",
                shapeLabel: dom.label,
                accentHex: `rgb(${Math.round(dom.accent[0] * 255)}, ${Math.round(dom.accent[1] * 255)}, ${Math.round(dom.accent[2] * 255)})`,
                screenCenter: {
                    x: this._screenCenter.x,
                    y: this._screenCenter.y,
                    radiusPx: this._screenCenter.radiusPx
                },
                proj3D: {
                    landmarks: this._projLandmarks
                }
            };
        }

        _syncReadout() {
            if (typeof window !== "undefined") {
                window.__MANIFOLD_READOUT__ = this.getReadout();
            }
        }

        resize(w, h, dpr) {
            if (!this._initialized) return;
            const isMobile = w <= 768;
            this.maxDpr = isMobile ? 1.25 : 1.75;
            const effDpr = typeof dpr === "number" ? dpr : (typeof window !== "undefined" ? Math.min(window.devicePixelRatio || 1, this.maxDpr) : 1);
            this._vpWidth = Math.max(1, w);
            this._vpHeight = Math.max(1, h);
            this._isNarrow = w < 760;
            this._scale = computeScale(w, h);
            if (this._nodeMat) {
                this._nodeMat.uniforms.uDpr.value = effDpr;
            }
        }

        update(dt, state) {
            if (!this._initialized) return;
            const st = state || {};
            const stepDt = Math.min(0.05, Math.max(0.0, dt || 0.016));
            const motion = st.reducedMotion ? 0.25 : 1.0;

            const eqObj = (typeof window !== "undefined") && window.__SECTION_EQ_MODE__;
            const eqMode = (eqObj && eqObj.sim === "hub:domain-math") ? (eqObj.mode || 0) : 0;
            this._eqBoost += (((eqMode !== 0) ? 1.0 : 0.0) - this._eqBoost) * Math.min(1.0, stepDt * 6.0);

            this._elapsedTime += stepDt * motion * (1.0 + 0.55 * this._eqBoost);

            // 1. Opening unfold ease-out
            if (this._unfoldElapsed < UNFOLD_DURATION) {
                this._unfoldElapsed = Math.min(UNFOLD_DURATION, this._unfoldElapsed + stepDt);
            }
            const uRaw = this._unfoldElapsed / UNFOLD_DURATION;
            const unfold = 1.0 - Math.pow(1.0 - uRaw, 3.0);

            // 2. Smooth 0.92s domain morph progress
            if (this._morphElapsed < MORPH_DURATION) {
                this._morphElapsed = Math.min(MORPH_DURATION, this._morphElapsed + stepDt);
                this._morphT = this._morphElapsed / MORPH_DURATION;
            } else {
                this._morphT = 1.0;
                this._fromIdx = this._toIdx;
            }

            // 3. Smooth lattice toggle & jewel-tone accent interpolation
            const targetLat = this._latticeMode ? 1.0 : 0.0;
            this._latticeBlend += (targetLat - this._latticeBlend) * Math.min(1.0, stepDt * 5.5);
            const colK = Math.min(1.0, stepDt * 4.8);
            this._curAccent.lerp(this._targetAccent, colK);
            this._curAccentAlt.lerp(this._targetAccentAlt, colK);

            // 4. Stately orbital rotation + smooth domain-tuned pitch + pointer parallax
            const dom = DOMAINS[this._toIdx];
            const ptrX = typeof st.pointerX === "number" ? st.pointerX : 0.0;
            const ptrY = typeof st.pointerY === "number" ? st.pointerY : 0.0;
            const pLerp = st.reducedMotion ? 1.0 : 0.055;
            this._parallaxX += (ptrX - this._parallaxX) * pLerp;
            this._parallaxY += (ptrY - this._parallaxY) * pLerp;

            this._yaw += stepDt * motion * dom.yawSpeed;
            const targetPitch = (dom.pitchDeg * Math.PI) / 180.0;
            this._pitch += (targetPitch - this._pitch) * Math.min(1.0, stepDt * 3.2);

            this.spinGroup.rotation.set(
                this._pitch + this._parallaxY * 0.28,
                this._yaw + this._parallaxX * 0.42,
                -0.10 + this._parallaxX * 0.06
            );

            // 5. Right-shifted framing cleanly beside Domains list on desktop, centred on mobile
            const isNarrow = Boolean(st.isMobile || this._isNarrow);
            let targetX = isNarrow ? 0.0 : 2.38;
            let layoutScale = 1.0;
            if (!isNarrow && this._camera && typeof document !== "undefined") {
                const listEl = document.querySelector("#domains .home-domain-list");
                if (listEl) {
                    const r = listEl.getBoundingClientRect();
                    if (r.width > 40 && r.right < this._vpWidth - 80) {
                        const openCenterPx = r.right + (this._vpWidth - r.right) * 0.50;
                        const ndcX = (openCenterPx / Math.max(1, this._vpWidth)) * 2.0 - 1.0;
                        const dist = 7.8; // camera z=7.2, baseZ=-0.6
                        const halfH = dist * Math.tan(22.5 * Math.PI / 180.0);
                        const halfW = halfH * (this._vpWidth / Math.max(1, this._vpHeight));
                        targetX = Math.max(1.55, Math.min(3.15, ndcX * halfW));
                        const openFrac = (this._vpWidth - r.right) / Math.max(1, this._vpWidth);
                        layoutScale = Math.max(0.74, Math.min(1.04, openFrac * 2.15));
                    }
                }
            }
            const targetY = isNarrow ? -0.15 : 0.04;
            this._posX += (targetX - this._posX) * Math.min(1.0, stepDt * 7.5);
            this._posY += (targetY - this._posY) * Math.min(1.0, stepDt * 7.5);

            const ingScale = typeof st.ingressScale === "number" ? st.ingressScale : 1.0;
            const rawIngZ = typeof st.ingressZ === "number" ? st.ingressZ : 0.0;
            const ingZ = rawIngZ > 0.0 ? Math.min(rawIngZ, 4.5) : rawIngZ;
            const baseZ = isNarrow ? -1.4 : -0.6;

            this.rootGroup.position.set(this._posX, this._posY, baseZ + ingZ);
            this.rootGroup.scale.setScalar(this._scale * layoutScale * ingScale * (0.86 + 0.14 * unfold));
            this.rootGroup.updateMatrixWorld(true);

            // Project centre & hover landmarks
            if (this._camera && this._projVec) {
                this._projVec.set(0, 0, 0).applyMatrix4(this.rootGroup.matrixWorld).project(this._camera);
                this._screenCenter.x = (this._projVec.x * 0.5 + 0.5) * this._vpWidth;
                this._screenCenter.y = (-this._projVec.y * 0.5 + 0.5) * this._vpHeight;
                this._screenCenter.radiusPx = Math.max(150, this._scale * 220);
                this._updateProjectedLandmarks();
            }

            // 6. Push uniforms
            const opacity = typeof st.ingressOpacity === "number" ? st.ingressOpacity : 1.0;
            const mats = [this._glassBackMat, this._glassFrontMat, this._filMat, this._nodeMat];
            for (let i = 0; i < mats.length; i++) {
                const u = mats[i] && mats[i].uniforms;
                if (!u) continue;
                u.uTime.value = this._elapsedTime;
                u.uFromIdx.value = this._fromIdx;
                u.uToIdx.value = this._toIdx;
                u.uMorphT.value = this._morphT;
                u.uOpacity.value = opacity;
                u.uUnfold.value = unfold;
                if (u.uLatticeMode) u.uLatticeMode.value = this._latticeBlend;
                if (u.uEqBoost) u.uEqBoost.value = this._eqBoost;
            }
            if (this._haloMat) {
                this._haloMat.uniforms.uTime.value = this._elapsedTime;
                this._haloMat.uniforms.uOpacity.value = opacity;
                this._haloMat.uniforms.uUnfold.value = unfold;
            }

            this._syncReadout();
        }

        dispose() {
            if (!this._initialized) return;
            if (this.scene && this.rootGroup) this.scene.remove(this.rootGroup);
            if (this._glassGeo) { this._glassGeo.dispose(); this._glassGeo = null; }
            if (this._glassBackMat) { this._glassBackMat.dispose(); this._glassBackMat = null; }
            if (this._glassFrontMat) { this._glassFrontMat.dispose(); this._glassFrontMat = null; }
            if (this._filGeo) { this._filGeo.dispose(); this._filGeo = null; }
            if (this._filMat) { this._filMat.dispose(); this._filMat = null; }
            if (this._nodeGeo) { this._nodeGeo.dispose(); this._nodeGeo = null; }
            if (this._nodeMat) { this._nodeMat.dispose(); this._nodeMat = null; }
            if (this._haloGeo) { this._haloGeo.dispose(); this._haloGeo = null; }
            if (this._haloMat) { this._haloMat.dispose(); this._haloMat = null; }
            for (let i = 0; i < this._domListeners.length; i++) {
                const [tgt, ev, fn] = this._domListeners[i];
                tgt.removeEventListener(ev, fn);
            }
            this._domListeners = [];
            this._projLandmarks = [];
            this.spinGroup = null;
            this.rootGroup = null;
            this.scene = null;
            this._camera = null;
            this._initialized = false;
        }
    }

    root.ResearchManifoldStage = ResearchManifoldStage;
    if (root.STAGE_MANAGER && typeof root.STAGE_MANAGER.registerStage === "function") {
        root.STAGE_MANAGER.registerStage("hub:domain-math", ResearchManifoldStage);
    }
    if (typeof module === "object" && module.exports) {
        module.exports = { ResearchManifoldStage, DOMAINS, computeScale };
    }
}(typeof self !== "undefined" ? self : this));
