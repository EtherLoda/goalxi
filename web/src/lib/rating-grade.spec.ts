import {
  decomposeStarRating,
  formatStarRatingText,
  highestStarMaterial,
} from './rating-grade';

describe('decomposeStarRating', () => {
  it('carries 3 silver into 1 gold and 3 gold into 1 diamond', () => {
    expect(decomposeStarRating(0.5)).toEqual({
      quantized: 0.5,
      diamonds: 0,
      golds: 0,
      silvers: 0.5,
    });
    expect(decomposeStarRating(2.5)).toEqual({
      quantized: 2.5,
      diamonds: 0,
      golds: 0,
      silvers: 2.5,
    });
    expect(decomposeStarRating(3.0)).toEqual({
      quantized: 3,
      diamonds: 0,
      golds: 1,
      silvers: 0,
    });
    expect(decomposeStarRating(5.5)).toEqual({
      quantized: 5.5,
      diamonds: 0,
      golds: 1,
      silvers: 2.5,
    });
    expect(decomposeStarRating(6.0)).toEqual({
      quantized: 6,
      diamonds: 0,
      golds: 2,
      silvers: 0,
    });
    expect(decomposeStarRating(9.0)).toEqual({
      quantized: 9,
      diamonds: 1,
      golds: 0,
      silvers: 0,
    });
    expect(decomposeStarRating(10.0)).toEqual({
      quantized: 10,
      diamonds: 1,
      golds: 0,
      silvers: 1,
    });
    expect(decomposeStarRating(15.0)).toEqual({
      quantized: 15,
      diamonds: 1,
      golds: 2,
      silvers: 0,
    });
    expect(decomposeStarRating(18.5)).toEqual({
      quantized: 18.5,
      diamonds: 2,
      golds: 0,
      silvers: 0.5,
    });
  });

  it('rounds arbitrary decimals to nearest 0.5', () => {
    expect(decomposeStarRating(5.74)).toEqual({
      quantized: 5.5,
      diamonds: 0,
      golds: 1,
      silvers: 2.5,
    });
    expect(decomposeStarRating(5.75)).toEqual({
      quantized: 6,
      diamonds: 0,
      golds: 2,
      silvers: 0,
    });
    expect(decomposeStarRating(6.33)).toEqual({
      quantized: 6.5,
      diamonds: 0,
      golds: 2,
      silvers: 0.5,
    });
  });

  it('stays uncapped past 20+', () => {
    expect(decomposeStarRating(27)).toEqual({
      quantized: 27,
      diamonds: 3,
      golds: 0,
      silvers: 0,
    });
    expect(decomposeStarRating(31.5)).toEqual({
      quantized: 31.5,
      diamonds: 3,
      golds: 1,
      silvers: 1.5,
    });
  });

  it('clamps zero, negative, and non-finite inputs to a minimum half-silver', () => {
    const min = { quantized: 0.5, diamonds: 0, golds: 0, silvers: 0.5 };
    expect(decomposeStarRating(0)).toEqual(min);
    expect(decomposeStarRating(-3)).toEqual(min);
    expect(decomposeStarRating(Number.NaN)).toEqual(min);
    expect(decomposeStarRating(undefined as unknown as number)).toEqual(min);
  });
});

describe('highestStarMaterial', () => {
  it('picks the highest material present', () => {
    expect(highestStarMaterial(decomposeStarRating(2.5))).toBe('silver');
    expect(highestStarMaterial(decomposeStarRating(5.5))).toBe('gold');
    expect(highestStarMaterial(decomposeStarRating(10))).toBe('diamond');
  });
});

describe('formatStarRatingText', () => {
  it('formats zh and en breakdowns cleanly', () => {
    const ten = decomposeStarRating(10);
    expect(formatStarRatingText(ten, 'zh')).toBe('1钻 1银');
    expect(formatStarRatingText(ten, 'en')).toBe('1 Diamond, 1 Silver');

    const fifteen = decomposeStarRating(15);
    expect(formatStarRatingText(fifteen, 'zh')).toBe('1钻 2金');
    expect(formatStarRatingText(fifteen, 'en')).toBe('1 Diamond, 2 Gold');
  });
});
