import * as THREE from 'three';

/**
 * Manages the gradient sky dome, sun & moon discs, night starfield,
 * drifting instanced clouds, rim lighting, and dynamic weather particles.
 */
export class EnvironmentSystem {
  constructor(scene) {
    this.scene = scene;
    this.skyColor = new THREE.Color(0x60a5fa);
    this.zenithColor = new THREE.Color(0x1d4ed8);
    this.horizonColor = new THREE.Color(0x93c5fd);
    this.sunDir = new THREE.Vector3(0.4, 0.8, 0.3).normalize();

    this.hemi = new THREE.HemisphereLight(0x93c5fd, 0x1e3a2f, 1.0);
    this.scene.add(this.hemi);

    this.sun = new THREE.DirectionalLight(0xfffbeb, 2.5);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(1024, 1024);
    this.sun.shadow.camera.near = 2;
    this.sun.shadow.camera.far = 140;
    this.sun.shadow.camera.left = -45;
    this.sun.shadow.camera.right = 45;
    this.sun.shadow.camera.top = 45;
    this.sun.shadow.camera.bottom = -45;
    this.sun.shadow.bias = -0.0005;
    this.scene.add(this.sun);
    this.scene.add(this.sun.target);

    // Subtle rim light for crisp silhouettes
    this.rimLight = new THREE.DirectionalLight(0xbae6fd, 0.45);
    this.rimLight.position.set(-40, 20, -40);
    this.scene.add(this.rimLight);

    this.scene.fog = new THREE.FogExp2(0x60a5fa, 0.0042);

    // 1. Gradient Sky Dome
    this.skyUniforms = {
      uZenith: { value: this.zenithColor },
      uHorizon: { value: this.horizonColor },
      uSunDir: { value: this.sunDir },
      uSunGlow: { value: new THREE.Color(0xfdba74) },
    };
    this.skyDome = new THREE.Mesh(
      new THREE.SphereGeometry(420, 20, 14),
      new THREE.ShaderMaterial({
        side: THREE.BackSide,
        depthWrite: false,
        uniforms: this.skyUniforms,
        vertexShader: /* glsl */ `
          varying vec3 vDir;
          void main() {
            vDir = normalize(position);
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          }
        `,
        fragmentShader: /* glsl */ `
          uniform vec3 uZenith;
          uniform vec3 uHorizon;
          uniform vec3 uSunDir;
          uniform vec3 uSunGlow;
          varying vec3 vDir;
          void main() {
            float h = clamp(vDir.y, 0.0, 1.0);
            vec3 col = mix(uHorizon, uZenith, pow(h, 0.55));
            float sunAmt = max(dot(normalize(vDir), normalize(uSunDir)), 0.0);
            col += uSunGlow * pow(sunAmt, 14.0) * 0.45;
            gl_FragColor = vec4(col, 1.0);
          }
        `,
      })
    );
    this.scene.add(this.skyDome);

    // 2. Sun & Moon Discs
    this.sunDisc = new THREE.Mesh(
      new THREE.SphereGeometry(12, 14, 10),
      new THREE.MeshBasicMaterial({ color: 0xfef08a, fog: false })
    );
    this.moonDisc = new THREE.Mesh(
      new THREE.SphereGeometry(8.5, 14, 10),
      new THREE.MeshBasicMaterial({ color: 0xe2e8f0, fog: false })
    );
    this.scene.add(this.sunDisc, this.moonDisc);

    // 3. Night Starfield
    const starCount = 700;
    const starPos = new Float32Array(starCount * 3);
    for (let i = 0; i < starCount; i++) {
      const theta = Math.random() * Math.PI * 2;
      const phi = Math.acos(0.15 + Math.random() * 0.85);
      const r = 380;
      starPos[i * 3] = Math.sin(phi) * Math.cos(theta) * r;
      starPos[i * 3 + 1] = Math.cos(phi) * r;
      starPos[i * 3 + 2] = Math.sin(phi) * Math.sin(theta) * r;
    }
    const starGeo = new THREE.BufferGeometry();
    starGeo.setAttribute('position', new THREE.BufferAttribute(starPos, 3));
    this.starMat = new THREE.PointsMaterial({ color: 0xf8fafc, size: 1.8, transparent: true, opacity: 0, fog: false });
    this.stars = new THREE.Points(starGeo, this.starMat);
    this.scene.add(this.stars);

    // 4. Instanced Drifting Clouds (1 draw call)
    this.cloudCount = 28;
    const cloudGeo = new THREE.IcosahedronGeometry(6.5, 1);
    cloudGeo.scale(2.2, 0.55, 1.3);
    this.cloudMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.95, transparent: true, opacity: 0.86 });
    this.clouds = new THREE.InstancedMesh(cloudGeo, this.cloudMat, this.cloudCount);
    this.cloudData = [];
    const dummy = new THREE.Object3D();
    for (let i = 0; i < this.cloudCount; i++) {
      const cx = (Math.random() - 0.5) * 440;
      const cy = 62 + Math.random() * 24;
      const cz = (Math.random() - 0.5) * 440;
      const sc = 0.8 + Math.random() * 1.1;
      this.cloudData.push({ x: cx, y: cy, z: cz, s: sc, speed: 1.5 + Math.random() * 1.5 });
      dummy.position.set(cx, cy, cz);
      dummy.scale.setScalar(sc);
      dummy.updateMatrix();
      this.clouds.setMatrixAt(i, dummy.matrix);
    }
    this.cloudDummy = dummy;
    this.scene.add(this.clouds);

    // 5. Weather Precipitation Particles
    this.weatherCount = 700;
    this.weatherPositions = new Float32Array(this.weatherCount * 3);
    for (let i = 0; i < this.weatherCount; i++) {
      this.weatherPositions[i * 3] = (Math.random() - 0.5) * 60;
      this.weatherPositions[i * 3 + 1] = Math.random() * 28;
      this.weatherPositions[i * 3 + 2] = (Math.random() - 0.5) * 60;
    }
    const geo = new THREE.BufferGeometry();
    this.weatherAttr = new THREE.BufferAttribute(this.weatherPositions, 3);
    geo.setAttribute('position', this.weatherAttr);

    this.weatherMat = new THREE.PointsMaterial({
      color: 0xbae6fd,
      size: 0.25,
      transparent: true,
      opacity: 0.75,
    });
    this.weatherPoints = new THREE.Points(geo, this.weatherMat);
    this.weatherPoints.visible = false;
    this.scene.add(this.weatherPoints);
  }

  setQualityProfile(preset) {
    if (preset === 'low') {
      this.clouds.count = 10;
      this.weatherPoints.geometry.setDrawRange(0, 220);
      this.sun.castShadow = false;
    } else if (preset === 'medium') {
      this.clouds.count = 18;
      this.weatherPoints.geometry.setDrawRange(0, 420);
      this.sun.castShadow = true;
    } else {
      this.clouds.count = this.cloudCount;
      this.weatherPoints.geometry.setDrawRange(0, this.weatherCount);
      this.sun.castShadow = true;
    }
  }

  update(dt, worldTimeHours, weather, playerPos) {
    const angle = ((worldTimeHours - 6) / 24) * Math.PI * 2;
    const sunY = Math.sin(angle);
    const sunX = Math.cos(angle);
    this.sunDir.set(sunX, sunY, 0.35).normalize();

    const dayFactor = THREE.MathUtils.clamp((sunY + 0.15) / 0.65, 0, 1);
    const nightFactor = 1 - dayFactor;

    const dayZenith = new THREE.Color(0x1d4ed8);
    const dayHorizon = new THREE.Color(0x93c5fd);
    const duskZenith = new THREE.Color(0x4c1d95);
    const duskHorizon = new THREE.Color(0xf97316);
    const nightZenith = new THREE.Color(0x030712);
    const nightHorizon = new THREE.Color(0x0f172a);

    if (dayFactor > 0.35) {
      const t = (dayFactor - 0.35) / 0.65;
      this.zenithColor.copy(duskZenith).lerp(dayZenith, t);
      this.horizonColor.copy(duskHorizon).lerp(dayHorizon, t);
    } else {
      const t = dayFactor / 0.35;
      this.zenithColor.copy(nightZenith).lerp(duskZenith, t);
      this.horizonColor.copy(nightHorizon).lerp(duskHorizon, t);
    }

    if (weather === 'storm' || weather === 'rain') {
      this.zenithColor.lerp(new THREE.Color(0x1e293b), 0.65);
      this.horizonColor.lerp(new THREE.Color(0x475569), 0.65);
      if (weather === 'storm' && Math.random() < 0.008) {
        this.horizonColor.setHex(0xe0f2fe);
      }
    } else if (weather === 'fog') {
      this.zenithColor.lerp(new THREE.Color(0x94a3b8), 0.7);
      this.horizonColor.lerp(new THREE.Color(0xcbd5e1), 0.75);
    }

    this.skyColor.copy(this.horizonColor);
    this.scene.fog.color.copy(this.horizonColor);

    const morningMist = worldTimeHours >= 5.5 && worldTimeHours <= 8.5 ? 0.0025 : 0;
    this.scene.fog.density =
      (weather === 'fog' ? 0.018 : weather === 'storm' ? 0.011 : 0.0038) + morningMist;

    this.sun.intensity = 0.25 + dayFactor * 2.4;
    this.hemi.intensity = 0.35 + dayFactor * 0.85;
    this.rimLight.intensity = 0.15 + dayFactor * 0.45;
    this.starMat.opacity = Math.max(0, nightFactor - 0.15);

    this.skyDome.position.copy(playerPos);
    this.stars.position.copy(playerPos);

    this.sunDisc.position.set(
      playerPos.x + this.sunDir.x * 340,
      playerPos.y + this.sunDir.y * 340,
      playerPos.z + this.sunDir.z * 340
    );
    this.moonDisc.position.set(
      playerPos.x - this.sunDir.x * 340,
      playerPos.y - this.sunDir.y * 340,
      playerPos.z - this.sunDir.z * 340
    );

    this.sun.position.set(
      playerPos.x + this.sunDir.x * 55,
      playerPos.y + Math.max(12, this.sunDir.y * 55),
      playerPos.z + this.sunDir.z * 55
    );
    this.sun.target.position.copy(playerPos);

    // Drift clouds & tint by time of day
    this.cloudMat.color.copy(this.horizonColor).lerp(new THREE.Color(0xffffff), 0.65);
    for (let i = 0; i < this.cloudCount; i++) {
      const c = this.cloudData[i];
      c.x += c.speed * dt;
      if (c.x > 220) c.x = -220;
      this.cloudDummy.position.set(c.x, c.y, c.z);
      this.cloudDummy.scale.setScalar(c.s);
      this.cloudDummy.updateMatrix();
      this.clouds.setMatrixAt(i, this.cloudDummy.matrix);
    }
    this.clouds.instanceMatrix.needsUpdate = true;

    const showPrecip = weather === 'rain' || weather === 'storm' || weather === 'snow';
    this.weatherPoints.visible = showPrecip;
    if (showPrecip) {
      this.weatherPoints.position.set(playerPos.x, playerPos.y, playerPos.z);
      const fallSpeed = weather === 'snow' ? 4.5 : weather === 'storm' ? 28 : 20;
      this.weatherMat.color.setHex(weather === 'snow' ? 0xf8fafc : 0x93c5fd);
      this.weatherMat.size = weather === 'snow' ? 0.36 : 0.22;

      for (let i = 0; i < this.weatherCount; i++) {
        let y = this.weatherPositions[i * 3 + 1] - fallSpeed * dt;
        if (y < -2) y = 26;
        this.weatherPositions[i * 3 + 1] = y;
      }
      this.weatherAttr.needsUpdate = true;
    }
  }
}
