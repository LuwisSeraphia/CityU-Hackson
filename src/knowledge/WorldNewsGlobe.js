import coastline from './assets/world-coastlines.json' with { type: 'json' };
import { worldNewsRegions } from './worldNewsRegions.js';

const radians = Math.PI / 180;
const clamp = (n, min, max) => Math.max(min, Math.min(n, max));
const vector = ([longitude, latitude]) => {
  const lon = longitude * radians, lat = latitude * radians, ring = Math.cos(lat);
  return [ring * Math.cos(lon), Math.sin(lat), ring * Math.sin(lon)];
};
const coasts = coastline.lines.map(line => line.map(vector));
const grid = [
  ...Array.from({ length: 12 }, (_, i) => Array.from({ length: 37 }, (_, j) => vector([i * 30, j * 5 - 90]))),
  ...[-60, -30, 0, 30, 60].map(lat => Array.from({ length: 73 }, (_, i) => vector([i * 5, lat]))),
];

// RSS is grouped by region. Space the stars around that region's anchor on the globe.
function articlePosition(region, index, count) {
  const angle = index * Math.PI * (3 - Math.sqrt(5));
  const distance = (7 + 13 * Math.sqrt((index + .5) / count)) * radians;
  const lat = region.latitude * radians;
  const nextLat = Math.asin(Math.sin(lat) * Math.cos(distance) + Math.cos(lat) * Math.sin(distance) * Math.cos(angle));
  const nextLon = region.longitude * radians + Math.atan2(
    Math.sin(angle) * Math.sin(distance) * Math.cos(lat),
    Math.cos(distance) - Math.sin(lat) * Math.sin(nextLat),
  );
  return vector([nextLon / radians, nextLat / radians]).map(value => value * 1.045);
}

export function mountNewsGlobe(stage, { selectRegion, selectArticle }) {
  const canvas = stage.querySelector('canvas');
  const context = canvas.getContext('2d');
  const layer = stage.querySelector('[data-news-marker-layer]');
  const tooltip = stage.querySelector('[data-news-tooltip]');
  let articles = [];
  let preview = null;
  const markers = worldNewsRegions.map(region => ({
    point: vector([region.longitude, region.latitude]),
    element: stage.querySelector('[data-news-marker="' + region.id + '"]'),
    region,
  }));
  let longitude = 82, latitude = 26, zoom = 1, drag;

  function paint() {
    const width = stage.clientWidth, height = stage.clientHeight;
    if (!width || !height) return;
    const pixelRatio = Math.min(2, devicePixelRatio || 1);
    if (canvas.width !== Math.round(width * pixelRatio) || canvas.height !== Math.round(height * pixelRatio)) {
      canvas.width = Math.round(width * pixelRatio);
      canvas.height = Math.round(height * pixelRatio);
    }
    const radius = Math.min(width, height) * .415 * zoom;
    const centerX = width / 2, centerY = height / 2;
    const sinLon = Math.sin(longitude * radians), cosLon = Math.cos(longitude * radians);
    const sinLat = Math.sin(latitude * radians), cosLat = Math.cos(latitude * radians);
    function project([x, y, z]) {
      const forward = cosLon * x + sinLon * z;
      return {
        x: centerX + radius * (cosLon * z - sinLon * x),
        y: centerY + radius * (sinLat * forward - cosLat * y),
        depth: cosLat * forward + sinLat * y,
      };
    }
    function stroke(paths, color, lineWidth) {
      context.beginPath();
      for (const path of paths) {
        let a = project(path[0]);
        for (let index = 1; index < path.length; index++) {
          const b = project(path[index]);
          if (a.depth >= 0 && b.depth >= 0) {
            context.moveTo(a.x, a.y);
            context.lineTo(b.x, b.y);
          } else if ((a.depth >= 0) !== (b.depth >= 0)) {
            const t = a.depth / (a.depth - b.depth);
            const visible = a.depth >= 0 ? a : b;
            context.moveTo(visible.x, visible.y);
            context.lineTo(a.x + t * (b.x - a.x), a.y + t * (b.y - a.y));
          }
          a = b;
        }
      }
      context.strokeStyle = color;
      context.lineWidth = lineWidth;
      context.stroke();
    }
    context.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
    context.clearRect(0, 0, width, height);
    context.beginPath();
    context.arc(centerX, centerY, radius, 0, Math.PI * 2);
    const ocean = context.createRadialGradient(centerX - radius * .28, centerY - radius * .35, 0, centerX, centerY, radius);
    ocean.addColorStop(0, '#28454d');
    ocean.addColorStop(.75, '#172c35');
    ocean.addColorStop(1, '#0f1e27');
    context.fillStyle = ocean;
    context.fill();
    context.strokeStyle = '#bfab7f69';
    context.stroke();
    stroke(grid, '#96bac225', .75);
    stroke(coasts, '#b8ccc5af', 1);
    for (const marker of markers) positionMarker(marker);
    for (const marker of articles) positionMarker(marker);
    tooltip.hidden = !preview || preview.element.hidden;
    if (!tooltip.hidden) {
      const { x, y } = preview;
      tooltip.style.left = clamp(x - tooltip.offsetWidth / 2, 8, Math.max(8, width - tooltip.offsetWidth - 8)) + 'px';
      tooltip.style.top = (y - tooltip.offsetHeight > 22 ? y - tooltip.offsetHeight - 13 : y + 13) + 'px';
    }

    function positionMarker(marker) {
      const { x, y, depth } = project(marker.point);
      Object.assign(marker, { x, y });
      marker.element.hidden = depth < .08 || x < 14 || x > width - 14 || y < 14 || y > height - 14;
      marker.element.style.left = x + 'px';
      marker.element.style.top = y + 'px';
    }
  }

  function setArticles(grouped) {
    const active = articles.find(marker => marker.element === document.activeElement);
    preview = null;
    articles = worldNewsRegions.flatMap(region => {
      const feed = grouped[region.id];
      if (!Array.isArray(feed)) return [];
      return feed.map((article, index) => {
        const element = document.createElement('button');
        element.type = 'button';
        element.hidden = true;
        element.className = 'world-news-star';
        element.dataset.newsArticleMarker = region.id;
        element.setAttribute('aria-label', article.title);
        const marker = { element, point: articlePosition(region, index, feed.length), region, article };
        const showTitle = () => {
          preview = marker;
          tooltip.textContent = article.title;
          paint();
        };
        const hideTitle = () => {
          if (preview !== marker) return;
          preview = null;
          tooltip.hidden = true;
        };
        element.onpointerenter = showTitle;
        element.onpointerleave = hideTitle;
        element.onfocus = showTitle;
        element.onblur = hideTitle;
        element.onclick = () => {
          hideTitle();
          selectArticle(region.id, article.url);
        };
        return marker;
      });
    });
    layer.replaceChildren(...articles.map(marker => marker.element));
    paint();
    if (active) articles.find(marker => marker.region === active.region && marker.article.url === active.article.url)
      ?.element.focus({ preventScroll: true });
  }

  function setSelection(regionId, articleUrl) {
    for (const { region, article, element } of articles) {
      const active = region.id === regionId;
      element.classList.toggle('is-active-region', active);
      element.setAttribute('aria-pressed', String(active && article.url === articleUrl));
    }
  }

  for (const { element, region } of markers) element.onclick = () => selectRegion(region.id);
  stage.onpointerdown = event => {
    if (event.button !== 0 || event.target.closest('button')) return;
    drag = { x: event.clientX, y: event.clientY, id: event.pointerId };
    stage.setPointerCapture(event.pointerId);
  };
  stage.onpointermove = event => {
    if (drag?.id !== event.pointerId) return;
    longitude -= (event.clientX - drag.x) * .36;
    latitude = clamp(latitude + (event.clientY - drag.y) * .36, -80, 80);
    Object.assign(drag, { x: event.clientX, y: event.clientY });
    paint();
  };
  stage.onlostpointercapture = () => { drag = null; };
  canvas.onkeydown = event => {
    if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(event.key)) return;
    event.preventDefault();
    if (event.key === 'ArrowLeft') longitude -= 12;
    if (event.key === 'ArrowRight') longitude += 12;
    if (event.key === 'ArrowUp') latitude = clamp(latitude + 12, -80, 80);
    if (event.key === 'ArrowDown') latitude = clamp(latitude - 12, -80, 80);
    paint();
  };
  stage.querySelectorAll('[data-news-zoom]').forEach(button => button.onclick = () => {
    zoom = clamp(zoom * Number(button.dataset.newsZoom), .72, 1.45);
    paint();
  });
  function focus(region) {
    longitude = region?.longitude ?? 82;
    latitude = region?.latitude ?? 26;
    zoom = 1;
    paint();
  }
  stage.querySelector('[data-news-reset]').onclick = () => focus();
  const observer = new ResizeObserver(paint);
  observer.observe(stage);
  paint();
  return { focus, setArticles, setSelection, dispose: () => observer.disconnect() };
}
