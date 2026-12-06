const goldenAngle = Math.PI * (3 - Math.sqrt(5));

function toWorld(x, y, z, { yaw, pitch }) {
  const forward = Math.cos(pitch) * z - Math.sin(pitch) * y;
  return {
    x: Math.cos(yaw) * x - Math.sin(yaw) * forward,
    y: Math.sin(pitch) * z + Math.cos(pitch) * y,
    z: Math.sin(yaw) * x + Math.cos(yaw) * forward,
  };
}

function sphereDirection(index, count, phase) {
  const y = 1 - 2 * (index + .5) / count;
  const ring = Math.sqrt(1 - y * y);
  const angle = index * goldenAngle + phase;
  return { x: ring * Math.cos(angle), y, z: ring * Math.sin(angle) };
}

function orbitCluster(group, index, total, points, orientation) {
  const direction = total === 2
    ? { x: index === 0 ? -.91 : .91, y: index === 0 ? -.23 : .23, z: index === 0 ? .35 : -.35 }
    : sphereDirection(index, total, .7);
  const centerRadius = total === 1 ? 0 : total === 2 ? 238 : 265;
  const x = direction.x * centerRadius, y = direction.y * centerRadius, z = direction.z * centerRadius;
  points.set(group.center.id, toWorld(x, y, z, orientation));
  group.documents.forEach((node, i, documents) => {
    const direction = sphereDirection(i, documents.length, index * .83 + .37);
    const outerRadius = total === 1 ? 290 : group.center.category === 'hot' ? 158 : 139;
    const shell = i % 5 === 2 ? .72 : .94 + (i % 4) * .025;
    points.set(node.id, toWorld(
      x + direction.x * outerRadius * shell,
      y + direction.y * outerRadius * shell,
      z + direction.z * outerRadius * shell,
      orientation,
    ));
  });
}

export function searchClusterLayout(nodes, ids, orientation) {
  const groups = new Map(ids.map(id => [id, { documents: [] }]));
  for (const node of nodes) {
    const group = groups.get(node.category);
    if (node.type === 'category') group.center = node;
    else if (node.type === 'document') group.documents.push(node);
  }
  const points = new Map();
  [...groups.values()].forEach((group, index) => orbitCluster(group, index, groups.size, points, orientation));
  return points;
}

export function domeSearchLayout(nodes, documents, ids, orientation) {
  const centers = new Map(ids.map((id, index) => {
    const angle = 2 * Math.PI * index / ids.length - (ids.length === 2 ? Math.PI / 10 : Math.PI / 2);
    return [id, {
      x: Math.cos(angle) * (ids.length === 2 ? 278 : 355),
      y: Math.sin(angle) * 240,
      depth: index % 2 ? 315 : 370,
    }];
  }));
  const points = new Map();
  const counts = new Map();
  for (const node of nodes) {
    const center = centers.get(node.category);
    if (!center) continue;
    let { x, y, depth } = center;
    if (node.type === 'document') {
      const index = counts.get(node.category) ?? 0;
      counts.set(node.category, index + 1);
      const angle = index * goldenAngle;
      const radius = (node.category === 'hot' ? 122 : 108) + 29 * Math.sqrt(index);
      x += Math.cos(angle) * radius;
      y += Math.sin(angle) * radius * .88;
      depth += Math.cos(angle * 1.7) * 105 + (documents.get(node.documentId)?.createdAt % 3 || 0) * 24;
    }
    points.set(node.id, toWorld(x, y, depth, orientation));
  }
  return points;
}
