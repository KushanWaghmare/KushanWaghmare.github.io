/* 3D Poincaré Hyperbolic Ball & Citation Manifold Simulation
   (shared/simulations/papers/PoincareBallStage.js)
   Exposes window.PoincareBallStage */
(function (root) {
    "use strict";

    var DOMAIN_COLORS = {
        datascience: [238, 176, 74],   // #eeb04a
        quant:       [69, 212, 160],   // #45d4a0
        physics:     [72, 214, 232],   // #48d6e8
        cs:          [176, 148, 255],  // #b094ff
        math:        [244, 114, 128],  // #f47280
        papers:      [168, 220, 96]    // #a8dc60
    };

    function rgbToThreeColor(rgb) {
        return new root.THREE.Color(rgb[0] / 255, rgb[1] / 255, rgb[2] / 255);
    }

    function clampNorm(v, maxNorm) {
        var len = v.length();
        if (len > maxNorm && len > 1e-8) {
            v.multiplyScalar(maxNorm / len);
        }
        return v;
    }

    /**
     * Exact 3D Möbius gyrovector addition u (+) v in the open unit ball B^3.
     * Maps -u to the origin: mobiusAdd(-u, u) === 0.
     */
    function mobiusAdd(u, v, out) {
        var uv = u.dot(v);
        var u2 = u.lengthSq();
        var v2 = v.lengthSq();
        var denom = 1.0 + 2.0 * uv + u2 * v2;
        if (denom < 1e-6) denom = 1e-6;
        var a = (1.0 + 2.0 * uv + v2) / denom;
        var b = (1.0 - u2) / denom;
        out.set(
            a * u.x + b * v.x,
            a * u.y + b * v.y,
            a * u.z + b * v.z
        );
        return clampNorm(out, 0.975);
    }

    /**
     * Exact 3D hyperbolic geodesic arc in B^3 between points a and b.
     * Uses the unique circle orthogonal to S^2 passing through a and b:
     * 2 <a, c> = 1 + |a|^2, 2 <b, c> = 1 + |b|^2, radius r = sqrt(|c|^2 - 1).
     */
    function sampleGeodesicArc(a, b, segments, targetBuffer, offset) {
        var a2 = a.lengthSq();
        var b2 = b.lengthSq();
        var ab = a.dot(b);
        var det = a2 * b2 - ab * ab;

        if (a2 < 1e-6 || b2 < 1e-6 || det < 1e-6) {
            for (var i = 0; i < segments; i++) {
                var t0 = i / segments;
                var t1 = (i + 1) / segments;
                var idx = offset + i * 6;
                targetBuffer[idx]     = a.x + (b.x - a.x) * t0;
                targetBuffer[idx + 1] = a.y + (b.y - a.y) * t0;
                targetBuffer[idx + 2] = a.z + (b.z - a.z) * t0;
                targetBuffer[idx + 3] = a.x + (b.x - a.x) * t1;
                targetBuffer[idx + 4] = a.y + (b.y - a.y) * t1;
                targetBuffer[idx + 5] = a.z + (b.z - a.z) * t1;
            }
            return;
        }

        var rhs1 = 0.5 * (1.0 + a2);
        var rhs2 = 0.5 * (1.0 + b2);
        var alpha = (rhs1 * b2 - rhs2 * ab) / det;
        var beta = (a2 * rhs2 - ab * rhs1) / det;

        var cx = alpha * a.x + beta * b.x;
        var cy = alpha * a.y + beta * b.y;
        var cz = alpha * a.z + beta * b.z;
        var cLenSq = cx * cx + cy * cy + cz * cz;

        if (cLenSq <= 1.00001) {
            for (var j = 0; j < segments; j++) {
                var s0 = j / segments;
                var s1 = (j + 1) / segments;
                var jdx = offset + j * 6;
                targetBuffer[jdx]     = a.x + (b.x - a.x) * s0;
                targetBuffer[jdx + 1] = a.y + (b.y - a.y) * s0;
                targetBuffer[jdx + 2] = a.z + (b.z - a.z) * s0;
                targetBuffer[jdx + 3] = a.x + (b.x - a.x) * s1;
                targetBuffer[jdx + 4] = a.y + (b.y - a.y) * s1;
                targetBuffer[jdx + 5] = a.z + (b.z - a.z) * s1;
            }
            return;
        }

        var r = Math.sqrt(cLenSq - 1.0);
        var invR = 1.0 / r;
        var uax = (a.x - cx) * invR;
        var uay = (a.y - cy) * invR;
        var uaz = (a.z - cz) * invR;
        var ubx = (b.x - cx) * invR;
        var uby = (b.y - cy) * invR;
        var ubz = (b.z - cz) * invR;

        var cosTheta = Math.max(-0.999999, Math.min(0.999999, uax * ubx + uay * uby + uaz * ubz));
        var theta = Math.acos(cosTheta);
        var sinTheta = Math.sin(theta);

        // Orthogonal basis vector e2 in the plane of ua -> ub
        var e2x, e2y, e2z;
        if (sinTheta > 1e-5) {
            var invSin = 1.0 / sinTheta;
            e2x = (ubx - cosTheta * uax) * invSin;
            e2y = (uby - cosTheta * uay) * invSin;
            e2z = (ubz - cosTheta * uaz) * invSin;
        } else {
            e2x = ubx - uax;
            e2y = uby - uay;
            e2z = ubz - uaz;
        }

        var prevX = a.x, prevY = a.y, prevZ = a.z;
        for (var k = 1; k <= segments; k++) {
            var ang = theta * (k / segments);
            var ca = Math.cos(ang);
            var sa = Math.sin(ang);
            var nx = cx + r * (ca * uax + sa * e2x);
            var ny = cy + r * (ca * uay + sa * e2y);
            var nz = cz + r * (ca * uaz + sa * e2z);
            var kdx = offset + (k - 1) * 6;
            targetBuffer[kdx]     = prevX;
            targetBuffer[kdx + 1] = prevY;
            targetBuffer[kdx + 2] = prevZ;
            targetBuffer[kdx + 3] = nx;
            targetBuffer[kdx + 4] = ny;
            targetBuffer[kdx + 5] = nz;
            prevX = nx; prevY = ny; prevZ = nz;
        }
    }

    /**
     * Evaluate a single point at parameter t in [0, 1] along the 3D geodesic a -> b.
     */
    function evalGeodesicPoint(a, b, t, out) {
        var a2 = a.lengthSq();
        var b2 = b.lengthSq();
        var ab = a.dot(b);
        var det = a2 * b2 - ab * ab;
        if (a2 < 1e-6 || b2 < 1e-6 || det < 1e-6) {
            return out.copy(a).lerp(b, t);
        }
        var rhs1 = 0.5 * (1.0 + a2);
        var rhs2 = 0.5 * (1.0 + b2);
        var alpha = (rhs1 * b2 - rhs2 * ab) / det;
        var beta = (a2 * rhs2 - ab * rhs1) / det;
        var cx = alpha * a.x + beta * b.x;
        var cy = alpha * a.y + beta * b.y;
        var cz = alpha * a.z + beta * b.z;
        var cLenSq = cx * cx + cy * cy + cz * cz;
        if (cLenSq <= 1.00001) {
            return out.copy(a).lerp(b, t);
        }
        var r = Math.sqrt(cLenSq - 1.0);
        var invR = 1.0 / r;
        var uax = (a.x - cx) * invR;
        var uay = (a.y - cy) * invR;
        var uaz = (a.z - cz) * invR;
        var ubx = (b.x - cx) * invR;
        var uby = (b.y - cy) * invR;
        var ubz = (b.z - cz) * invR;
        var cosTheta = Math.max(-0.999999, Math.min(0.999999, uax * ubx + uay * uby + uaz * ubz));
        var theta = Math.acos(cosTheta);
        var sinTheta = Math.sin(theta);
        if (sinTheta <= 1e-5) {
            return out.copy(a).lerp(b, t);
        }
        var invSin = 1.0 / sinTheta;
        var e2x = (ubx - cosTheta * uax) * invSin;
        var e2y = (uby - cosTheta * uay) * invSin;
        var e2z = (ubz - cosTheta * uaz) * invSin;
        var ang = theta * t;
        var ca = Math.cos(ang);
        var sa = Math.sin(ang);
        out.set(
            cx + r * (ca * uax + sa * e2x),
            cy + r * (ca * uay + sa * e2y),
            cz + r * (ca * uaz + sa * e2z)
        );
        return out;
    }

    function createGlowTexture() {
        var size = 128;
        var c = document.createElement("canvas");
        c.width = size;
        c.height = size;
        var ctx = c.getContext("2d");
        var g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
        g.addColorStop(0.0, "rgba(255, 255, 255, 1.0)");
        g.addColorStop(0.22, "rgba(255, 255, 255, 0.85)");
        g.addColorStop(0.5, "rgba(255, 255, 255, 0.25)");
        g.addColorStop(1.0, "rgba(255, 255, 255, 0.0)");
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, size, size);
        var tex = new root.THREE.CanvasTexture(c);
        tex.needsUpdate = true;
        return tex;
    }

    function makeSeededRng(seed) {
        var s = seed >>> 0;
        return function () {
            s = (s * 1664525 + 1013904223) >>> 0;
            return s / 4294967296;
        };
    }

    function PoincareBallStage(options) {
        options = options || {};
        this.canvas = options.canvas || document.getElementById("poincare-ball-canvas");
        this.tooltipEl = options.tooltip || document.getElementById("poincare-tooltip");
        this.heroEl = options.heroEl || document.getElementById("papers-hero");
        this.papers = Array.isArray(options.papers) ? options.papers : [];
        this.onFocusChange = typeof options.onFocusChange === "function" ? options.onFocusChange : null;
        this.onSelectPaper = typeof options.onSelectPaper === "function" ? options.onSelectPaper : null;

        this.disposed = false;
        this.rafId = 0;
        this.reducedMotion = !!(root.matchMedia && root.matchMedia("(prefers-reduced-motion: reduce)").matches);
        this.ballRadius = 3.25;
        this.geodesicSegments = 18;
        this.scrollProgress = 0;
        this.focusedPaperId = null;
        this.hoveredPaperId = null;

        if (!this.canvas || !root.THREE) return;

        var THREE = root.THREE;
        this.THREE = THREE;

        try {
            this.renderer = new THREE.WebGLRenderer({
                canvas: this.canvas,
                antialias: true,
                alpha: true,
                powerPreference: "high-performance"
            });
        } catch (e) {
            return;
        }

        this.renderer.setClearColor(0x000000, 0);
        this.renderer.setPixelRatio(Math.min(root.devicePixelRatio || 1, 2));

        this.scene = new THREE.Scene();
        this.camera = new THREE.PerspectiveCamera(42, 1, 0.1, 80);
        this.camera.position.set(0, 0.15, 7.2);

        this.rootGroup = new THREE.Group();
        this.scene.add(this.rootGroup);

        // Möbius focus translation vectors in B^3
        this.focusVec = new THREE.Vector3(0, 0, 0);
        this.targetFocusVec = new THREE.Vector3(0, 0, 0);

        // Orbit state
        this.rotY = -0.35;
        this.rotX = 0.22;
        this.velY = 0;
        this.velX = 0;
        this.isDragging = false;
        this.dragDist = 0;
        this.lastPtrX = 0;
        this.lastPtrY = 0;
        this.ptrNdc = new THREE.Vector2(99, 99);
        this.ptrScreen = { x: 0, y: 0 };
        this.raycaster = new THREE.Raycaster();

        this.glowTex = createGlowTexture();
        this._buildBoundaryShell();
        this._buildManifoldGraph();
        this._buildAmbientDust();
        this._resize();
        this._bindEvents();

        this._lastTime = performance.now();
        this._tick = this._tick.bind(this);
        this.rafId = requestAnimationFrame(this._tick);
    }

    PoincareBallStage.prototype._buildBoundaryShell = function () {
        var THREE = this.THREE;
        var R = this.ballRadius;
        var sage = rgbToThreeColor(DOMAIN_COLORS.papers);

        // Translucent Fresnel boundary sphere ∂B³
        var shellGeo = new THREE.SphereGeometry(R, 48, 36);
        var shellMat = new THREE.ShaderMaterial({
            transparent: true,
            depthWrite: false,
            side: THREE.FrontSide,
            uniforms: {
                uColor: { value: sage },
                uTime: { value: 0 },
                uOpacity: { value: 1.0 }
            },
            vertexShader: [
                "varying vec3 vNormalView;",
                "varying vec3 vViewDir;",
                "void main() {",
                "    vec4 mvPos = modelViewMatrix * vec4(position, 1.0);",
                "    vNormalView = normalize(normalMatrix * normal);",
                "    vViewDir = normalize(-mvPos.xyz);",
                "    gl_Position = projectionMatrix * mvPos;",
                "}"
            ].join("\n"),
            fragmentShader: [
                "uniform vec3 uColor;",
                "uniform float uTime;",
                "uniform float uOpacity;",
                "varying vec3 vNormalView;",
                "varying vec3 vViewDir;",
                "void main() {",
                "    float ndv = clamp(dot(normalize(vNormalView), normalize(vViewDir)), 0.0, 1.0);",
                "    float fresnel = pow(1.0 - ndv, 3.4);",
                "    float pulse = 0.88 + 0.12 * sin(uTime * 0.9);",
                "    float alpha = (fresnel * 0.34 + 0.018) * pulse * uOpacity;",
                "    gl_FragColor = vec4(uColor * (0.75 + 0.45 * fresnel), alpha);",
                "}"
            ].join("\n")
        });
        this.shellMesh = new THREE.Mesh(shellGeo, shellMat);
        this.shellMat = shellMat;
        this.rootGroup.add(this.shellMesh);

        // Geodesic great-circle graticule rings on ∂B³
        this.graticuleMats = [];
        var ringSegs = 96;
        var ringPositions = [];
        for (var i = 0; i <= ringSegs; i++) {
            var th = (i / ringSegs) * Math.PI * 2;
            ringPositions.push(Math.cos(th) * R, Math.sin(th) * R, 0);
        }
        var ringGeo = new THREE.BufferGeometry();
        ringGeo.setAttribute("position", new THREE.Float32BufferAttribute(ringPositions, 3));

        var tilts = [
            [0, 0, 0],
            [Math.PI / 2, 0, 0],
            [0, Math.PI / 2, 0],
            [Math.PI / 4, Math.PI / 6, 0],
            [-Math.PI / 4, Math.PI / 3, 0]
        ];
        for (var t = 0; t < tilts.length; t++) {
            var mat = new THREE.LineBasicMaterial({
                color: sage,
                transparent: true,
                opacity: t < 3 ? 0.14 : 0.075,
                depthWrite: false
            });
            this.graticuleMats.push({ mat: mat, baseOpacity: t < 3 ? 0.14 : 0.075 });
            var line = new THREE.Line(ringGeo, mat);
            line.rotation.set(tilts[t][0], tilts[t][1], tilts[t][2]);
            this.rootGroup.add(line);
        }
        this.ringGeo = ringGeo;
        this.shellGeo = shellGeo;
    };

    PoincareBallStage.prototype._buildManifoldGraph = function () {
        var THREE = this.THREE;
        var rng = makeSeededRng(20260410);

        this.paperNodes = [];
        this.satellites = [];
        this.edges = [];
        this.pulses = [];
        this.hitMeshes = [];

        // Distribute the 5 primary papers symmetrically in the open unit ball B^3
        var goldenAngle = Math.PI * (3 - Math.sqrt(5));
        var count = Math.max(1, this.papers.length);

        for (var i = 0; i < this.papers.length; i++) {
            var p = this.papers[i];
            var y = 1 - ((i + 0.5) / count) * 2;
            var radXZ = Math.sqrt(Math.max(0, 1 - y * y));
            var phi = goldenAngle * i + 0.45;
            var shellR = 0.50 + (i % 2) * 0.05;
            var basePos = new THREE.Vector3(
                Math.cos(phi) * radXZ * shellR,
                y * shellR * 0.86,
                Math.sin(phi) * radXZ * shellR
            );

            var rgb = DOMAIN_COLORS[p.domain] || DOMAIN_COLORS.papers;
            var col = rgbToThreeColor(rgb);

            // Core glowing sphere + additive halo sprite + hit sphere
            var coreGeo = new THREE.SphereGeometry(0.105, 20, 16);
            var coreMat = new THREE.MeshBasicMaterial({
                color: col,
                transparent: true,
                opacity: 0.96
            });
            var coreMesh = new THREE.Mesh(coreGeo, coreMat);
            this.rootGroup.add(coreMesh);

            var spriteMat = new THREE.SpriteMaterial({
                map: this.glowTex,
                color: col,
                transparent: true,
                opacity: 0.85,
                blending: THREE.AdditiveBlending,
                depthWrite: false
            });
            var sprite = new THREE.Sprite(spriteMat);
            sprite.scale.set(0.55, 0.55, 1);
            this.rootGroup.add(sprite);

            var hitGeo = new THREE.SphereGeometry(0.32, 10, 10);
            var hitMat = new THREE.MeshBasicMaterial({ visible: false });
            var hitMesh = new THREE.Mesh(hitGeo, hitMat);
            hitMesh.userData.paperIndex = i;
            this.rootGroup.add(hitMesh);
            this.hitMeshes.push(hitMesh);

            var pNode = {
                index: i,
                paper: p,
                basePos: basePos,
                curPos: basePos.clone(),
                color: col,
                rgb: rgb,
                coreMesh: coreMesh,
                coreMat: coreMat,
                coreGeo: coreGeo,
                sprite: sprite,
                spriteMat: spriteMat,
                hitMesh: hitMesh,
                hitGeo: hitGeo,
                hitMat: hitMat,
                satelliteStart: this.satellites.length
            };
            this.paperNodes.push(pNode);

            // Generate 11 satellite concept/citation nodes clustered hyperbolically around paper i
            var satCount = 11;
            var satIndices = [];
            for (var s = 0; s < satCount; s++) {
                var u1 = rng() * 2 - 1;
                var a1 = rng() * Math.PI * 2;
                var r1 = Math.sqrt(Math.max(0, 1 - u1 * u1));
                var localOffset = new THREE.Vector3(
                    r1 * Math.cos(a1),
                    u1,
                    r1 * Math.sin(a1)
                ).multiplyScalar(0.18 + rng() * 0.24);
                var satBase = new THREE.Vector3();
                mobiusAdd(basePos, localOffset, satBase);
                clampNorm(satBase, 0.86);

                var satIdx = this.satellites.length;
                satIndices.push(satIdx);
                this.satellites.push({
                    basePos: satBase,
                    curPos: satBase.clone(),
                    color: col,
                    paperIndex: i,
                    size: 0.55 + rng() * 0.55,
                    phase: rng() * Math.PI * 2
                });

                // Geodesic edge from paper node to satellite
                this.edges.push({
                    type: "intra",
                    paperIndex: i,
                    aKind: "paper", aIndex: i,
                    bKind: "sat", bIndex: satIdx,
                    color: col
                });
            }

            // Connect a few satellites to each other inside the cluster
            for (var c = 0; c < satIndices.length; c++) {
                var nextIdx = satIndices[(c + 1) % satIndices.length];
                if (c % 2 === 0) {
                    this.edges.push({
                        type: "intra",
                        paperIndex: i,
                        aKind: "sat", aIndex: satIndices[c],
                        bKind: "sat", bIndex: nextIdx,
                        color: col
                    });
                }
            }
        }

        // Cross-disciplinary bridge nodes near the outer shells & central hub
        var sageCol = rgbToThreeColor(DOMAIN_COLORS.papers);
        var bridgeIndices = [];
        for (var b = 0; b < 12; b++) {
            var bu = (b / 11) * 2 - 1;
            var ba = goldenAngle * (b + 7);
            var br = Math.sqrt(Math.max(0, 1 - bu * bu));
            var bScale = (b % 3 === 0) ? 0.16 : 0.72;
            var bPos = new THREE.Vector3(
                br * Math.cos(ba) * bScale,
                bu * bScale,
                br * Math.sin(ba) * bScale
            );
            var bIdx = this.satellites.length;
            bridgeIndices.push(bIdx);
            this.satellites.push({
                basePos: bPos,
                curPos: bPos.clone(),
                color: sageCol,
                paperIndex: -1,
                size: 0.7,
                phase: rng() * Math.PI * 2
            });
        }

        // Inter-paper citation geodesics (complete graph across the 5 papers)
        for (var p1 = 0; p1 < this.paperNodes.length; p1++) {
            for (var p2 = p1 + 1; p2 < this.paperNodes.length; p2++) {
                var edgeObj = {
                    type: "inter",
                    paperA: p1,
                    paperB: p2,
                    aKind: "paper", aIndex: p1,
                    bKind: "paper", bIndex: p2,
                    color: sageCol
                };
                this.edges.push(edgeObj);
                this.pulses.push({
                    edge: edgeObj,
                    t: rng(),
                    speed: 0.14 + rng() * 0.14
                });
            }
        }

        // Connect bridge nodes to nearest papers
        for (var bi = 0; bi < bridgeIndices.length; bi++) {
            var sNode = this.satellites[bridgeIndices[bi]];
            var pTarget = bi % Math.max(1, this.paperNodes.length);
            var pNext = (bi + 2) % Math.max(1, this.paperNodes.length);
            this.edges.push({
                type: "bridge",
                paperA: pTarget,
                paperB: pNext,
                aKind: "sat", aIndex: bridgeIndices[bi],
                bKind: "paper", bIndex: pTarget,
                color: sageCol
            });
            if (bi % 2 === 0 && pNext !== pTarget) {
                this.edges.push({
                    type: "bridge",
                    paperA: pTarget,
                    paperB: pNext,
                    aKind: "sat", aIndex: bridgeIndices[bi],
                    bKind: "paper", bIndex: pNext,
                    color: sageCol
                });
            }
            void sNode;
        }

        // Satellite points BufferGeometry (custom shader for soft round points + per-point scale/alpha)
        var totalSat = this.satellites.length;
        this.satPosArr = new Float32Array(totalSat * 3);
        this.satColArr = new Float32Array(totalSat * 3);
        this.satSizeArr = new Float32Array(totalSat);

        for (var si = 0; si < totalSat; si++) {
            var sc = this.satellites[si].color;
            this.satColArr[si * 3]     = sc.r;
            this.satColArr[si * 3 + 1] = sc.g;
            this.satColArr[si * 3 + 2] = sc.b;
            this.satSizeArr[si] = 10.0;
        }

        var satGeo = new THREE.BufferGeometry();
        satGeo.setAttribute("position", new THREE.BufferAttribute(this.satPosArr, 3));
        satGeo.setAttribute("aColor", new THREE.BufferAttribute(this.satColArr, 3));
        satGeo.setAttribute("aSize", new THREE.BufferAttribute(this.satSizeArr, 1));

        var satMat = new THREE.ShaderMaterial({
            transparent: true,
            depthWrite: false,
            blending: THREE.AdditiveBlending,
            uniforms: {
                uPixelRatio: { value: Math.min(root.devicePixelRatio || 1, 2) },
                uOpacity: { value: 1.0 }
            },
            vertexShader: [
                "attribute vec3 aColor;",
                "attribute float aSize;",
                "varying vec3 vColor;",
                "uniform float uPixelRatio;",
                "void main() {",
                "    vColor = aColor;",
                "    vec4 mvPos = modelViewMatrix * vec4(position, 1.0);",
                "    gl_PointSize = aSize * uPixelRatio * (5.2 / max(1.0, -mvPos.z));",
                "    gl_Position = projectionMatrix * mvPos;",
                "}"
            ].join("\n"),
            fragmentShader: [
                "varying vec3 vColor;",
                "uniform float uOpacity;",
                "void main() {",
                "    vec2 d = gl_PointCoord - vec2(0.5);",
                "    float r2 = dot(d, d);",
                "    if (r2 > 0.25) discard;",
                "    float alpha = exp(-r2 * 14.0) * 0.92 * uOpacity;",
                "    gl_FragColor = vec4(vColor, alpha);",
                "}"
            ].join("\n")
        });
        this.satPoints = new THREE.Points(satGeo, satMat);
        this.satGeo = satGeo;
        this.satMat = satMat;
        this.rootGroup.add(this.satPoints);

        // Dynamic geodesic LineSegments BufferGeometry
        var totalSegments = this.edges.length * this.geodesicSegments;
        this.edgePosArr = new Float32Array(totalSegments * 6);
        this.edgeColArr = new Float32Array(totalSegments * 6);

        var edgeGeo = new THREE.BufferGeometry();
        edgeGeo.setAttribute("position", new THREE.BufferAttribute(this.edgePosArr, 3));
        edgeGeo.setAttribute("color", new THREE.BufferAttribute(this.edgeColArr, 3));

        var edgeMat = new THREE.LineBasicMaterial({
            vertexColors: true,
            transparent: true,
            opacity: 0.78,
            blending: THREE.AdditiveBlending,
            depthWrite: false
        });
        this.edgeLines = new THREE.LineSegments(edgeGeo, edgeMat);
        this.edgeGeo = edgeGeo;
        this.edgeMat = edgeMat;
        this.rootGroup.add(this.edgeLines);

        // Travelling light pulses along inter-paper citation geodesics
        var pulseCount = this.pulses.length;
        this.pulsePosArr = new Float32Array(pulseCount * 3);
        var pulseGeo = new THREE.BufferGeometry();
        pulseGeo.setAttribute("position", new THREE.BufferAttribute(this.pulsePosArr, 3));
        var pulseMat = new THREE.PointsMaterial({
            map: this.glowTex,
            color: sageCol,
            size: 0.24,
            transparent: true,
            opacity: 0.92,
            blending: THREE.AdditiveBlending,
            depthWrite: false
        });
        this.pulsePoints = new THREE.Points(pulseGeo, pulseMat);
        this.pulseGeo = pulseGeo;
        this.pulseMat = pulseMat;
        this.rootGroup.add(this.pulsePoints);
    };

    PoincareBallStage.prototype._buildAmbientDust = function () {
        var THREE = this.THREE;
        var rng = makeSeededRng(7331);
        var dustCount = 140;
        var pos = new Float32Array(dustCount * 3);
        for (var i = 0; i < dustCount; i++) {
            var u = rng() * 2 - 1;
            var a = rng() * Math.PI * 2;
            var r = Math.sqrt(Math.max(0, 1 - u * u));
            var rad = 2.9 + rng() * 2.6;
            pos[i * 3]     = r * Math.cos(a) * rad;
            pos[i * 3 + 1] = u * rad;
            pos[i * 3 + 2] = r * Math.sin(a) * rad;
        }
        var geo = new THREE.BufferGeometry();
        geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
        var mat = new THREE.PointsMaterial({
            color: rgbToThreeColor(DOMAIN_COLORS.papers),
            size: 0.032,
            transparent: true,
            opacity: 0.35,
            depthWrite: false
        });
        this.dustPoints = new THREE.Points(geo, mat);
        this.dustGeo = geo;
        this.dustMat = mat;
        this.scene.add(this.dustPoints);
    };

    PoincareBallStage.prototype._updateManifoldGeometry = function (elapsed) {
        var R = this.ballRadius;
        var focusId = this.focusedPaperId;
        var hoverId = this.hoveredPaperId;
        var activeId = hoverId || focusId;

        // 1. Transform primary paper nodes via Möbius addition: x' = focusVec (+) x
        for (var i = 0; i < this.paperNodes.length; i++) {
            var pn = this.paperNodes[i];
            mobiusAdd(this.focusVec, pn.basePos, pn.curPos);

            var r2 = pn.curPos.lengthSq();
            var conformal = Math.max(0.22, 1.0 - r2);
            var isFocused = activeId === pn.paper.id;
            var isDimmed = activeId !== null && !isFocused;

            var worldX = pn.curPos.x * R;
            var worldY = pn.curPos.y * R;
            var worldZ = pn.curPos.z * R;

            pn.coreMesh.position.set(worldX, worldY, worldZ);
            pn.sprite.position.set(worldX, worldY, worldZ);
            pn.hitMesh.position.set(worldX, worldY, worldZ);

            var scaleBoost = isFocused ? 1.55 + 0.12 * Math.sin(elapsed * 3.0) : (isDimmed ? 0.85 : 1.08);
            var coreScale = (0.65 + 0.8 * conformal) * scaleBoost;
            pn.coreMesh.scale.setScalar(coreScale);

            var haloScale = (0.46 + 0.58 * conformal) * (isFocused ? 1.65 : 1.0);
            pn.sprite.scale.set(haloScale, haloScale, 1);

            pn.coreMat.opacity = isDimmed ? 0.52 : 0.98;
            pn.spriteMat.opacity = isFocused ? 0.98 : (isDimmed ? 0.38 : 0.78);
        }

        // 2. Transform satellite nodes via Möbius addition
        for (var s = 0; s < this.satellites.length; s++) {
            var sat = this.satellites[s];
            mobiusAdd(this.focusVec, sat.basePos, sat.curPos);
            var sr2 = sat.curPos.lengthSq();
            var sConf = Math.max(0.16, 1.0 - sr2);

            this.satPosArr[s * 3]     = sat.curPos.x * R;
            this.satPosArr[s * 3 + 1] = sat.curPos.y * R;
            this.satPosArr[s * 3 + 2] = sat.curPos.z * R;

            var sBoost = 1.0;
            if (activeId !== null && sat.paperIndex >= 0) {
                var ownerId = this.paperNodes[sat.paperIndex].paper.id;
                sBoost = (ownerId === activeId) ? 1.45 : 0.55;
            }
            this.satSizeArr[s] = (7.5 + 22.0 * sConf) * sat.size * sBoost;
        }
        this.satGeo.attributes.position.needsUpdate = true;
        this.satGeo.attributes.aSize.needsUpdate = true;

        // 3. Recompute exact 3D geodesic arcs in transformed coordinates
        var segs = this.geodesicSegments;
        for (var e = 0; e < this.edges.length; e++) {
            var edge = this.edges[e];
            var pa = edge.aKind === "paper" ? this.paperNodes[edge.aIndex].curPos : this.satellites[edge.aIndex].curPos;
            var pb = edge.bKind === "paper" ? this.paperNodes[edge.bIndex].curPos : this.satellites[edge.bIndex].curPos;

            var bufOffset = e * segs * 6;
            sampleGeodesicArc(pa, pb, segs, this.edgePosArr, bufOffset);

            // Scale unit ball coordinates to world radius R
            for (var k = 0; k < segs * 6; k++) {
                this.edgePosArr[bufOffset + k] *= R;
            }

            // Compute edge brightness depending on active paper
            var intensity = 0.42;
            if (edge.type === "inter") {
                intensity = 0.55;
                if (activeId !== null) {
                    var idA = this.paperNodes[edge.paperA].paper.id;
                    var idB = this.paperNodes[edge.paperB].paper.id;
                    intensity = (idA === activeId || idB === activeId) ? 0.98 : 0.18;
                }
            } else if (edge.type === "bridge") {
                intensity = 0.24;
                if (activeId !== null) {
                    var bIdA = this.paperNodes[edge.paperA].paper.id;
                    var bIdB = this.paperNodes[edge.paperB].paper.id;
                    intensity = (bIdA === activeId || bIdB === activeId) ? 0.62 : 0.12;
                }
            } else if (edge.type === "intra") {
                intensity = 0.46;
                if (activeId !== null) {
                    var ownId = this.paperNodes[edge.paperIndex].paper.id;
                    intensity = (ownId === activeId) ? 0.92 : 0.16;
                }
            }

            var cr = edge.color.r * intensity;
            var cg = edge.color.g * intensity;
            var cb = edge.color.b * intensity;
            for (var v = 0; v < segs * 2; v++) {
                var cOff = bufOffset + v * 3;
                this.edgeColArr[cOff]     = cr;
                this.edgeColArr[cOff + 1] = cg;
                this.edgeColArr[cOff + 2] = cb;
            }
        }
        this.edgeGeo.attributes.position.needsUpdate = true;
        this.edgeGeo.attributes.color.needsUpdate = true;

        // 4. Advance light pulses along inter-paper geodesics
        var tmpP = new this.THREE.Vector3();
        for (var q = 0; q < this.pulses.length; q++) {
            var pulse = this.pulses[q];
            var pe = pulse.edge;
            var qa = this.paperNodes[pe.aIndex].curPos;
            var qb = this.paperNodes[pe.bIndex].curPos;
            evalGeodesicPoint(qa, qb, pulse.t, tmpP);
            this.pulsePosArr[q * 3]     = tmpP.x * R;
            this.pulsePosArr[q * 3 + 1] = tmpP.y * R;
            this.pulsePosArr[q * 3 + 2] = tmpP.z * R;
        }
        this.pulseGeo.attributes.position.needsUpdate = true;
    };

    PoincareBallStage.prototype._resize = function () {
        if (this.disposed || !this.renderer) return;
        var w = Math.max(1, root.innerWidth);
        var h = Math.max(1, root.innerHeight);
        this.renderer.setSize(w, h, false);
        this.camera.aspect = w / h;
        // Pull camera back gently on narrow screens so the full Poincaré sphere fits
        var aspectScale = w < 760 ? Math.max(1.0, 760 / Math.max(320, w) * 0.78) : 1.0;
        this.baseCamZ = 6.45 * aspectScale;
        this.camera.position.z = this.baseCamZ + this.scrollProgress * 1.1;
        this.camera.updateProjectionMatrix();
    };

    PoincareBallStage.prototype._isHeroPointerAllowed = function (target) {
        if (!target) return false;
        if (target === this.canvas) return true;
        if (this.heroEl && this.heroEl.contains(target)) {
            if (target.closest && target.closest("a, button, input, select, textarea, .papers-hud-bar, .papers-metrics-strip")) {
                return false;
            }
            return true;
        }
        return false;
    };

    PoincareBallStage.prototype._bindEvents = function () {
        var self = this;
        this._abort = new AbortController();
        var sig = this._abort.signal;

        root.addEventListener("resize", function () { self._resize(); }, { signal: sig });

        document.addEventListener("pointerdown", function (e) {
            if (e.button !== 0) return;
            if (!self._isHeroPointerAllowed(e.target)) return;
            self.isDragging = true;
            self.dragDist = 0;
            self.lastPtrX = e.clientX;
            self.lastPtrY = e.clientY;
        }, { signal: sig });

        document.addEventListener("pointermove", function (e) {
            self.ptrScreen.x = e.clientX;
            self.ptrScreen.y = e.clientY;
            var w = Math.max(1, root.innerWidth);
            var h = Math.max(1, root.innerHeight);
            self.ptrNdc.x = (e.clientX / w) * 2 - 1;
            self.ptrNdc.y = -(e.clientY / h) * 2 + 1;

            if (self.isDragging) {
                var dx = e.clientX - self.lastPtrX;
                var dy = e.clientY - self.lastPtrY;
                self.dragDist += Math.hypot(dx, dy);
                self.lastPtrX = e.clientX;
                self.lastPtrY = e.clientY;
                self.velY = dx * 0.0055;
                self.velX = dy * 0.0055;
                self.rotY += self.velY;
                self.rotX = Math.max(-1.25, Math.min(1.25, self.rotX + self.velX));
                self._hideTooltip();
                return;
            }

            if (self._isHeroPointerAllowed(e.target)) {
                self._updateHoverRaycast();
            } else {
                self._clearHover();
            }
        }, { signal: sig, passive: true });

        document.addEventListener("pointerup", function (e) {
            if (!self.isDragging) return;
            var wasTap = self.dragDist < 7;
            self.isDragging = false;
            if (wasTap && self._isHeroPointerAllowed(e.target)) {
                self._updateHoverRaycast();
                if (self.hoveredPaperId) {
                    self.focusPaper(self.hoveredPaperId);
                    if (self.onSelectPaper) self.onSelectPaper(self.hoveredPaperId);
                }
            }
        }, { signal: sig });
    };

    PoincareBallStage.prototype._updateHoverRaycast = function () {
        if (!this.hitMeshes || !this.hitMeshes.length) return;
        this.raycaster.setFromCamera(this.ptrNdc, this.camera);
        var hits = this.raycaster.intersectObjects(this.hitMeshes, false);
        if (hits.length > 0) {
            var pIdx = hits[0].object.userData.paperIndex;
            var pNode = this.paperNodes[pIdx];
            if (pNode) {
                this.hoveredPaperId = pNode.paper.id;
                document.body.style.cursor = "pointer";
                this._showTooltip(pNode);
                return;
            }
        }
        this._clearHover();
    };

    PoincareBallStage.prototype._showTooltip = function (pNode) {
        if (!this.tooltipEl) return;
        var p = pNode.paper;
        this.tooltipEl.innerHTML =
            '<span class="poincare-tt-dot" style="background:rgb(' + pNode.rgb.join(",") + ')"></span>' +
            '<span class="poincare-tt-body">' +
                '<strong>' + (p.short || p.title) + '</strong>' +
                '<span>' + p.venue + ' · Click to inspect</span>' +
            '</span>';
        var tx = Math.min(root.innerWidth - 260, Math.max(16, this.ptrScreen.x + 16));
        var ty = Math.min(root.innerHeight - 90, Math.max(70, this.ptrScreen.y - 18));
        this.tooltipEl.style.transform = "translate3d(" + tx + "px, " + ty + "px, 0)";
        this.tooltipEl.classList.add("visible");
    };

    PoincareBallStage.prototype._hideTooltip = function () {
        if (this.tooltipEl) this.tooltipEl.classList.remove("visible");
    };

    PoincareBallStage.prototype._clearHover = function () {
        if (this.hoveredPaperId !== null) {
            this.hoveredPaperId = null;
            document.body.style.cursor = "";
        }
        this._hideTooltip();
    };

    PoincareBallStage.prototype.focusPaper = function (paperId) {
        if (!this.paperNodes) return;
        var found = null;
        for (var i = 0; i < this.paperNodes.length; i++) {
            if (this.paperNodes[i].paper.id === paperId) {
                found = this.paperNodes[i];
                break;
            }
        }
        if (!found) {
            this.resetView();
            return;
        }
        this.focusedPaperId = paperId;
        // Möbius translate by -basePos * 0.82 so the focused cluster sits near the hyperbolic centre
        this.targetFocusVec.copy(found.basePos).multiplyScalar(-0.82);
        if (this.onFocusChange) this.onFocusChange(found.paper);
    };

    PoincareBallStage.prototype.resetView = function () {
        this.focusedPaperId = null;
        if (this.targetFocusVec) this.targetFocusVec.set(0, 0, 0);
        if (this.onFocusChange) this.onFocusChange(null);
    };

    PoincareBallStage.prototype.setScrollProgress = function (progress) {
        this.scrollProgress = Math.max(0, Math.min(1, progress || 0));
        if (this.canvas) {
            var op = 1.0 - this.scrollProgress * 0.54;
            this.canvas.style.opacity = op.toFixed(3);
        }
        if (this.camera && this.baseCamZ) {
            this.camera.position.z = this.baseCamZ + this.scrollProgress * 1.1;
        }
    };

    PoincareBallStage.prototype._tick = function (now) {
        if (this.disposed) return;
        this.rafId = requestAnimationFrame(this._tick);
        if (document.hidden) {
            this._lastTime = now;
            return;
        }

        var dt = Math.min(0.05, Math.max(0.001, (now - this._lastTime) / 1000));
        this._lastTime = now;
        var elapsed = now * 0.001;

        // Smooth Möbius gyrovector interpolation
        var lerpFactor = this.reducedMotion ? 1.0 : (1.0 - Math.exp(-5.2 * dt));
        this.focusVec.lerp(this.targetFocusVec, lerpFactor);

        // Orbit damping + gentle idle drift
        if (!this.isDragging) {
            this.velY *= Math.exp(-5.5 * dt);
            this.velX *= Math.exp(-5.5 * dt);
            var idleSpin = this.reducedMotion ? 0 : 0.075 * dt;
            this.rotY += idleSpin + this.velY;
            this.rotX = Math.max(-1.25, Math.min(1.25, this.rotX + this.velX));
        }

        // Shift ball slightly right on desktop hero for balanced composition, centred on archive scroll
        var wideOffset = (root.innerWidth >= 1024) ? (1.0 - this.scrollProgress) * 1.25 : 0;
        this.rootGroup.position.x += (wideOffset - this.rootGroup.position.x) * (1.0 - Math.exp(-6.0 * dt));
        this.rootGroup.position.y = Math.sin(elapsed * 0.7) * (this.reducedMotion ? 0 : 0.04);
        this.rootGroup.rotation.set(this.rotX, this.rotY, 0);

        if (!this.reducedMotion) {
            for (var q = 0; q < this.pulses.length; q++) {
                this.pulses[q].t = (this.pulses[q].t + this.pulses[q].speed * dt) % 1.0;
            }
            this.dustPoints.rotation.y = elapsed * 0.02;
        }

        if (this.shellMat) {
            this.shellMat.uniforms.uTime.value = elapsed;
        }

        this._updateManifoldGeometry(elapsed);
        this.renderer.render(this.scene, this.camera);
    };

    PoincareBallStage.prototype.dispose = function () {
        if (this.disposed) return;
        this.disposed = true;
        if (this.rafId) cancelAnimationFrame(this.rafId);
        if (this._abort) this._abort.abort();
        this._clearHover();

        if (this.shellGeo) this.shellGeo.dispose();
        if (this.shellMat) this.shellMat.dispose();
        if (this.ringGeo) this.ringGeo.dispose();
        if (this.graticuleMats) {
            for (var g = 0; g < this.graticuleMats.length; g++) {
                this.graticuleMats[g].mat.dispose();
            }
        }
        if (this.paperNodes) {
            for (var i = 0; i < this.paperNodes.length; i++) {
                var pn = this.paperNodes[i];
                pn.coreGeo.dispose();
                pn.coreMat.dispose();
                pn.spriteMat.dispose();
                pn.hitGeo.dispose();
                pn.hitMat.dispose();
            }
        }
        if (this.satGeo) this.satGeo.dispose();
        if (this.satMat) this.satMat.dispose();
        if (this.edgeGeo) this.edgeGeo.dispose();
        if (this.edgeMat) this.edgeMat.dispose();
        if (this.pulseGeo) this.pulseGeo.dispose();
        if (this.pulseMat) this.pulseMat.dispose();
        if (this.dustGeo) this.dustGeo.dispose();
        if (this.dustMat) this.dustMat.dispose();
        if (this.glowTex) this.glowTex.dispose();
        if (this.renderer) this.renderer.dispose();
    };

    root.PoincareBallStage = PoincareBallStage;
}(typeof window !== "undefined" ? window : this));
