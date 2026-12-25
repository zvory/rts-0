import { DEFAULT_FACTION_ID, KIND } from "../protocol.js";
import { modelMuzzle } from "./model_perspective.js";
import { uprightWorldPoint } from "./upright_unit_sprite.js";

// Wall mounts in each rig's local coordinates (x, height, z, outward bearing).
// Match the walls and eaves of the models rather than the placement footprints.
const mounts = {
  [KIND.RESOURCE_DEPOT]: [
    [-0.58, 2.77, 0.77, 122], [3.74, 2.77, 0.77, 48],
    [-0.69, 2.77, -3.79, 215], [3.86, 2.77, -3.79, -26],
  ],
  [KIND.BARRACKS]: [[-4.28, 1.92, 3.49, 110], [4.28, 1.92, 3.49, 70]],
  [KIND.TRAINING_CENTRE]: [[-5.7, 2.4, 4.11, 142], [0.91, 2.4, 4.11, 69]],
  [KIND.ENGINEERING_COMPLEX]: [
    [-5.78, 4.68, 5.28, 145], [5.78, 4.68, 5.28, 35], [6.01, 4.8, -4.81, -54],
  ],
  [KIND.FACTORY]: [[-6.86, 5.33, 4.57, 82], [6.86, 5.33, 4.57, 98], [7.33, 5.1, -4.51, -12]],
  [KIND.STEELWORKS]: [[-5.91, 4.35, -4.7, 200], [-5.91, 4.28, 3.42, 145], [5.62, 4.11, -1.36, 65]],
};

export function buildingFloodlightsEligible(entity) {
  return Object.hasOwn(mounts, entity.kind) &&
    (entity.factionId ?? DEFAULT_FACTION_ID) === DEFAULT_FACTION_ID &&
    !entity.visionOnly && !entity.dead && entity.hp !== 0;
}

export function installBuildingFloodlights(T, root, kind) {
  const layout = mounts[kind === "depot_lookout" ? KIND.RESOURCE_DEPOT : kind];
  if (!layout) return null;

  const housings = new T.MeshStandardMaterial({ color: 0x55564d, roughness: 0.75, metalness: 0.25 });
  const glass = new T.MeshBasicMaterial({ color: 0xfff0cd });
  const plate = new T.BoxGeometry(4.3, 4.8, 2.4);
  const hood = new T.BoxGeometry(8.3, 5, 4.2);
  const lensFace = new T.BoxGeometry(7.25, 4.05, 0.85);
  const fixtures = new T.Group();
  fixtures.name = "Facade floodlights";
  fixtures.visible = false;
  root.add(fixtures);

  const lamps = layout.map(([x, height, z, degrees]) => {
    const facing = degrees * Math.PI / 180;
    const mount = new T.Group();
    mount.position.set(x, height, z);
    mount.scale.setScalar(1 / root.scale.x);
    mount.rotation.y = Math.PI / 2 - facing;
    fixtures.add(mount);

    const bracket = new T.Mesh(plate, housings);
    bracket.position.z = -0.5;
    mount.add(bracket);
    const head = new T.Group();
    head.position.z = 2.1;
    head.rotation.x = 0.26;
    mount.add(head);
    head.add(new T.Mesh(hood, housings));
    const lens = new T.Mesh(lensFace, glass);
    lens.position.z = 2.35;
    head.add(lens);
    return { facing, lens };
  });
  return { fixtures, lamps };
}

export function poseBuildingFloodlights(renderer, instance, entity, enabled, camera, point) {
  const floodlights = instance.model.floodlights;
  if (!floodlights) return;
  floodlights.fixtures.visible = enabled;
  if (!enabled) return;
  for (const { lens, facing } of floodlights.lamps) {
    lens.updateWorldMatrix(true, false);
    point.setFromMatrixPosition(lens.matrixWorld);
    const groundX = entity.x + point.x;
    const groundY = entity.y + point.z;
    const sourceHeight = point.y;
    const source = modelMuzzle(point, camera, instance);
    const origin = uprightWorldPoint(renderer, instance.container.position, source);
    renderer._night.lamps.push({ ...origin, groundX, groundY, sourceHeight, facing, id: entity.id, floodlight: true });
  }
}
