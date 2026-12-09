// CPU picking by projecting every node to the screen (owner: 3D agent).
// ~1.5k nodes => a few thousand multiplies per call: cheaper than raycasting an InstancedMesh,
// and it matches the pixel-grid sprites exactly (same half-size formula as the vertex shader).
import { Matrix4, type Camera } from "three";
import type { GalaxyLayout } from "./layout";
import { crowdFactor, nodeHalfPx, sizeNorm } from "./pixel";

const vp = new Matrix4();

/**
 * @param px,py pointer position in CSS pixels relative to the canvas
 * @param isActive whether nodes of a given type index may be picked (filtered-out nodes may not)
 * @param cellCss CSS pixels per art pixel (PixelGrid.cellCss)
 * @returns node index or -1
 */
export function pickNode(
  layout: GalaxyLayout,
  camera: Camera,
  width: number,
  height: number,
  px: number,
  py: number,
  isActive: (typeIdx: number) => boolean,
  cellCss = 3,
  minRadiusPx = 10,
): number {
  camera.updateMatrixWorld();
  vp.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
  const e = vp.elements;
  const { positions, sizes, types, count } = layout;
  const crowd = crowdFactor(count);

  let best = -1;
  let bestScore = 1; // normalised distance (< 1 = inside the hit radius)
  for (let i = 0; i < count; i++) {
    if (!isActive(types[i]!)) continue;
    const x = positions[i * 3]!;
    const y = positions[i * 3 + 1]!;
    const z = positions[i * 3 + 2]!;
    const w = e[3]! * x + e[7]! * y + e[11]! * z + e[15]!;
    if (w <= 0.2) continue; // behind the camera
    const sx = ((e[0]! * x + e[4]! * y + e[8]! * z + e[12]!) / w * 0.5 + 0.5) * width;
    const sy = (0.5 - (e[1]! * x + e[5]! * y + e[9]! * z + e[13]!) / w * 0.5) * height;
    const dx = sx - px;
    const dy = sy - py;
    const hit = Math.max(minRadiusPx, (nodeHalfPx(sizeNorm(sizes[i]!), w, crowd) + 1) * cellCss);
    const score = (dx * dx + dy * dy) / (hit * hit);
    if (score < bestScore) {
      bestScore = score;
      best = i;
    }
  }
  return best;
}
