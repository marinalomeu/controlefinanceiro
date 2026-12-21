import { goalPercent } from './goals';

describe('goalPercent', () => {
  it('meta 7500 com 500 guardados = 6%', () => {
    expect(goalPercent(50000, 750000)).toBe(6);
  });
  it('arredonda para baixo e não fica negativo', () => {
    expect(goalPercent(99999, 100000)).toBe(99);
    expect(goalPercent(-1, 100)).toBe(0);
  });
  it('pode passar de 100% quando a meta é superada', () => {
    expect(goalPercent(150, 100)).toBe(150);
  });
});
