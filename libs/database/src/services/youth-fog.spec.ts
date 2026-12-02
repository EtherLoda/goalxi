import {
  YOUTH_TRAINING_SPILLOVER_CHANCE,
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
  revealRandomFogTarget,
  revealSkill,
  revealedSkillKeys,
  unrevealedFogTargets,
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

  it('reveals potential when trained skill current is already known', () => {
    const fog = revealCurrent(emptyYouthFog(), 'passing').state;
    const step = applyTrainingFog(fog, 'passing', ['passing', 'pace'], () => 0.99);
    expect(step.revealed).toEqual({ skill: 'passing', side: 'potential' });
    expect(fogCurrentKnown(step.state, 'passing')).toBe(1);
    expect(fogPotentialKnown(step.state, 'passing')).toBe(1);
  });

  it('reveals current when trained skill potential is already known', () => {
    const fog = revealPotential(emptyYouthFog(), 'passing').state;
    const step = applyTrainingFog(fog, 'passing', ['passing', 'pace'], () => 0.99);
    expect(step.revealed).toEqual({ skill: 'passing', side: 'current' });
    expect(fogCurrentKnown(step.state, 'passing')).toBe(1);
    expect(fogPotentialKnown(step.state, 'passing')).toBe(1);
  });

  it('randomly reveals current or potential when neither side is known', () => {
    const fog = emptyYouthFog();
    const cur = applyTrainingFog(fog, 'finishing', ['finishing', 'pace'], () => 0.2);
    expect(cur.revealed).toEqual({ skill: 'finishing', side: 'current' });
    expect(fogCurrentKnown(cur.state, 'finishing')).toBe(1);
    expect(fogPotentialKnown(cur.state, 'finishing')).toBe(0);

    const pot = applyTrainingFog(fog, 'finishing', ['finishing', 'pace'], () => 0.7);
    expect(pot.revealed).toEqual({ skill: 'finishing', side: 'potential' });
    expect(fogCurrentKnown(pot.state, 'finishing')).toBe(0);
    expect(fogPotentialKnown(pot.state, 'finishing')).toBe(1);
  });

  it('spills over with 1/4 chance when trained skill is already fully revealed', () => {
    const fog = revealSkill(emptyYouthFog(), 'passing').state;

    // Miss: random >= 0.25 -> no spillover
    const miss = applyTrainingFog(fog, 'passing', ['passing', 'pace'], () => YOUTH_TRAINING_SPILLOVER_CHANCE);
    expect(miss.revealed).toBeNull();
    expect(miss.state).toBe(fog);

    // Hit: first roll < 0.25 triggers spillover, second roll picks among unrevealed targets
    const rolls = [0.1, 0.75];
    let idx = 0;
    const hit = applyTrainingFog(fog, 'passing', ['passing', 'pace'], () => rolls[idx++] ?? 0);
    expect(hit.revealed).toEqual({ skill: 'pace', side: 'potential' });
    expect(fogPotentialKnown(hit.state, 'pace')).toBe(1);
    expect(fogCurrentKnown(hit.state, 'pace')).toBe(0);
  });

  it('returns null spillover when all skills are already fully revealed', () => {
    let fog = revealSkill(emptyYouthFog(), 'passing').state;
    fog = revealSkill(fog, 'pace').state;
    const step = applyTrainingFog(fog, 'passing', ['passing', 'pace'], () => 0.05);
    expect(step.revealed).toBeNull();
    expect(step.state).toBe(fog);
  });

  it('ignores a missing skill key', () => {
    const fog = emptyYouthFog();
    const step = applyTrainingFog(fog, null);
    expect(step.revealed).toBeNull();
    expect(step.state).toBe(fog);
  });

  it('revealRandomFogTarget only picks unrevealed (skill, side) entries', () => {
    let fog = revealSkill(emptyYouthFog(), 'pace').state;
    fog = revealCurrent(fog, 'strength').state;
    expect(unrevealedFogTargets(fog, ['pace', 'strength'])).toEqual([
      { skill: 'strength', side: 'potential' },
    ]);

    const res = revealRandomFogTarget(fog, ['pace', 'strength'], () => 0);
    expect(res.revealed).toEqual({ skill: 'strength', side: 'potential' });
    expect(fogPotentialKnown(res.state, 'strength')).toBe(1);
    expect(revealRandomFogTarget(res.state, ['pace', 'strength']).revealed).toBeNull();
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
