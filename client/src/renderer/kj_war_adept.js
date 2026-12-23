// Articulated version of war-adept-black-steel-run-v1/references/build-model.mjs.
// Metre-space rig. +Z points forward.
export function build(T, kind) {
  const root = new T.Group();
  root.name = kind;
  root.scale.setScalar(23);
  const v = (x, y, z) => new T.Vector3(x, y, z),
    up = v(0, 1, 0),
    mid = (a, b, t = 0.5) => a.clone().lerp(b, t);
  const rot = (x, y, z) => new T.Quaternion().setFromEuler(new T.Euler(x, y, z));
  const team = "#eb27b4",
    gold = "#cf9842",
    bevel = "#f4cc7b",
    iron = "#222833",
    steel = "#424e5e",
    dark = "#15171c",
    pale = "#e0f3fc";
  const materials = new Map();
  function paint(color) {
    if (!materials.has(color))
      materials.set(
        color,
        new T.MeshStandardMaterial({
          color,
          roughness: color === gold ? 0.43 : 0.65,
          flatShading: true,
          side: T.DoubleSide,
        }),
      );
    return materials.get(color);
  }
  function group(parent, x = 0, y = 0, z = 0) {
    const g = new T.Group();
    parent.add(g);
    g.position.set(x, y, z);
    return g;
  }

  function kit(scene) {
    function add(name, geometry, pos, color, rotation) {
      const mesh = new T.Mesh(geometry, paint(color));
      mesh.name = name;
      mesh.position.copy(pos);
      if (rotation) mesh.quaternion.copy(rotation);
      scene.add(mesh);
      return mesh;
    }
    // Cross sections run from hem to crown. The broad facets keep the plates angular.
    function shell(name, rings, color, sides = 8) {
      const points = [],
        indices = [];
      for (const [row, [y, width, depth, z = 0]] of rings.entries()) {
        for (let i = 0; i < sides; i++) {
          const angle = (i * Math.PI * 2) / sides;
          points.push(width * Math.sin(angle), y, z + depth * Math.cos(angle));
          const a = row * sides + i,
            b = row * sides + ((i + 1) % sides);
          if (row) indices.push(a - sides, b - sides, b, a - sides, b, a);
        }
      }
      const top = (rings.length - 1) * sides;
      for (let i = 1; i < sides - 1; i++) {
        indices.push(0, i + 1, i, top, top + i, top + i + 1);
      }
      const geometry = new T.BufferGeometry();
      geometry.setAttribute("position", new T.Float32BufferAttribute(points, 3));
      geometry.setIndex(indices);
      geometry.computeVertexNormals();
      return add(name, geometry, v(), color);
    }
    function rod(name, a, b, r1, r2, color, sides = 10) {
      const delta = b.clone().sub(a);
      return add(
        name,
        new T.CylinderGeometry(r2, r1, delta.length(), sides),
        mid(a, b),
        color,
        new T.Quaternion().setFromUnitVectors(up, delta.normalize()),
      );
    }
    function plate(name, pos, outline, depth, color, rotation, bevel = 0.012) {
      const shape = new T.Shape(outline.map(([x, y]) => new T.Vector2(x, y)));
      const g = new T.ExtrudeGeometry(shape, {
        depth,
        steps: 1,
        bevelThickness: bevel,
        bevelSize: bevel,
        bevelSegments: 1,
      });
      g.translate(0, 0, -depth / 2);
      return add(name, g, pos, color, rotation);
    }
    return { add, shell, rod, plate };
  }

  function curvedPlate(scene, name, point, color) {
    const positions = [],
      indices = [],
      cols = 10,
      rows = 3,
      stride = cols + 1,
      skin = stride * (rows + 1);
    const quad = (a, b, c, d) => indices.push(a, b, c, a, c, d);
    for (let face = 0; face < 2; face++)
      for (let y = 0; y <= rows; y++)
        for (let x = 0; x <= cols; x++) {
          positions.push(...point((x / cols) * 2 - 1, y / rows, face).toArray());
        }
    for (let y = 0; y < rows; y++)
      for (let x = 0; x < cols; x++) {
        const a = y * stride + x;
        quad(a, a + 1, a + stride + 1, a + stride);
        quad(a + skin, a + stride + skin, a + stride + 1 + skin, a + 1 + skin);
      }
    for (let x = 0; x < cols; x++) {
      const b = rows * stride + x;
      quad(x + 1, x, x + skin, x + 1 + skin);
      quad(b, b + 1, b + 1 + skin, b + skin);
    }
    for (let y = 0; y < rows; y++) {
      const a = y * stride,
        b = a + cols;
      quad(a, a + stride, a + stride + skin, a + skin);
      quad(b + stride, b, b + skin, b + stride + skin);
    }
    const geometry = new T.BufferGeometry();
    geometry.setAttribute("position", new T.Float32BufferAttribute(positions, 3));
    geometry.setIndex(indices);
    geometry.computeVertexNormals();
    kit(scene).add(name, geometry, v(), color);
  }

  const body = group(root),
    helmet = group(body, 0, 0.593, 0.021),
    weapon = group(root);
  function breastplate(scene) {
    const { shell, rod, plate } = kit(scene);
    scene.scale.set(1.17, 1, 1.09);
    const torso = rot(0, 0, 0),
      chest = v(0, 0.306, 0),
      pelvis = v();

    const place = (center, x, y, z, q = torso) => v(x, y, z).applyQuaternion(q).add(center);
    const cloth = "#28292e",
      leather = "#25262a";
    // Fit the do over a thin under-jacket with open armholes and a low neckline.
    shell(
      "Padded jacket",
      [
        [0.12, 0.163, 0.128],
        [0.39, 0.203, 0.129],
        [0.491, 0.163, 0.118],
      ],
      cloth,
    );
    const cuirass = (side, u, t, layer = 0) => {
      const angle = 1.53 * u;
      const width = 0.168 + 0.062 * t;
      const depth = side > 0 ? 0.149 + 0.031 * t + 0.024 * t ** 4 : 0.121 + 0.012 * t;
      const armhole = 0.05 * Math.pow(Math.abs(u), 4) * t;
      const collarDip = 0.021 * Math.exp((-u * u) / 0.13) * t ** 5;
      const y = -0.21 + 0.374 * t - armhole - collarDip;
      return place(
        chest,
        (width + layer) * Math.sin(angle),
        y,
        side * (depth + layer) * Math.cos(angle) ** 0.72,
      );
    };
    for (const side of [-1, 1]) {
      curvedPlate(
        scene,
        side > 0 ? "Low fitted breastplate" : "Fitted backplate",
        (u, t, f) => cuirass(side, u, 0.33 + 0.67 * t, -f * 0.008),
        side > 0 ? steel : iron,
      );
      for (let i = 0; i < 3; i++) {
        curvedPlate(
          scene,
          "Overlapping lower cuirass band " + side + " " + i,
          (u, t, f) => cuirass(side, u, i * 0.13 + t * 0.16, 0.008 * (1 - t) - f * 0.008),
          i === 1 ? gold : iron,
        );
      }
      curvedPlate(
        scene,
        "Bound neckline " + side,
        (u, t, f) => cuirass(side, u, 0.947 + 0.067 * t, 0.007 - f * 0.01),
        gold,
      );
    }
    // Paired clavicle plates bridge the breastplate to the shoulder harness.
    for (const sign of [-1, 1]) {
      for (let band = 0; band < 2; band++) {
        curvedPlate(
          scene,
          "Clavicle lame " + sign + " " + band,
          (u, t, f) => {
            const across = (u + 1) / 2;
            const x = sign * (0.045 + 0.184 * across + 0.026 * t * across);
            const y = 0.14 + 0.039 * band + 0.044 * t + 0.038 * across - 0.024 * across ** 3;
            const z = 0.194 - 0.036 * band - 0.039 * t - 0.09 * across ** 2 - f * 0.009;
            return place(chest, x, y, z);
          },
          band === 0 ? gold : iron,
        );
      }
      curvedPlate(
        scene,
        "Shoulder bridge " + sign,
        (u, t, f) => {
          const across = (u + 1) / 2;
          const x = sign * (0.112 + 0.146 * across);
          const y = 0.218 + 0.022 * Math.sin(Math.PI * t) - 0.026 * across - f * 0.01;
          const z = 0.109 - 0.215 * t - 0.04 * across ** 2;
          return place(chest, x, y, z);
        },
        gold,
      );
    }
    for (const sign of [-1, 1]) {
      const at = sign * 0.128;
      const shoulderLoop = place(chest, at, 0.181, 0.038);
      const backFastener = place(chest, at, 0.136, -0.118);
      rod("Leather cuirass back strap", shoulderLoop, backFastener, 0.015, 0.015, leather, 8);
    }
    shell(
      "Woven sash",
      [
        [-0.039, 0.201, 0.159],
        [0.042, 0.192, 0.149],
      ],
      team,
      12,
    );
    plate(
      "Gilt belt clasp",
      place(pelvis, 0, 0.009, 0.153),
      [
        [-0.043, 0.033],
        [0.043, 0.033],
        [0.05, 0],
        [0.036, -0.032],
        [-0.036, -0.032],
        [-0.05, 0],
      ],
      0.021,
      gold,
      torso,
      0.005,
    );

    for (const sign of [-1, 1]) {
      rod("Chest braid", v(sign * 0.133, 0.46, 0.16), v(0, 0.322, 0.19), 0.016, 0.014, gold, 8);
      curvedPlate(
        scene,
        "Gilt back harness " + sign,
        (u, t, f) => cuirass(-1, sign * (0.04 + 0.48 * t + u * 0.075), 0.53 + 0.47 * t, 0.009 - f * 0.012),
        gold,
      );
    }
    plate(
      "Breastplate insignia",
      v(0, 0.323, 0.188),
      [
        [0, 0.044],
        [0.034, 0],
        [0, -0.056],
        [-0.034, 0],
      ],
      0.01,
      gold,
      torso,
      0.004,
    );
    shell(
      "Waist",
      [
        [-0.102, 0.207, 0.146],
        [0.114, 0.175, 0.141],
      ],
      iron,
      12,
    );
    rod("Collar", v(0, 0.43, 0), v(0, 0.68, 0), 0.149, 0.102, dark);
  }
  breastplate(group(body));
  function kabuto(scene) {
    const { add, shell, plate, rod } = kit(scene);
    const helm = v(0, 0.171, 0.018);
    shell(
      "Shadowed visor",
      [
        [-0.01, 0.081, 0.095, 0.026],
        [0.154, 0.102, 0.109, 0.026],
      ],
      dark,
    );
    shell(
      "Menpo",
      [
        [-0.036, 0.057, 0.072, 0.053],
        [0.032, 0.103, 0.103, 0.048],
        [0.077, 0.109, 0.094, 0.037],
      ],
      iron,
    );
    for (const side of [-1, 1]) {
      plate(
        "Cheek guard",
        v(side * 0.061, 0.042, 0.116),
        [
          [0, -0.036],
          [side * 0.04, 0.033],
          [side * 0.031, 0.054],
          [-side * 0.039, 0.019],
        ],
        0.008,
        steel,
        rot(0, side * 0.56, 0),
        0.004,
      );
    }
    plate(
      "Nasal ridge",
      v(0, 0.078, 0.143),
      [
        [-0.016, 0.045],
        [0.016, 0.045],
        [0.023, -0.016],
        [0, -0.028],
        [-0.023, -0.016],
      ],
      0.018,
      steel,
      rot(-0.18, 0, 0),
      0.003,
    );

    const helmRot = rot(-0.045, 0, 0);
    // A low, peaked oval crown keeps the shell close to the temples.
    const bands = [
      [0, -0.041],
      [0.1, -0.041],
      [0.114, -0.035],
      [0.113, -0.015],
      [0.105, 0.014],
      [0.088, 0.044],
      [0.062, 0.065],
      [0.03, 0.077],
      [0, 0.08],
    ];
    const bowl = new T.LatheGeometry(
      bands.map(([radius, y]) => new T.Vector2(radius, y)),
      32,
    );
    const vertices = bowl.attributes.position;
    for (let i = 0; i < vertices.count; i++) {
      const x = vertices.getX(i),
        y = vertices.getY(i),
        z = vertices.getZ(i);
      const crown = Math.max(0, Math.min(1, (y + 0.018) / 0.098));
      const ridge = 0.017 * crown * Math.max(0, 1 - Math.abs(x) / 0.07);
      vertices.setXYZ(i, x, y + ridge, z * 1.09 - 0.02 * crown);
    }
    bowl.computeVertexNormals();
    add("Peaked oval kabuto shell", bowl, helm, team, helmRot);
    rod("Crown finial", v(0, 0.249, 0), v(0, 0.274, 0), 0.035, 0.023, gold);
    rod(
      "Reinforced brow",
      helm.clone().add(v(0, -0.037, 0)),
      helm.clone().add(v(0, -0.012, 0)),
      0.129,
      0.121,
      gold,
      14,
    );

    const brim = [
      [-0.116, -0.014],
      [-0.076, 0.018],
      [0, 0.035],
      [0.076, 0.018],
      [0.116, -0.014],
      [0.08, -0.02],
      [-0.08, -0.02],
    ];
    plate(
      "Angular swept peak",
      helm.clone().add(v(0, -0.034, 0.103)),
      brim,
      0.057,
      iron,
      rot(-0.13, 0, 0),
      0.004,
    );
    // Two broad rear lames flare outward, leaving the cheeks and chin open.
    for (let band = 0; band < 2; band++) {
      curvedPlate(
        scene,
        "Flared rear shikoro " + band,
        (u, t, f) => {
          const angle = 1.63 * u;
          const spread = 0.113 + 0.018 * band + 0.023 * t;
          const x = (spread - 0.008 * f) * Math.sin(angle);
          const y = -0.045 - 0.037 * band - 0.045 * t + 0.024 * Math.abs(u) ** 2;
          const z = -0.02 - (0.108 + 0.013 * band + 0.02 * t - 0.008 * f) * Math.cos(angle);
          return v(x, y, z).applyQuaternion(helmRot).add(helm);
        },
        band ? iron : team,
      );
    }
    for (const sign of [-1, 1]) {
      const flare = [
        [-0.046, -0.031],
        [0.041, -0.022],
        [0.049, 0.018],
        [0.02, 0.047],
        [-0.039, 0.034],
      ];
      const outline = flare.map(([x, y]) => [x * sign, y]);
      plate(
        "Turned-back temple wing " + sign,
        helm.clone().add(v(sign * 0.1, -0.036, 0.06)),
        outline,
        0.018,
        bevel,
        rot(-0.12, sign * -0.55, sign * 0.08),
        0.004,
      );
    }
    plate(
      "Swept crescent crest",
      helm.clone().add(v(0, 0.015, 0.13)),
      [
        [-0.137, 0.103],
        [-0.069, 0.033],
        [0, 0.013],
        [0.069, 0.033],
        [0.137, 0.103],
        [0.087, 0.019],
        [0.053, -0.003],
        [0, -0.015],
        [-0.053, -0.003],
        [-0.087, 0.019],
      ],
      0.022,
      gold,
      helmRot,
      0.004,
    );
  }
  kabuto(helmet);

  function spear(scene, base, axis) {
    const { add, rod } = kit(scene);

    const at = (d) => base.clone().addScaledVector(axis, d);
    rod("Lacquered ash spear shaft", at(0.044), at(2.12), 0.021, 0.019, "#743e29", 12);
    rod("Iron ground shoe", at(0), at(0.105), 0.014, 0.017, steel, 8);
    rod("Gilt spear socket", at(2.025), at(2.18), 0.022, 0.029, gold, 8);
    for (const t of [0.103, 0.17, 1.92, 1.98, 2.09])
      rod("Socket band " + t, at(t), at(t + 0.021), 0.029, 0.03, bevel, 10);
    const width = v(1, 0, 0).addScaledVector(axis, -axis.x).normalize(),
      ridge = axis.clone().cross(width).normalize();
    const coords = [
      at(2.127),
      at(2.204).addScaledVector(width, -0.048),
      at(2.49),
      at(2.204).addScaledVector(width, 0.048),
      at(2.224).addScaledVector(ridge, 0.011),
      at(2.224).addScaledVector(ridge, -0.011),
    ];
    const geo = (verts, indices) => {
      const g = new T.BufferGeometry();
      g.setAttribute(
        "position",
        new T.Float32BufferAttribute(
          verts.flatMap((x) => x.toArray()),
          3,
        ),
      );
      g.setIndex(indices);
      g.computeVertexNormals();
      return g;
    };
    add(
      "Faceted willow-leaf spearhead",
      geo(coords, [0, 1, 4, 1, 2, 4, 2, 3, 4, 3, 0, 4, 0, 5, 1, 1, 5, 2, 2, 5, 3, 3, 5, 0]),
      v(),
      pale,
    );
  }

  spear(weapon, v(), up);
  function segment() {
    const g = group(root);
    return { ...kit(g), g };
  }
  const limbs = [-1, 1].map((side) => {
    const thigh = segment(),
      shin = segment(),
      arm = segment(),
      wrist = segment(),
      boot = segment(),
      hand = segment();
    thigh.rod("Trouser", v(), v(0, -1, 0), 0.126, 0.089, dark);
    shin.g.scale.set(1.14, 1, 1.12);
    boot.g.scale.x = 1.16;
    for (let i = 0; i < 4; i++) {
      const start = -0.06 - 0.148 * i,
        radius = 0.139 - i * 0.009;
      thigh.shell(
        "Tasset",
        [
          [start - 0.181, radius + 0.009, radius + 0.016],
          [start, radius, radius],
        ],
        i === 0 ? team : iron,
      );
      thigh.shell(
        "Tasset edge",
        [
          [start - 0.185, radius + 0.011, radius + 0.017],
          [start - 0.142, radius + 0.011, radius + 0.017],
        ],
        i === 3 ? gold : steel,
      );
    }
    shin.shell(
      "Knee guard",
      [
        [-0.191, 0.063, 0.082, 0.03],
        [0, 0.091, 0.099, 0.021],
        [0.135, 0.083, 0.094, 0.018],
      ],
      steel,
    );
    shin.rod("Greave", v(), v(0, -1, 0), 0.084, 0.055, iron);
    shin.rod("Binding", v(0, -0.68, 0), v(0, -0.76, 0), 0.069, 0.068, gold);
    boot.shell(
      "Sole",
      [
        [-0.085, 0.068, 0.149, 0.071],
        [-0.063, 0.069, 0.149, 0.071],
      ],
      dark,
    );
    boot.shell(
      "Boot",
      [
        [-0.064, 0.069, 0.146, 0.07],
        [-0.016, 0.069, 0.137, 0.062],
        [0.028, 0.061, 0.075],
        [0.083, 0.06, 0.07],
      ],
      iron,
    );
    boot.shell(
      "Toe armor",
      [
        [-0.063, 0.067, 0.088, 0.135],
        [-0.023, 0.068, 0.079, 0.133],
        [0.004, 0.053, 0.043, 0.106],
      ],
      steel,
    );

    arm.rod("Sleeve", v(), v(0, -1, 0), 0.109, 0.078, dark);
    arm.shell(
      "Lacquered shoulder",
      [
        [-0.145, 0.154, 0.158],
        [0.105, 0.152, 0.15],
        [0.245, 0.123, 0.122],
        [0.32, 0.081, 0.08],
      ],
      team,
    );
    arm.rod("Gilt cord", v(0, 0.062, 0), v(0, 0.136, 0), 0.156, 0.153, gold, 8);
    for (let i = 0; i < 3; i++) {
      const y = -0.065 - i * 0.16,
        r = 0.153 - i * 0.014;
      arm.shell(
        "Shoulder lame",
        [
          [y - 0.194, r + 0.01, r + 0.01],
          [y, r, r],
        ],
        i < 2 ? team : iron,
      );
      arm.rod(
        "Plate lip",
        v(0, y - 0.141, 0),
        v(0, y - 0.198, 0),
        r + 0.011,
        r + 0.011,
        i === 1 ? iron : gold,
        8,
      );
    }
    wrist.g.scale.set(1.15, 1, 1.15);
    wrist.shell(
      "Arm guard",
      [
        [-0.802, 0.042, 0.042],
        [-0.24, 0.078, 0.075],
        [0.049, 0.071, 0.07],
        [0.18, 0.051, 0.055],
      ],
      steel,
    );
    wrist.rod("Cuff", v(0, -0.61, 0), v(0, -0.75, 0), 0.062, 0.052, gold);
    // Each glove is mounted directly on the shaft. Local Y follows the wood.
    hand.g.scale.set(1.22, 1.1, 1.22);
    hand.shell(
      "Glove",
      [
        [-0.059, 0.043, 0.04],
        [-0.044, 0.057, 0.053],
        [0.045, 0.055, 0.052],
        [0.057, 0.046, 0.042],
      ],
      dark,
    );
    for (let i = 0; i < 3; i++) {
      const y = 0.032 * i - 0.048;
      hand.shell(
        "Gauntlet",
        [
          [y, 0.058, 0.056],
          [y + 0.027, 0.058, 0.056],
        ],
        iron,
      );
    }
    return { side, thigh, shin, arm, wrist, hand, boot };
  });
  const down = v(0, -1, 0);
  function connect({ g }, a, b) {
    const axis = b.clone().sub(a);
    g.position.copy(a);
    g.scale.y = axis.length();
    g.quaternion.setFromUnitVectors(down, axis.normalize());
  }
  function bend(first, second, start, end, pole, length) {
    const delta = end.clone().sub(start);
    const height = Math.sqrt(Math.max(0.0001, length ** 2 - delta.lengthSq() / 4));
    delta.normalize();
    const joint = mid(start, end).addScaledVector(
      pole.addScaledVector(delta, -pole.dot(delta)).normalize(),
      height,
    );
    connect(first, start, joint);
    connect(second, joint, end);
  }
  function update({
    time = 0,
    moving = false,
    moveBlend: run = Number(moving),
    distance = time * 90,
    shotAge = Infinity,
    color = 0x357abe,
  }) {
    paint(team).color.setHex(color);
    const { smoothstep, lerp } = T.MathUtils;
    const ramp = (start, end) => smoothstep(shotAge, start, end);
    const ready = ramp(0, 0.21) - ramp(0.56, 0.8);
    const lunge = ramp(0.21, 0.33) - ramp(0.39, 0.61);
    const cycle = 1.81;
    const phase = distance / (cycle * root.scale.x);
    const angle = phase * Math.PI * 2;
    // Each foot receives the weight before the hips drive up and across.
    const shift = run * Math.sin(angle + 0.24);
    const turn = run * Math.cos(angle);
    const load = run * (0.5 + 0.5 * Math.cos(2 * angle - 1.59));
    const breath = (1 - run) * (1 - ready) * Math.sin(time * 2.55);
    body.position.set(
      0.048 * shift + 0.039 * lunge,
      0.999 + 0.006 * breath - 0.053 * run - 0.071 * load - 0.052 * ready - (0.108 - 0.07 * run) * lunge,
      (1 - run) * (0.216 * lunge - 0.044 * ready),
    );
    body.rotation.set(
      0.078 - 0.012 * breath + 0.225 * run + 0.061 * load + 0.049 * ready + 0.149 * lunge,
      -0.48 + 0.138 * turn - 0.085 * ready - 0.289 * lunge,
      -0.059 * shift,
    );
    helmet.rotation.set(-body.rotation.x * 0.84, -body.rotation.y, -body.rotation.z * 0.7, "YXZ");

    // Brace the yari outside the rear hip. The lead hand levels the point
    // during the charge and absorbs part of the shoulder drop on impact.
    const grip = v(-0.423, 0.188 + 0.022 * load, -0.098 + 0.074 * turn)
      .lerp(v(-0.435 + 0.108 * lunge, 0.222 + 0.059 * lunge, -0.166 + 0.338 * lunge), ready)
      .add(body.position);
    const axis = v(0.264, 0.52 - run * 0.411 + 0.041 * shift + 0.018 * breath, 1)
      .lerp(v(0.245 - 0.073 * lunge, 0.068, 1), ready)
      .normalize();
    weapon.quaternion.setFromUnitVectors(up, axis);
    weapon.position.copy(grip).addScaledVector(axis, -0.578);
    const local = (x, y, z) => v(x, y, z).applyQuaternion(body.quaternion).add(body.position);
    for (const { side, thigh, shin, arm, wrist, hand, boot } of limbs) {
      const foot = boot.g.position;
      const advance = side > 0 ? lunge : 0;
      const step = T.MathUtils.euclideanModulo(phase + (side > 0 ? 0 : 0.5), 1);
      // Keep the sole planted for nearly half a stride. Roll off the toe,
      // recover heel first, then reach out to catch the next step.
      const flight = Math.max(0, (step - 0.47) / 0.53);
      const lift = Math.sin(Math.PI * flight) ** 2;
      const roll = smoothstep(step, 0.365, 0.535) - smoothstep(step, 0.535, 0.82);
      const heel = 1 - smoothstep(step, 0, 0.08) + smoothstep(step, 0.855, 1);
      const pitch = run * (0.89 * roll - 0.16 * heel);
      const yaw = lerp(side > 0 ? 0.14 : -0.59, side * 0.09, run);
      const pivot = pitch > 0 ? 0.22 : -0.078;
      const height = 0.085 * Math.cos(pitch) + pivot * Math.sin(pitch);
      const reach = pivot * (1 - Math.cos(pitch)) + 0.085 * Math.sin(pitch);
      foot.set(
        side * lerp(0.252, 0.146, run) + reach * Math.sin(yaw),
        height + lerp(0.074 * Math.sin(Math.PI * advance), 0.169 * lift, run),
        reach * Math.cos(yaw) + lerp(
          side * 0.228 + 0.34 * advance,
          cycle * (0.235 - step + smoothstep(flight, 0, 1)),
          run,
        ),
      );
      boot.g.rotation.set(pitch, yaw, 0, "YXZ");
      const hip = v(
        body.position.x + side * 0.133,
        body.position.y + side * 0.022 * shift,
        body.position.z + side * (0.045 * (1 - run) + 0.049 * turn),
      );
      bend(thigh, shin, hip, foot, v(side * lerp(0.47, 0.19, run), 0, 1), 0.49);
      hand.g.position.copy(grip).addScaledVector(axis, side > 0 ? 0.547 : 0);
      hand.g.quaternion.copy(weapon.quaternion);
      bend(
        arm,
        wrist,
        local(side * 0.295, 0.451, 0),
        hand.g.position,
        side < 0 ? v(-1, 0.54, -0.15) : v(0.85, -0.85, 0.62),
        0.356,
      );
    }
  }
  update({});
  const joints = limbs.map(({ side, thigh, shin, boot, arm, wrist, hand }) => ({
    s: side, thigh: thigh.g, shin: shin.g, boot: boot.g, arm: arm.g, forearm: wrist.g, hand: hand.g,
  }));
  return { root, update, body, weapon, limbs: joints };
}
