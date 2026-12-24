declare const process: { exit(code: number): never };
declare const require: (id: string) => any;

type Ctx = Record<string, unknown>;

function makeCtx(): { ctx: Ctx; canvas: Record<string, unknown> } {
  const ctx: Ctx = {
    canvas: null,
    measureText: () => ({ width: 42 }),
    createPattern: () => ({}),
    createRadialGradient: () => ({ addColorStop: () => undefined }),
    createLinearGradient: () => ({ addColorStop: () => undefined }),
    getImageData: () => ({ data: new Uint8ClampedArray(4) }),
    createImageData: (w: number, h: number) => ({
      width: w,
      height: h,
      data: new Uint8ClampedArray(w * h * 4),
    }),
    putImageData: () => undefined,
    drawImage: () => undefined,
    imageSmoothingEnabled: true,
  };
  const handler: ProxyHandler<Ctx> = {
    get(target, prop) {
      if (typeof prop !== 'string') return undefined;
      if (prop in target) return target[prop];
      return () => undefined;
    },
    set() {
      return true;
    },
  };
  const proxied = new Proxy(ctx, handler) as unknown as CanvasRenderingContext2D;
  const canvas: Record<string, unknown> = {
    width: 0,
    height: 0,
    getContext: () => proxied,
    toDataURL: () => 'data:image/png;base64,x',
  };
  return { ctx: proxied as unknown as Ctx, canvas };
}

function makeDocument() {
  return {
    createElement: () => {
      const { canvas } = makeCtx();
      return canvas;
    },
  };
}

const main = () => {
  (globalThis as Record<string, unknown>).document = makeDocument();

  const { analyzeAudio } = require('../src/engine/analyze/audio');
  const { makeSampleSound, makeSampleKeystrokes } = require('../src/engine/analyze/samples');
  const { analyzeKeystrokes } = require('../src/engine/analyze/keystrokes');
  const { analyzeDay, SAMPLE_DAY, SAMPLE_MOOD } = require('../src/engine/analyze/day');
  const { analyzeText, SAMPLE_TEXT } = require('../src/engine/analyze/text');
  const {
    buildDayprintData,
    buildKeyprintData,
    buildSoundprintData,
    buildWordprintData,
  } = require('../src/engine/analyze/printData');
  const { renderPrint, renderThumb, computeSeed } = require('../src/engine/render');
  const { STYLE_ORDER } = require('../src/engine/styles');
  const { FORMAT_ORDER } = require('../src/engine/formats');

  const soundData = buildSoundprintData(analyzeAudio(makeSampleSound(7)));
  const keyData = buildKeyprintData(analyzeKeystrokes(makeSampleKeystrokes()));
  const dayData = buildDayprintData(analyzeDay({ activities: SAMPLE_DAY, mood: SAMPLE_MOOD }), SAMPLE_MOOD);
  const wordData = buildWordprintData(analyzeText(SAMPLE_TEXT));
  const blackoutData = buildWordprintData(analyzeText(SAMPLE_TEXT), { kept: [2, 7, 11, 20, 31] });
  const legacyWordData = { ...wordData, words: undefined, kept: undefined };

  let count = 0;
  for (const data of [soundData, keyData, dayData, wordData, blackoutData, legacyWordData, null]) {
    for (const styleId of STYLE_ORDER as string[]) {
      for (const formatId of FORMAT_ORDER as string[]) {
        for (const bgMode of ['paper', 'tint', 'midnight']) {
          for (const density of [0.7, 1.2]) {
            for (const frameMode of ['art', 'print']) {
              const settings = {
                styleId,
                paletteId: 'riso',
                formatId,
                bgMode,
                frameMode,
                density,
                ink: 1.2,
                variation: 3,
              };
              const target = {
                studio: data ? data.studio : 'soundprint',
                data,
                settings,
                studioLabel: 'SMOKE',
                waitingText: 'waiting',
              };
              const { canvas } = makeCtx();
              renderPrint(canvas as unknown as HTMLCanvasElement, 400, 400, target);
              const thumb = renderThumb(target, 120);
              if (typeof thumb !== 'string' || thumb.length < 10) {
                throw new Error('thumb failed');
              }
              const seed1 = computeSeed('soundprint', soundData, settings);
              const seed2 = computeSeed('soundprint', soundData, settings);
              if (seed1 !== seed2) throw new Error('seed instability');
              count += 1;
            }
          }
        }
      }
    }
  }

  const signatureStyles: { studio: string; styleId: string; data: unknown; paletteId: string }[] = [
    { studio: 'dayprint', styleId: 'mosaic', data: dayData, paletteId: 'terracotta' },
    { studio: 'dayprint', styleId: 'collage', data: dayData, paletteId: 'terracotta' },
    { studio: 'dayprint', styleId: 'ink', data: dayData, paletteId: 'haze' },
    { studio: 'soundprint', styleId: 'strands', data: soundData, paletteId: 'dusk' },
    { studio: 'keyprint', styleId: 'ridges', data: keyData, paletteId: 'riso' },
  ];
  for (const extra of signatureStyles) {
    for (const formatId of FORMAT_ORDER as string[]) {
      for (const bgMode of ['paper', 'tint', 'midnight']) {
        for (const frameMode of ['art', 'print']) {
          const settings = {
            styleId: extra.styleId,
            paletteId: extra.paletteId,
            formatId,
            bgMode,
            frameMode,
            density: 1.1,
            ink: 1.1,
            variation: 5,
          };
          const target = {
            studio: extra.studio,
            data: extra.data,
            settings,
            studioLabel: 'SMOKE',
            waitingText: 'waiting',
          };
          const { canvas } = makeCtx();
          renderPrint(canvas as unknown as HTMLCanvasElement, 600, 600, target);
          count += 1;
        }
      }
    }
  }
  console.log(`smoke: rendered ${count} combinations without error`);
  process.exit(0);
};

main();
