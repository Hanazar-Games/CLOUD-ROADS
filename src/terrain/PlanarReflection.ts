import { Color, DepthTexture, DirectionalLight, Mesh, PerspectiveCamera, Plane, Quaternion, Sphere, Vector3, Vector4, WebGLRenderTarget, type Scene, type WebGLRenderer } from 'three';
import type { WaterMaterial } from './WaterMaterial';

export class PlanarReflection {
  private readonly mirror = new PerspectiveCamera();
  private readonly capturedPosition = new Vector3();
  private readonly capturedRotation = new Quaternion();
  private capturedFocal = 0;
  private readonly plane = new Plane();
  private readonly clip = new Vector4();
  private readonly corner = new Vector4();
  private readonly direction = new Vector3();
  private readonly clearColor = new Color();
  private readonly bounds = new Sphere();
  private readonly culled: Mesh[] = [];
  private target?: WebGLRenderTarget;
  private material?: WaterMaterial;
  private size = 0;
  private interval = 1;
  private remaining = 0;
  private originX = 0;
  private originZ = 0;
  private level = 0;

  configure(quality: number, interval: number): void {
    const size = [0, 384, 768][quality] ?? 0;
    if (size !== this.size) this.dispose();
    this.size = size;
    this.interval = Math.min(6, Math.max(1, Math.round(interval)));
    this.remaining = Math.min(this.remaining, this.interval - 1);
  }

  render(renderer: WebGLRenderer, scene: Scene, camera: PerspectiveCamera, water: WaterMaterial,
    level: number | undefined, origin: { x: number; z: number }, disabled: boolean): void {
    // Reuse the main pass's frustum culling instead of walking the scene twice.
    const visible = water.drawn && water.visible;
    water.drawn = false;
    const fogLimit = water.uniforms.planarFog.value.y * .92;
    if (this.material !== water) this.reset();
    if (!this.size || disabled || !visible || level === undefined ||
        camera.position.y <= level + .05 || camera.position.y >= level + Math.min(240, fogLimit)) {
      this.reset();
      return;
    }

    const width = Math.max(1, Math.round(this.size * Math.min(camera.aspect, 1)));
    const height = Math.max(1, Math.round(this.size / Math.max(camera.aspect, 1)));
    const target = this.target ??= new WebGLRenderTarget(width, height, { depthTexture: new DepthTexture(width, height) });
    if (this.remaining > 0 && target.width === width && target.height === height &&
        this.originX === origin.x && this.originZ === origin.z && this.level === level &&
        this.capturedPosition.distanceToSquared(camera.position) < 144 &&
        Math.abs(this.capturedRotation.dot(camera.quaternion)) > .998 &&
        Math.abs(camera.projectionMatrix.elements[5] - this.capturedFocal) < .1 * this.capturedFocal) {
      this.remaining--;
      return;
    }
    this.reset();
    // A shadow sampler cannot use Three's default color texture during a shadow resize.
    if (renderer.shadowMap.enabled && scene.children.some(o => o instanceof DirectionalLight && o.castShadow && !o.shadow.map)) return;
    if (!this.reflect(camera, level)) return;
    target.setSize(width, height);
    const previous = renderer.getRenderTarget(), face = renderer.getActiveCubeFace(), mip = renderer.getActiveMipmapLevel();
    const { autoUpdate, needsUpdate } = renderer.shadowMap;
    const updateMatrices = scene.matrixWorldAutoUpdate;
    const xr = renderer.xr.enabled, clear = renderer.autoClear, alpha = renderer.getClearAlpha(), background = scene.background;
    renderer.getClearColor(this.clearColor);
    try {
      water.visible = false;
      if (updateMatrices) {
        scene.updateMatrixWorld();
        scene.matrixWorldAutoUpdate = false;
      }
      this.cullDistantMeshes(scene, fogLimit, height * this.mirror.projectionMatrix.elements[5] * .5);
      renderer.xr.enabled = false;
      renderer.shadowMap.autoUpdate = renderer.shadowMap.needsUpdate = false;
      scene.background = null;
      renderer.autoClear = true;
      renderer.setClearColor(0, 0);
      renderer.setRenderTarget(target);
      renderer.render(scene, this.mirror);
    } finally {
      for (const mesh of this.culled) mesh.layers.mask = 1;
      this.culled.length = 0;
      scene.matrixWorldAutoUpdate = updateMatrices;
      water.visible = true;
      scene.background = background;
      renderer.xr.enabled = xr;
      renderer.shadowMap.autoUpdate = autoUpdate;
      renderer.shadowMap.needsUpdate = needsUpdate;
      renderer.autoClear = clear;
      renderer.setClearColor(this.clearColor, alpha);
      renderer.setRenderTarget(previous, face, mip);
    }
    this.material = water;
    water.uniforms.planarColor.value = target.texture;
    water.uniforms.planarDepth.value = target.depthTexture;
    water.uniforms.planarInverse.value.copy(this.mirror.projectionMatrixInverse);
    water.uniforms.planarMatrix.value.multiplyMatrices(this.mirror.projectionMatrix, this.mirror.matrixWorldInverse);
    water.uniforms.planarStrength.value = Math.min(1, (240 - camera.position.y + level) / 80);
    this.capturedPosition.copy(camera.position);
    this.capturedRotation.copy(camera.quaternion);
    this.capturedFocal = camera.projectionMatrix.elements[5];
    this.remaining = this.interval - 1;
    this.originX = origin.x;
    this.originZ = origin.z;
    this.level = level;
  }

  private cullDistantMeshes(scene: Scene, distance: number, focalPixels: number): void {
    // The oblique far plane cannot reject distant terrain near the horizon.
    for (const mesh of scene.children) {
      if (!(mesh instanceof Mesh) || !mesh.visible || !mesh.frustumCulled || mesh.layers.mask !== 1) continue;
      const sphere = 'boundingSphere' in mesh ? mesh.boundingSphere : mesh.geometry.boundingSphere;
      if (!(sphere instanceof Sphere)) continue;
      const bounds = this.bounds.copy(sphere).applyMatrix4(mesh.matrixWorld);
      const size = mesh.userData.reflectionSize;
      const limit = size ? Math.min(distance, size * focalPixels) : distance;
      if (bounds.center.distanceToSquared(this.mirror.position) <= (limit + bounds.radius) ** 2) continue;
      this.culled.push(mesh);
      mesh.layers.mask = 0;
    }
  }

  private reflect(camera: PerspectiveCamera, level: number): boolean {
    const { mirror, direction, plane, clip, corner } = this;
    mirror.position.copy(camera.position);
    mirror.position.y = 2 * level - camera.position.y;
    direction.set(0, 0, -1).applyQuaternion(camera.quaternion);
    direction.y *= -1;
    mirror.up.set(0, 1, 0).applyQuaternion(camera.quaternion);
    mirror.up.y *= -1;
    mirror.lookAt(direction.add(mirror.position));
    mirror.layers.mask = camera.layers.mask;
    mirror.near = camera.near;
    mirror.far = camera.far;
    mirror.updateMatrixWorld();

    // Reserve 6% per edge for wave distortion and camera motion between captures.
    const p = mirror.projectionMatrix.copy(camera.projectionMatrix).elements;
    p[0] *= .88; p[5] *= .88; p[8] *= -.88; p[9] *= .88;
    mirror.projectionMatrixInverse.copy(mirror.projectionMatrix).invert();
    // Make the water plane the near clip plane of the wider frustum.
    plane.setComponents(0, 1, 0, -level).applyMatrix4(mirror.matrixWorldInverse);
    clip.set(plane.normal.x, plane.normal.y, plane.normal.z, plane.constant);
    corner.set(Math.sign(clip.x), Math.sign(clip.y), 1, 1).applyMatrix4(mirror.projectionMatrixInverse);
    const span = clip.dot(corner);
    if (span < .0001) return false;
    clip.multiplyScalar(2 / span);
    p[2] = clip.x; p[6] = clip.y; p[10] = clip.z + 1; p[14] = clip.w;
    mirror.projectionMatrixInverse.copy(mirror.projectionMatrix).invert();
    return true;
  }

  private reset(): void {
    if (this.material) {
      this.material.uniforms.planarColor.value = null;
      this.material.uniforms.planarDepth.value = null;
      this.material.uniforms.planarStrength.value = 0;
      this.material = undefined;
    }
    this.remaining = 0;
  }

  dispose(): void {
    this.reset();
    this.target?.dispose();
    this.target = undefined;
  }
}
