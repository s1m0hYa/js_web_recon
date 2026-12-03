export function graphCamera(stage, world, onZoom) {
  let layout = null, scale = 1, cx = 0, cy = 0, drag = null;
  const dims = () => [stage.clientWidth, stage.clientHeight];

  function paint() {
    const [w, h] = dims();
    if (!w || !h) return;
    stage.setAttribute("viewBox", `0 0 ${w} ${h}`);
    world.setAttribute("transform", `translate(${w / 2 - cx * scale} ${h / 2 - cy * scale}) scale(${scale})`);
    onZoom(Math.round(scale * 100));
  }
  function fit() {
    const [w, h] = dims();
    if (!layout || !w || !h) return;
    scale = Math.max(0.04, Math.min(1.65, (w - 24) / layout.width, (h - 60) / (layout.height + 26)));
    cx = layout.width / 2;
    cy = layout.height / 2;
    paint();
  }
  function zoom(factor, px, py) {
    const [w, h] = dims();
    const old = scale;
    scale = Math.max(0.04, Math.min(5, scale * factor));
    cx += ((px ?? w / 2) - w / 2) * (1 / old - 1 / scale);
    cy += ((py ?? h / 2) - h / 2) * (1 / old - 1 / scale);
    paint();
  }
  stage.addEventListener("wheel", event => {
    if (!layout) return;
    event.preventDefault();
    const b = stage.getBoundingClientRect();
    zoom(Math.exp(-Math.sign(event.deltaY) * 0.15), event.clientX - b.left, event.clientY - b.top);
  }, { passive: false });
  stage.addEventListener("pointerdown", event => {
    if (!layout || event.button !== 0 || event.target.closest("[data-select]")) return;
    drag = { id: event.pointerId, x: event.clientX, y: event.clientY, cx, cy };
    stage.setPointerCapture(event.pointerId);
    stage.classList.add("panning");
  });
  stage.addEventListener("pointermove", event => {
    if (drag?.id !== event.pointerId) return;
    cx = drag.cx - (event.clientX - drag.x) / scale;
    cy = drag.cy - (event.clientY - drag.y) / scale;
    paint();
  });
  stage.addEventListener("lostpointercapture", () => { drag = null; stage.classList.remove("panning"); });
  stage.addEventListener("keydown", event => {
    if (event.target !== stage) return;
    const move = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[event.key];
    if (!move) return;
    event.preventDefault();
    cx += move[0] * 40 / scale;
    cy += move[1] * 40 / scale;
    paint();
  });
  new ResizeObserver(() => fit()).observe(stage);
  return {
    fit, zoom,
    update(next, refit) { layout = next; if (refit) fit(); else paint(); },
    focus(id) {
      const point = layout?.points.get(id);
      if (point) { cx = point.x; cy = point.y; scale = Math.max(0.86, scale); paint(); }
    }
  };
}
