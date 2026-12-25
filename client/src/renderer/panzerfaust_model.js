import { WARHEAD } from "./panzerfaust_round.js";

// Object-space cloth stays attached to each rigid animated part, including meshes without UVs.
function camouflage(m) {
  m.color.setHex(0xffffff);
  m.userData.cloth = true;
  m.onBeforeCompile = (shader) => {
    shader.vertexShader =
      "varying vec3 cloth;\n" +
      shader.vertexShader.replace(
        "#include <begin_vertex>",
        "#include <begin_vertex>\n cloth = position * vec3(length(instanceMatrix[0].xyz),length(instanceMatrix[1].xyz),length(instanceMatrix[2].xyz));",
      );
    shader.fragmentShader =
      `
      varying vec3 cloth;
      float fleck(vec3 p){
        p=fract(p*vec3(.1031,.11369,.13787));
        p+=dot(p,p.yzx+19.19);
        return fract((p.x+p.y)*p.z);
      }
      float stain(vec3 p){
        vec3 i=floor(p), f=smoothstep(vec3(0.),vec3(1.),fract(p));
        vec3 x=vec3(1,0,0),y=x.zxy,z=x.yzx;
        return mix(mix(mix(fleck(i),fleck(i+x),f.x),mix(fleck(i+y),fleck(i+y+x),f.x),f.y),
                   mix(mix(fleck(i+z),fleck(i+z+x),f.x),mix(fleck(i+z+y),fleck(i+1.),f.x),f.y),f.z);
      }
    ` +
      shader.fragmentShader.replace(
        "#include <color_fragment>",
        `
      #include <color_fragment>
      vec3 p=cloth*vec3(9.,14.,9.);
      float v=stain(p)+.35*stain(p*3.)+.15*stain(p*8.);
      float pattern=.38+.42*smoothstep(.57,.59,v)+.35*smoothstep(.83,.85,v)-.65*smoothstep(.99,1.01,v);
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(1.), .045);
      diffuseColor.rgb *= pattern*(.88+.22*fleck(floor(cloth*320.)));
    `,
      );
  };
}
// The GLB uses independent rigid segments, each pointing along local +Y.
// Reconnect them after sampling the shared Rifleman clip, in model space.
function createCarryPose(T, human, rifle) {
  const up = new T.Vector3(0, 1, 0);
  const direction = new T.Vector3();
  function connect(segment, end) {
    direction.subVectors(end.position, segment.position);
    segment.scale.y = direction.length();
    segment.quaternion.setFromUnitVectors(up, direction.normalize());
  }
  const sides = ["l", "r"].map((side) => {
    const part = (name) => human.getObjectByName(name + "_" + side);
    return {
      sign: side === "l" ? 1 : -1,
      thigh: part("leg"), shin: part("boot"), foot: part("shoe"),
      arm: part("arm"), sleeve: part("sleeve"), hand: part("hand"),
    };
  });
  const grip = new T.Vector3();
  const elbow = new T.Vector3();
  return (running, phase) => {
    const stride = running ? Math.cos(phase * 2 * Math.PI) : 0;
    for (const { sign, thigh, shin, foot, arm, sleeve, hand } of sides) {
      if (!running) {
        foot.position.set(sign * 0.145, foot.position.y, sign * 0.048);
        foot.rotation.set(0, sign * 0.13, 0);
        shin.position.lerpVectors(thigh.position, foot.position, 0.48);
        shin.position.z += sign > 0 ? 0.092 : 0.055;
        connect(thigh, shin);
        connect(shin, foot);
      }
      const shoulder = arm.position;
      if (sign < 0) {
        // Grip near the balance point. The heavy rifle mostly translates,
        // with only a few degrees of pitch change through a stride.
        hand.position.set(-0.39, shoulder.y - (running ? 0.49 : 0.62),
          running ? 0.23 + 0.105 * stride : 0.135);
        // Solve two equal-length arm segments with the elbow pointing back.
        direction.subVectors(hand.position, shoulder);
        const offset = Math.sqrt(Math.max(0, 0.34 ** 2 - direction.lengthSq() / 4));
        direction.normalize();
        elbow.set(-0.32, 0, -1);
        elbow.addScaledVector(direction, -elbow.dot(direction)).normalize();
        sleeve.position.lerpVectors(shoulder, hand.position, 0.5).addScaledVector(elbow, offset);
        rifle.rotation.set(0, -Math.PI / 2, running ? -0.17 + 0.04 * stride : -0.74, "YXZ");
        hand.quaternion.copy(rifle.quaternion);
        rifle.position.copy(hand.position).sub(grip.set(0.145, -0.015, 0).applyQuaternion(rifle.quaternion));
      } else {
        const swing = running ? -0.82 * stride - 0.33 : -0.14;
        sleeve.position.set(0.32, shoulder.y - 0.33 * Math.cos(swing), shoulder.z + 0.33 * Math.sin(swing));
        const bend = swing + (running ? 1.37 : 0.36);
        hand.position.set(0.33, sleeve.position.y - 0.33 * Math.cos(bend), sleeve.position.z + 0.33 * Math.sin(bend));
        hand.rotation.set(-bend, 0, 0);
      }
      connect(arm, sleeve);
      connect(sleeve, hand);
    }
  };
}

// Lower the sides and nape of the steel shell while keeping the visor clear.
function shapeStahlhelm(T, helmet) {
  for (const mesh of helmet.children) {
    if (!["Team_64103e", "Team_b71b6c"].includes(mesh.material?.name)) continue;
    const positions = mesh.geometry.attributes.position;
    for (let i = 0; i < positions.count; i++) {
      const y = positions.getY(i);
      const skirt = 1 - T.MathUtils.smoothstep(y, 0.11, 0.21);
      const rear = 1 - T.MathUtils.smoothstep(positions.getZ(i), 0.04, 0.15);
      positions.setY(i, y - 0.082 * skirt * rear);
    }
    mesh.geometry.computeVertexNormals();
    mesh.geometry.computeBoundingSphere();
  }
}

// One unlit back-facing shell. Parenting it to the warhead shares the loaded
// batch's pose stream and hides the entire rim as soon as the round leaves.
export function addLoadedOutline(T, head) {
  const width = 0.029;
  // Axial position and radius in launcher metres, from the tube to the nose.
  const profile = [
    [-0.58 - width, 0], [-0.58 - width, 0.052 + width],
    [0.55, 0.052 + width], [0.635, 0.068 + width],
    [0.75, 0.12 + width], [0.86, 0.12 + width],
    [0.95 + width, 0.081 + width], [0.95 + width, 0],
  ];
  const geometry = new T.LatheGeometry(profile.map(([x, r]) => new T.Vector2(r, x)), 24);
  const material = new T.MeshBasicMaterial({
    color: 0xfff6d6, side: T.BackSide, transparent: true, opacity: 0.74,
    depthWrite: false, toneMapped: false,
  });
  material.userData.loadedOutline = true;
  const outline = new T.Mesh(geometry, material);
  outline.rotation.z = -Math.PI / 2;
  head.add(outline);
  return outline;
}

export function equipPanzerfaust(T, human) {
  const rifle = human.getObjectByName("Rifle"),
    coat = human.getObjectByName("Coat");
  shapeStahlhelm(T, human.getObjectByName("Helmet"));
  const poseCarry = createCarryPose(T, human, rifle);
  const flash = rifle.getObjectByName("MuzzleFire");
  const mats = new Set();
  human.traverse((o) => {
    if (o.material?.userData.teamPaint) mats.add(o.material);
  });
  for (const m of mats) {
    if (m.name === "Team_fa459e") continue;
    if (["Team_86144e", "Team_64103e", "Team_99145b"].includes(m.name)) {
      delete m.userData.teamPaint;
      m.color.setHex(0x373929);
    } else camouflage(m);
  }
  const steel = 0x343630,
    brass = 0xb69754,
    sand = 0xaa894c,
    leather = 0x513523;
  function part(parent, geometry, color, x, y, z) {
    const mesh = new T.Mesh(
      geometry,
      new T.MeshStandardMaterial({ color, roughness: 0.66, metalness: color === steel ? 0.48 : 0.12 }),
    );
    mesh.position.set(x, y, z);
    parent.add(mesh);
    return mesh;
  }
  const box = (parent, color, x, y, z, w, h, d) => part(parent, new T.BoxGeometry(w, h, d), color, x, y, z);
  for (const side of [-1, 1]) {
    box(coat, leather, side * 0.123, 0.225, -0.139, 0.042, 0.48, 0.035).rotation.x = 0.12;
    box(coat, brass, side * 0.123, 0.277, -0.153, 0.049, 0.036, 0.023);
    for (let i = 0; i < 3; i++) {
      const x = side * (0.052 + 0.065 * i);
      box(coat, leather, x, 0.01, 0.167, 0.06, 0.108, 0.064);
      box(coat, 0x795133, x, 0.04, 0.182, 0.062, 0.05, 0.05);
    }
  }
  box(coat, 0x555037, 0, 0.21, -0.168, 0.286, 0.24, 0.11);
  box(coat, 0x777051, 0, 0.265, -0.189, 0.3, 0.103, 0.095);
  const tube = new T.Group(),
    head = new T.Group(),
    tip = new T.Group();
  rifle.parent.add(tube);
  tube.add(head, tip);
  tip.position.x = 0.6;
  function barrel(parent, color, a, b, r, s = r) {
    const mesh = part(parent, new T.CylinderGeometry(s, r, b - a, 12), color, (a + b) / 2, 0, 0);
    mesh.rotation.z = -Math.PI / 2;
  }
  barrel(tube, sand, -0.57, 0.58, 0.052);
  barrel(tube, steel, -0.579, -0.57, 0.043);
  barrel(tube, steel, 0.58, 0.586, 0.043);
  for (const x of [-0.57, 0.065, 0.55]) barrel(tube, steel, x, x + 0.018, 0.056);
  barrel(tube, 0x874024, -0.49, -0.42, 0.053);
  box(tube, steel, 0.155, 0.064, 0, 0.28, 0.028, 0.041);
  box(tube, brass, 0.108, 0.089, 0, 0.118, 0.016, 0.024);
  for (const side of [-1, 1]) {
    box(tube, steel, 0.256, 0.15, 0.024 * side, 0.014, 0.156, 0.009);
    box(tube, brass, -0.21, 0, 0.052 * side, 0.125, 0.029, 0.004);
  }
  for (const y of [0.123, 0.174, 0.226]) box(tube, steel, 0.256, y, 0, 0.014, 0.01, 0.055);
  for (const section of WARHEAD) barrel(head, ...section);
  const back = new T.Quaternion().setFromEuler(new T.Euler(0, 0, 1.31));
  const sling = new T.Quaternion().setFromEuler(new T.Euler(0, 0, 1.91));
  const pos = new T.Vector3(),
    q = new T.Quaternion();
  // Sample after the mixer. Both weapon grips use the rifle hand anchors.
  return {
    tip, tube, head,
    pose(draw, spent, loaded, clip, phase) {
      if (clip === "idle" || clip === "run") poseCarry(clip === "run", phase);
      tube.visible = loaded;
      flash.visible = draw === 0;
      head.visible = !spent;
      tube.position.copy(rifle.position).add(pos.set(0, 0.055, 0).applyQuaternion(rifle.quaternion));
      tube.quaternion.copy(rifle.quaternion);
      const carry = (obj, x, rot, t) => {
        pos.set(x, 0.22, -0.245).applyQuaternion(coat.quaternion).add(coat.position);
        obj.position.lerp(pos, t);
        obj.position.z += 0.21 * Math.sin(Math.PI * t);
        obj.position.x += Math.sign(x) * 0.38 * Math.sin(Math.PI * t);
        obj.quaternion.slerp(q.copy(coat.quaternion).multiply(rot), t);
      };
      carry(tube, -0.213, back, 1 - draw);
      carry(rifle, 0.21, sling, draw);
    },
  };
}
