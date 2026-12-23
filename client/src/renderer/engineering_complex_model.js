// Engineering Complex geometry from industrial-buildings-v1/references.
// Coordinates are [east, south, height]. Boxes give centre and dimensions,
// rods give endpoints and radius, glass meshes give vertices and triangle indices.
const parts = [
  ["wall", "b", [0, 0, 0.15], [12.4, 10.6, 0.3]],
  ["dome", "m", [[-2.445, 3.656, 5.65], [-1.437, 3.462, 7.7], [-3.762, 2.025, 6.917]], [0, 1, 2]],
  ["sky", "m", [[-3.956, -0.3, 7.805], [-3.762, 2.025, 6.917], [-2.325, 1.137, 8.967]], [0, 1, 2]],
  ["sky", "m", [[0, 2.145, 9.138], [-2.325, 1.137, 8.967], [-1.437, 3.462, 7.7]], [0, 1, 2]],
  ["dome", "m", [[-3.762, 2.025, 6.917], [-1.437, 3.462, 7.7], [-2.325, 1.137, 8.967]], [0, 1, 2]],
  ["dome", "m", [[-2.445, 3.656, 5.65], [0, 4.35, 5.65], [-1.437, 3.462, 7.7]], [0, 1, 2]],
  ["dome", "m", [[0, 2.145, 9.138], [-1.437, 3.462, 7.7], [1.437, 3.462, 7.7]], [0, 1, 2]],
  ["dome", "m", [[2.445, 3.656, 5.65], [1.437, 3.462, 7.7], [0, 4.35, 5.65]], [0, 1, 2]],
  ["dome", "m", [[-1.437, 3.462, 7.7], [0, 4.35, 5.65], [1.437, 3.462, 7.7]], [0, 1, 2]],
  ["sky", "m", [[-2.445, 3.656, 5.65], [-3.762, 2.025, 5.65], [-3.762, 2.025, 6.917]], [0, 1, 0, 0, 2, 1]],
  ["sky", "m", [[-3.956, -0.3, 7.805], [-4.65, -0.3, 5.65], [-3.762, 2.025, 6.917]], [0, 1, 2]],
  ["dome", "m", [[-4.65, -0.3, 5.65], [-3.762, 2.025, 6.917], [-3.762, 2.025, 5.65]], [0, 1, 0, 0, 2, 1]],
  ["sky", "m", [[2.445, 3.656, 5.65], [3.762, 2.025, 6.917], [1.437, 3.462, 7.7]], [0, 1, 2]],
  ["dome", "m", [[0, 2.145, 9.138], [1.437, 3.462, 7.7], [2.325, 1.137, 8.967]], [0, 1, 2]],
  ["dome", "m", [[3.956, -0.3, 7.805], [2.325, 1.137, 8.967], [3.762, 2.025, 6.917]], [0, 1, 2]],
  ["sky", "m", [[1.437, 3.462, 7.7], [3.762, 2.025, 6.917], [2.325, 1.137, 8.967]], [0, 1, 2]],
  ["dome", "m", [[0, 2.145, 9.138], [0, -0.3, 9.75], [-2.325, 1.137, 8.967]], [0, 1, 2]],
  ["dome", "m", [[-3.956, -0.3, 7.805], [-2.325, 1.137, 8.967], [-2.325, -1.737, 8.967]], [0, 1, 2]],
  ["dome", "m", [[0, -2.745, 9.138], [-2.325, -1.737, 8.967], [0, -0.3, 9.75]], [0, 1, 2]],
  ["sky", "m", [[-2.325, 1.137, 8.967], [0, -0.3, 9.75], [-2.325, -1.737, 8.967]], [0, 1, 2]],
  ["dome", "m", [[-3.956, -0.3, 7.805], [-3.762, -2.625, 6.917], [-4.65, -0.3, 5.65]], [0, 1, 2]],
  ["dome", "m", [[-2.445, -4.256, 5.65], [-3.762, -2.625, 5.65], [-3.762, -2.625, 6.917]], [0, 1, 2, 0, 0, 1]],
  ["dome", "m", [[-4.65, -0.3, 5.65], [-3.762, -2.625, 5.65], [-3.762, -2.625, 6.917]], [0, 1, 0, 0, 2, 1]],
  ["sky", "m", [[2.445, -4.256, 5.65], [1.437, -4.062, 7.7], [3.762, -2.625, 6.917]], [0, 1, 2]],
  ["dome", "m", [[3.956, -0.3, 7.805], [3.762, -2.625, 6.917], [2.325, -1.737, 8.967]], [0, 1, 2]],
  ["sky", "m", [[0, -2.745, 9.138], [2.325, -1.737, 8.967], [1.437, -4.062, 7.7]], [0, 1, 2]],
  ["sky", "m", [[3.762, -2.625, 6.917], [1.437, -4.062, 7.7], [2.325, -1.737, 8.967]], [0, 1, 2]],
  ["sky", "m", [[2.445, -4.256, 5.65], [0, -4.95, 5.65], [1.437, -4.062, 7.7]], [0, 1, 2]],
  ["dome", "m", [[0, -2.745, 9.138], [1.437, -4.062, 7.7], [-1.437, -4.062, 7.7]], [0, 1, 2]],
  ["dome", "m", [[-2.445, -4.256, 5.65], [-1.437, -4.062, 7.7], [0, -4.95, 5.65]], [0, 1, 2]],
  ["dome", "m", [[1.437, -4.062, 7.7], [0, -4.95, 5.65], [-1.437, -4.062, 7.7]], [0, 1, 2]],
  ["dome", "m", [[2.445, -4.256, 5.65], [3.762, -2.625, 5.65], [3.762, -2.625, 6.917]], [0, 1, 0, 0, 2, 1]],
  ["sky", "m", [[3.956, -0.3, 7.805], [4.65, -0.3, 5.65], [3.762, -2.625, 6.917]], [0, 1, 2]],
  ["dome", "m", [[4.65, -0.3, 5.65], [3.762, -2.625, 6.917], [3.762, -2.625, 5.65]], [0, 1, 0, 0, 2, 1]],
  ["sky", "m", [[0, -2.745, 9.138], [0, -0.3, 9.75], [2.325, -1.737, 8.967]], [0, 1, 2]],
  ["dome", "m", [[3.956, -0.3, 7.805], [2.325, -1.737, 8.967], [2.325, 1.137, 8.967]], [0, 1, 2]],
  ["dome", "m", [[0, 2.145, 9.138], [2.325, 1.137, 8.967], [0, -0.3, 9.75]], [0, 1, 2]],
  ["sky", "m", [[2.325, -1.737, 8.967], [0, -0.3, 9.75], [2.325, 1.137, 8.967]], [0, 1, 2]],
  ["dome", "m", [[-2.445, -4.256, 5.65], [-3.762, -2.625, 6.917], [-1.437, -4.062, 7.7]], [0, 1, 2]],
  ["dome", "m", [[0, -2.745, 9.138], [-1.437, -4.062, 7.7], [-2.325, -1.737, 8.967]], [0, 1, 2]],
  ["sky", "m", [[-3.956, -0.3, 7.805], [-2.325, -1.737, 8.967], [-3.762, -2.625, 6.917]], [0, 1, 2]],
  ["sky", "m", [[-1.437, -4.062, 7.7], [-3.762, -2.625, 6.917], [-2.325, -1.737, 8.967]], [0, 1, 2]],
  ["sky", "m", [[3.956, -0.3, 7.805], [3.762, 2.025, 6.917], [4.65, -0.3, 5.65]], [0, 1, 2]],
  ["dome", "m", [[2.445, 3.656, 5.65], [3.762, 2.025, 5.65], [3.762, 2.025, 6.917]], [0, 1, 2, 0, 0, 1]],
  ["dome", "m", [[4.65, -0.3, 5.65], [3.762, 2.025, 5.65], [3.762, 2.025, 6.917]], [0, 1, 0, 0, 2, 1]],
  ["trim", "r", [-3.762, 2.025, 6.917], [-2.445, 3.656, 5.65], 0.069],
  ["trim", "r", [-1.437, 3.462, 7.7], [-3.762, 2.025, 6.917], 0.069],
  ["trim", "r", [-2.445, 3.656, 5.65], [-1.437, 3.462, 7.7], 0.069],
  ["trim", "r", [-2.325, 1.137, 8.967], [-3.956, -0.3, 7.805], 0.069],
  ["trim", "r", [-3.762, 2.025, 6.917], [-2.325, 1.137, 8.967], 0.069],
  ["trim", "r", [-3.956, -0.3, 7.805], [-3.762, 2.025, 6.917], 0.069],
  ["trim", "r", [-1.437, 3.462, 7.7], [0, 2.145, 9.138], 0.069],
  ["trim", "r", [-2.325, 1.137, 8.967], [-1.437, 3.462, 7.7], 0.069],
  ["trim", "r", [0, 2.145, 9.138], [-2.325, 1.137, 8.967], 0.069],
  ["trim", "r", [0, 4.35, 5.65], [-1.437, 3.462, 7.7], 0.069],
  ["trim", "r", [0, 4.35, 5.65], [-2.445, 3.656, 5.65], 0.069],
  ["trim", "r", [1.437, 3.462, 7.7], [0, 2.145, 9.138], 0.069],
  ["trim", "r", [-1.437, 3.462, 7.7], [1.437, 3.462, 7.7], 0.069],
  ["trim", "r", [0, 4.35, 5.65], [2.445, 3.656, 5.65], 0.069],
  ["trim", "r", [1.437, 3.462, 7.7], [0, 4.35, 5.65], 0.069],
  ["trim", "r", [2.445, 3.656, 5.65], [1.437, 3.462, 7.7], 0.069],
  ["trim", "r", [-2.445, 3.656, 5.65], [-3.762, 2.025, 5.65], 0.069],
  ["trim", "r", [-3.762, 2.025, 6.917], [-3.762, 2.025, 5.65], 0.069],
  ["trim", "r", [-4.65, -0.3, 5.65], [-3.762, 2.025, 6.917], 0.069],
  ["trim", "r", [-3.956, -0.3, 7.805], [-4.65, -0.3, 5.65], 0.069],
  ["trim", "r", [-3.762, 2.025, 5.65], [-4.65, -0.3, 5.65], 0.069],
  ["trim", "r", [3.762, 2.025, 6.917], [1.437, 3.462, 7.7], 0.069],
  ["trim", "r", [2.445, 3.656, 5.65], [3.762, 2.025, 6.917], 0.069],
  ["trim", "r", [2.325, 1.137, 8.967], [0, 2.145, 9.138], 0.069],
  ["trim", "r", [1.437, 3.462, 7.7], [2.325, 1.137, 8.967], 0.069],
  ["trim", "r", [3.762, 2.025, 6.917], [3.956, -0.3, 7.805], 0.069],
  ["trim", "r", [2.325, 1.137, 8.967], [3.762, 2.025, 6.917], 0.069],
  ["trim", "r", [3.956, -0.3, 7.805], [2.325, 1.137, 8.967], 0.069],
  ["trim", "r", [0, -0.3, 9.75], [-2.325, 1.137, 8.967], 0.069],
  ["trim", "r", [0, 2.145, 9.138], [0, -0.3, 9.75], 0.069],
  ["trim", "r", [-2.325, -1.737, 8.967], [-3.956, -0.3, 7.805], 0.069],
  ["trim", "r", [-2.325, 1.137, 8.967], [-2.325, -1.737, 8.967], 0.069],
  ["trim", "r", [0, -0.3, 9.75], [0, -2.745, 9.138], 0.069],
  ["trim", "r", [-2.325, -1.737, 8.967], [0, -0.3, 9.75], 0.069],
  ["trim", "r", [0, -2.745, 9.138], [-2.325, -1.737, 8.967], 0.069],
  ["trim", "r", [-3.762, -2.625, 6.917], [-4.65, -0.3, 5.65], 0.069],
  ["trim", "r", [-3.956, -0.3, 7.805], [-3.762, -2.625, 6.917], 0.069],
  ["trim", "r", [-3.762, -2.625, 6.917], [-2.445, -4.256, 5.65], 0.069],
  ["trim", "r", [-3.762, -2.625, 5.65], [-3.762, -2.625, 6.917], 0.069],
  ["trim", "r", [-3.762, -2.625, 5.65], [-2.445, -4.256, 5.65], 0.069],
  ["trim", "r", [-4.65, -0.3, 5.65], [-3.762, -2.625, 5.65], 0.069],
  ["trim", "r", [3.762, -2.625, 6.917], [2.445, -4.256, 5.65], 0.069],
  ["trim", "r", [1.437, -4.062, 7.7], [3.762, -2.625, 6.917], 0.069],
  ["trim", "r", [2.445, -4.256, 5.65], [1.437, -4.062, 7.7], 0.069],
  ["trim", "r", [2.325, -1.737, 8.967], [3.956, -0.3, 7.805], 0.069],
  ["trim", "r", [3.762, -2.625, 6.917], [2.325, -1.737, 8.967], 0.069],
  ["trim", "r", [3.956, -0.3, 7.805], [3.762, -2.625, 6.917], 0.069],
  ["trim", "r", [1.437, -4.062, 7.7], [0, -2.745, 9.138], 0.069],
  ["trim", "r", [2.325, -1.737, 8.967], [1.437, -4.062, 7.7], 0.069],
  ["trim", "r", [0, -2.745, 9.138], [2.325, -1.737, 8.967], 0.069],
  ["trim", "r", [0, -4.95, 5.65], [1.437, -4.062, 7.7], 0.069],
  ["trim", "r", [0, -4.95, 5.65], [2.445, -4.256, 5.65], 0.069],
  ["trim", "r", [-1.437, -4.062, 7.7], [0, -2.745, 9.138], 0.069],
  ["trim", "r", [1.437, -4.062, 7.7], [-1.437, -4.062, 7.7], 0.069],
  ["trim", "r", [0, -4.95, 5.65], [-2.445, -4.256, 5.65], 0.069],
  ["trim", "r", [-1.437, -4.062, 7.7], [0, -4.95, 5.65], 0.069],
  ["trim", "r", [-2.445, -4.256, 5.65], [-1.437, -4.062, 7.7], 0.069],
  ["trim", "r", [2.445, -4.256, 5.65], [3.762, -2.625, 5.65], 0.069],
  ["trim", "r", [3.762, -2.625, 6.917], [3.762, -2.625, 5.65], 0.069],
  ["trim", "r", [4.65, -0.3, 5.65], [3.762, -2.625, 6.917], 0.069],
  ["trim", "r", [3.956, -0.3, 7.805], [4.65, -0.3, 5.65], 0.069],
  ["trim", "r", [3.762, -2.625, 5.65], [4.65, -0.3, 5.65], 0.069],
  ["trim", "r", [0, -0.3, 9.75], [2.325, -1.737, 8.967], 0.069],
  ["trim", "r", [2.325, -1.737, 8.967], [2.325, 1.137, 8.967], 0.069],
  ["trim", "r", [2.325, 1.137, 8.967], [0, -0.3, 9.75], 0.069],
  ["trim", "r", [-3.762, -2.625, 6.917], [-1.437, -4.062, 7.7], 0.069],
  ["trim", "r", [-1.437, -4.062, 7.7], [-2.325, -1.737, 8.967], 0.069],
  ["trim", "r", [-2.325, -1.737, 8.967], [-3.762, -2.625, 6.917], 0.069],
  ["trim", "r", [3.762, 2.025, 6.917], [4.65, -0.3, 5.65], 0.069],
  ["trim", "r", [3.762, 2.025, 5.65], [3.762, 2.025, 6.917], 0.069],
  ["trim", "r", [3.762, 2.025, 5.65], [2.445, 3.656, 5.65], 0.069],
  ["trim", "r", [4.65, -0.3, 5.65], [3.762, 2.025, 5.65], 0.069],
  ["trim", "r", [4.65, -0.3, 5.65], [4.561, 0.607, 5.65], 0.1],
  ["trim", "r", [4.561, 0.607, 5.65], [4.296, 1.479, 5.65], 0.1],
  ["trim", "r", [4.296, 1.479, 5.65], [3.866, 2.283, 5.65], 0.1],
  ["trim", "r", [3.866, 2.283, 5.65], [3.288, 2.988, 5.65], 0.1],
  ["trim", "r", [3.288, 2.988, 5.65], [2.583, 3.566, 5.65], 0.1],
  ["trim", "r", [2.583, 3.566, 5.65], [1.779, 3.996, 5.65], 0.1],
  ["trim", "r", [1.779, 3.996, 5.65], [0.907, 4.261, 5.65], 0.1],
  ["trim", "r", [0.907, 4.261, 5.65], [0, 4.35, 5.65], 0.1],
  ["trim", "r", [0, 4.35, 5.65], [-0.907, 4.261, 5.65], 0.1],
  ["trim", "r", [-0.907, 4.261, 5.65], [-1.779, 3.996, 5.65], 0.1],
  ["trim", "r", [-1.779, 3.996, 5.65], [-2.583, 3.566, 5.65], 0.1],
  ["trim", "r", [-2.583, 3.566, 5.65], [-3.288, 2.988, 5.65], 0.1],
  ["trim", "r", [-3.288, 2.988, 5.65], [-3.866, 2.283, 5.65], 0.1],
  ["trim", "r", [-3.866, 2.283, 5.65], [-4.296, 1.479, 5.65], 0.1],
  ["trim", "r", [-4.296, 1.479, 5.65], [-4.561, 0.607, 5.65], 0.1],
  ["trim", "r", [-4.561, 0.607, 5.65], [-4.65, -0.3, 5.65], 0.1],
  ["trim", "r", [-4.65, -0.3, 5.65], [-4.561, -1.207, 5.65], 0.1],
  ["trim", "r", [-4.561, -1.207, 5.65], [-4.296, -2.079, 5.65], 0.1],
  ["trim", "r", [-4.296, -2.079, 5.65], [-3.866, -2.883, 5.65], 0.1],
  ["trim", "r", [-3.866, -2.883, 5.65], [-3.288, -3.588, 5.65], 0.1],
  ["trim", "r", [-3.288, -3.588, 5.65], [-2.583, -4.166, 5.65], 0.1],
  ["trim", "r", [-2.583, -4.166, 5.65], [-1.779, -4.596, 5.65], 0.1],
  ["trim", "r", [-1.779, -4.596, 5.65], [-0.907, -4.861, 5.65], 0.1],
  ["trim", "r", [-0.907, -4.861, 5.65], [0, -4.95, 5.65], 0.1],
  ["trim", "r", [0, -4.95, 5.65], [0.907, -4.861, 5.65], 0.1],
  ["trim", "r", [0.907, -4.861, 5.65], [1.779, -4.596, 5.65], 0.1],
  ["trim", "r", [1.779, -4.596, 5.65], [2.583, -4.166, 5.65], 0.1],
  ["trim", "r", [2.583, -4.166, 5.65], [3.288, -3.588, 5.65], 0.1],
  ["trim", "r", [3.288, -3.588, 5.65], [3.866, -2.883, 5.65], 0.1],
  ["trim", "r", [3.866, -2.883, 5.65], [4.296, -2.079, 5.65], 0.1],
  ["trim", "r", [4.296, -2.079, 5.65], [4.561, -1.207, 5.65], 0.1],
  ["trim", "r", [4.561, -1.207, 5.65], [4.65, -0.3, 5.65], 0.1],
  ["steel", "b", [-5, 2.5, 5.45], [1.3, 1.3, 0.2]],
  ["steel", "b", [-5, 2.5, 6.07], [1.05, 1.05, 1.15]],
  ["door", "b", [-5.32, 3.04, 6.05], [0.05, 0.06, 0.8]],
  ["door", "b", [-5.16, 3.04, 6.05], [0.05, 0.06, 0.8]],
  ["door", "b", [-5, 3.04, 6.05], [0.05, 0.06, 0.8]],
  ["door", "b", [-4.84, 3.04, 6.05], [0.05, 0.06, 0.8]],
  ["door", "b", [-4.68, 3.04, 6.05], [0.05, 0.06, 0.8]],
  ["steel", "b", [5, 2.5, 5.45], [1.3, 1.3, 0.2]],
  ["steel", "b", [5, 2.5, 6.07], [1.05, 1.05, 1.15]],
  ["door", "b", [4.68, 3.04, 6.05], [0.05, 0.06, 0.8]],
  ["door", "b", [4.84, 3.04, 6.05], [0.05, 0.06, 0.8]],
  ["door", "b", [5, 3.04, 6.05], [0.05, 0.06, 0.8]],
  ["door", "b", [5.16, 3.04, 6.05], [0.05, 0.06, 0.8]],
  ["door", "b", [5.32, 3.04, 6.05], [0.05, 0.06, 0.8]],
  ["door", "r", [-5.7, -3.8, 5.4], [-5.7, -3.8, 8.1], 0.045],
  ["door", "r", [-6, -3.8, 6.3], [-5.4, -3.8, 6.3], 0.035],
  ["door", "r", [-6, -3.8, 6.8], [-5.4, -3.8, 6.8], 0.035],
  ["door", "r", [-6, -3.8, 7.4], [-5.4, -3.8, 7.4], 0.035],
  ["blue", "b", [-4.08, 5.07, 2.7], [3.6, 0.14, 4.75]],
  ["blue", "b", [4.08, 5.07, 2.7], [3.6, 0.14, 4.75]],
  ["trim", "b", [-4.3, 5.16, 2.8], [1.35, 0.15, 2.2]],
  ["glass", "b", [-4.3, 5.25, 2.8], [1.1, 0.07, 2]],
  ["trim", "b", [-2.7, 5.16, 2.8], [1.35, 0.15, 2.2]],
  ["glass", "b", [-2.7, 5.25, 2.8], [1.1, 0.07, 2]],
  ["trim", "b", [2.7, 5.16, 2.8], [1.35, 0.15, 2.2]],
  ["glass", "b", [2.7, 5.25, 2.8], [1.1, 0.07, 2]],
  ["trim", "b", [4.3, 5.16, 2.8], [1.35, 0.15, 2.2]],
  ["glass", "b", [4.3, 5.25, 2.8], [1.1, 0.07, 2]],
  ["door", "b", [0, 5.23, 1.7], [1.9, 0.15, 2.8]],
  ["blue", "b", [0, 5.3, 3.32], [2.9, 0.25, 0.4]],
  ["wall", "b", [-1.1, 5.29, 1.7], [0.2, 0.35, 3]],
  ["wall", "b", [1.1, 5.29, 1.7], [0.2, 0.35, 3]],
  ["trim", "b", [0, 5.57, 0.25], [3, 0.32, 0.5]],
  ["trim", "b", [0, 5.84, 0.175], [3, 0.32, 0.35]],
  ["trim", "b", [0, 6.11, 0.1], [3, 0.32, 0.2]],
];

export function build(T) {
  const pi = Math.PI,
    V = T.Vector3,
    root = new T.Group();
  let seed = 942;
  function rand() {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  }
  function texture(fn, n = 512) {
    const c = new OffscreenCanvas(n, n);
    c.width = c.height = n;
    fn(c.getContext("2d"), n);
    const tex = new T.CanvasTexture(c);
    tex.colorSpace = T.SRGBColorSpace;
    tex.anisotropy = 4;
    return tex;
  }
  const mats = {};
  function finish(name, color, spacing = 0) {
    const map = texture((g, n) => {
      g.fillStyle = name === "blue" ? "#ffffff" : "#e4e4e4";
      g.fillRect(0, 0, n, n);
      for (let k = 0; k < 35000; k++) {
        const x = rand() * n,
          y = rand() * n;
        g.fillStyle = rand() < 0.5 ? "#180e0620" : "#ffffff34";
        g.fillRect(x, y, name === "wood" ? rand() * 50 : rand() * 4, rand() * 3);
      }
      for (let k = 0; k < 240; k++) {
        g.fillStyle = rand() < 0.6 ? "#4c2b1320" : "#ffffff21";
        g.fillRect(rand() * n, rand() * n, rand() * 5, rand() * 80);
      }
      g.globalAlpha = name === "blue" ? 0.16 : name === "roof" ? 0.77 : 0.49;
      // Soot, oxidized joints and rain-carried dirt beneath chipped edges.
      for (let i = 0; i < 55; i++) {
        const x = rand() * n,
          y = rand() * n,
          r = 12 + rand() * 110;
        const haze = g.createRadialGradient(x, y, 0, x, y, r);
        haze.addColorStop(0, i % 3 === 0 ? "#fffbe778" : "#26261e60");
        haze.addColorStop(1, "#42362400");
        g.fillStyle = haze;
        g.fillRect(x - r, y - r, r * 2, r * 2);
      }
      for (let i = 0; i < 52; i++) {
        const x = spacing ? Math.floor((rand() * n) / spacing) * spacing : rand() * n;
        const y = rand() * n;
        for (let k = 0; k < 35; k++) {
          const u = x + (rand() - 0.5) * 28,
            v = y + rand() * 24;
          g.fillStyle = k % 5 === 0 ? "#fff7d487" : k % 2 ? "#5029104d" : "#18161245";
          g.fillRect(u, v, rand() * 8, rand() * 8);
          if (k % 8 === 0) {
            g.fillStyle = "#49240b32";
            g.fillRect(u, v, 2 + rand() * 5, rand() * 100);
          }
        }
      }
      g.globalAlpha = 1;
      if (spacing)
        for (let j = 0; j < n; j += spacing) {
          const vert = name !== "wood" && name !== "door";
          g.save();
          if (vert) g.transform(0, 1, 1, 0, 0, 0);
          g.fillStyle = "#171615aa";
          g.fillRect(0, j, n, 5);
          g.fillStyle = "#fff";
          g.fillRect(0, j + 5, n, 3);
          for (let x of [16, 492]) {
            g.fillStyle = "#52483e";
            g.fillRect(x, j + 12, 6, 6);
          }
          g.restore();
        }
      const gr = g.createLinearGradient(0, 0, 0, n);
      gr.addColorStop(0, "#38271544");
      gr.addColorStop(0.08, "#0000");
      gr.addColorStop(0.8, "#0000");
      gr.addColorStop(1, "#301e1288");
      g.fillStyle = gr;
      g.fillRect(0, 0, n, n);
    });
    mats[name] = new T.MeshStandardMaterial({
      color,
      map,
      roughness: 0.72,
      bumpMap: map,
      bumpScale: 0.016,
    });
  }
  finish("roof", 0x81827b, 64);
  finish("wall", 0xbcb59e, 32);
  finish("steel", 0x9c9e99);
  finish("dark", 0x414344);
  finish("blue", 0x2885c9);
  finish("wood", 0xaf9071, 128);
  finish("door", 0x363737);
  finish("glass", 0x87a6aa);
  finish("gold", 0xc0a364);
  finish("trim", 0xd2cfbd);
  mats.lamp = new T.MeshBasicMaterial({ color: 0xd8ceac });
  const unit = new T.BoxGeometry();
  let layer = root;
  function mesh(geo, m, x, y, z, p = layer) {
    const o = new T.Mesh(geo, mats[m] || m);
    o.position.set(x, y, z);
    p.add(o);
    o.castShadow = o.receiveShadow = true;
    return o;
  }
  function box(x, y, z, w, h, d, m, p) {
    const o = mesh(unit, m, x, y, z, p);
    o.scale.set(w, h, d);
    return o;
  }
  function rod(a, b, r, m, p, rTop = r) {
    const v = new V(...b).sub(new V(...a)),
      mid = new V(...a).addScaledVector(v, 0.5);
    const o = mesh(new T.CylinderGeometry(rTop, r, v.length(), r > 0.25 ? 24 : 8), m, ...mid.toArray(), p);
    o.quaternion.setFromUnitVectors(new V(0, 1, 0), v.normalize());
    return o;
  }
  function post(x, z, y, h, r, m, p, rt) {
    return rod([x, y, z], [x, y + h, z], r, m, p, rt);
  }
  function combine(parent) {
    const batches = new Map();
    for (const o of parent.children.slice()) {
      if (!o.isMesh || o.material.transparent) continue;
      const mat = o.material;
      if (!batches.has(mat)) batches.set(mat, { position: [], normal: [], uv: [] });
      const batch = batches.get(mat);
      o.updateMatrix();
      const g = (o.geometry.index ? o.geometry.toNonIndexed() : o.geometry).applyMatrix4(o.matrix);
      for (const name in batch) batch[name].push(...g.attributes[name].array);
      parent.remove(o);
    }
    for (const [material, attrs] of batches) {
      const geometry = new T.BufferGeometry();
      for (const k in attrs) geometry.setAttribute(k, new T.Float32BufferAttribute(attrs[k], k === "uv" ? 2 : 3));
      mesh(geometry, material, 0, 0, 0, parent);
    }
  }

  finish("brick", 0xa67155);
  finish("olive", 0x787963);
  for (const m of Object.values(mats)) m.side = T.DoubleSide;

  function group() {
    const g = new T.Group();
    root.add(g);
    return g;
  }
  const panes = [],
    ball = group(),
    lights = group();
  function enclosure() {
    // Hollow brick shell. The only roof surface is the apron outside the skylight.
    for (const s of [-1, 1]) {
      box(s * 5.87, 2.7, 0, 0.26, 4.8, 10, "brick");
      box(0, 2.7, s * 4.91, 11.5, 4.8, 0.18, "brick");
      for (let i = -2; i <= 2; i++) {
        box(i * 2.2, 2.65, s * 4.76, 0.16, 4.7, 0.2, "steel");
        box(s * 5.65, 2.65, i * 2, 0.2, 4.7, 0.16, "steel");
      }
      box(0, 1.1, s * 4.72, 11.5, 0.25, 0.15, "trim");
      box(0, 4.14, s * 4.72, 11.5, 0.25, 0.15, "steel");
      for (let i = -1; i <= 1; i++) {
        box(3.1 * i, 3.8, s * 4.54, 1.96, 0.25, 0.31, "dark");
        box(3.1 * i, 3.73, s * 4.34, 1.71, 0.13, 0.12, "lamp");
      }
    }
    const slab = new T.Shape();
    slab.moveTo(-6.25, -5.25);
    slab.lineTo(-6.25, 5.25);
    slab.lineTo(6.25, 5.25);
    slab.lineTo(6.25, -5.25);
    slab.closePath();
    const hole = new T.Path();
    hole.absarc(0, 0.3, 4.48, 0, 2 * pi, false);
    slab.holes.push(hole);
    const geo = new T.ExtrudeGeometry(slab, { depth: 0.25, bevelEnabled: false, curveSegments: 24 });
    geo.rotateX(-pi / 2);
    mesh(geo, "roof", 0, 5.1, 0);
    for (let j = 0; j < 48; j++) {
      const a = (j * pi) / 24;
      box(4.59 * Math.sin(a), 5.48, 4.59 * Math.cos(a) - 0.3, 0.63, 0.33, 0.24, "steel").rotation.y = a;
    }
  }
  function laboratory() {
    enclosure();
    const lab = group();
    lab.position.set(0, -5.35, -1.29);
    lab.add(ball);
    layer = lab;

    const floor = texture((g) => {
      g.fillStyle = "#545953";
      g.fillRect(0, 0, 512, 512);
      for (let i = 0; i < 12; i++)
        for (let j = 0; j < 12; j++) {
          g.fillStyle = (i + j) % 2 ? "#747369" : "#a89e86";
          g.fillRect((i * 512) / 12, (j * 512) / 12, 41, 41);
        }
    });
    mats.tile = new T.MeshStandardMaterial({ map: floor });
    box(0, 5.67, 1.29, 11.55, 0.04, 9.61, "tile");
    mats.mint = new T.MeshBasicMaterial({ color: 0x88eebc });
    mats.amber = new T.MeshBasicMaterial({ color: 0xffbc54 });
    mats.copper = new T.MeshStandardMaterial({ color: 0xb86839 });
    // Twin instrument benches, analogue scopes, sample racks and stools.
    for (const s of [-1, 1]) {
      const x = 2.79 * s;
      box(x, 6.13, -0.25, 1.19, 0.9, 3.76, "wood");
      box(x, 6.62, -0.25, 1.36, 0.14, 3.89, "trim");
      box(x, 7.04, -1.32, 0.98, 0.7, 1.14, "olive");
      box(x, 7.42, -1.32, 0.76, 0.085, 0.92, "dark");
      post(x, -1.46, 7.47, 0.04, 0.27, "mint");
      for (let i = -1; i <= 1; i++) post(x + i * 0.23, -1.04, 7.47, 0.07, 0.063, "lamp");
      box(x, 6.76, 1.04, 0.86, 0.14, 0.96, "wood");
      for (const dx of [-0.21, 0.21])
        for (const z of [0.79, 1.29]) {
          post(x + dx, z, 6.84, 0.41, 0.15, dx * s > 0 ? "amber" : "mint");
          post(x + dx, z, 7.25, 0.18, 0.084, "trim");
        }
      box(x, 6.705, -0.18, 0.86, 0.02, 0.59, "lamp").rotation.y = 0.25 * s;
      post(1.64 * s, 0.65, 5.71, 0.64, 0.085, "dark");
      post(1.64 * s, 0.65, 6.35, 0.15, 0.38, "brick");
      // Ceramic insulators and copper induction coils.
      post(s * 1.15, -2.96, 5.7, 0.26, 0.53, "dark");
      post(s * 1.15, -2.96, 5.96, 1.15, 0.28, "trim");
      for (let j = 0; j < 4; j++) post(s * 1.15, -2.96, 6.02 + j * 0.25, 0.16, 0.39, "copper");
      post(s * 1.15, -2.96, 7.1, 0.18, 0.27, "gold");
    }
    box(0, 6.15, 2.66, 3.28, 0.9, 1.15, "olive");
    box(0, 6.64, 2.66, 3.46, 0.1, 1.22, "dark");
    for (let i = -2; i <= 2; i++) {
      post(i * 0.6, 2.46, 6.7, 0.07, 0.21, "lamp");
      box(i * 0.6, 6.8, 2.46, 0.032, 0.035, 0.33, "door").rotation.y = i * 0.63;
      box(i * 0.6, 6.73, 2.99, 0.29, 0.08, 0.14, i % 2 ? "mint" : "amber");
    }
    post(0, -0.3, 5.7, 0.22, 1.22, "dark");
    post(0, -0.3, 5.92, 0.16, 1.07, "gold");
    post(0, -0.3, 6.08, 0.94, 0.48, "steel");
    post(0, -0.3, 7.02, 0.16, 0.82, "dark");
    ball.position.set(0, 7.98, -0.3);
    // Independent seed keeps the mirror facets stable across texture changes.
    seed = 736202149;
    const globe = new T.IcosahedronGeometry(0.87, 1);
    const tint = [];
    for (let j = 0; j < globe.attributes.position.count; j += 3) {
      const v = 0.28 + rand() * 0.72;
      for (let k = 0; k < 3; k++) tint.push(v * 0.85, v * 0.96, v);
    }
    globe.setAttribute("color", new T.Float32BufferAttribute(tint, 3));
    const mirror = new T.MeshBasicMaterial({ color: 0xb4c3c7, vertexColors: true });
    mesh(globe, mirror, 0, 0, 0, ball);
    combine(lab);
    layer = root;
    // Independent floor projectors sweep up past the benches to the glass.
    const beams = [];
    for (let j = 0; j < 4; j++) {
      const x = (j % 2 ? 1 : -1) * 3.83,
        z = j < 2 ? -3.1 : 1.48;
      post(x, z, 0.33, 1.34, 0.16, "dark");
      post(x, z, 1.65, 0.29, 0.41, "gold");
      const pivot = new T.Group();
      pivot.position.set(x, 1.93, z);
      lights.add(pivot);
      const glow = new T.MeshBasicMaterial({ transparent: true, opacity: 0.39, depthWrite: false, blending: T.AdditiveBlending });
      const core = new T.MeshBasicMaterial({ transparent: true, opacity: 0.74, depthWrite: false, blending: T.AdditiveBlending });
      rod([0, 0, 0], [0, 6.05, 0], 0.09, glow, pivot, 1.13);
      rod([0, 0, 0], [0, 5.98, 0], 0.045, core, pivot, 0.21);
      beams.push({ pivot, x, z, glow, core });
    }
    const direction = new V(),
      axis = new V(0, 1, 0);
    return (time, e) => {
      // Research is the only production action at this building.
      const active = e?.prodProgress > 0 && e.prodProgress < 1 && !e.prodWaiting;
      lights.visible = active;
      ball.rotation.y = active ? time * 2.1 : 0;
      for (const { material, idle } of panes) material.color.copy(idle);
      if (!active) return;
      for (const [i, b] of beams.entries()) {
        const a = time * (i % 2 ? -1 : 1) * (1.68 + 0.21 * i) + i * 1.77;
        const x = 2.72 * Math.cos(a),
          z = 2.72 * Math.sin(a) - 0.3;
        direction.set(x - b.x, 6.15, z - b.z);
        b.pivot.scale.y = direction.length() / 6.05;
        b.pivot.quaternion.setFromUnitVectors(axis, direction.normalize());
        const pulse = Math.pow(0.5 + 0.5 * Math.sin(time * 6.3 + i * 1.57), 3);
        const hue = (time * 0.105 + i * 0.25) % 1;
        b.glow.color.setHSL(hue, 1, 0.51).multiplyScalar(0.18 + 1.6 * pulse);
        b.core.color.setHSL(hue, 0.84, 0.73).multiplyScalar(0.18 + pulse);
        for (const pane of panes) {
          const d = (pane.x - x) ** 2 + (pane.z - z) ** 2;
          pane.material.color.lerp(b.glow.color, Math.exp(-d / 6) * (0.36 + 0.6 * pulse));
        }
      }
    };
  }
  const animateLab = laboratory();
  const rotors = [];
  const xyz = ([x, z, y]) => [x, y, z];
  for (const [m, type, a, b, c] of parts) {
    if (type === "b") {
      box(...xyz(a), ...xyz(b), m);
    } else if (type === "r") {
      rod(xyz(a), xyz(b), c, m);
    } else {
      const g = new T.BufferGeometry();
      g.setAttribute("position", new T.Float32BufferAttribute(a.flatMap(xyz), 3));
      g.setIndex(b);
      const material = new T.MeshBasicMaterial({
        color: m === "sky" ? 0xc0efff : 0x28759d,
        transparent: true,
        opacity: m === "sky" ? 0.32 : 0.15,
        depthWrite: false,
        side: T.DoubleSide,
      });
      material.forceSinglePass = true;
      const x = a.reduce((v, p) => v + p[0], 0),
        z = a.reduce((v, p) => v + p[1] + 0.3, 0);
      panes.push({ material, idle: material.color.clone(), x: x / a.length, z: z / a.length - 0.3 });
      mesh(g, material, 0, 0, 0, root);
    }
  }
  function fan(x, y, z, r) {
    const rotor = group();
    rotor.position.set(x, y, z);
    rotors.push(rotor);
    post(x, z, y - 0.1, 0.08, r, "door");
    for (let i = 0; i < 5; i++) {
      const angle = (i * 2 * pi) / 5;
      box(Math.cos(angle) * r * 0.45, 0, Math.sin(angle) * r * 0.45, r * 0.8, 0.04, r * 0.31, "trim", rotor).rotation.y = -angle;
    }
    post(x, z, y, 0.085, r * 0.2, "gold");
    for (let j = -2; j <= 2; j++) box(x + j * r * 0.32, y + 0.09, z, 0.032, 0.036, r * 2 * Math.sqrt(1 - (j * 0.32) ** 2), "dark");
  }
  function litBay(x, y, z) {
    box(x, y, z, 1.55, 0.16, 0.45, "dark");
    box(x, y - 0.095, z, 1.42, 0.067, 0.4, "lamp");
  }
  for (const s of [-1, 1]) {
    fan(s * 5, 6.744, 2.5, 0.511);
    box(s * 6.19, 5.415, 0, 0.163, 0.16, 10.55, "steel");
    box(0, 5.415, s * 5.2, 12.5, 0.16, 0.16, "steel");
    box(s * 5.97, 2.59, 5.1, 0.29, 4.96, 0.33, "wall");
    box(s * 6.02, 3.98, 0, 0.14, 0.65, 9.97, "blue");
    box(s * 4.1, 0.61, 5.15, 3.62, 0.66, 0.26, "wall");
    box(s * 4.1, 4.74, 5.15, 3.62, 0.14, 0.26, "trim");
    for (const a of [2.7, 4.3]) {
      box(s * a, 2.84, 5.31, 0.045, 2.05, 0.064, "dark");
      box(s * a, 3.17, 5.31, 1.14, 0.072, 0.064, "dark");
      box(s * a, 1.68, 5.33, 1.42, 0.13, 0.26, "trim");
    }
    for (let j = 0; j < 6; j++) box(s * (0.31 + j * 1.08), 5.445, 5.2, 0.09, 0.2, 0.24, "dark");
    for (let j = 0; j < 3; j++) box(0, 0.415 - j * 0.073, 5.7 + j * 0.27, 3.08, 0.064, 0.1, "trim");
  }
  box(0, 3.56, 5.62, 3.07, 0.117, 1.12, "roof");
  box(0, 3.39, 6.13, 3.07, 0.28, 0.125, "blue");
  litBay(0, 3.1, 5.54);
  box(-5.7, 5.43, -3.8, 0.65, 0.27, 0.65, "dark");
  for (const g of [root, ...rotors]) combine(g);
  root.scale.setScalar(7.8);
  return {
    root,
    update(time, color, entity) {
      animateLab(time, entity);
      mats.blue.color.setHex(color);
      for (const rotor of rotors) rotor.rotation.y = time * 3.6;
    },
  };
}
