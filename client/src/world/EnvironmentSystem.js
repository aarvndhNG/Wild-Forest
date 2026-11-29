import * as THREE from 'three';

/**
 * Manages the dynamic Day/Night cycle, sun/moon lighting, sky/fog transitions,
 * and pooled weather particles (rain, storm, snow).
 */
export class EnvironmentSystem {
  constructor(scene) {
    this.scene = scene;
    this.skyColor = new THREE.Color(0x60a5fa);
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
    this.scene.add(this.sun);
    this.scene.add(this.sun.target);

    this.scene.fog = new THREE.FogExp2(0x60a5fa, 0.0045);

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

  update(dt, worldTimeHours, weather, playerPos) {
    // 6:00 sunrise, 12:00 noon, 18:00 sunset, 0:00 midnight
    const angle = ((worldTimeHours - 6) / 24) * Math.PI * 2;
    const sunY = Math.sin(angle);
    const sunX = Math.cos(angle);
    this.sunDir.set(sunX, Math.max(-0.3, sunY), 0.35).normalize();

    const dayFactor = THREE.MathUtils.clamp((sunY + 0.15) / 0.65, 0, 1);

    const daySky = new THREE.Color(0x60a5fa);
    const duskSky = new THREE.Color(0xf97316);
    const nightSky = new THREE.Color(0x090d1a);

    if (dayFactor > 0.35) {
      this.skyColor.copy(duskSky).lerp(daySky, (dayFactor - 0.35) / 0.65);
    } else {
      this.skyColor.copy(nightSky).lerp(duskSky, dayFactor / 0.35);
    }

    if (weather === 'storm' || weather === 'rain') {
      this.skyColor.lerp(new THREE.Color(0x334155), 0.55);
    } else if (weather === 'fog') {
      this.skyColor.lerp(new THREE.Color(0x94a3b8), 0.65);
    }

    this.scene.background = this.skyColor;
    this.scene.fog.color.copy(this.skyColor);
    this.scene.fog.density = weather === 'fog' ? 0.018 : weather === 'storm' ? 0.011 : 0.0042;

    this.sun.intensity = 0.25 + dayFactor * 2.4;
    this.hemi.intensity = 0.35 + dayFactor * 0.85;

    this.sun.position.set(
      playerPos.x + this.sunDir.x * 55,
      playerPos.y + Math.max(12, this.sunDir.y * 55),
      playerPos.z + this.sunDir.z * 55
    );
    this.sun.target.position.copy(playerPos);

    // Update weather particles around player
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
