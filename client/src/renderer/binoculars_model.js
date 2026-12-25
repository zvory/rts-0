import { SETUP } from "../protocol.js";
import { angleLerp, smoothstep01 } from "./shared.js";

// Idle turns are cosmetic. Ease from the last scan into the ordered bearing
// without dropping the glasses first if they are already at eye level.
export function binocularsPose(instance, entity, context, moving, now, bearing) {
  if (moving) {
    instance.idleSince = null;
    instance.scanBearing = null;
    return { facing: bearing, lift: 0 };
  }
  if (!entity.setupState || entity.setupState === SETUP.PACKED) {
    instance.idleSince ??= now;
    const elapsed = (now - instance.idleSince) / 1000;
    // Stagger groups by up to two seconds, then sweep once per 20 seconds.
    const cycle = (elapsed - 20 - (entity.id % 9) * .25) % 20;
    const turn = cycle > 0 && cycle < 5 ? smoothstep01(cycle / 5) * 2 * Math.PI : 0;
    instance.scanBearing = (entity.facing ?? 0) + turn;
    instance.scanLift = smoothstep01(elapsed / .65);
    return { facing: instance.scanBearing, lift: instance.scanLift };
  }
  instance.idleSince = null;
  const facing = entity.setupFacing ?? bearing;
  const lift = context.setupVisual?.prongFactor ?? 0;
  if (entity.setupState === SETUP.SETTING_UP && instance.scanBearing != null) {
    return {
      facing: angleLerp(instance.scanBearing, facing, lift),
      lift: lift + (1 - lift) * instance.scanLift,
    };
  }
  return { facing, lift };
}

function mesh(T, parent, geometry, color, x=0, y=0, z=0) {
  const m = new T.Mesh(geometry, new T.MeshStandardMaterial({color, roughness: .76}));
  m.position.set(x,y,z);
  parent.add(m);
  return m;
}

function team(m) {
  m.material.userData.teamPaint = 1.55;
  return m;
}

// Rifleman GLB uses sibling rigid joints. Work in their shared coordinate
// system so the boots, gait, body sway and proportions stay on the source clip.
export function equipBinoculars(T, human) {
  const joint = name => human.getObjectByName(name);
  const head = joint("Helmet"), coat = joint("Coat");
  const muzzle = joint("MuzzleFire");
  joint("Rifle").clear().add(muzzle.clear());
  // Keep the face, ears and brows. Remove the chin straps and steel shell.
  head.remove(...head.children.filter(m => m.material.userData.teamPaint ||
    (Math.abs(m.position.x) > .1 && m.material.color.getHex() === 0x58302a)));
  const hair = head.children.find(m => m.material.color.getHex() === 0x612f29);
  hair.material = new T.MeshStandardMaterial({color: 0xa37636});
  function lock(x,y,z,w,h,d,angle,color) {
    const m = mesh(T, head,new T.SphereGeometry(1,10,7),color,x,y,z);
    m.scale.set(w,h,d);
    m.rotation.z = angle;
  }
  lock(0,.157,-.012,.164,.113,.164,0,0xd6a550);
  lock(-.047,.198,.077,.122,.066,.091,.26,0xedc26a);
  lock(.109,.178,.063,.061,.067,.094,-.38,0xbd883b);
  // British desert drill. Keep the original clip joints, including the
  // empty coat-tail joint sampled by the infantry fall animation.
  const fabric = color => new T.MeshStandardMaterial({color, roughness: .92});
  const sand = fabric(0xd8bd84), seam = fabric(0xa28855);
  const shorts = fabric(0xb49862), skin = fabric(0xe7a56e);
  function shirt(part) {
    for (const m of part.children) {
      const shade = m.material.userData.teamPaint;
      if (shade) m.material = shade < 1 ? seam : sand;
    }
  }
  shirt(coat);
  const waist = joint("Skirt");
  waist.clear();
  mesh(T, waist,new T.SphereGeometry(1,14,8),0xb49862,0,-.075,0).scale.set(.246,.14,.19);
  for (const side of ["_l","_r"]) {
    const arm = joint("arm"+side);
    shirt(arm);
    mesh(T, arm,new T.CylinderGeometry(.114,.115,.17,12),0xb89b64,0,.88,0);
    const forearm = joint("sleeve"+side);
    const [lower,cuff] = forearm.children;
    forearm.remove(cuff);
    lower.material = skin;
    lower.scale.set(.84,1,.84);

    // Each hem follows its own thigh. Joint-local Y goes from hip to knee.
    const [leg,hem,knee] = joint("leg"+side).children;
    leg.scale.set(1.04,.68,1.12);
    leg.material = shorts;
    hem.scale.copy(leg.scale);
    hem.material = seam;
    knee.material = skin;
    knee.scale.set(.85,1,.85);
    const shin = joint("boot"+side);
    const [calf,turnover] = shin.children;
    calf.material = skin;
    calf.scale.set(.84,1,.84);
    turnover.material = fabric(0x766b44);
    turnover.position.y = .1;
    mesh(T, shin,new T.CylinderGeometry(.084,.097,.57,12),0x98875a,0,.535,0);
    mesh(T, shin,new T.CylinderGeometry(.096,.092,.34,12),0x573326,0,.868,0);
  }

  // A single webbing sling crosses the front and back over one shoulder.
  // Follow the taper of the shirt so the strap stays visible as he turns.
  const sling = [[-.18,.015,.07],[-.11,.106,.148],[0,.24,.19],
    [.107,.38,.182],[.153,.456,.095],[.154,.47,0]];
  for (const side of [-1,1]) {
    let last;
    for (const [x,y,z] of sling) {
      const next = new T.Vector3(x,y,z*side);
      if (last) {
        const delta = next.clone().sub(last);
        const strip = team(mesh(T, coat,new T.BoxGeometry(.083,delta.length()+.019,.024),0xffffff));
        strip.position.lerpVectors(last,next,.5);
        strip.rotation.set(Math.atan2(delta.z,delta.y),0,-Math.asin(delta.x/delta.length()));
      }
      last = next;
    }
  }

  return attachOptics(T, human, false).pose;
}

export function equipRiflemanBinoculars(T, human) {
  return attachOptics(T, human, true);
}

function attachOptics(T, human, oneHanded) {
  const joint = name => human.getObjectByName(name);
  const head = joint("Helmet"), coat = joint("Coat");
  const optics = new T.Group();
  const gear = new T.Group();
  coat.add(gear);
  gear.add(optics);
  mesh(T, optics,new T.BoxGeometry(.31,.095,.14),0x303134,0,0,.14);
  const sides = [-1,1].map(sign => {
    function ring(x,z,r1,r2,length,color) {
      const m = mesh(T, optics,new T.CylinderGeometry(r1,r2,length,14),color,sign*x,0,z);
      m.rotation.x = Math.PI/2;
      return m;
    }
    ring(.066,.046,.054,.045,.092,0x18181b);
    team(ring(.122,.149,.101,.089,.158,0xffffff));
    team(ring(.128,.26,.115,.084,.113,0xffffff));
    ring(.128,.32,.12,.12,.046,0x15161b);
    ring(.128,.346,.089,.089,.009,0x397183);
    ring(.109,.352,.031,.031,.004,0xa6dfdf).position.y = .036;
    const suffix = sign > 0 ? "_l" : "_r";
    const straps = [0,1].map(() => {
      const pivot = new T.Group();
      gear.add(pivot);
      mesh(T, pivot,new T.BoxGeometry(.031,1,.02),0x43291d);
      return pivot;
    });
    return { sign, straps, arm: joint("arm"+suffix), sleeve: joint("sleeve"+suffix), hand: joint("hand"+suffix) };
  });
  const up = new T.Vector3(0,1,0);
  function span(node,a,b,center=false) {
    const delta = b.clone().sub(a);
    node.position.copy(a);
    if (center) node.position.lerp(b,.5);
    node.scale.y = delta.length();
    node.quaternion.setFromUnitVectors(up,delta.normalize());
  }
  const offset = (node,x,y,z) => new T.Vector3(x,y,z).multiply(node.scale)
    .applyQuaternion(node.quaternion).add(node.position);
  function pose(lift, swing=0) {
    // Cancel the sampled coat transform while posing in joint space. The
    // subsequent fall animation then carries the entire kit with the torso.
    gear.quaternion.copy(coat.quaternion).invert();
    gear.position.copy(coat.position).negate().applyQuaternion(gear.quaternion);
    head.quaternion.slerp(new T.Quaternion(),lift);
    optics.quaternion.copy(coat.quaternion).slerp(head.quaternion,lift);
    optics.rotateX((1-lift)*(1.15+swing*.15));
    const atRest = offset(coat,0,.22,.31);
    if (oneHanded) {
      const grip = new T.Vector3(.223,-.042,.14).applyQuaternion(optics.quaternion);
      atRest.copy(joint("hand_l").position).sub(grip);
    }
    optics.position.copy(atRest).lerp(offset(head,0,.077,.145),lift);
    optics.position.z += .13*Math.sin(Math.PI*lift);
    for (const {sign:s,arm,sleeve,hand,straps} of sides) {
      const shoulder = arm.position.clone();
      const wrist = offset(optics,s*.223,-.042,.14);
      const elbow = shoulder.clone().lerp(wrist,.48);
      elbow.x += s*(.114+.065*lift);
      elbow.y -= .194;
      elbow.z += .1*lift;
      if (!oneHanded || s > 0) {
        if (oneHanded) {
          const restingElbow = sleeve.position;
          elbow.lerp(restingElbow, 1 - lift);
        }
        span(arm,shoulder,elbow);
        span(sleeve,elbow,wrist);
        hand.position.copy(wrist);
        hand.quaternion.copy(optics.quaternion);
      }
      const neck = offset(coat,s*.117,.465,.06);
      const end = offset(optics,s*.15,-.049,.088);
      const bend = neck.clone().lerp(end,.55);
      bend.z += .085;
      bend.y -= .28*lift;
      span(straps[0],neck,bend,true);
      span(straps[1],bend,end,true);
    }
  }
  return { gear, pose };
}
