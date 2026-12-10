/* Realistic 3D Deep-Space Earth & Moon Stage (shared/simulations/stages/EarthMoonStage.js).
   - Registered on STAGE_MANAGER as "hub:contact".
   - Uses Natural Earth 1:50m land mask (window.__EARTH_LAND_MASK__) for real coastlines,
     biome shading, drifting 3D cloud deck, Rayleigh blue limb glow, glowing amber night-side
     city lights + pulsing India beacon (21.5°N, 78.5°E), and an inclined cratered Moon with Earthshine.
   - Click or HUD pill morphs solar illumination between Terminator Crescent and Orbital Daylight. */

(function (root) {
    "use strict";

    const D2R = Math.PI / 180.0;
    const AXIAL_TILT = -23.44 * D2R;
    const INDIA_LAT = 21.5 * D2R;
    const INDIA_LON = 78.5 * D2R;
    const ORBIT_A = 2.34;
    const ORBIT_INC = 15.0 * D2R;
    const ORBIT_RHO = 34.0 * D2R;

    const VS_BODY = [
        "varying vec3 vLocalPos;",
        "varying vec3 vWorldPos;",
        "varying vec3 vWorldNormal;",
        "void main() {",
        "    vLocalPos = position;",
        "    vec4 wp = modelMatrix * vec4(position, 1.0);",
        "    vWorldPos = wp.xyz;",
        "    vWorldNormal = normalize(mat3(modelMatrix) * normal);",
        "    gl_Position = projectionMatrix * viewMatrix * wp;",
        "}"
    ].join("\n");

    const FS_EARTH = [
        "precision highp float;",
        "uniform sampler2D uEarthTex;",
        "uniform vec3 uSunDir;",
        "uniform vec3 uCamPos;",
        "uniform float uTime;",
        "uniform float uOpacity;",
        "uniform float uBeaconPulse;",
        "uniform vec3 uIndiaLocal;",
        "uniform vec3 uShipScreenPos;",
        "varying vec3 vLocalPos;",
        "varying vec3 vWorldPos;",
        "varying vec3 vWorldNormal;",
        "float hash31(vec3 p) {",
        "    p = fract(p * 0.1031);",
        "    p += dot(p, p.yzx + 33.33);",
        "    return fract((p.x + p.y) * p.z);",
        "}",
        "float vnoise(vec3 x) {",
        "    vec3 i = floor(x);",
        "    vec3 f = fract(x);",
        "    f = f * f * (3.0 - 2.0 * f);",
        "    return mix(",
        "        mix(mix(hash31(i), hash31(i + vec3(1,0,0)), f.x), mix(hash31(i + vec3(0,1,0)), hash31(i + vec3(1,1,0)), f.x), f.y),",
        "        mix(mix(hash31(i + vec3(0,0,1)), hash31(i + vec3(1,0,1)), f.x), mix(hash31(i + vec3(0,1,1)), hash31(i + vec3(1,1,1)), f.x), f.y),",
        "        f.z",
        "    );",
        "}",
        "float fbm(vec3 p) {",
        "    float v = 0.0, a = 0.5;",
        "    for (int i = 0; i < 4; i++) { v += a * vnoise(p); p *= 2.04; a *= 0.5; }",
        "    return v;",
        "}",
        "void main() {",
        "    vec3 p = normalize(vLocalPos);",
        "    vec3 N = normalize(vWorldNormal);",
        "    vec3 V = normalize(uCamPos - vWorldPos);",
        "    vec3 L = normalize(uSunDir);",
        "    float lat = asin(clamp(p.y, -1.0, 1.0));",
        "    float lon = atan(p.x, p.z);",
        "    vec2 uv = vec2(lon / 6.2831853 + 0.5, 0.5 - lat / 3.14159265);",
        "    vec4 mapSample = texture2D(uEarthTex, uv);",
        "    float land = smoothstep(0.38, 0.62, mapSample.r);",
        "    float shelf = mapSample.g;",
        "    float n1 = fbm(p * 4.5 + vec3(1.2, 3.7, 0.5));",
        "    float n2 = fbm(p * 11.0 - vec3(2.4, 0.9, 4.1));",
        "    float ndl = dot(N, L);",
        "    float dayMask = smoothstep(-0.10, 0.14, ndl);",
        "    float diff = max(ndl, 0.0);",
        "    vec3 oceanDeep = vec3(0.012, 0.048, 0.145);",
        "    vec3 oceanShallow = vec3(0.032, 0.175, 0.285);",
        "    vec3 oceanCol = mix(oceanDeep, oceanShallow, smoothstep(0.04, 0.72, shelf) * (1.0 - land));",
        "    vec3 H = normalize(L + V);",
        "    float spec = pow(max(dot(N, H), 0.0), 42.0) * (1.0 - land) * smoothstep(0.0, 0.18, ndl);",
        "    float absLat = abs(lat);",
        "    float desertBelt = exp(-pow((absLat - 0.42) / 0.22, 2.0)) * smoothstep(0.38, 0.72, n1);",
        "    vec3 forest = vec3(0.045, 0.115, 0.052);",
        "    vec3 savanna = vec3(0.145, 0.140, 0.075);",
        "    vec3 desert = vec3(0.320, 0.220, 0.125);",
        "    vec3 landCol = mix(forest, savanna, smoothstep(0.35, 0.70, n2));",
        "    landCol = mix(landCol, desert, desertBelt * 0.85);",
        "    float ice = smoothstep(1.16, 1.34, absLat + (n1 - 0.5) * 0.16);",
        "    landCol = mix(landCol, vec3(0.76, 0.82, 0.90), ice);",
        "    vec3 surfCol = mix(oceanCol, landCol, land);",
        "    float cShift = uTime * 0.014;",
        "    vec3 cp = vec3(p.x * cos(cShift) - p.z * sin(cShift), p.y, p.x * sin(cShift) + p.z * cos(cShift));",
        "    float clouds = smoothstep(0.51, 0.76, fbm(cp * 3.8 + vec3(0.0, 2.1, 1.3)) + 0.28 * (fbm(cp * 8.2) - 0.5));",
        "    vec3 dayLit = (surfCol * (0.045 + 1.05 * diff) + vec3(0.35, 0.48, 0.65) * spec * 0.65);",
        "    dayLit = mix(dayLit, vec3(0.76, 0.82, 0.92) * (0.08 + 0.96 * diff), clouds * 0.62);",
        "    float termBand = exp(-pow(ndl / 0.14, 2.0));",
        "    dayLit += vec3(0.45, 0.20, 0.06) * termBand * 0.36;",
        "    float cityCluster = smoothstep(0.56, 0.84, fbm(p * 18.0 + vec3(4.1))) * smoothstep(0.42, 0.75, n2);",
        "    float coastBoost = 0.45 + 0.85 * (1.0 - smoothstep(0.2, 0.85, shelf));",
        "    float cityMask = land * (1.0 - ice) * cityCluster * coastBoost * (1.0 - dayMask);",
        "    vec3 nightLights = vec3(1.55, 0.96, 0.38) * cityMask * 1.15;",
        "    vec3 earthCol = mix(vec3(0.008, 0.015, 0.036) + nightLights, dayLit, dayMask);",
        "    float fres = pow(1.0 - max(dot(N, V), 0.0), 3.6);",
        "    vec3 atmoRim = vec3(0.24, 0.62, 1.18) * fres * (0.28 + 0.95 * smoothstep(-0.35, 0.55, ndl));",
        "    earthCol += atmoRim;",
        "    float dInd = distance(p, normalize(uIndiaLocal));",
        "    float indCore = exp(-pow(dInd / 0.022, 2.0));",
        "    float indRing = exp(-pow((dInd - 0.055 * (0.6 + 0.4 * uBeaconPulse)) / 0.008, 2.0)) * 0.65;",
        "    earthCol += vec3(0.38, 1.35, 1.65) * (indCore * 1.4 + indRing) * (0.75 + 0.35 * uBeaconPulse);",
        "    if (uShipScreenPos.z > 0.5) {",
        "        float dShip = length(gl_FragCoord.xy - uShipScreenPos.xy);",
        "        earthCol *= mix(0.28, 1.0, smoothstep(26.0, 95.0, dShip));",
        "    }",
        "    gl_FragColor = vec4(earthCol * uOpacity, uOpacity);",
        "}"
    ].join("\n");

    const FS_ATMO = [
        "precision highp float;",
        "uniform vec3 uSunDir;",
        "uniform vec3 uCamPos;",
        "uniform float uOpacity;",
        "varying vec3 vWorldPos;",
        "varying vec3 vWorldNormal;",
        "void main() {",
        "    vec3 N = normalize(vWorldNormal);",
        "    vec3 V = normalize(uCamPos - vWorldPos);",
        "    float ndv = clamp(dot(-N, V), 0.0, 1.0);",
        "    float rim = pow(clamp(1.0 - ndv, 0.0, 1.0), 3.2) * smoothstep(0.0, 0.42, ndv);",
        "    float sunSide = smoothstep(-0.38, 0.55, dot(-N, normalize(uSunDir)));",
        "    vec3 col = mix(vec3(0.08, 0.22, 0.62), vec3(0.28, 0.68, 1.25), sunSide);",
        "    float a = rim * (0.22 + 0.88 * sunSide) * uOpacity;",
        "    gl_FragColor = vec4(col * a, a);",
        "}"
    ].join("\n");

    const FS_MOON = [
        "precision highp float;",
        "uniform vec3 uSunDir;",
        "uniform vec3 uCamPos;",
        "uniform float uOpacity;",
        "varying vec3 vLocalPos;",
        "varying vec3 vWorldPos;",
        "varying vec3 vWorldNormal;",
        "float hash31(vec3 p) {",
        "    p = fract(p * 0.1031);",
        "    p += dot(p, p.yzx + 33.33);",
        "    return fract((p.x + p.y) * p.z);",
        "}",
        "float vnoise(vec3 x) {",
        "    vec3 i = floor(x);",
        "    vec3 f = fract(x);",
        "    f = f * f * (3.0 - 2.0 * f);",
        "    return mix(",
        "        mix(mix(hash31(i), hash31(i + vec3(1,0,0)), f.x), mix(hash31(i + vec3(0,1,0)), hash31(i + vec3(1,1,0)), f.x), f.y),",
        "        mix(mix(hash31(i + vec3(0,0,1)), hash31(i + vec3(1,0,1)), f.x), mix(hash31(i + vec3(0,1,1)), hash31(i + vec3(1,1,1)), f.x), f.y),",
        "        f.z",
        "    );",
        "}",
        "void main() {",
        "    vec3 p = normalize(vLocalPos);",
        "    vec3 N = normalize(vWorldNormal);",
        "    vec3 V = normalize(uCamPos - vWorldPos);",
        "    vec3 L = normalize(uSunDir);",
        "    float maria = smoothstep(0.42, 0.64, vnoise(p * 2.8 + vec3(0.7)) * 0.65 + vnoise(p * 6.4) * 0.35);",
        "    float craters = vnoise(p * 18.0) * 0.6 + vnoise(p * 36.0) * 0.4;",
        "    float rimDetail = smoothstep(0.62, 0.85, craters);",
        "    vec3 albedo = mix(vec3(0.46, 0.48, 0.52), vec3(0.17, 0.18, 0.21), maria);",
        "    albedo *= 0.82 + 0.34 * rimDetail;",
        "    float ndl = dot(N, L);",
        "    float diff = smoothstep(-0.06, 0.08, ndl) * max(ndl, 0.0);",
        "    float earthshine = 0.045 * (1.0 - max(ndl, 0.0));",
        "    vec3 col = albedo * (diff * 1.15) + vec3(0.14, 0.24, 0.46) * earthshine;",
        "    float fres = pow(1.0 - max(dot(N, V), 0.0), 4.0) * max(ndl, 0.0);",
        "    col += vec3(0.55, 0.62, 0.72) * fres * 0.22;",
        "    gl_FragColor = vec4(col * uOpacity, uOpacity);",
        "}"
    ].join("\n");

    function buildEarthTexture(THREE) {
        const W = 720, H = 360;
        const data = new Uint8Array(W * H * 4);
        const mask = typeof root.__EARTH_LAND_MASK__ === "function" ? root.__EARTH_LAND_MASK__() : null;
        for (let i = 0; i < W * H; i++) {
            const land = mask ? mask.m[i] : 0;
            const shelf = mask ? mask.s[i] : 0.2;
            const idx = i * 4;
            data[idx] = land ? 255 : 0;
            data[idx + 1] = Math.round(Math.max(0, Math.min(1, shelf)) * 255);
            data[idx + 2] = 128;
            data[idx + 3] = 255;
        }
        const tex = new THREE.DataTexture(data, W, H, THREE.RGBAFormat);
        tex.minFilter = THREE.LinearFilter;
        tex.magFilter = THREE.LinearFilter;
        tex.wrapS = THREE.RepeatWrapping;
        tex.wrapT = THREE.ClampToEdgeWrapping;
        tex.needsUpdate = true;
        return tex;
    }

    function intersectRaySphere(ro, rd, center, radius) {
        const ocX = ro.x - center.x, ocY = ro.y - center.y, ocZ = ro.z - center.z;
        const b = ocX * rd.x + ocY * rd.y + ocZ * rd.z;
        const c = (ocX * ocX + ocY * ocY + ocZ * ocZ) - radius * radius;
        const disc = b * b - c;
        if (disc < 0) return -1;
        const t = -b - Math.sqrt(disc);
        return t > 0 ? t : -1;
    }

    class EarthMoonStage {
        constructor() {
            this.scene = null;
            this.bloomThreshold = 0.86;
            this.bloomStrength = 0.48;
            this._elapsed = 0;
            this._spin = -INDIA_LON + 0.35;
            this._moonTheta = 0.45;
            this._targetDayMode = false;
            this._fastOrbit = false;
            this._sunLerp = 0.0;
            this._eqVw = 0.0;
            this._eqDw = 0.0;
            this._parallaxX = 0.0;
            this._parallaxY = 0.0;
            this._posX = 2.35;
            this._vpWidth = 1440;
            this._vpHeight = 900;
            this._isNarrow = false;
            this._camera = null;
            this._cursorScreen = { x: 0, y: 0, active: false };
            this._domListeners = [];
            this._initialized = false;
        }

        init(ctx) {
            if (this._initialized) return;
            const THREE = (ctx && ctx.THREE) || root.THREE;
            if (!THREE) throw new Error("[EarthMoonStage] THREE not available.");
            this.THREE = THREE;
            this._camera = (ctx && ctx.camera) || null;
            this._vpWidth = (ctx && ctx.width) || (typeof window !== "undefined" ? window.innerWidth : 1440);
            this._vpHeight = (ctx && ctx.height) || (typeof window !== "undefined" ? window.innerHeight : 900);
            this._isNarrow = this._vpWidth < 760 || this._vpWidth < this._vpHeight * 0.95;

            this.scene = new THREE.Scene();
            this.scene.background = null;
            this.rootGroup = new THREE.Group();
            this._posX = this._isNarrow ? 0.0 : 2.35;
            this.rootGroup.position.set(this._posX, 0.0, this._isNarrow ? -5.2 : -4.45);
            this.scene.add(this.rootGroup);

            this.tiltGroup = new THREE.Group();
            this.tiltGroup.rotation.z = AXIAL_TILT;
            this.rootGroup.add(this.tiltGroup);

            this._indiaLocal = new THREE.Vector3(
                Math.cos(INDIA_LAT) * Math.sin(INDIA_LON),
                Math.sin(INDIA_LAT),
                Math.cos(INDIA_LAT) * Math.cos(INDIA_LON)
            );
            this._sunDir = new THREE.Vector3(0.76, 0.30, 0.57).normalize();
            this._sunCrescent = new THREE.Vector3(0.76, 0.30, 0.57).normalize();
            this._sunDay = new THREE.Vector3(0.18, 0.22, 0.96).normalize();
            this._shipUniform = new THREE.Vector3(0, 0, 0);
            this._camWorldPos = new THREE.Vector3(0, 0, 6);

            this.earthTex = buildEarthTexture(THREE);
            this.earthGeo = new THREE.SphereGeometry(1.0, 64, 48);
            this.earthMat = new THREE.ShaderMaterial({
                vertexShader: VS_BODY,
                fragmentShader: FS_EARTH,
                uniforms: {
                    uEarthTex: { value: this.earthTex },
                    uSunDir: { value: this._sunDir },
                    uCamPos: { value: this._camWorldPos },
                    uTime: { value: 0.0 },
                    uOpacity: { value: 1.0 },
                    uBeaconPulse: { value: 0.5 },
                    uIndiaLocal: { value: this._indiaLocal },
                    uShipScreenPos: { value: this._shipUniform }
                }
            });
            this.earthMesh = new THREE.Mesh(this.earthGeo, this.earthMat);
            this.tiltGroup.add(this.earthMesh);

            this.atmoGeo = new THREE.SphereGeometry(1.052, 48, 32);
            this.atmoMat = new THREE.ShaderMaterial({
                vertexShader: VS_BODY,
                fragmentShader: FS_ATMO,
                uniforms: {
                    uSunDir: { value: this._sunDir },
                    uCamPos: { value: this._camWorldPos },
                    uOpacity: { value: 1.0 }
                },
                transparent: true,
                depthWrite: false,
                side: THREE.BackSide,
                blending: THREE.AdditiveBlending
            });
            this.atmoMesh = new THREE.Mesh(this.atmoGeo, this.atmoMat);
            this.tiltGroup.add(this.atmoMesh);

            this.moonGeo = new THREE.SphereGeometry(0.273, 40, 28);
            this.moonMat = new THREE.ShaderMaterial({
                vertexShader: VS_BODY,
                fragmentShader: FS_MOON,
                uniforms: {
                    uSunDir: { value: this._sunDir },
                    uCamPos: { value: this._camWorldPos },
                    uOpacity: { value: 1.0 }
                }
            });
            this.moonMesh = new THREE.Mesh(this.moonGeo, this.moonMat);
            this.rootGroup.add(this.moonMesh);

            this._tmpV = new THREE.Vector3();
            this._tmpV2 = new THREE.Vector3();
            this._earthWorld = new THREE.Vector3();
            this._moonWorld = new THREE.Vector3();
            this._raycaster = new THREE.Raycaster();
            this._ndc = new THREE.Vector2();

            this._orbitPts = [];
            for (let i = 0; i < 48; i++) this._orbitPts.push({ x: 0, y: 0, occluded: false });
            this._gridArcs = [];
            for (let a = 0; a < 7; a++) {
                const arc = [];
                for (let p = 0; p < 29; p++) arc.push({ x: 0, y: 0, visible: true });
                this._gridArcs.push(arc);
            }

            if (typeof window !== "undefined" && typeof document !== "undefined") {
                const onMove = (e) => {
                    this._cursorScreen.x = e.clientX;
                    this._cursorScreen.y = e.clientY;
                    this._cursorScreen.active = true;
                };
                const onLeave = () => { this._cursorScreen.active = false; };
                window.addEventListener("pointermove", onMove, { passive: true });
                document.addEventListener("pointerleave", onLeave, { passive: true });
                window.addEventListener("blur", onLeave, { passive: true });
                this._domListeners = [[window, "pointermove", onMove], [document, "pointerleave", onLeave], [window, "blur", onLeave]];
            }

            this._initialized = true;
        }

        getScene() { return this.scene; }

        toggleOrbitRate() {
            this._fastOrbit = !this._fastOrbit;
            return this._fastOrbit;
        }

        onClick() {
            this._targetDayMode = !this._targetDayMode;
        }

        resize(w, h) {
            this._vpWidth = w;
            this._vpHeight = h;
            this._isNarrow = w < 760 || w < h * 0.95;
        }

        _projectWorld(wx, wy, wz, out) {
            if (!this._camera) return null;
            this._tmpV.set(wx, wy, wz).project(this._camera);
            out.x = (this._tmpV.x * 0.5 + 0.5) * this._vpWidth;
            out.y = (-this._tmpV.y * 0.5 + 0.5) * this._vpHeight;
            return out;
        }

        _moonLocal(theta) {
            const cR = Math.cos(ORBIT_RHO), sR = Math.sin(ORBIT_RHO);
            const cI = Math.cos(ORBIT_INC), sI = Math.sin(ORBIT_INC);
            const cT = Math.cos(theta), sT = Math.sin(theta);
            return [
                ORBIT_A * (cT * cR - sT * sR * sI),
                ORBIT_A * (cT * sR + sT * cR * sI),
                ORBIT_A * (sT * cI)
            ];
        }

        update(dt, state) {
            if (!this._initialized) return;
            const st = state || {};
            const stepDt = Math.min(0.05, Math.max(0.0, dt || 0.016));
            const motion = st.reducedMotion ? 0.2 : 1.0;
            const eqObj = (typeof window !== "undefined") && window.__SECTION_EQ_MODE__;
            const eqMode = (eqObj && eqObj.sim === "hub:contact") ? (eqObj.mode || 0) : 0;
            const eqK = Math.min(1.0, stepDt * 6.0);
            this._eqDw += ((eqMode === 1 ? 1.0 : 0.0) - this._eqDw) * eqK;
            this._eqVw += ((eqMode === 2 ? 1.0 : 0.0) - this._eqVw) * eqK;

            this._elapsed += stepDt * motion;
            const rateMul = this._fastOrbit ? 3.2 : 1.0;
            this._spin += stepDt * motion * rateMul * (0.075 + 0.14 * this._eqVw);
            this._moonTheta += stepDt * motion * rateMul * (0.11 + 0.18 * this._eqDw);

            this._sunLerp += ((this._targetDayMode ? 1.0 : 0.0) - this._sunLerp) * Math.min(1.0, stepDt * 3.5);
            this._sunDir.copy(this._sunCrescent).lerp(this._sunDay, this._sunLerp).normalize();

            const ptrX = typeof st.pointerX === "number" ? st.pointerX : 0.0;
            const ptrY = typeof st.pointerY === "number" ? st.pointerY : 0.0;
            const pLerp = st.reducedMotion ? 1.0 : 0.05;
            this._parallaxX += (ptrX - this._parallaxX) * pLerp;
            this._parallaxY += (ptrY - this._parallaxY) * pLerp;

            const isNarrow = Boolean(st.isMobile || this._isNarrow);
            const targetX = isNarrow ? 0.0 : 2.35;
            this._posX += (targetX - this._posX) * Math.min(1.0, stepDt * 8.0);
            const ingScale = typeof st.ingressScale === "number" ? st.ingressScale : 1.0;
            const ingZ = typeof st.ingressZ === "number" ? st.ingressZ : 0.0;
            const baseZ = isNarrow ? -5.2 : -4.45;
            const sc = (isNarrow ? 0.85 : 1.18) * ingScale;

            this.rootGroup.position.set(this._posX, isNarrow ? 0.2 : 0.0, baseZ + ingZ);
            this.rootGroup.scale.setScalar(sc);
            this.rootGroup.rotation.set(this._parallaxY * 0.12, this._parallaxX * 0.16, 0.0);

            this.earthMesh.rotation.y = this._spin;
            const mp = this._moonLocal(this._moonTheta);
            this.moonMesh.position.set(mp[0], mp[1], mp[2]);
            this.moonMesh.lookAt(this.rootGroup.position);
            this.rootGroup.updateMatrixWorld(true);

            if (this._camera) this._camWorldPos.copy(this._camera.position);
            const opacity = typeof st.ingressOpacity === "number" ? st.ingressOpacity : 1.0;
            this.earthMat.uniforms.uTime.value = this._elapsed;
            this.earthMat.uniforms.uOpacity.value = opacity;
            this.earthMat.uniforms.uBeaconPulse.value = 0.5 + 0.5 * Math.sin(this._elapsed * 4.2);
            this.atmoMat.uniforms.uOpacity.value = opacity;
            this.moonMat.uniforms.uOpacity.value = opacity;

            const ship = st.shipScreenPos;
            if (ship && ship.active && Number.isFinite(ship.x) && Number.isFinite(ship.y)) {
                this._shipUniform.set(ship.x, this._vpHeight - ship.y, 1.0);
            } else {
                this._shipUniform.set(0, 0, 0);
            }

            if (typeof window !== "undefined" && this._camera) {
                this.earthMesh.getWorldPosition(this._earthWorld);
                this.moonMesh.getWorldPosition(this._moonWorld);
                const eScr = this._projectWorld(this._earthWorld.x, this._earthWorld.y, this._earthWorld.z, { x: 0, y: 0 });
                const mScr = this._projectWorld(this._moonWorld.x, this._moonWorld.y, this._moonWorld.z, { x: 0, y: 0 });
                const distE = Math.max(0.5, this._camWorldPos.distanceTo(this._earthWorld));
                const pxPerUnit = this._vpHeight / (2.0 * distE * Math.tan(22.5 * D2R));
                const earthR = sc * pxPerUnit;
                const distM = Math.max(0.5, this._camWorldPos.distanceTo(this._moonWorld));
                const moonR = (sc * 0.273 * this._vpHeight) / (2.0 * distM * Math.tan(22.5 * D2R));
                const moonBehind = distM > distE && Math.hypot(mScr.x - eScr.x, mScr.y - eScr.y) < earthR * 0.98;

                this._tmpV2.copy(this._indiaLocal).applyMatrix4(this.earthMesh.matrixWorld);
                const bScr = this._projectWorld(this._tmpV2.x, this._tmpV2.y, this._tmpV2.z, { x: 0, y: 0 });
                this._tmpV2.sub(this._earthWorld).normalize();
                const camDir = this._tmpV.copy(this._camWorldPos).sub(this._earthWorld).normalize();
                const beaconVisible = this._tmpV2.dot(camDir) > 0.05;

                const nPoleW = this._tmpV2.set(0, 1.0, 0).applyMatrix4(this.tiltGroup.matrixWorld);
                const northPolePt = this._projectWorld(nPoleW.x, nPoleW.y, nPoleW.z, { x: 0, y: 0 });

                // Terminator limb point: perpendicular to sunDir & camDir on Earth equator
                const termDir = this._tmpV2.copy(this._sunDir).cross(camDir).normalize();
                const termW = this._tmpV.copy(this._earthWorld).addScaledVector(termDir, sc);
                const terminatorPt = this._projectWorld(termW.x, termW.y, termW.z, { x: 0, y: 0 });

                // Orbit points with geometric Earth-disc occlusion check
                for (let i = 0; i < 48; i++) {
                    const th = (i / 48) * Math.PI * 2.0;
                    const op = this._moonLocal(th);
                    this._tmpV2.set(op[0], op[1], op[2]).applyMatrix4(this.rootGroup.matrixWorld);
                    const dO = this._camWorldPos.distanceTo(this._tmpV2);
                    const pt = this._orbitPts[i];
                    this._projectWorld(this._tmpV2.x, this._tmpV2.y, this._tmpV2.z, pt);
                    pt.occluded = dO > distE && Math.hypot(pt.x - eScr.x, pt.y - eScr.y) < earthR * 1.02;
                }

                const perigeeL = this._moonLocal(0.0);
                this._tmpV2.set(perigeeL[0], perigeeL[1], perigeeL[2]).applyMatrix4(this.rootGroup.matrixWorld);
                const perigeePt = this._projectWorld(this._tmpV2.x, this._tmpV2.y, this._tmpV2.z, { x: 0, y: 0 });
                const apogeeL = this._moonLocal(Math.PI);
                this._tmpV2.set(apogeeL[0], apogeeL[1], apogeeL[2]).applyMatrix4(this.rootGroup.matrixWorld);
                const apogeePt = this._projectWorld(this._tmpV2.x, this._tmpV2.y, this._tmpV2.z, { x: 0, y: 0 });

                let earthGridArcs = null;
                if (this._eqVw > 0.01) {
                    earthGridArcs = this._gridArcs;
                    const lats = [0.0, 0.55, -0.55];
                    for (let li = 0; li < 3; li++) {
                        const cL = Math.cos(lats[li]), sL = Math.sin(lats[li]);
                        const arc = earthGridArcs[li];
                        for (let p = 0; p < 29; p++) {
                            const a = (p / 28) * Math.PI * 2.0;
                            this._tmpV2.set(cL * Math.sin(a), sL, cL * Math.cos(a)).applyMatrix4(this.earthMesh.matrixWorld);
                            const out = arc[p];
                            this._projectWorld(this._tmpV2.x, this._tmpV2.y, this._tmpV2.z, out);
                            out.visible = this._tmpV2.sub(this._earthWorld).dot(camDir) > 0.0;
                        }
                    }
                    for (let mi = 0; mi < 4; mi++) {
                        const lon = (mi / 4) * Math.PI;
                        const cLon = Math.cos(lon), sLon = Math.sin(lon);
                        const arc = earthGridArcs[3 + mi];
                        for (let p = 0; p < 29; p++) {
                            const a = (p / 28) * Math.PI * 2.0;
                            this._tmpV2.set(Math.cos(a) * sLon, Math.sin(a), Math.cos(a) * cLon).applyMatrix4(this.earthMesh.matrixWorld);
                            const out = arc[p];
                            this._projectWorld(this._tmpV2.x, this._tmpV2.y, this._tmpV2.z, out);
                            out.visible = this._tmpV2.sub(this._earthWorld).dot(camDir) > 0.0;
                        }
                    }
                }

                // Cursor raycast probe against Earth sphere / Moon sphere / orbital plane
                let cursorProbe = null;
                const activeSim = window.__ACTIVE_HUB_SIM__ || "";
                if (this._cursorScreen.active && (!activeSim || activeSim === "hub:contact") && document.elementFromPoint) {
                    const hitEl = document.elementFromPoint(this._cursorScreen.x, this._cursorScreen.y);
                    const overUi = Boolean(hitEl && hitEl.closest && hitEl.closest("a, button, .home-card, .home-proj-row, .home-domain-row, .home-list-item, .contact-card, .contact-row, .kw-editorial-col, .home-head, .section-head, .tags, .kw-eq-hud, .nav"));
                    if (!overUi) {
                        this._ndc.set((this._cursorScreen.x / Math.max(1, this._vpWidth)) * 2 - 1, -(this._cursorScreen.y / Math.max(1, this._vpHeight)) * 2 + 1);
                        this._raycaster.setFromCamera(this._ndc, this._camera);
                        const ro = this._raycaster.ray.origin;
                        const rd = this._raycaster.ray.direction;
                        const tEarth = intersectRaySphere(ro, rd, this._earthWorld, sc);
                        const tMoon = intersectRaySphere(ro, rd, this._moonWorld, sc * 0.273);
                        if (tMoon > 0 && (tEarth < 0 || tMoon < tEarth)) {
                            cursorProbe = { kind: "moon" };
                        } else if (tEarth > 0) {
                            const hw = this._tmpV2.copy(ro).addScaledVector(rd, tEarth);
                            const nW = this._tmpV.copy(hw).sub(this._earthWorld).normalize();
                            const lit = nW.dot(this._sunDir) > 0.0;
                            this.earthMesh.worldToLocal(hw);
                            hw.normalize();
                            const latDeg = Math.asin(Math.max(-1, Math.min(1, hw.y))) / D2R;
                            const lonDeg = Math.atan2(hw.x, hw.z) / D2R;
                            cursorProbe = { kind: "earth", lat: latDeg, lon: lonDeg, lit };
                        } else {
                            const rEarth = Math.hypot(this._cursorScreen.x - eScr.x, this._cursorScreen.y - eScr.y) / Math.max(24, earthR);
                            if (rEarth <= 3.8) {
                                const thetaDeg = ((Math.atan2(eScr.y - this._cursorScreen.y, this._cursorScreen.x - eScr.x) / D2R) % 360 + 360) % 360;
                                cursorProbe = { kind: "orbit", rEarth, thetaDeg };
                            }
                        }
                    }
                }

                const normDeg = (rad) => ((rad / D2R) % 360 + 360) % 360;
                window.__CONTACT_READOUT__ = {
                    earthX: eScr.x,
                    earthY: eScr.y,
                    earthR,
                    moonX: mScr.x,
                    moonY: mScr.y,
                    moonR,
                    moonBehind,
                    beaconX: bScr.x,
                    beaconY: bScr.y,
                    beaconVisible,
                    northPolePt,
                    terminatorPt,
                    perigeePt,
                    apogeePt,
                    orbitPts: this._orbitPts,
                    earthGridArcs,
                    spinDeg: normDeg(this._spin + INDIA_LON),
                    moonAngleDeg: normDeg(this._moonTheta),
                    lightingLabel: this._targetDayMode ? "Daylight" : "Terminator",
                    rateLabel: this._fastOrbit ? "Fast Orbit" : "Sidereal",
                    cursorProbe
                };
            }
        }

        dispose() {
            if (!this._initialized) return;
            if (this.scene && this.rootGroup) this.scene.remove(this.rootGroup);
            if (this.earthGeo) this.earthGeo.dispose();
            if (this.earthMat) this.earthMat.dispose();
            if (this.earthTex) this.earthTex.dispose();
            if (this.atmoGeo) this.atmoGeo.dispose();
            if (this.atmoMat) this.atmoMat.dispose();
            if (this.moonGeo) this.moonGeo.dispose();
            if (this.moonMat) this.moonMat.dispose();
            for (let i = 0; i < this._domListeners.length; i++) {
                const [tgt, ev, fn] = this._domListeners[i];
                tgt.removeEventListener(ev, fn);
            }
            this._domListeners = [];
            this._initialized = false;
        }
    }

    root.EarthMoonStage = EarthMoonStage;
    if (root.STAGE_MANAGER && typeof root.STAGE_MANAGER.registerStage === "function") {
        root.STAGE_MANAGER.registerStage("hub:contact", EarthMoonStage);
    }
}(typeof self !== "undefined" ? self : this));
