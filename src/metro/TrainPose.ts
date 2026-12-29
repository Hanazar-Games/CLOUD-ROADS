import type { Object3D } from 'three';
import type { MetroLine } from './MetroLine';
import type { MetroPhysics } from './MetroPhysics';

export function placeRailVehicle(object: Object3D, train: MetroPhysics, point: Omit<ReturnType<MetroLine['track']>, 's'>): void {
  object.position.set(point.x, point.y, point.z + (train.derailed ? train.derailSide * 1.75 : 0));
  object.rotation.set(point.pitch, -point.heading, train.derailed ? train.derailSide * .23 : point.bank, 'YXZ');
}
