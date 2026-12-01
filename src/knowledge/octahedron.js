const vertices = [[0, 1, 0], [0, -1, 0], [1, 0, 0], [0, 0, 1], [-1, 0, 0], [0, 0, -1]];
const faces = [[0, 2, 3], [0, 3, 4], [0, 4, 5], [0, 5, 2], [1, 3, 2], [1, 4, 3], [1, 5, 4], [1, 2, 5]];

export function paintOctahedron(context, phase) {
  if (!context) return;
  const { width, height } = context.canvas;
  context.clearRect(0, 0, width, height);
  const spin = 0.62 + phase * 0.21;
  const tilt = 0.27;
  const radius = Math.min(width, height) * 0.40;
  const points = vertices.map(([x, y, z]) => {
    const left = Math.cos(spin) * x - Math.sin(spin) * z;
    const depth = Math.sin(spin) * x + Math.cos(spin) * z;
    const up = Math.cos(tilt) * y - Math.sin(tilt) * depth;
    const forward = Math.sin(tilt) * y + Math.cos(tilt) * depth;
    return [width / 2 + left * radius, height / 2 - up * radius, forward];
  });
  const projected = faces.map(face => face.map(index => points[index]));
  projected.sort((a, b) => a.reduce((sum, point) => sum + point[2], 0) -
    b.reduce((sum, point) => sum + point[2], 0));
  for (const [a, b, c] of projected) {
    const depth = Math.max(0, (a[2] + b[2] + c[2]) / 3);
    const gradient = context.createLinearGradient(a[0], a[1], c[0], c[1]);
    gradient.addColorStop(0, `rgba(253,225,166,${0.23 + depth * 0.78})`);
    gradient.addColorStop(0.48, 'rgba(239,178,69,0.37)');
    gradient.addColorStop(1, 'rgba(132,77,24,0.13)');
    context.beginPath();
    context.moveTo(a[0], a[1]);
    context.lineTo(b[0], b[1]);
    context.lineTo(c[0], c[1]);
    context.closePath();
    context.fillStyle = gradient;
    context.fill();
    context.strokeStyle = `rgba(244,215,147,${0.48 + depth * 0.92})`;
    context.lineWidth = width / 170;
    context.stroke();
  }
}
