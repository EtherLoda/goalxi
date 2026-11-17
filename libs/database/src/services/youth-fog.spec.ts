import {
  YOUTH_MATCHES_PER_MENTAL_REVEAL,
  YOUTH_TRAINING_HITS_PER_REVEAL,
  applyFullMatchFog,
  applyTrainingFog,
  emptyYouthFog,
  fogAwareness,
  fogKnown,
  normalizeYouthFog,
  pickFogTarget,
  revealSkill,
  revealedSkillKeys,
} from './youth-fog';

describe('youth fog', () => {
  it('starts blank', () => {
    const fog = emptyYouthFog();
    expect(fog.skills).toEqual({});
    expect(fogAwareness(fog)).toBe(0);
    expect(fogKnown(fog, 'pace')).toBe(0);
  });

  it('normalises junk and keeps legacy revealedSkills exact', () => {
    const fog = normalizeYouthFog(
      { skills: { pace: { known: 9, hits: -3 } }, obsPoints: 'x' } as any,
      ['passing'],
    );
    expect(fogKnown(fog, 'pace')).toBe(3);
    expect(fog.skills.pace.hits).toBe(0);
    expect(fogKnown(fog, 'passing')).toBe(3);
    expect(normalizeYouthFog(null).skills).toEqual({});
  });

  it('reveals one step per N training hits on the same skill', () => {
    let fog = emptyYouthFog();
    for (let i = 1; i < YOUTH_TRAINING_HITS_PER_REVEAL; i += 1) {
      fog = applyTrainingFog(fog, 'passing').state;
      expect(fogKnown(fog, 'passing')).toBe(0);
      expect(fog.skills.passing.hits).toBe(i);
    }
    const done = applyTrainingFog(fog, 'passing');
    expect(done.revealed).toBe(true);
    expect(fogKnown(done.state, 'passing')).toBe(1);
    expect(done.state.skills.passing.hits).toBe(0);
  });

  it('caps at exact and stops counting', () => {
    let fog = emptyYouthFog();
    for (let i = 0; i < 12; i += 1) fog = applyTrainingFog(fog, 'pace').state;
    expect(fogKnown(fog, 'pace')).toBe(3);
    const again = applyTrainingFog(fog, 'pace');
    expect(again.revealed).toBe(false);
    expect(fog.skills.pace.hits).toBe(0);
  });

  it('ignores a missing skill key', () => {
    const fog = emptyYouthFog();
    expect(applyTrainingFog(fog, null).state).toBe(fog);
  });

  it('narrows the mental pair every N full matches', () => {
    let fog = emptyYouthFog();
    for (let i = 1; i < YOUTH_MATCHES_PER_MENTAL_REVEAL; i += 1) {
      const step = applyFullMatchFog(fog);
      expect(step.revealed).toEqual([]);
      fog = step.state;
    }
    const step = applyFullMatchFog(fog);
    expect(step.revealed).toEqual(['positioning', 'composure']);
    expect(fogKnown(step.state, 'positioning')).toBe(1);
    expect(fogKnown(step.state, 'composure')).toBe(1);
  });

  it('revealSkill raises one skill and reports whether it moved', () => {
    const fog = emptyYouthFog();
    const once = revealSkill(fog, 'finishing');
    expect(once.revealed).toBe(true);
    expect(fogKnown(once.state, 'finishing')).toBe(1);
    let exact = once.state;
    for (let i = 0; i < 4; i += 1) exact = revealSkill(exact, 'finishing').state;
    expect(fogKnown(exact, 'finishing')).toBe(3);
    expect(revealSkill(exact, 'finishing').revealed).toBe(false);
  });

  it('pickFogTarget prefers the least known skill', () => {
    const fog = normalizeYouthFog({ skills: { pace: { known: 2 } } });
    expect(pickFogTarget(fog, ['pace', 'strength'], () => 0)).toBe('strength');
    const allExact = normalizeYouthFog({
      skills: { pace: { known: 3 }, strength: { known: 3 } },
    });
    expect(pickFogTarget(allExact, ['pace', 'strength'])).toBeNull();
  });

  it('revealedSkillKeys only returns exact skills', () => {
    const fog = normalizeYouthFog({
      skills: { pace: { known: 3 }, strength: { known: 2 } },
    });
    expect(revealedSkillKeys(fog, ['pace', 'strength', 'passing'])).toEqual(['pace']);
  });
});