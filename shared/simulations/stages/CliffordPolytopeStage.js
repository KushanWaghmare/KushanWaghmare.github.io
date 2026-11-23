/* 4D Clifford Torus & Regular 4-Polytope Stage (shared/simulations/stages/CliffordPolytopeStage.js).
   Renders solid architectural 4D structures on S³ ⊂ ℝ⁴ projected into ℝ³ in the vertex shader
   via stereographic projection p_3D = (x, y, z) / (R - w) with R = 1.65.
   2 instanced draw calls total (obsidian metallic struts < bloomThreshold + cyan/gold seams 1.2–1.6). */

(function (root) {
    "use strict";

    const PHI = 1.618033988749895;
    const INV_SQRT2 = Math.SQRT1_2;
    const STEREO_R = 1.65;
    const MORPH_DURATION = 0.85;

    function norm4(x, y, z, w) {
        const l = Math.hypot(x, y, z, w) || 1;
        return [x / l, y / l, z / l, w / l];
    }

    function buildCliffordTorusEdges() {
        const edges = [];
        const rings = 12;
        const segs = 12;
        const pt = (u, v) => [
            INV_SQRT2 * Math.cos(u),
            INV_SQRT2 * Math.sin(u),
            INV_SQRT2 * Math.cos(v),
            INV_SQRT2 * Math.sin(v)
        ];
        // Dual orthogonal S¹ × S¹ geodesic lattice: meridian (cyan = 0) & parallel (gold = 1) rings
        for (let i = 0; i < rings; i++) {
            const v = (i / rings) * Math.PI * 2;
            for (let j = 0; j < segs; j++) {
                const u0 = (j / segs) * Math.PI * 2;
                const u1 = ((j + 1) / segs) * Math.PI * 2;
                edges.push({ a: pt(u0, v), b: pt(u1, v), kind: 0 });
            }
        }
        for (let i = 0; i < rings; i++) {
            const u = (i / rings) * Math.PI * 2;
            for (let j = 0; j < segs; j++) {
                const v0 = (j / segs) * Math.PI * 2;
                const v1 = ((j + 1) / segs) * Math.PI * 2;
                edges.push({ a: pt(u, v0), b: pt(u, v1), kind: 1 });
            }
        }
        return edges; // 288 arcs
    }

    function buildTesseractEdges() {
        const verts = [];
        for (let m = 0; m < 16; m++) {
            verts.push([
                (m & 1) ? 0.5 : -0.5,
                (m & 2) ? 0.5 : -0.5,
                (m & 4) ? 0.5 : -0.5,
                (m & 8) ? 0.5 : -0.5
            ]);
        }
        const edges = [];
        for (let i = 0; i < 16; i++) {
            for (let bit = 0; bit < 4; bit++) {
                if ((i & (1 << bit)) === 0) {
                    const j = i | (1 << bit);
                    edges.push({ a: verts[i], b: verts[j], kind: (bit & 1) });
                }
            }
        }
        return edges; // 32 edges
    }

    function build24CellEdges() {
        const verts = [];
        for (let i = 0; i < 4; i++) {
            for (let j = i + 1; j < 4; j++) {
                for (let si = -1; si <= 1; si += 2) {
                    for (let sj = -1; sj <= 1; sj += 2) {
                        const v = [0, 0, 0, 0];
                        v[i] = si * INV_SQRT2;
                        v[j] = sj * INV_SQRT2;
                        verts.push(v);
                    }
                }
            }
        }
        const edges = [];
        for (let i = 0; i < verts.length; i++) {
            const a = verts[i];
            for (let j = i + 1; j < verts.length; j++) {
                const b = verts[j];
                const dot = a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3];
                if (Math.abs(dot - 0.5) < 1e-4) {
                    edges.push({ a, b, kind: ((i + j) & 1) });
                }
            }
        }
        return edges; // 96 edges
    }

    function build120CellCoreEdges() {
        // Exact 120 vertices of the {3,3,5} / {5,3,3} 600-cell / 120-cell dual core on S³
        const verts = [];
        for (let i = 0; i < 4; i++) {
            for (let s = -1; s <= 1; s += 2) {
                const v = [0, 0, 0, 0];
                v[i] = s;
                verts.push(v);
            }
        }
        for (let m = 0; m < 16; m++) {
            verts.push([
                (m & 1) ? 0.5 : -0.5,
                (m & 2) ? 0.5 : -0.5,
                (m & 4) ? 0.5 : -0.5,
                (m & 8) ? 0.5 : -0.5
            ]);
        }
        const evenPerms = [
            [0, 1, 2, 3], [0, 2, 3, 1], [0, 3, 1, 2],
            [1, 0, 3, 2], [1, 2, 0, 3], [1, 3, 2, 0],
            [2, 0, 1, 3], [2, 1, 3, 0], [2, 3, 0, 1],
            [3, 0, 2, 1], [3, 1, 0, 2], [3, 2, 1, 0]
        ];
        const aVal = PHI * 0.5, bVal = 0.5, cVal = 0.5 / PHI;
        for (let p = 0; p < evenPerms.length; p++) {
            const idx = evenPerms[p];
            for (let sa = -1; sa <= 1; sa += 2) {
                for (let sb = -1; sb <= 1; sb += 2) {
                    for (let sc = -1; sc <= 1; sc += 2) {
                        const v = [0, 0, 0, 0];
                        v[idx[0]] = sa * aVal;
                        v[idx[1]] = sb * bVal;
                        v[idx[2]] = sc * cVal;
                        v[idx[3]] = 0;
                        verts.push(norm4(v[0], v[1], v[2], v[3]));
                    }
                }
            }
        }
        // Extract nearest-neighbour geodesic arcs on S³ (dot ≈ φ/2, 720 total)
        const targetDot = PHI * 0.5;
        const allEdges = [];
        for (let i = 0; i < verts.length; i++) {
            const a = verts[i];
            for (let j = i + 1; j < verts.length; j++) {
                const b = verts[j];
                const dot = a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3];
                if (Math.abs(dot - targetDot) < 1e-3) {
                    const mx = 0.5 * (a[0] + b[0]), my = 0.5 * (a[1] + b[1]);
                    const mz = 0.5 * (a[2] + b[2]), mw = 0.5 * (a[3] + b[3]);
                    allEdges.push({ a, b, aw: Math.abs(mw), az: Math.abs(mz), ay: Math.abs(my), ax: Math.abs(mx), kind: ((i + j) & 1) });
                }
            }
        }
        // Select an exact antipodally symmetric 360-edge spherical lattice (180 pairs ±(a,b) spanning pole-to-pole)
        const half = allEdges.filter((e) => {
            const mw = 0.5 * (e.a[3] + e.b[3]);
            if (Math.abs(mw) > 1e-4) return mw > 0;
            const mz = 0.5 * (e.a[2] + e.b[2]);
            if (Math.abs(mz) > 1e-4) return mz > 0;
            const my = 0.5 * (e.a[1] + e.b[1]);
            return Math.abs(my) > 1e-4 ? my > 0 : (e.a[0] + e.b[0]) > 0;
        });
        half.sort((e1, e2) => (e1.aw - e2.aw) || (e1.az - e2.az) || (e1.ay - e2.ay) || (e1.ax - e2.ax));
        const symmetric = [];
        for (let i = 0; i < half.length && symmetric.length < 360; i += 2) {
            const e = half[i];
            symmetric.push(e);
            symmetric.push({
                a: [-e.a[0], -e.a[1], -e.a[2], -e.a[3]],
                b: [-e.b[0], -e.b[1], -e.b[2], -e.b[3]],
                kind: e.kind
            });
        }
        return symmetric;
    }

    const POLYTOPES = [
        {
            id: "clifford-torus",
            label: "Clifford Torus · S¹ × S¹ ⊂ S³",
            radiusScale: 1.0,
            build: buildCliffordTorusEdges
        },
        {
            id: "tesseract",
            label: "Tesseract · {4, 3, 3} · 32 edges",
            radiusScale: 1.48,
            build: buildTesseractEdges
        },
        {
            id: "24-cell",
            label: "24-Cell · {3, 4, 3} · 96 edges",
            radiusScale: 1.18,
            build: build24CellEdges
        },
        {
            id: "120-cell",
            label: "120-Cell · {5, 3, 3}",
            radiusScale: 0.86,
            build: build120CellCoreEdges
        }
    ];

    /* Build reusable chamfered hexagonal tube template along t ∈ [0, 1] */
    function buildTubeTemplate(THREE, segs, sides) {
        const positions = [];
        const indices = [];
        for (let i = 0; i <= segs; i++) {
            const t = i / segs;
            for (let j = 0; j < sides; j++) {
                const ang = (j / sides) * Math.PI * 2;
                positions.push(t, Math.cos(ang), Math.sin(ang));
            }
        }
        for (let i = 0; i < segs; i++) {
            const row0 = i * sides;
            const row1 = (i + 1) * sides;
            for (let j = 0; j < sides; j++) {
                const jNext = (j + 1) % sides;
                const a = row0 + j, b = row0 + jNext;
                const c = row1 + j, d = row1 + jNext;
                indices.push(a, c, b, b, c, d);
            }
        }
        const geo = new THREE.InstancedBufferGeometry();
        geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
        geo.setIndex(indices);
        return geo;
    }

    /* Compute 4×4 orthogonal rotation matrix: R_xw(a1) · R_yz(a2) · R_zw(a3) · R_yw(a4) */
    function writeRot4(out, aXW, aYZ, aZW, aYW) {
        // Start with identity (column-major for GLSL mat4)
        out[0] = 1; out[1] = 0; out[2] = 0; out[3] = 0;
        out[4] = 0; out[5] = 1; out[6] = 0; out[7] = 0;
        out[8] = 0; out[9] = 0; out[10] = 1; out[11] = 0;
        out[12] = 0; out[13] = 0; out[14] = 0; out[15] = 1;

        const mulPlane = (i, j, ang) => {
            const c = Math.cos(ang), s = Math.sin(ang);
            for (let col = 0; col < 4; col++) {
                const oi = col * 4 + i, oj = col * 4 + j;
                const vi = out[oi], vj = out[oj];
                out[oi] = c * vi - s * vj;
                out[oj] = s * vi + c * vj;
            }
        };
        mulPlane(1, 3, aYW); // yw pointer tilt
        mulPlane(2, 3, aZW); // zw plane
        mulPlane(1, 2, aYZ); // yz plane
        mulPlane(0, 3, aXW); // xw plane
    }

    const VS_COMMON = `
attribute vec4 aStartA;
attribute vec4 aEndA;
attribute vec4 aStartB;
attribute vec4 aEndB;
attribute vec2 aWeightAB;
attribute float aSeamKind;

uniform mat4 uRot4;
uniform float uMorph;
uniform float uScale;
uniform float uBaseRadius;
uniform float uSeamMode;

varying vec3 vNormalW;
varying vec3 vViewDir;
varying float vW;
varying float vT;
varying float vSeamKind;
varying float vVis;

vec4 safeNorm4(vec4 v) {
    float l = length(v);
    return l > 1e-4 ? (v / l) : vec4(0.0, 0.0, 0.0, 1.0);
}

vec3 projectS3(vec4 q, out float invD) {
    vec4 r = uRot4 * q;
    invD = 1.0 / (${STEREO_R.toFixed(2)} - clamp(r.w, -0.999, 0.999));
    return r.xyz * invD * uScale;
}

void main() {
    float m = smoothstep(0.0, 1.0, uMorph);
    float vis = mix(aWeightAB.x, aWeightAB.y, m);
    vVis = vis;
    if (vis <= 0.002) {
        gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
        vNormalW = vec3(0.0, 1.0, 0.0);
        vViewDir = vec3(0.0, 0.0, 1.0);
        vW = 0.0;
        vT = 0.0;
        vSeamKind = aSeamKind;
        return;
    }

    vec4 p0 = safeNorm4(mix(aStartA, aStartB, m) + vec4(0.0, 1e-4, 0.0, 0.0));
    vec4 p1 = safeNorm4(mix(aEndA, aEndB, m) + vec4(0.0, 0.0, 1e-4, 0.0));

    float t = position.x;
    float tEps = min(1.0, t + 0.02);
    float tPrev = max(0.0, t - 0.02);

    vec4 q4 = safeNorm4(mix(p0, p1, t));
    vec4 q4Next = safeNorm4(mix(p0, p1, tEps));
    vec4 q4Prev = safeNorm4(mix(p0, p1, tPrev));

    float invD = 1.0, invD1 = 1.0, invD0 = 1.0;
    vec3 p3 = projectS3(q4, invD);
    vec3 p3Next = projectS3(q4Next, invD1);
    vec3 p3Prev = projectS3(q4Prev, invD0);

    vec3 tang = p3Next - p3Prev;
    float tLen = length(tang);
    vec3 T = tLen > 1e-5 ? (tang / tLen) : vec3(1.0, 0.0, 0.0);
    vec3 upRef = abs(T.y) < 0.92 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0);
    vec3 N = normalize(cross(upRef, T));
    vec3 B = cross(T, N);

    // Modulate strut thickness smoothly by 1 / (R - w) so near-pole edges swell and inner cells taper
    float stereoWeight = clamp(invD * 1.12, 0.42, 2.25);
    float rad = uBaseRadius * stereoWeight * vis;

    vec3 radialDir = normalize(N * position.y + B * position.z);
    vec3 localPos = p3 + radialDir * rad;

    vec4 worldBase = modelMatrix * vec4(p3, 1.0);
    vec3 worldNormal = normalize(mat3(modelMatrix) * radialDir);

    if (uSeamMode > 0.5) {
        // Thin luminous geodesic spine riding cleanly along the camera-facing ridge (zero z-fighting)
        vec3 toCam = normalize(cameraPosition - worldBase.xyz);
        vec3 seamWorld = worldBase.xyz + toCam * (rad * 1.12) + worldNormal * (rad * 0.22);
        vNormalW = worldNormal;
        vViewDir = normalize(cameraPosition - seamWorld);
        vW = (uRot4 * q4).w;
        vT = t;
        vSeamKind = aSeamKind;
        gl_Position = projectionMatrix * viewMatrix * vec4(seamWorld, 1.0);
        return;
    }

    vec4 worldPos = modelMatrix * vec4(localPos, 1.0);
    vNormalW = worldNormal;
    vViewDir = normalize(cameraPosition - worldPos.xyz);
    vW = (uRot4 * q4).w;
    vT = t;
    vSeamKind = aSeamKind;
    gl_Position = projectionMatrix * viewMatrix * worldPos;
}
`;

    const FS_OBSIDIAN = `
uniform float uBloomThreshold;
uniform float uOpacity;

varying vec3 vNormalW;
varying vec3 vViewDir;
varying float vW;
varying float vT;
varying float vSeamKind;
varying float vVis;

void main() {
    if (vVis <= 0.002 || uOpacity <= 0.002) discard;

    vec3 N = normalize(vNormalW);
    vec3 V = normalize(vViewDir);
    float NdotV = max(dot(N, V), 0.001);

    // Dark matte-metallic obsidian (roughness ~0.35, metalness ~0.75)
    vec3 baseAlbedo = vec3(0.032, 0.038, 0.056);
    float roughness = 0.35;
    float specPow = mix(96.0, 22.0, roughness);

    // Key & architectural rim lights
    vec3 L1 = normalize(vec3(0.62, 0.72, 0.55));
    vec3 L2 = normalize(vec3(-0.75, -0.35, 0.58));
    vec3 H1 = normalize(L1 + V);
    vec3 H2 = normalize(L2 + V);

    float diff1 = max(dot(N, L1), 0.0);
    float diff2 = max(dot(N, L2), 0.0);
    float spec1 = pow(max(dot(N, H1), 0.0), specPow);
    float spec2 = pow(max(dot(N, H2), 0.0), specPow * 0.7);

    // Fresnel metallic rim catching cool cyan/gold ambient reflection
    float fresnel = pow(1.0 - NdotV, 3.2);
    vec3 rimTint = mix(vec3(0.16, 0.42, 0.62), vec3(0.56, 0.44, 0.24), vSeamKind);

    // Depth cue from 4D w-coordinate: closer cells crisp, deeper cells darker
    float wCue = smoothstep(-1.0, 1.0, vW);
    vec3 col = baseAlbedo * (0.45 + 0.75 * diff1 + 0.30 * diff2);
    col += vec3(0.28, 0.34, 0.46) * spec1 * 0.58;
    col += rimTint * spec2 * 0.34;
    col += rimTint * fresnel * (0.28 + 0.16 * wCue);
    col *= (0.72 + 0.34 * wCue) * uOpacity;

    // Strictly below bloomThreshold (0.12–0.65 linear) so obsidian struts stay razor-sharp
    float cap = max(0.25, uBloomThreshold * 0.65);
    col = min(col, vec3(cap));
    gl_FragColor = vec4(col, 1.0);
}
`;

    const FS_SEAM = `
uniform float uTime;
uniform float uBloomThreshold;
uniform float uOpacity;

varying vec3 vNormalW;
varying vec3 vViewDir;
varying float vW;
varying float vT;
varying float vSeamKind;
varying float vVis;

void main() {
    if (vVis <= 0.002 || uOpacity <= 0.002) discard;

    // Alternating electric cyan & pale gold geodesic energy seams above bloomThreshold (1.2–1.6)
    vec3 cyanCore = vec3(0.24, 0.96, 1.48);
    vec3 goldCore = vec3(1.52, 1.24, 0.56);
    vec3 seamCol = mix(cyanCore, goldCore, vSeamKind);

    float pulse = 0.88 + 0.12 * sin(vT * 6.2831853 - uTime * 2.2 + vSeamKind * 1.57);
    float wBoost = 0.86 + 0.26 * smoothstep(-0.85, 0.85, vW);
    float threshScale = max(0.8, uBloomThreshold);
    vec3 hdr = seamCol * pulse * wBoost * threshScale * uOpacity;

    gl_FragColor = vec4(hdr, 1.0);
}
`;

    class CliffordPolytopeStage {
        constructor() {
            this.THREE = null;
            this.scene = null;
            this.rootGroup = null;
            this.geometry = null;
            this.obsidianMat = null;
            this.seamMat = null;
            this.obsidianMesh = null;
            this.seamMesh = null;

            this._polytopeEdges = null;
            this._maxInstances = 0;
            this._bag = [];
            this._currentIdx = 0;
            this._morphT = 1.0;
            this._radiusA = 0.022;
            this._radiusB = 0.022;
            this._rotStep = 0;

            this._rotMat4 = null;
            this._a1 = 0.2;
            this._a2 = 0.6;
            this._a3 = 1.1;
            this._posX = 1.62;
            this._isNarrow = false;
            this._tagEl = null;
            this._bloomThreshold = 1.0;
            this._initialized = false;
        }

        init(ctx) {
            if (this._initialized) return;
            const THREE = (ctx && ctx.THREE) || root.THREE;
            if (!THREE) throw new Error("[CliffordPolytopeStage] THREE not available.");
            this.THREE = THREE;
            this._bloomThreshold = (ctx && typeof ctx.bloomThreshold === "number") ? ctx.bloomThreshold : 1.0;

            // Pre-build all 4 polytope edge sets once
            this._polytopeEdges = POLYTOPES.map((p) => p.build());
            this._maxInstances = this._polytopeEdges.reduce((m, e) => Math.max(m, e.length), 0);

            this.scene = new THREE.Scene();
            this.scene.background = null;
            this.rootGroup = new THREE.Group();
            const w = (ctx && ctx.width) || (typeof window !== "undefined" ? window.innerWidth : 1440);
            const h = (ctx && ctx.height) || (typeof window !== "undefined" ? window.innerHeight : 900);
            this._isNarrow = w < 760 || w < h * 0.95;
            this._posX = this._isNarrow ? 0.0 : 1.62;
            this.rootGroup.position.set(this._posX, 0, 0);
            this.scene.add(this.rootGroup);

            const geo = buildTubeTemplate(THREE, 10, 6);
            const maxI = this._maxInstances;
            geo.instanceCount = maxI;

            const startA = new Float32Array(maxI * 4);
            const endA = new Float32Array(maxI * 4);
            const startB = new Float32Array(maxI * 4);
            const endB = new Float32Array(maxI * 4);
            const weightAB = new Float32Array(maxI * 2);
            const seamKind = new Float32Array(maxI);

            geo.setAttribute("aStartA", new THREE.InstancedBufferAttribute(startA, 4));
            geo.setAttribute("aEndA", new THREE.InstancedBufferAttribute(endA, 4));
            geo.setAttribute("aStartB", new THREE.InstancedBufferAttribute(startB, 4));
            geo.setAttribute("aEndB", new THREE.InstancedBufferAttribute(endB, 4));
            geo.setAttribute("aWeightAB", new THREE.InstancedBufferAttribute(weightAB, 2));
            geo.setAttribute("aSeamKind", new THREE.InstancedBufferAttribute(seamKind, 1));
            this.geometry = geo;

            this._rotMat4 = new THREE.Matrix4();
            writeRot4(this._rotMat4.elements, this._a1, this._a2, this._a3, 0);

            const baseUniforms = {
                uRot4: { value: this._rotMat4 },
                uMorph: { value: 1.0 },
                uScale: { value: 2.38 },
                uBaseRadius: { value: 0.022 },
                uBloomThreshold: { value: this._bloomThreshold },
                uOpacity: { value: 1.0 }
            };

            this.obsidianMat = new THREE.ShaderMaterial({
                vertexShader: VS_COMMON,
                fragmentShader: FS_OBSIDIAN,
                uniforms: {
                    uRot4: baseUniforms.uRot4,
                    uMorph: baseUniforms.uMorph,
                    uScale: baseUniforms.uScale,
                    uBaseRadius: baseUniforms.uBaseRadius,
                    uSeamMode: { value: 0.0 },
                    uBloomThreshold: baseUniforms.uBloomThreshold,
                    uOpacity: baseUniforms.uOpacity
                },
                depthTest: true,
                depthWrite: true,
                side: THREE.FrontSide
            });

            this.seamMat = new THREE.ShaderMaterial({
                vertexShader: VS_COMMON,
                fragmentShader: FS_SEAM,
                uniforms: {
                    uRot4: baseUniforms.uRot4,
                    uMorph: baseUniforms.uMorph,
                    uScale: baseUniforms.uScale,
                    uBaseRadius: baseUniforms.uBaseRadius,
                    uSeamMode: { value: 1.0 },
                    uTime: { value: 0.0 },
                    uBloomThreshold: baseUniforms.uBloomThreshold,
                    uOpacity: baseUniforms.uOpacity
                },
                depthTest: true,
                depthWrite: true,
                side: THREE.FrontSide
            });

            // 2 instanced draw calls total (zero gl.POINTS)
            this.obsidianMesh = new THREE.Mesh(geo, this.obsidianMat);
            this.obsidianMesh.frustumCulled = false;
            this.obsidianMesh.renderOrder = 1;

            this.seamMesh = new THREE.Mesh(geo, this.seamMat);
            this.seamMesh.frustumCulled = false;
            this.seamMesh.renderOrder = 2;

            this.rootGroup.add(this.obsidianMesh);
            this.rootGroup.add(this.seamMesh);

            // Seed initial structure (Clifford Torus) into both A and B slots
            this._currentIdx = 0;
            this._writePolytopeSlot("A", 0);
            this._writePolytopeSlot("B", 0);
            this._radiusA = 0.021 * POLYTOPES[0].radiusScale;
            this._radiusB = this._radiusA;
            this._morphT = 1.0;
            this._updateSimTag(POLYTOPES[0].label);

            this._initialized = true;
        }

        _writePolytopeSlot(slot, polyIdx) {
            const edges = this._polytopeEdges[polyIdx];
            const count = edges.length;
            const maxI = this._maxInstances;
            const startAttr = this.geometry.getAttribute(slot === "A" ? "aStartA" : "aStartB");
            const endAttr = this.geometry.getAttribute(slot === "A" ? "aEndA" : "aEndB");
            const weightAttr = this.geometry.getAttribute("aWeightAB");
            const kindAttr = this.geometry.getAttribute("aSeamKind");

            const sArr = startAttr.array;
            const eArr = endAttr.array;
            const wArr = weightAttr.array;
            const kArr = kindAttr.array;
            const wOff = slot === "A" ? 0 : 1;

            for (let i = 0; i < maxI; i++) {
                const edge = edges[i % count];
                const i4 = i * 4;
                sArr[i4] = edge.a[0]; sArr[i4 + 1] = edge.a[1]; sArr[i4 + 2] = edge.a[2]; sArr[i4 + 3] = edge.a[3];
                eArr[i4] = edge.b[0]; eArr[i4 + 1] = edge.b[1]; eArr[i4 + 2] = edge.b[2]; eArr[i4 + 3] = edge.b[3];
                wArr[i * 2 + wOff] = i < count ? 1.0 : 0.0;
                if (slot === "B") kArr[i] = edge.kind;
            }
            startAttr.needsUpdate = true;
            endAttr.needsUpdate = true;
            weightAttr.needsUpdate = true;
            if (slot === "B") kindAttr.needsUpdate = true;
        }

        _nextFromShuffleBag() {
            if (this._bag.length === 0) {
                this._bag = [0, 1, 2, 3];
                for (let i = this._bag.length - 1; i > 0; i--) {
                    const j = Math.floor(Math.random() * (i + 1));
                    const tmp = this._bag[i];
                    this._bag[i] = this._bag[j];
                    this._bag[j] = tmp;
                }
                // Guarantee zero back-to-back repeats across bag refills
                if (this._bag[0] === this._currentIdx) {
                    const swapIdx = 1 + Math.floor(Math.random() * (this._bag.length - 1));
                    const tmp = this._bag[0];
                    this._bag[0] = this._bag[swapIdx];
                    this._bag[swapIdx] = tmp;
                }
            }
            return this._bag.shift();
        }

        _updateSimTag(text) {
            if (typeof document === "undefined") return;
            if (!this._tagEl || !this._tagEl.isConnected) {
                this._tagEl = document.querySelector('#domain-math .sim-tag, [data-sim="hub:domain-math"] .sim-tag');
            }
            if (this._tagEl && this._tagEl.textContent !== text) {
                this._tagEl.textContent = text;
            }
        }

        getScene() {
            return this.scene;
        }

        onClick() {
            if (!this._initialized) return;
            const prevIdx = this._currentIdx;
            const nextIdx = this._nextFromShuffleBag();
            this._currentIdx = nextIdx;
            this._rotStep++;

            // Copy current B into A and upload next polytope into B for smooth 0.85s morph
            this._writePolytopeSlot("A", prevIdx);
            this._writePolytopeSlot("B", nextIdx);
            this._radiusA = 0.021 * POLYTOPES[prevIdx].radiusScale;
            this._radiusB = 0.021 * POLYTOPES[nextIdx].radiusScale;
            this._morphT = 0.0;

            this._updateSimTag(POLYTOPES[nextIdx].label);
        }

        resize(w, h) {
            if (!this._initialized || !this.obsidianMat) return;
            this._isNarrow = w < 760 || w < h * 0.95;
            const sc = this._isNarrow ? 1.95 : 2.38;
            this.obsidianMat.uniforms.uScale.value = sc;
            this.seamMat.uniforms.uScale.value = sc;
        }

        update(dt, state) {
            if (!this._initialized) return;
            const st = state || {};
            this._updateSimTag(POLYTOPES[this._currentIdx].label);
            const stepDt = Math.min(0.05, Math.max(0.0, dt || 0.016));
            const motion = st.reducedMotion ? 0.15 : 1.0;

            // Golden-ratio incommensurate 4D rotation speeds (advances cleanly on every click)
            const k = this._rotStep;
            const wXW = 0.28 + 0.09 * Math.sin(k * PHI);
            const wYZ = 0.21 + 0.08 * Math.cos(k * PHI * PHI);
            const wZW = 0.16 + 0.07 * Math.sin(k * PHI * 2.13);

            this._a1 += stepDt * wXW * motion;
            this._a2 += stepDt * wYZ * motion;
            this._a3 += stepDt * wZW * motion;

            const px = typeof st.pointerX === "number" ? st.pointerX : 0;
            const py = typeof st.pointerY === "number" ? st.pointerY : 0;

            // Pointer parallax: gentle bias on xw & yw 4D tilt turns the polytope inside-out
            writeRot4(
                this._rotMat4.elements,
                this._a1 + px * 0.65,
                this._a2,
                this._a3,
                py * 0.60
            );

            // Smooth 0.85s crossfade/morph between 4D structures
            if (this._morphT < 1.0) {
                this._morphT = Math.min(1.0, this._morphT + stepDt / MORPH_DURATION);
            }
            const mSmooth = this._morphT * this._morphT * (3.0 - 2.0 * this._morphT);
            const curRadius = this._radiusA + (this._radiusB - this._radiusA) * mSmooth;

            this.obsidianMat.uniforms.uMorph.value = this._morphT;
            this.obsidianMat.uniforms.uBaseRadius.value = curRadius;
            this.seamMat.uniforms.uMorph.value = this._morphT;
            this.seamMat.uniforms.uBaseRadius.value = curRadius;
            this.seamMat.uniforms.uTime.value = typeof st.time === "number" ? st.time : (this.seamMat.uniforms.uTime.value + stepDt);

            const opacity = typeof st.ingressOpacity === "number" ? st.ingressOpacity : 1.0;
            this.obsidianMat.uniforms.uOpacity.value = opacity;
            this.seamMat.uniforms.uOpacity.value = opacity;

            // Subtle 3D orbit + right-centre desktop framing (keeps left typography clear even in callout layout)
            const targetX = (st.isMobile || this._isNarrow) ? 0.0 : 1.62;
            this._posX += (targetX - this._posX) * Math.min(1.0, stepDt * 8.0);
            const ingScale = typeof st.ingressScale === "number" ? st.ingressScale : 1.0;
            const ingZ = typeof st.ingressZ === "number" ? st.ingressZ : 0.0;

            this.rootGroup.position.set(this._posX, 0.0, ingZ);
            this.rootGroup.scale.setScalar(ingScale);
            this.rootGroup.rotation.y = px * 0.34;
            this.rootGroup.rotation.x = -py * 0.24;
        }

        dispose() {
            if (!this._initialized) return;
            if (this.scene && this.rootGroup) {
                this.scene.remove(this.rootGroup);
            }
            if (this.geometry) {
                this.geometry.dispose();
                this.geometry = null;
            }
            if (this.obsidianMat) {
                this.obsidianMat.dispose();
                this.obsidianMat = null;
            }
            if (this.seamMat) {
                this.seamMat.dispose();
                this.seamMat = null;
            }
            this.obsidianMesh = null;
            this.seamMesh = null;
            this.rootGroup = null;
            this.scene = null;
            this._polytopeEdges = null;
            this._initialized = false;
        }
    }

    root.CliffordPolytopeStage = CliffordPolytopeStage;
    if (root.STAGE_MANAGER && typeof root.STAGE_MANAGER.registerStage === "function") {
        root.STAGE_MANAGER.registerStage("hub:domain-math", CliffordPolytopeStage);
    }
    if (typeof module === "object" && module.exports) {
        module.exports = { CliffordPolytopeStage, POLYTOPES };
    }
}(typeof self !== "undefined" ? self : this));
