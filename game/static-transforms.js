// Three r160 propagates a changed parent through all descendants. Fixed scenery
// can skip a whole branch until its parent moves. Visibility and materials
// stay live, including objects shown when switching camera or LOD.
export function fixSceneryTransforms(root, moving = new Set()) {
  root.updateWorldMatrix(true, false);
  root.updateMatrixWorld(true);
  function mark(node) {
    if (moving.has(node)) return true;
    let hasMotion = false;
    for (const child of node.children) {
      if (mark(child)) hasMotion = true;
    }
    node.matrixAutoUpdate = false;
    node.matrixWorldAutoUpdate = hasMotion;
    return hasMotion;
  }
  mark(root);
}
