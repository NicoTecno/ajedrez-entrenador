import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { cropSquares, CROP, MARGIN } from './index';

// Fixture generado por apps/scanner/make_golden.py con el mismo `crop_squares` que se usó para entrenar.
// Si el recorte de TS difiriera del de entrenamiento, el modelo vería datos distintos a los que aprendió.
const golden = JSON.parse(readFileSync(new URL('./fixtures/scanner-golden.json', import.meta.url), 'utf8')) as {
  margin: number;
  crop: number;
  cases: { S: number; board: string; crops: string }[];
};
const bytes = (b64: string) => new Uint8Array(Buffer.from(b64, 'base64'));

describe('paridad Python ↔ TS del recorte de casillas', () => {
  it('constantes iguales', () => {
    expect(golden.margin).toBe(MARGIN);
    expect(golden.crop).toBe(CROP);
  });
  it.each(golden.cases.map((c) => [c.S, c] as const))('S=%i: recortes casi idénticos a PIL', (_S, c) => {
    const got = cropSquares(bytes(c.board), c.S);
    const want = bytes(c.crops);
    expect(got.length).toBe(want.length);
    let sum = 0;
    let max = 0;
    for (let i = 0; i < want.length; i++) {
      const d = Math.abs(got[i]! - want[i]!);
      sum += d;
      if (d > max) max = d;
    }
    expect(sum / want.length).toBeLessThan(0.5);
    expect(max).toBeLessThanOrEqual(3);
  });
});
