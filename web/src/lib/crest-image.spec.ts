import {
  clampCrestView,
  clampZoom,
  crestGeometry,
  INITIAL_CREST_VIEW,
  MAX_CREST_ZOOM,
  MIN_CREST_ZOOM,
} from './crest-image';

const VIEWPORT = 256;

describe('clampZoom', () => {
  it('holds the zoom inside the slider range', () => {
    expect(clampZoom(0.2)).toBe(MIN_CREST_ZOOM);
    expect(clampZoom(9)).toBe(MAX_CREST_ZOOM);
    expect(clampZoom(Number.NaN)).toBe(MIN_CREST_ZOOM);
    expect(clampZoom(1.75)).toBe(1.75);
  });
});

describe('crestGeometry', () => {
  it('covers the window with the shorter edge at zoom 1', () => {
    const wide = crestGeometry({ width: 1000, height: 500 }, VIEWPORT, INITIAL_CREST_VIEW);
    expect(wide.scale).toBeCloseTo(VIEWPORT / 500);
    expect(wide.width).toBeCloseTo(512);
    expect(wide.height).toBeCloseTo(256);
    // The overflow is split evenly, so the subject stays centred.
    expect(wide.left).toBeCloseTo((VIEWPORT - 512) / 2);
    expect(wide.top).toBeCloseTo(0);
  });

  it('scales with zoom', () => {
    const zoomed = crestGeometry(
      { width: 500, height: 500 },
      VIEWPORT,
      { zoom: 2, offsetX: 0, offsetY: 0 },
    );
    expect(zoomed.width).toBeCloseTo(512);
    expect(zoomed.left).toBeCloseTo((VIEWPORT - 512) / 2);
  });

  it('never lets an edge inside the window', () => {
    const pushed = crestGeometry(
      { width: 1000, height: 1000 },
      VIEWPORT,
      { zoom: 1, offsetX: 900, offsetY: -900 },
    );
    expect(pushed.left).toBeCloseTo(0);
    expect(pushed.top).toBeCloseTo(VIEWPORT - pushed.height);
  });

  it('pins a portrait image to the top and bottom at zoom 1', () => {
    const tall = crestGeometry({ width: 500, height: 1000 }, VIEWPORT, INITIAL_CREST_VIEW);
    expect(tall.top).toBeCloseTo((VIEWPORT - tall.height) / 2);
    expect(tall.left).toBeCloseTo(0);
  });
});

describe('clampCrestView', () => {
  it('drops the pan that the clamp just removed', () => {
    const clamped = clampCrestView(
      { width: 1000, height: 1000 },
      VIEWPORT,
      { zoom: 1, offsetX: 900, offsetY: 0 },
    );
    expect(clamped.offsetX).toBeCloseTo(0);
    expect(clamped.offsetY).toBeCloseTo(0);
  });

  it('keeps a pan the image can actually honour', () => {
    const clamped = clampCrestView(
      { width: 1000, height: 1000 },
      VIEWPORT,
      { zoom: 2, offsetX: 40, offsetY: -20 },
    );
    expect(clamped.zoom).toBe(2);
    expect(clamped.offsetX).toBeCloseTo(40);
    expect(clamped.offsetY).toBeCloseTo(-20);
  });

  it('round-trips through geometry without drifting', () => {
    const source = { width: 800, height: 1200 };
    const view = { zoom: 1.6, offsetX: -30, offsetY: 55 };
    const clamped = clampCrestView(source, VIEWPORT, view);
    const geometry = crestGeometry(source, VIEWPORT, clamped);
    expect(geometry.left).toBeCloseTo((VIEWPORT - geometry.width) / 2 + clamped.offsetX);
    expect(geometry.top).toBeCloseTo((VIEWPORT - geometry.height) / 2 + clamped.offsetY);
  });
});
