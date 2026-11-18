import {
  YOUTH_MATCHES_PER_MENTAL_REVEAL,
  YOUTH_TRAINING_HITS_PER_REVEAL,
  applyFullMatchFog,
  applyTrainingFog,
  emptyYouthFog,
  fogAwareness,
  fogCurrentKnown,
  fogKnown,
  fogPotentialKnown,
  normalizeYouthFog,
  pickFogTarget,
  revealCurrent,
  revealPotential,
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

  it('maps a legacy `known` onto both numbers', () => {
    const fog = normalizeYouthFog(
      { skills: { pace: { known: 9, hits: -3 }, passing: { known: 2 } }, obsPoints: 'x' } as any,
      ['finishing'],
    );
    expect(fogCurrentKnown(fog, 'pace')).toBe(1);
    expect(fogPotentialKnown(fog, 'pace')).toBe(1);
    expect(fog.skills.pace.hits).toBe(0);
    expect(fogCurrentKnown(fog, 'passing')).toBe(1);
    expect(fogCurrentKnown(fog, 'finishing')).toBe(1);
    expect(normalizeYouthFog(null).skills).toEqual({});
  });

  it('keeps current and potential independent', () => {
    let fog = revealCurrent(emptyYouthFog(), 'pace').state;
    expect(fogCurrentKnown(fog, 'pace')).toBe(1);
    expect(fogPotentialKnown(fog, 'pace')).toBe(0);
    expect(fogKnown(fog, 'pace')).toBe(1);

    fog = revealPotential(fog, 'strength').state;
    expect(fogCurrentKnown(fog, 'strength')).toBe(0);
    expect(fogPotentialKnown(fog, 'strength')).toBe(1);
    expect(fogAwareness(fog, ['pace', 'strength'])).toBe(2);
  });

  it('reports a split reveal only once per side', () => {
    const once = revealCurrent(emptyYouthFog(), 'pace');
    expect(once.revealed).toBe(true);
    expect(revealCurrent(once.state, 'pace').revealed).toBe(false);
    const pot = revealPotential(once.state, 'pace');
    expect(pot.revealed).toBe(true);
    expect(revealPotential(pot.state, 'pace').state).toBe(pot.state);
  });

  it('reveals the current level once the training threshold is reached', () => {
    let fog = emptyYouthFog();
    for (let i = 1; i < YOUTH_TRAINING_HITS_PER_REVEAL; i += 1) {
      const step = applyTrainingFog(fog, 'passing');
      expect(step.revealed).toBe(false);
      fog = step.state;
      expect(fogKnown(fog, 'passing')).toBe(0);
      expect(fog.skills.passing.hits).toBe(i);
    }
    const done = applyTrainingFog(fog, 'passing');
    expect(done.revealed).toBe(true);
    expect(fogCurrentKnown(done.state, 'passing')).toBe(1);
    // Watching him train says nothing about his ceiling.
    expect(fogPotentialKnown(done.state, 'passing')).toBe(0);
    expect(done.state.skills.passing.hits).toBe(0);
  });

  it('stops counting hits once the current level is known', () => {
    let fog = emptyYouthFog();
    for (let i = 0; i < 12; i += 1) fog = applyTrainingFog(fog, 'pace').state;
    expect(fogCurrentKnown(fog, 'pace')).toBe(1);
    const again = applyTrainingFog(fog, 'pace');
    expect(again.revealed).toBe(false);
    expect(again.state).toBe(fog);
    expect(fog.skills.pace.hits).toBe(0);
  });

  it('ignores a missing skill key', () => {
    const fog = emptyYouthFog();
    expect(applyTrainingFog(fog, null).state).toBe(fog);
  });

  it('reveals the mental pair every N full matches', () => {
    let fog = emptyYouthFog();
    for (let i = 1; i < YOUTH_MATCHES_PER_MENTAL_REVEAL; i += 1) {
      const step = applyFullMatchFog(fog);
      expect(step.revealed).toEqual([]);
      fog = step.state;
    }
    const step = applyFullMatchFog(fog);
    expect(step.revealed).toEqual(['positioning', 'composure']);
    expect(fogCurrentKnown(step.state, 'positioning')).toBe(1);
    expect(fogCurrentKnown(step.state, 'composure')).toBe(1);
  });

  it('does not re-report a mental skill that is already known', () => {
    let fog = revealSkill(emptyYouthFog(), 'positioning').state;
    for (let i = 0; i < YOUTH_MATCHES_PER_MENTAL_REVEAL; i += 1) {
      fog = applyFullMatchFog(fog).state;
    }
    expect(fogCurrentKnown(fog, 'positioning')).toBe(1);
    expect(fogCurrentKnown(fog, 'composure')).toBe(1);
  });

  it('revealSkill reveals both numbers and then reports no movement', () => {
    const fog = emptyYouthFog();
    const once = revealSkill(fog, 'finishing');
    expect(once.revealed).toBe(true);
    expect(fogCurrentKnown(once.state, 'finishing')).toBe(1);
    expect(fogPotentialKnown(once.state, 'finishing')).toBe(1);
    expect(revealSkill(once.state, 'finishing').revealed).toBe(false);
  });

  it('pickFogTarget only picks skills hidden on the side being asked about', () => {
    const fog = normalizeYouthFog({ skills: { pace: { current: 1, potential: 1 } } });
    expect(pickFogTarget(fog, ['pace', 'strength'], () => 0)).toBe('strength');
    const allKnown = normalizeYouthFog({
      skills: { pace: { current: 1 }, strength: { current: 1 } },
    });
    expect(pickFogTarget(allKnown, ['pace', 'strength'])).toBeNull();
    // Both current levels are known, but neither ceiling is.
    expect(pickFogTarget(allKnown, ['pace', 'strength'], () => 0, 'potential')).toBe('pace');
  });

  it('revealedSkillKeys and fogAwareness count any known side', () => {
    const fog = normalizeYouthFog({
      skills: { pace: { current: 1 }, strength: { potential: 1 }, passing: {} },
    });
    expect(revealedSkillKeys(fog, ['pace', 'strength', 'passing'])).toEqual(['pace', 'strength']);
    expect(fogAwareness(fog, ['pace', 'strength', 'passing'])).toBe(2);
  });
});
