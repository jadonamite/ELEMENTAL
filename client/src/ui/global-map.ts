import {
  FIRST_SHRINE,
  LEGACY_SINDR_ORIGIN,
  SHRINES,
  litShrines,
  shrineAt,
} from '../../../shared/src/index.js';
import type { ShrineState } from '../shrine-state.js';
import type { LandImage } from '../world/land-map.js';
import { paintNationMap } from './nation-map.js';
import { ZONE_NATION, isWorldZone, type WorldNation } from '../../../shared/src/world/atlas/world.js';
import { REGION_FRAMES, WORLD_SPAN, regionPlaces, worldMapMarkup, worldPercent, zonePointToWorld } from './world-map.js';
import type { WaypointDropTarget } from '../story/waypoint-marker.js';
export type MapRegion = 'IGNIS' | 'AQUES' | 'TERRA' | 'AURA' | 'CHROMARA';

export interface GlobalMapOptions {
  inTown: boolean;
  /** The zone the player stands in ('sindr', 'chromara', 'varda' ...), to place them on the world map. */
  zone?: string | undefined;
  navigateToSindr: () => void;
  shrineState?: ShrineState | undefined;
  getPlayerPosition?: (() => { x: number; y: number; z: number }) | undefined;
  /** Which way the hero faces: forward is (sin, cos) on x and z. */
  getPlayerFacing?: (() => number) | undefined;
  /** The nation's baked ground, once the game has made it. */
  getLandImage?: (() => LandImage | null) | undefined;
  getDropTarget?: (() => WaypointDropTarget | null) | undefined;
  travel?: ((shrineId: string) => void | string | Promise<void | string>) | undefined;
  onNotice?: ((text: string) => void) | undefined;
  close?: (() => void) | undefined;
}

/** Closest zoom: the whole world fits at 1x; at 14x a laptop-sized map shows a town and its roads. */
const MAX_ZOOM = 14;

const REGIONS: ReadonlyArray<{ id: MapRegion; name: string; subtitle: string; detail: string }> = [
  { id: 'CHROMARA', name: 'CHROMARA', subtitle: 'The Lord’s capital', detail: 'The capital at the heart of the world. The Edict Quarter, the market, the treasury and the Arena stand inside three rings of canals and wards, and the Hollow lies under the south gate. Four bridges carry the march roads over the straits to the nations.' },
  { id: 'IGNIS', name: 'IGNIS', subtitle: 'The forge nation', detail: 'Ash, pine and lava under the Forge Mountain, from the East Border Fort on the strait to Salt Quay on the open sea. Light a shrine to wake there after a fall, and travel between the ones you have lit.' },
  { id: 'AQUES', name: 'AQUES', subtitle: 'The river nation', detail: 'The Azure and the Tilt wind through water meadows and meres to Varda and the sea at Saltmere. The Delta Road crosses the south strait from the capital to Weir Station.' },
  { id: 'TERRA', name: 'TERRA', subtitle: 'The ochre nation', detail: 'Mesas and canyons cut by the Ochre Rift, with Halda under the Lord’s Bastion. The West March Road crosses the strait from the capital to the Bastion.' },
  { id: 'AURA', name: 'AURA', subtitle: 'The high nation', detail: 'A plateau over the North March cliffs, climbing north to the snows. Naust stands on the cliff edge facing the capital, with the Lord’s Spire above it.' },
];

/** The region a zone lies in, or none outside the world (the arena, the menus). */
const regionOfZone = (zone: string | undefined): MapRegion | null => (zone && isWorldZone(zone) ? ZONE_NATION[zone] as WorldNation : null);

export function globalMapMarkup(inTown: boolean, zone?: string): string {
  const current = regionOfZone(zone ?? (inTown ? 'sindr' : undefined)) ?? '';
  return `
    <section class="atlas-screen" aria-label="World map">
      <div class="atlas-map" role="group" aria-label="Map of the world to scale">
        <div class="atlas-layer">${worldMapMarkup()}</div>
        <div class="atlas-zoom" role="group" aria-label="Map zoom controls">
          <button type="button" class="atlas-zoom-out" aria-label="Zoom out">−</button>
          <output class="atlas-zoom-level" aria-live="polite">100%</output>
          <button type="button" class="atlas-zoom-in" aria-label="Zoom in">+</button>
          <button type="button" class="atlas-zoom-reset">Reset</button>
        </div>
        <div class="atlas-scale" aria-hidden="true"><i></i><span></span></div>
      </div>
      <aside class="atlas-detail" aria-live="polite">
        <div class="atlas-nations" role="group" aria-label="Nations">
          ${REGIONS.map(region => `<button type="button" class="atlas-region${region.id === current ? ' is-current' : ''}" data-region="${region.id}" aria-pressed="${region.id === (current || 'CHROMARA')}">${region.name}</button>`).join('')}
        </div>
        <div class="atlas-detail-top"><span class="atlas-kicker">World atlas</span><span class="atlas-status"></span></div>
        <h2 class="atlas-title"></h2>
        <p class="atlas-description"></p>
        <div class="atlas-drop-wrap" hidden></div>
        <div class="atlas-places-wrap"><h3>Known places</h3><ul class="atlas-places"></ul></div>
        <div class="atlas-shrines-wrap">
          <h3>Shrines</h3>
          <ul class="atlas-shrines"></ul>
          <div class="atlas-travel-wrap" hidden>
            <div class="atlas-travel-header">Fast Travel</div>
            <p class="atlas-travel-error" hidden></p>
            <ul class="atlas-travel-list"></ul>
          </div>
          <p class="atlas-travel-hint"></p>
        </div>
        <button type="button" class="home-btn primary atlas-enter" hidden>Enter Sindr</button>
        <p class="atlas-travel-note">Coaches leave Sindr’s East Gate for Chromara and for each nation’s home town, and run back the same way. The roads on the map are the ways they take.</p>
      </aside>
    </section>`;
}

export function bindGlobalMap(
  root: ParentNode,
  inTownOrOptions: boolean | GlobalMapOptions,
  legacyNavigate?: () => void,
): { refresh: () => void } {
  const options: GlobalMapOptions = typeof inTownOrOptions === 'boolean'
    ? { inTown: inTownOrOptions, navigateToSindr: legacyNavigate ?? (() => {}) }
    : inTownOrOptions;
  const inTown = options.inTown;
  const navigateToSindr = options.navigateToSindr;

  const buttons = [...root.querySelectorAll<HTMLButtonElement>('.atlas-region')];
  const title = root.querySelector<HTMLElement>('.atlas-title');
  const description = root.querySelector<HTMLElement>('.atlas-description');
  const status = root.querySelector<HTMLElement>('.atlas-status');
  const places = root.querySelector<HTMLUListElement>('.atlas-places');
  const dropWrap = root.querySelector<HTMLElement>('.atlas-drop-wrap');
  const shrinesWrap = root.querySelector<HTMLElement>('.atlas-shrines-wrap');
  const shrinesList = root.querySelector<HTMLUListElement>('.atlas-shrines');
  const travelWrap = root.querySelector<HTMLElement>('.atlas-travel-wrap');
  const travelHeader = root.querySelector<HTMLElement>('.atlas-travel-header');
  const travelError = root.querySelector<HTMLElement>('.atlas-travel-error');
  const travelList = root.querySelector<HTMLUListElement>('.atlas-travel-list');
  const travelHint = root.querySelector<HTMLElement>('.atlas-travel-hint');
  const enter = root.querySelector<HTMLButtonElement>('.atlas-enter');
  const travelNote = root.querySelector<HTMLElement>('.atlas-travel-note');
  const map = root.querySelector<HTMLElement>('.atlas-map');
  const layer = root.querySelector<HTMLElement>('.atlas-layer');
  const zoomLevel = root.querySelector<HTMLOutputElement>('.atlas-zoom-level');
  const zoomIn = root.querySelector<HTMLButtonElement>('.atlas-zoom-in');
  const zoomOut = root.querySelector<HTMLButtonElement>('.atlas-zoom-out');
  const zoomReset = root.querySelector<HTMLButtonElement>('.atlas-zoom-reset');
  let scale = 1;
  let panX = 0;
  let panY = 0;
  let currentSelected: MapRegion = regionOfZone(options.zone ?? (inTown ? 'sindr' : undefined)) ?? 'CHROMARA';
  let drag: { pointerId: number; x: number; y: number; panX: number; panY: number } | undefined;
  const clamp = (value: number, min: number, max: number): number => Math.max(min, Math.min(max, value));
  const paint = (): void => {
    if (!map || !layer) return;
    const bounds = map.getBoundingClientRect();
    panX = clamp(panX, bounds.width * (1 - scale), 0);
    panY = clamp(panY, bounds.height * (1 - scale), 0);
    layer.style.transform = `translate(${panX}px, ${panY}px) scale(${scale})`;
    // Pins, labels and markers keep their size on screen while the land zooms under them.
    layer.style.setProperty('--inv', String(1 / scale));
    if (zoomLevel) zoomLevel.value = `${Math.round(scale * 100)}%`;
    map.classList.toggle('is-zoomed', scale > 1.01);
    for (const item of zoomed) item.classList.toggle('is-off', scale < Number(item.dataset.min ?? 1) - 0.01);
    nation?.classList.toggle('is-close', scale > 3);
    drawScale();
  };
  const syncVisualTransform = (): void => {
    if (!layer) return;
    const transform = getComputedStyle(layer).transform;
    const matrix = new DOMMatrixReadOnly(transform === 'none' ? undefined : transform);
    scale = matrix.a || 1;
    panX = matrix.e;
    panY = matrix.f;
    layer.style.transition = 'none';
    layer.style.transform = `translate(${panX}px, ${panY}px) scale(${scale})`;
    void layer.offsetWidth;
    layer.style.transition = '';
  };
  const zoomAt = (nextScale: number, x: number, y: number): void => {
    if (!map) return;
    syncVisualTransform();
    const rect = map.getBoundingClientRect();
    const next = clamp(nextScale, 1, MAX_ZOOM);
    const worldX = (x - rect.left - panX) / scale;
    const worldY = (y - rect.top - panY) / scale;
    scale = next;
    panX = x - rect.left - worldX * scale;
    panY = y - rect.top - worldY * scale;
    paint();
  };
  const nation = root.querySelector<HTMLElement>('.world-map');
  const ground = root.querySelector<HTMLCanvasElement>('.world-ignis');
  const you = root.querySelector<HTMLElement>('.world-you');
  const dropPin = root.querySelector<HTMLElement>('.world-drop');
  const scaleBar = root.querySelector<HTMLElement>('.atlas-scale');
  const pins = [...root.querySelectorAll<HTMLButtonElement>('.world-shrine')];
  /** Names and pins that come in as the map zooms: each carries the zoom it appears at. */
  const zoomed = [...root.querySelectorAll<HTMLElement>('.world-map [data-min]')];
  const zone = options.zone ?? (inTown ? 'sindr' : undefined);
  const here = regionOfZone(zone);
  let drawnStep = Infinity;
  /** Fits the whole world inside the map area, centred, before any zoom. */
  const fit = (): void => {
    if (!map || !nation) return;
    const { width, height } = map.getBoundingClientRect();
    const side = Math.min(width, height);
    nation.style.width = `${side}px`;
    nation.style.height = `${side}px`;
  };
  /** A bar of a round distance, 60 to 150 px long at the current zoom. */
  function drawScale(): void {
    if (!scaleBar || !nation) return;
    // From the fitted width and the zoom it is heading to, not the box mid-animation.
    const pxPerMetre = ((parseFloat(nation.style.width) || 1) * scale) / WORLD_SPAN;
    const metres = [250, 500, 1000, 2000, 5000, 10000, 20000].find(m => m * pxPerMetre >= 60) ?? 20000;
    (scaleBar.firstElementChild as HTMLElement).style.width = `${Math.round(metres * pxPerMetre)}px`;
    scaleBar.lastElementChild!.textContent = metres >= 1000 ? `${metres / 1000} km` : `${metres} m`;
  }
  /**
   * Lays IGNIS's own bake over the painted world when the game has made it (in IGNIS), finer than the world picture;
   * its sea is left clear so the world's sea and coast show through. A finer bake replaces a coarser one.
   */
  const drawGround = (): void => {
    const image = options.getLandImage?.();
    if (!image || !ground || image.step >= drawnStep) return;
    ground.width = image.nx;
    ground.height = image.nz;
    const ctx = ground.getContext('2d');
    if (!ctx) return;
    const pixels = ctx.createImageData(image.nx, image.nz);
    paintNationMap(image, pixels.data);
    for (let k = 0; k < image.water.length; k++) if (image.water[k] === 2) pixels.data[k * 4 + 3] = 0;
    ctx.putImageData(pixels, 0, 0);
    drawnStep = image.step;
  };
  /** The player's arrow, their drop or its holder, and each shrine's lit state. */
  const placeMarkers = (): void => {
    const lit = options.shrineState?.lit ?? new Set([FIRST_SHRINE]);
    for (const pin of pins) {
      const shrine = SHRINES.find(s => s.id === pin.dataset.shrine);
      const isLit = lit.has(pin.dataset.shrine ?? '');
      pin.classList.toggle('is-lit', isLit);
      pin.setAttribute('aria-label', `${shrine?.name ?? 'Shrine'}, ${isLit ? 'lit' : 'unlit'}`);
    }
    const at = (scene: { x: number; z: number }): { left: number; top: number } | null => {
      const w = zonePointToWorld(zone, scene.x, scene.z);
      return w ? worldPercent(w.x, w.z) : null;
    };
    const player = inTown ? options.getPlayerPosition?.() : undefined;
    const spot = player ? at(player) : null;
    if (you) {
      you.hidden = !spot;
      if (spot) {
        const p = spot;
        you.style.left = `${p.left}%`; you.style.top = `${p.top}%`;
        // Forward is (sin, cos) on x and z; the map draws z downward, so the arrow turns by pi minus facing.
        you.style.setProperty('--turn', `${Math.PI - (options.getPlayerFacing?.() ?? Math.PI)}rad`);
      }
    }
    const drop = options.getDropTarget?.();
    if (dropPin) {
      const p = drop && drop.expiresAt > Date.now() ? at(drop.getPosition()) : null;
      dropPin.hidden = !p;
      if (p && drop) {
        dropPin.style.left = `${p.left}%`; dropPin.style.top = `${p.top}%`;
        dropPin.classList.toggle('is-outlaw', drop.kind === 'outlaw');
      }
    }
  };
  const select = (id: MapRegion): void => {
    currentSelected = id;
    const region = REGIONS.find(item => item.id === id);
    if (!region || !title || !description || !status || !places || !enter || !travelNote) return;
    buttons.forEach(button => {
      const selected = button.dataset.region === id;
      button.setAttribute('aria-pressed', String(selected));
      button.classList.toggle('is-selected', selected);
    });
    title.textContent = region.name;
    description.textContent = region.detail;
    status.textContent = id === here ? 'You are here' : id === 'IGNIS' || id === 'CHROMARA' ? 'By road and coach' : 'By coach from Sindr';
    status.dataset.ready = 'true';
    places.replaceChildren(...regionPlaces(id).map(name => {
      const item = document.createElement('li');
      item.textContent = name;
      return item;
    }));

    if (dropWrap) {
      const drop = options.getDropTarget?.();
      if (drop && id === (here ?? 'IGNIS')) {
        const remainingSec = Math.max(0, Math.round((drop.expiresAt - Date.now()) / 1000));
        if (remainingSec > 0) {
          dropWrap.hidden = false;
          const pos = drop.getPosition();
          const playerPos = options.getPlayerPosition?.() ?? { x: 0, y: 0, z: 0 };
          const dist = Math.round(Math.hypot(pos.x - playerPos.x, pos.z - playerPos.z));
          const mins = Math.floor(remainingSec / 60);
          const secs = remainingSec % 60;
          const countdown = `${mins}:${secs.toString().padStart(2, '0')}`;
          dropWrap.innerHTML = `
            <div class="atlas-drop-card">
              <span class="atlas-drop-marker" aria-hidden="true"></span>
              <div class="atlas-drop-info">
                <span class="atlas-drop-title">${drop.title}</span>
                <span class="atlas-drop-meta">${dist}m away · ${countdown}</span>
              </div>
            </div>
          `;
        } else {
          dropWrap.hidden = true;
          dropWrap.innerHTML = '';
        }
      } else {
        dropWrap.hidden = true;
        dropWrap.innerHTML = '';
      }
    }

    if (shrinesWrap && shrinesList) {
      if (id === 'IGNIS') {
        shrinesWrap.hidden = false;
        const litSet = options.shrineState?.lit ?? new Set([FIRST_SHRINE]);
        shrinesList.replaceChildren(...SHRINES.map(s => {
          const isLit = options.shrineState ? options.shrineState.isLit(s.id) : (s.id === FIRST_SHRINE);
          const li = document.createElement('li');
          li.className = `atlas-shrine-item ${isLit ? 'is-lit' : 'is-dim'}`;
          li.dataset.shrine = s.id;
          const info = document.createElement('span');
          info.className = 'atlas-shrine-info';
          const marker = document.createElement('span');
          marker.className = `atlas-shrine-marker ${isLit ? 'is-lit' : 'is-dim'}`;
          marker.setAttribute('aria-hidden', 'true');
          const nameSpan = document.createElement('span');
          nameSpan.className = 'atlas-shrine-name';
          nameSpan.textContent = s.name;
          info.append(marker, nameSpan);
          const tag = document.createElement('span');
          tag.className = `atlas-shrine-tag ${isLit ? 'is-lit' : 'is-dim'}`;
          tag.textContent = isLit ? 'Lit' : 'Unlit';
          li.append(info, tag);
          return li;
        }));

        const playerPos = zone === 'sindr' ? options.getPlayerPosition?.() : undefined;
        const currentShrine = playerPos
          ? shrineAt(litSet, playerPos.x + LEGACY_SINDR_ORIGIN.x, playerPos.z + LEGACY_SINDR_ORIGIN.z)
          : null;

        if (travelWrap && travelHeader && travelError && travelList && travelHint) {
          if (currentShrine) {
            travelWrap.hidden = false;
            travelHeader.textContent = `Fast Travel from ${currentShrine.name}`;
            travelError.hidden = true;
            travelError.textContent = '';
            const otherLit = litShrines(litSet).filter(s => s.id !== currentShrine.id);
            if (otherLit.length === 0) {
              travelList.innerHTML = '<li class="atlas-travel-empty">Light other shrines across Ignis to travel between them.</li>';
            } else {
              travelList.replaceChildren(...otherLit.map(target => {
                const item = document.createElement('li');
                const btn = document.createElement('button');
                btn.type = 'button';
                btn.className = 'atlas-travel-btn';
                btn.textContent = `Travel to ${target.name}`;
                btn.addEventListener('click', async () => {
                  travelError.hidden = true;
                  travelError.textContent = '';
                  if (options.travel) {
                    const res = await options.travel(target.id);
                    if (typeof res === 'string') {
                      travelError.textContent = res;
                      travelError.hidden = false;
                    }
                  }
                });
                item.appendChild(btn);
                return item;
              }));
            }
            travelHint.textContent = '';
          } else {
            travelWrap.hidden = true;
            travelHint.textContent = inTown ? 'Stand at a lit shrine to fast travel to other lit shrines.' : '';
          }
        }
      } else {
        shrinesWrap.hidden = true;
      }
    }

    // Out of the world (the arena), Sindr is the way in.
    enter.hidden = id !== 'IGNIS' || inTown;
    enter.textContent = 'Enter Sindr';
    enter.disabled = false;
    travelNote.hidden = false;
  };
  /** Flies the map to a region: its centre in the middle of the map at its zoom. */
  const flyTo = (id: MapRegion): void => {
    if (!map || !nation) return;
    const frame = REGION_FRAMES[id], rect = map.getBoundingClientRect();
    const side = parseFloat(nation.style.width) || Math.min(rect.width, rect.height);
    const offsetX = (rect.width - side) / 2, offsetY = (rect.height - side) / 2;
    const at = worldPercent(frame.x, frame.z);
    scale = frame.zoom;
    panX = rect.width / 2 - (offsetX + (at.left / 100) * side) * scale;
    panY = rect.height / 2 - (offsetY + (at.top / 100) * side) * scale;
    paint();
  };
  buttons.forEach(button => button.addEventListener('click', () => {
    const id = button.dataset.region as MapRegion;
    select(id);
    flyTo(id);
  }));
  zoomIn?.addEventListener('click', () => {
    if (!map) return;
    const rect = map.getBoundingClientRect();
    zoomAt(scale * 1.5, rect.left + rect.width / 2, rect.top + rect.height / 2);
  });
  zoomOut?.addEventListener('click', () => {
    if (!map) return;
    const rect = map.getBoundingClientRect();
    zoomAt(scale / 1.5, rect.left + rect.width / 2, rect.top + rect.height / 2);
  });
  zoomReset?.addEventListener('click', () => { scale = 1; panX = 0; panY = 0; paint(); });
  map?.addEventListener('wheel', event => {
    event.preventDefault();
    zoomAt(scale * (event.deltaY < 0 ? 1.15 : 1 / 1.15), event.clientX, event.clientY);
  }, { passive: false });
  // One finger or the mouse drags a zoomed map; two fingers pinch.
  const touches = new Map<number, { x: number; y: number }>();
  let pinch: { distance: number; scale: number } | undefined;
  map?.addEventListener('pointerdown', event => {
    if ((event.target as HTMLElement).closest('button')) return;
    touches.set(event.pointerId, { x: event.clientX, y: event.clientY });
    map.setPointerCapture(event.pointerId);
    if (touches.size === 2) {
      const [a, b] = [...touches.values()];
      pinch = { distance: Math.hypot(a!.x - b!.x, a!.y - b!.y), scale };
      drag = undefined;
    } else if (scale > 1.01) {
      drag = { pointerId: event.pointerId, x: event.clientX, y: event.clientY, panX, panY };
    }
  });
  map?.addEventListener('pointermove', event => {
    if (!touches.has(event.pointerId)) return;
    touches.set(event.pointerId, { x: event.clientX, y: event.clientY });
    if (pinch && touches.size === 2) {
      const [a, b] = [...touches.values()];
      zoomAt(pinch.scale * Math.hypot(a!.x - b!.x, a!.y - b!.y) / pinch.distance, (a!.x + b!.x) / 2, (a!.y + b!.y) / 2);
      return;
    }
    if (!drag || drag.pointerId !== event.pointerId) return;
    panX = drag.panX + event.clientX - drag.x;
    panY = drag.panY + event.clientY - drag.y;
    paint();
  });
  const endDrag = (event: PointerEvent): void => {
    touches.delete(event.pointerId);
    if (touches.size < 2) pinch = undefined;
    if (drag?.pointerId === event.pointerId) drag = undefined;
  };
  map?.addEventListener('pointerup', endDrag);
  map?.addEventListener('pointercancel', endDrag);
  // A shrine pin opens Ignis in the panel with that shrine picked out in the list.
  for (const pin of pins) pin.addEventListener('click', () => {
    select('IGNIS');
    for (const item of root.querySelectorAll<HTMLElement>('.atlas-shrine-item')) item.classList.toggle('is-picked', item.dataset.shrine === pin.dataset.shrine);
    pins.forEach(p => p.classList.toggle('is-picked', p === pin));
    root.querySelector<HTMLElement>(`.atlas-shrine-item[data-shrine="${pin.dataset.shrine}"]`)?.scrollIntoView({ block: 'nearest' });
  });
  const resize = new ResizeObserver(() => { fit(); paint(); });
  if (map) resize.observe(map);
  enter?.addEventListener('click', navigateToSindr);
  const refresh = (): void => {
    select(currentSelected);
    drawGround();
    placeMarkers();
    fit();
    paint();
  };
  refresh();
  return { refresh };
}
