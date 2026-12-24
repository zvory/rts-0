// Shared by the CPU contact/picking calculation and the atlas vertex shaders.
export const tankBelt = { count: 54, straight: 6 * 0.786, radius: 0.397, halfDepth: 0.1055 };

// The GPU reconstructs all 54 shoe transforms from one belt phase. These
// constants and the ground clearance match moveTracks in kj_tank.
export const tracksGLSL = shoe => `
  float radius = ${tankBelt.radius};
  float straight = ${tankBelt.straight};
  float pathLength = straight + radius * 3.14159265359;
  float d = mod(vehiclePose[0].w + ${shoe} * (2. * pathLength / ${tankBelt.count}.), 2. * pathLength);
  vehiclePose[0].w = 0.;
  float side = d < pathLength ? 1. : -1.;
  float u = mod(d, pathLength);
  float angle = max(0., u - straight) / radius;
  float c = cos(angle), s = sin(angle);
  float h = max(.084 * abs(c) + ${tankBelt.halfDepth} * s, .481 + side * radius * c);
  float z = side * (min(u, straight) - straight * .5 + radius * s);
  vehiclePose *= mat4(1.,0.,0.,0., 0.,side*c,side*s,0., 0.,-side*s,side*c,0., 0.,h,z,1.);
`;
