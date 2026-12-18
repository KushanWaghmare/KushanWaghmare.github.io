(function (global) {
  'use strict';

  var MAX_ROLL_RAD = 0.17453292519943295;  // +/- 10 deg
  var MAX_PITCH_RAD = 0.08726646259971647; // +/- 5 deg
  var MAX_BUFFET_ROLL_RAD = 1.8 * Math.PI / 180.0; // +/- 1.8 deg
  var SPRING_STIFFNESS = 28.0;
  var SPRING_DAMPING = 9.5;
  var EMPTY_STATE = {};

  function clamp(v, lo, hi) {
    return v < lo ? lo : (v > hi ? hi : v);
  }

  function grad1D(ix) {
    var n = Math.sin(ix * 127.1 + 311.7) * 43758.5453123;
    return (n - Math.floor(n)) * 2.0 - 1.0;
  }

  function perlin1D(x) {
    var i0 = Math.floor(x);
    var f = x - i0;
    var u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
    var g0 = grad1D(i0) * f;
    var g1 = grad1D(i0 + 1) * (f - 1.0);
    return g0 + (g1 - g0) * u;
  }

  function normalizeSectionId(sectionId) {
    if (sectionId === 0 || sectionId === '0') return 'laniakea';
    if (sectionId === 1 || sectionId === '1') return 'math';
    if (sectionId === 2 || sectionId === '2') return 'physics';
    if (sectionId === 3 || sectionId === '3') return 'datascience';
    if (sectionId === 4 || sectionId === '4') return 'quant';
    if (sectionId === 5 || sectionId === '5') return 'cs';
    if (sectionId === 6 || sectionId === '6') return 'contact';
    if (!sectionId) return 'math';
    var s = String(sectionId).toLowerCase().trim();
    if (s.indexOf('hub:') === 0) s = s.slice(4);
    if (s.indexOf('domain-') === 0) s = s.slice(7);
    if (s.indexOf('about-') === 0) s = s.slice(6);
    if (s === 'laniakea' || s === 'intro') return 'laniakea';
    if (s === 'projects') return 'physics';
    if (s === 'domains') return 'math';
    if (s === 'papers-courses') return 'datascience';
    if (s === 'data-science' || s === 'ds') return 'datascience';
    if (s === 'quant-finance' || s === 'finance') return 'quant';
    if (s === 'computer-science') return 'cs';
    if (s === 'math' || s === 'physics' || s === 'datascience' || s === 'quant' || s === 'cs' || s === 'contact') {
      return s;
    }
    return 'math';
  }

  // ---- Dynamic Ion Thruster Plume Shader ----

  var PLUME_VERT = [
    'varying float vAxial;',
    'varying vec3 vNormalV;',
    'varying vec3 vViewDir;',
    'void main() {',
    '  vAxial = clamp(-position.z, 0.0, 1.0);',
    '  vec4 mvPos = modelViewMatrix * vec4(position, 1.0);',
    '  vNormalV = normalize(normalMatrix * normal);',
    '  vViewDir = normalize(-mvPos.xyz);',
    '  gl_Position = projectionMatrix * mvPos;',
    '}'
  ].join('\n');

  var PLUME_FRAG = [
    'uniform float uTime;',
    'uniform float uThrusterPower;',
    'uniform float uSonarPulse;',
    'uniform float uIsCore;',
    'varying float vAxial;',
    'varying vec3 vNormalV;',
    'varying vec3 vViewDir;',
    'void main() {',
    '  float edge = pow(abs(dot(normalize(vNormalV), normalize(vViewDir))), uIsCore > 0.5 ? 1.15 : 1.65);',
    '  float axialFade = pow(max(1.0 - vAxial, 0.0), uIsCore > 0.5 ? 1.45 : 1.85);',
    '  float nozzleEntry = smoothstep(0.0, 0.06, vAxial);',
    '  float power = clamp(uThrusterPower, 0.0, 1.0);',
    '  float pulse = clamp(uSonarPulse, 0.0, 1.0);',
    '  float wave = 0.5 + 0.5 * sin(vAxial * 22.0 - uTime * (16.0 + 34.0 * power));',
    '  float machDiamonds = pow(wave, 2.4) * (0.25 + 0.95 * power) * (1.0 - vAxial * 0.65);',
    '  vec3 idleCyan = vec3(0.220, 0.741, 0.973);',
    '  vec3 hotIce = vec3(0.878, 0.969, 1.000);',
    '  vec3 whiteHot = vec3(1.0, 1.0, 1.0);',
    '  vec3 col = mix(idleCyan, hotIce, smoothstep(0.05, 0.85, power));',
    '  col = mix(col, whiteHot, clamp(machDiamonds * 0.75 + uIsCore * power * 0.65, 0.0, 1.0));',
    '  float intensity = (0.42 + power * 0.95 + pulse * 0.55) * (0.75 + machDiamonds * 0.55);',
    '  float alpha = edge * axialFade * nozzleEntry * intensity * (uIsCore > 0.5 ? 0.95 : 0.68);',
    '  gl_FragColor = vec4(col * alpha, alpha);',
    '}'
  ].join('\n');

  function createPlumeMaterial(sharedUniforms, isCore) {
    var THREE = global.THREE;
    return new THREE.ShaderMaterial({
      uniforms: {
        uTime: sharedUniforms.uTime,
        uThrusterPower: sharedUniforms.uThrusterPower,
        uSonarPulse: sharedUniforms.uSonarPulse,
        uIsCore: { value: isCore ? 1.0 : 0.0 }
      },
      vertexShader: PLUME_VERT,
      fragmentShader: PLUME_FRAG,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide
    });
  }

  function buildPlumeConeGeometry(radius) {
    var THREE = global.THREE;
    var geom = new THREE.ConeGeometry(radius, 1.0, 16, 6, true);
    // Orient base at z = 0 and tip at z = -1.0
    geom.rotateX(-Math.PI / 2);
    geom.translate(0, 0, -0.5);
    return geom;
  }

  // ---- SpacecraftController ----

  function SpacecraftController(scene) {
    var THREE = global.THREE;
    this.scene = scene || null;
    this.group = new THREE.Group();
    this.group.name = 'HyperspaceInterceptor';
    this.group.visible = false;

    this.attitudeGroup = new THREE.Group();
    this.attitudeGroup.scale.setScalar(1.35);
    this.group.add(this.attitudeGroup);

    this._geometries = [];
    this._materials = [];
    this._plumes = [];
    this._nozzleCores = [];

    this._uniforms = {
      uTime: { value: 0 },
      uTunnelRimIntensity: { value: 0 },
      uDomainLightIntensity: { value: 0 },
      uDomainAmbientColor: { value: new THREE.Color(0x38bdf8) },
      uThrusterPower: { value: 0 },
      uSonarPulse: { value: 0 }
    };

    // Banking, attitude & live kinematics state
    this.currentVelocity = new THREE.Vector3();
    this._prevPosition = new THREE.Vector3();
    this._hasPrevPosition = false;
    this._hasExplicitVelocity = false;
    this._pointerX = 0;
    this._pointerY = 0;
    this._bankRoll = 0;
    this._bankRollVel = 0;
    this._bankPitch = 0;
    this._bankPitchVel = 0;
    this._extraRoll = 0;
    this._extraPitch = 0;
    this._buffetRoll = 0;
    this._barrelRollTime = -1;
    this._barrelRollDur = 0.85;
    this._barrelRollAngle = 0;
    this._tmpVec = new THREE.Vector3();
    this._tmpColor = new THREE.Color();
    this._dockPos = new THREE.Vector3();
    this._dockVel = new THREE.Vector3();
    this._dockLookAt = new THREE.Vector3();
    this._dockDir = new THREE.Vector3();
    this._dockPose = {
      position: this._dockPos,
      velocity: this._dockVel,
      lookAt: this._dockLookAt,
      roll: 0
    };
    this._idleCyan = new THREE.Color(0x38bdf8);
    this._hotWhite = new THREE.Color(0xeefaff);
    this._disposed = false;

    this._buildThrusters();
    this._loadCustomModel('spacecraft.glb');

    if (this.scene && typeof this.scene.add === 'function') {
      this.scene.add(this.group);
    }
  }

  SpacecraftController.prototype._trackGeo = function (geo) {
    this._geometries.push(geo);
    return geo;
  };

  SpacecraftController.prototype._trackMat = function (mat) {
    this._materials.push(mat);
    return mat;
  };

  SpacecraftController.prototype._applyFresnelRim = function (mat) {
    if (!mat || mat._kwFresnelApplied) return;
    if (!mat.isMeshStandardMaterial && !mat.isMeshPhysicalMaterial && !mat.isMeshPhongMaterial && !mat.isMeshLambertMaterial) {
      return;
    }
    mat._kwFresnelApplied = true;
    if (mat.emissive && mat.emissive.r === 0 && mat.emissive.g === 0 && mat.emissive.b === 0) {
      mat.emissive.setHex(0x1b2d4a);
      mat.emissiveIntensity = 0.45;
    }
    var prevCompile = mat.onBeforeCompile;
    mat.onBeforeCompile = function (shader, renderer) {
      if (typeof prevCompile === 'function') prevCompile.call(mat, shader, renderer);
      if (shader.fragmentShader.indexOf('#include <dithering_fragment>') !== -1) {
        shader.fragmentShader = shader.fragmentShader.replace(
          '#include <dithering_fragment>',
          [
            '{',
            '  vec3 _kwN = normalize(vNormal);',
            '  vec3 _kwV = normalize(vViewPosition);',
            '  float _kwRim = pow(1.0 - abs(dot(_kwN, _kwV)), 2.35);',
            '  float _kwEdge = smoothstep(0.62, 0.95, _kwRim);',
            '  gl_FragColor.rgb += vec3(0.90, 0.96, 1.0) * (_kwRim * 0.86) + vec3(0.36, 0.84, 1.0) * (_kwEdge * 0.42);',
            '}',
            '#include <dithering_fragment>'
          ].join('\n')
        );
      }
    };
    mat.customProgramCacheKey = function () {
      return 'kw-spacecraft-fresnel-v1';
    };
    mat.needsUpdate = true;
  };

  SpacecraftController.prototype._buildThrusters = function () {
    var THREE = global.THREE;
    var root = this.attitudeGroup;

    // Twin recessed ion thruster throats + additive plumes tucked cleanly into the GLB rear engine bay
    var throatGeo = this._trackGeo(new THREE.CircleGeometry(0.055, 16));
    throatGeo.rotateY(Math.PI); // face aft (-Z)

    var outerPlumeGeo = this._trackGeo(buildPlumeConeGeometry(0.068));
    var innerPlumeGeo = this._trackGeo(buildPlumeConeGeometry(0.036));
    var outerPlumeMat = this._trackMat(createPlumeMaterial(this._uniforms, false));
    var innerPlumeMat = this._trackMat(createPlumeMaterial(this._uniforms, true));

    var nozzleOffsets = [-0.11, 0.11];
    for (var i = 0; i < nozzleOffsets.length; i++) {
      var nx = nozzleOffsets[i];

      var throatMat = this._trackMat(new THREE.MeshBasicMaterial({
        color: 0x38bdf8,
        transparent: true,
        opacity: 0.9,
        blending: THREE.AdditiveBlending,
        depthWrite: false
      }));
      var throat = new THREE.Mesh(throatGeo, throatMat);
      throat.position.set(nx, -0.01, -0.96);
      root.add(throat);
      this._nozzleCores.push(throatMat);

      var outerPlume = new THREE.Mesh(outerPlumeGeo, outerPlumeMat);
      outerPlume.position.set(nx, -0.01, -0.96);
      outerPlume.frustumCulled = false;
      root.add(outerPlume);

      var innerPlume = new THREE.Mesh(innerPlumeGeo, innerPlumeMat);
      innerPlume.position.set(nx, -0.01, -0.96);
      innerPlume.frustumCulled = false;
      root.add(innerPlume);

      this._plumes.push({ outer: outerPlume, inner: innerPlume });
    }
  };

  SpacecraftController.prototype._loadCustomModel = function (url) {
    var THREE = global.THREE;
    if (!THREE || typeof THREE.GLTFLoader !== 'function') return;

    var self = this;
    var loader = new THREE.GLTFLoader();
    var dracoLoader = null;
    if (typeof THREE.DRACOLoader === 'function') {
      dracoLoader = new THREE.DRACOLoader();
      dracoLoader.setDecoderPath('https://cdn.jsdelivr.net/npm/three@0.147.0/examples/js/libs/draco/gltf/');
      loader.setDRACOLoader(dracoLoader);
    }
    loader.load(
      url,
      function (gltf) {
        if (dracoLoader) { dracoLoader.dispose(); dracoLoader = null; }
        var model = gltf && gltf.scene;
        if (!model) return;

        var trackMeshResources = function (rootObj, intoList) {
          rootObj.traverse(function (obj) {
            if (!obj.isMesh) return;
            if (obj.geometry) intoList ? self._trackGeo(obj.geometry) : obj.geometry.dispose();
            if (obj.material) {
              var mats = Array.isArray(obj.material) ? obj.material : [obj.material];
              for (var m = 0; m < mats.length; m++) {
                if (intoList) {
                  self._applyFresnelRim(mats[m]);
                  self._trackMat(mats[m]);
                } else {
                  mats[m].dispose();
                }
              }
            }
          });
        };

        if (self._disposed) {
          trackMeshResources(model, false);
          return;
        }

        // Centre and normalise to match the procedural interceptor's ~2.2-unit footprint
        var box = new THREE.Box3().setFromObject(model);
        var size = new THREE.Vector3();
        var centre = new THREE.Vector3();
        box.getSize(size);
        box.getCenter(centre);
        var maxDim = Math.max(size.x, size.y, size.z, 1e-4);
        var scale = 2.2 / maxDim;

        model.scale.setScalar(scale);
        model.position.set(-centre.x * scale, -centre.y * scale, -centre.z * scale);
        model.name = 'CustomSpacecraftGLB';

        trackMeshResources(model, true);
        self.attitudeGroup.add(model);
        self._customModel = model;
      },
      undefined,
      function (err) {
        if (dracoLoader) { dracoLoader.dispose(); dracoLoader = null; }
        if (typeof console !== 'undefined' && console.warn) {
          console.warn('SpacecraftController: failed to load custom GLB.', err);
        }
      }
    );
  };

  SpacecraftController.prototype.setVisible = function (bool) {
    if (this._disposed) return;
    var vis = Boolean(bool);
    this.group.visible = vis;
    if (!vis) {
      this._hasPrevPosition = false;
      this._hasExplicitVelocity = false;
      this.currentVelocity.set(0, 0, 0);
    }
  };

  SpacecraftController.prototype.getKinematics = function () {
    return {
      position: this.group.position.clone(),
      quaternion: this.group.quaternion.clone(),
      velocity: this.currentVelocity.clone()
    };
  };

  SpacecraftController.prototype.setPointer = function (nx, ny) {
    this._pointerX = clamp(Number(nx) || 0, -1, 1);
    this._pointerY = clamp(Number(ny) || 0, -1, 1);
  };

  SpacecraftController.prototype.samplePerlinRollBuffet = function (time) {
    var t = Number(time) || 0;
    var n = 0.55 * perlin1D(t * 4.2) + 0.30 * perlin1D(t * 9.7 + 17.3) + 0.15 * perlin1D(t * 19.3 + 43.1);
    return clamp(n, -1.0, 1.0) * MAX_BUFFET_ROLL_RAD;
  };

  SpacecraftController.prototype._applyAttitude = function () {
    // Nose is +Z, left is +X, up is +Y.
    // Positive roll around +Z banks right wing down; negative pitch around +X pitches nose up.
    this.attitudeGroup.rotation.order = 'ZXY';
    this.attitudeGroup.rotation.x = this._extraPitch + this._bankPitch;
    this.attitudeGroup.rotation.y = 0;
    this.attitudeGroup.rotation.z = this._extraRoll + this._bankRoll + this._buffetRoll + this._barrelRollAngle;
  };

  SpacecraftController.prototype.triggerBarrelRoll = function () {
    if (this._disposed) return;
    if (this._barrelRollTime >= 0 && this._barrelRollTime < this._barrelRollDur * 0.7) return;
    this._barrelRollTime = 0;
  };

  SpacecraftController.prototype._syncVelocityHint = function (velocity) {
    if (velocity) {
      this.currentVelocity.set(velocity.x, velocity.y, velocity.z);
      this._hasExplicitVelocity = true;
    }
    if (!this._hasPrevPosition) {
      this._prevPosition.copy(this.group.position);
      this._hasPrevPosition = true;
    }
  };

  SpacecraftController.prototype.setPose = function (position, lookAtTarget, extraRollRad, extraPitchRad, velocity) {
    if (this._disposed) return;
    if (position) {
      this.group.position.set(position.x, position.y, position.z);
    }
    if (lookAtTarget) {
      this._tmpVec.set(lookAtTarget.x, lookAtTarget.y, lookAtTarget.z);
      if (this._tmpVec.distanceToSquared(this.group.position) > 1e-8) {
        this.group.lookAt(this._tmpVec);
      }
    }
    this._extraRoll = extraRollRad || 0;
    this._extraPitch = extraPitchRad || 0;
    this._applyAttitude();
    this._syncVelocityHint(velocity);
  };

  SpacecraftController.prototype.setPoseQuat = function (position, quaternion, bankRollRad, extraPitchRad, velocity) {
    if (this._disposed) return;
    if (position) {
      this.group.position.set(position.x, position.y, position.z);
    }
    if (quaternion) {
      this.group.quaternion.set(quaternion.x, quaternion.y, quaternion.z, quaternion.w);
    }
    this._extraRoll = bankRollRad || 0;
    this._extraPitch = extraPitchRad || 0;
    this._applyAttitude();
    this._syncVelocityHint(velocity);
  };

  SpacecraftController.prototype.setScale = function (scale) {
    if (this._disposed || !this.group) return;
    var s = Number(scale);
    if (!Number.isFinite(s) || s <= 0) s = 1.0;
    this.group.scale.setScalar(s);
  };

  SpacecraftController.prototype.getEntryDockingPose = function (sectionId, time) {
    var t = Number(time) || 0;
    var vw = typeof window !== 'undefined' ? Math.max(1, window.innerWidth || 1280) : 1280;
    var vh = typeof window !== 'undefined' ? Math.max(1, window.innerHeight || 720) : 720;

    // Anchor to the top-left .nav .brand slot so the spacecraft docks cleanly in the header
    var cx = 68;
    var cy = 30;
    if (typeof document !== 'undefined' && typeof document.querySelector === 'function') {
      var brandEl = document.querySelector('.nav .brand');
      if (brandEl && typeof brandEl.getBoundingClientRect === 'function') {
        var r = brandEl.getBoundingClientRect();
        if (r && r.width > 4 && r.height > 4) {
          cx = r.left + r.width * 0.5;
          cy = r.top + r.height * 0.5;
        }
      }
    }

    var depth = 22.0;
    var halfH = depth * 0.5773502691896257; // tan(60deg / 2)
    var halfW = halfH * (vw / vh);
    var baseX = ((cx / vw) * 2.0 - 1.0) * halfW;
    var baseY = (1.0 - (cy / vh) * 2.0) * halfH;

    // Gentle idle hover in the top-left slot
    var px = baseX + 0.08 * Math.sin(t * 0.9);
    var py = baseY + 0.14 * Math.sin(t * 1.45);
    var pz = -depth + 0.10 * Math.cos(t * 1.1);
    var vx = 0.08 * 0.9 * Math.cos(t * 0.9);
    var vy = 0.14 * 1.45 * Math.cos(t * 1.45);
    var vz = -0.10 * 1.1 * Math.sin(t * 1.1);

    // Perspective-compensated dorsal 3/4 profile pointing cleanly right along the header:
    // Because the camera at (0,0,0) looks UP at py > 0, positive roll around +X tilts the dorsal
    // top (+Y) forward toward the camera (+Z), showing the sculpted top hull instead of the belly.
    var camElev = Math.atan2(py, Math.max(1.0, -pz));
    var aimDx = 6.0;
    var aimDz = -1.2;
    var aimDy = (py / Math.max(1.0, -pz)) * (-aimDz); // keep nose level horizontally in screen space

    this._dockPos.set(px, py, pz);
    this._dockVel.set(vx, vy, vz);
    this._dockLookAt.set(px + aimDx, py + aimDy, pz + aimDz);
    this._dockPose.roll = camElev + 0.42 + 0.04 * Math.sin(t * 1.1);
    this._dockPose.scale = vw <= 760 ? 0.44 : 0.58;
    return this._dockPose;
  };

  SpacecraftController.prototype.update = function (dt, state) {
    if (this._disposed) return;
    var s = state || EMPTY_STATE;
    var step = clamp(Number(dt) || 0, 0, 0.05);

    var time = s.time != null ? Number(s.time) : (this._uniforms.uTime.value + step);
    var tunnelRim = clamp(Number(s.tunnelRimIntensity) || 0, 0, 1);
    var domainLight = clamp(Number(s.domainLightIntensity) || 0, 0, 1);
    var thrusterPower = clamp(Number(s.thrusterPower) || 0, 0, 1);
    var sonarPulse = clamp(Number(s.sonarPulse) || 0, 0, 1);
    var enableBanking = Boolean(s.enablePointerBanking);

    // 0. Live velocity update via finite difference when no explicit velocity was supplied
    if (step > 1e-5) {
      if (!this._hasExplicitVelocity && this._hasPrevPosition) {
        this.currentVelocity.set(
          (this.group.position.x - this._prevPosition.x) / step,
          (this.group.position.y - this._prevPosition.y) / step,
          (this.group.position.z - this._prevPosition.z) / step
        );
      }
      this._prevPosition.copy(this.group.position);
      this._hasPrevPosition = true;
    }
    this._hasExplicitVelocity = false;

    // 0b. Crisp 360-degree barrel roll + thruster pulse when clicked on Home
    var rollBoost = 0;
    if (this._barrelRollTime >= 0) {
      this._barrelRollTime += step;
      var uRoll = clamp(this._barrelRollTime / this._barrelRollDur, 0, 1);
      var easeRoll = uRoll < 0.5
        ? 4.0 * uRoll * uRoll * uRoll
        : 1.0 - Math.pow(-2.0 * uRoll + 2.0, 3.0) * 0.5;
      this._barrelRollAngle = easeRoll * Math.PI * 2.0;
      rollBoost = Math.sin(uRoll * Math.PI);
      thrusterPower = clamp(Math.max(thrusterPower, 0.25 + rollBoost * 0.62), 0, 1);
      sonarPulse = clamp(Math.max(sonarPulse, rollBoost * 0.72), 0, 1);
      if (uRoll >= 1.0) {
        this._barrelRollTime = -1;
        this._barrelRollAngle = 0;
      }
    }

    // 1. Update Fresnel & shader uniforms
    this._uniforms.uTime.value = time;
    this._uniforms.uTunnelRimIntensity.value = tunnelRim;
    this._uniforms.uDomainLightIntensity.value = domainLight;
    this._uniforms.uThrusterPower.value = thrusterPower;
    this._uniforms.uSonarPulse.value = sonarPulse;

    if (s.domainAmbientColor != null) {
      if (s.domainAmbientColor.isColor) {
        this._uniforms.uDomainAmbientColor.value.copy(s.domainAmbientColor);
      } else {
        this._uniforms.uDomainAmbientColor.value.set(s.domainAmbientColor);
      }
    }

    // 2. Spring-damped pointer banking (+/- 10 deg roll, +/- 5 deg pitch)
    var targetRoll = enableBanking ? (this._pointerX * MAX_ROLL_RAD) : 0;
    var targetPitch = enableBanking ? (-this._pointerY * MAX_PITCH_RAD) : 0;

    if (step > 0) {
      var rollAcc = (targetRoll - this._bankRoll) * SPRING_STIFFNESS - this._bankRollVel * SPRING_DAMPING;
      this._bankRollVel += rollAcc * step;
      this._bankRoll += this._bankRollVel * step;

      var pitchAcc = (targetPitch - this._bankPitch) * SPRING_STIFFNESS - this._bankPitchVel * SPRING_DAMPING;
      this._bankPitchVel += pitchAcc * step;
      this._bankPitch += this._bankPitchVel * step;
    }

    var vibAmp = s.vibrationAmp != null ? clamp(Number(s.vibrationAmp) || 0, 0, 0.1) : 0;
    if (vibAmp > 0) {
      this.attitudeGroup.position.set(
        vibAmp * Math.sin(time * 47.0),
        vibAmp * Math.cos(time * 53.0),
        0
      );
    } else {
      this.attitudeGroup.position.set(0, 0, 0);
    }

    var buffetAmp = s.rollBuffetAmp != null ? clamp(Number(s.rollBuffetAmp) || 0, 0, 1) : 0;
    this._buffetRoll = buffetAmp > 0 ? this.samplePerlinRollBuffet(time) * buffetAmp : 0;

    this._applyAttitude();

    // 3. Dynamic ion thruster plume scaling & nozzle throat color temperature
    var shimmer = 1.0 + 0.035 * Math.sin(time * 47.0);
    var outerLen = (0.44 + thrusterPower * 2.15 + sonarPulse * 0.55) * shimmer;
    var outerRad = 0.85 + thrusterPower * 0.45 + sonarPulse * 0.20;
    var innerLen = (0.28 + thrusterPower * 1.65 + sonarPulse * 0.35) * shimmer;
    var innerRad = 0.80 + thrusterPower * 0.50 + sonarPulse * 0.18;

    for (var i = 0; i < this._plumes.length; i++) {
      var p = this._plumes[i];
      p.outer.scale.set(outerRad, outerRad, outerLen);
      p.inner.scale.set(innerRad, innerRad, innerLen);
    }

    var tempMix = clamp(thrusterPower * 0.9 + sonarPulse * 0.35, 0, 1);
    this._tmpColor.copy(this._idleCyan).lerp(this._hotWhite, tempMix);
    for (var j = 0; j < this._nozzleCores.length; j++) {
      this._nozzleCores[j].color.copy(this._tmpColor);
      this._nozzleCores[j].opacity = clamp(0.65 + thrusterPower * 0.35 + sonarPulse * 0.25, 0, 1);
    }
  };

  SpacecraftController.prototype.dispose = function () {
    if (this._disposed) return;
    this._disposed = true;

    for (var i = 0; i < this._geometries.length; i++) {
      this._geometries[i].dispose();
    }
    for (var j = 0; j < this._materials.length; j++) {
      this._materials[j].dispose();
    }
    this._geometries.length = 0;
    this._materials.length = 0;
    this._plumes.length = 0;
    this._nozzleCores.length = 0;

    if (this.scene && typeof this.scene.remove === 'function') {
      this.scene.remove(this.group);
    }
    this.scene = null;
  };

  SpacecraftController.normalizeSectionId = normalizeSectionId;

  global.SpacecraftController = SpacecraftController;
  global.KW = global.KW || {};
  global.KW.SpacecraftController = SpacecraftController;
})(typeof window !== 'undefined' ? window : this);
