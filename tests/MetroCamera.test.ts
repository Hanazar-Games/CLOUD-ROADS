import { expect, test } from 'vitest';
import { PerspectiveCamera, Vector3 } from 'three';
import { MetroCameraControls, sideView } from '../src/metro/MetroCamera';

test('side camera sees the leading end from under the airport canopy and pulls back on departure', () => {
  for (const half of [7, 28, 749]) {
    const platform = sideView(half, 1, false, -26);
    expect(platform.eye).toBeGreaterThan(half);
    expect(platform.focus).toBeLessThan(half);
    expect(platform.lateral).toBeLessThan(6);
    expect(platform.height).toBeLessThan(5);
    const open = sideView(half, 1, false);
    expect(sideView(half, 1, false, 160)).toEqual(open);
    expect(sideView(half, 1, false, 45).lateral).toBeGreaterThan(platform.lateral);
    expect(open.lateral).toBeGreaterThan(20);
    expect(sideView(half, -1, false, -26).eye).toBe(-platform.eye);
  }
});

test('looks through a full turn without the former cab yaw limit', () => {
  const controls = new MetroCameraControls();
  controls.rotate(400, 0);
  expect(controls.yaw).toBeCloseTo(-1.6);
  controls.rotate(2 * Math.PI / .004, 0);
  expect(controls.yaw).toBeCloseTo(-1.6);
  controls.rotate(0, 10000);
  expect(controls.pitch).toBeGreaterThan(-Math.PI / 2);
  controls.rotate(NaN, Infinity);
  expect(Number.isFinite(controls.yaw + controls.pitch)).toBe(true);
});

test('orbits the train and zooms while keeping the camera aimed at the target', () => {
  const controls = new MetroCameraControls(), camera = new PerspectiveCamera();
  const target = new Vector3(500, 3, -700), original = new Vector3(520, 11, -700);
  camera.position.copy(original);
  controls.rotate(300, -60);
  controls.zoomBy(400);
  controls.orbit(camera, target);
  expect(camera.position.distanceTo(original)).toBeGreaterThan(10);
  expect(camera.position.distanceTo(target)).toBeCloseTo(original.distanceTo(target) * controls.zoom);
  expect(camera.getWorldDirection(new Vector3()).dot(target.clone().sub(camera.position).normalize())).toBeCloseTo(1);
  controls.reset();
  camera.position.copy(original);
  controls.orbit(camera, target);
  expect(camera.position.distanceTo(original)).toBeLessThan(1e-8);
});

test('bounds camera zoom and rejects invalid scroll input', () => {
  const controls = new MetroCameraControls();
  controls.zoomBy(-1e8);
  expect(controls.zoom).toBeGreaterThanOrEqual(.35);
  controls.zoomBy(1e8);
  expect(controls.zoom).toBeLessThanOrEqual(3);
  const zoom = controls.zoom;
  controls.zoomBy(NaN);
  expect(controls.zoom).toBe(zoom);
  controls.reset();
  expect([controls.yaw, controls.pitch, controls.zoom]).toEqual([0, 0, 1]);
});
