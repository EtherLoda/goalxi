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

  it('normalises junk and collapses legacy confidence steps to known', () => {
    const fog = normalizeYouthFog(
      { skills: { pace: { known: 9, hits: -3 }, passing: { known: 2 } }, obsPoints: 'x' } as any,
      ['finishing'],
    );
    expect(fogKnown(fog, 'pace')).toBe(1);
    expect(fog.skills.pace.hits).toBe(0);
    expect(fogKnown(fog, 'passing')).toBe(1);
    expect(fogKnown(fog, 'finishing')).toBe(1);
    expect(normalizeYouthFog(null).skills).toEqual({});
  });

  it('reveals the skill outright once the hit threshold is reached', () => {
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
    expect(fogKnown(done.state, 'passing')).toBe(1);
    expect(done.state.skills.passing.hits).toBe(0);
  });

  it('stops counting hits once a skill is known', () => {
    let fog = emptyYouthFog();
    for (let i = 0; i < 12; i += 1) fog = applyTrainingFog(fog, 'pace').state;
    expect(fogKnown(fog, 'pace')).toBe(1);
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
    expect(fogKnown(step.state, 'positioning')).toBe(1);
    expect(fogKnown(step.state, 'composure')).toBe(1);
  });

  it('does not re-report a mental skill that is already known', () => {
    let fog = revealSkill(emptyYouthFog(), 'positioning').state;
    for (let i = 0; i < YOUTH_MATCHES_PER_MENTAL_REVEAL; i += 1) {
      fog = applyFullMatchFog(fog).state;
    }
    expect(fogKnown(fog, 'positioning')).toBe(1);
    expect(fogKnown(fog, 'composure')).toBe(1);
  });

  it('revealSkill reveals once and then reports no movement', () => {
    const fog = emptyYouthFog();
    const once = revealSkill(fog, 'finishing');
    expect(once.revealed).toBe(true);
    expect(fogKnown(once.state, 'finishing')).toBe(1);
    expect(revealSkill(once.state, 'finishing').revealed).toBe(false);
  });

  it('pickFogTarget only picks hidden skills', () => {
    const fog = normalizeYouthFog({ skills: { pace: { known: 1 } } });
    expect(pickFogTarget(fog, ['pace', 'strength'], () => 0)).toBe('strength');
    const allKnown = normalizeYouthFog({
      skills: { pace: { known: 1 }, strength: { known: 1 } },
    });
    expect(pickFogTarget(allKnown, ['pace', 'strength'])).toBeNull();
  });

  it('revealedSkillKeys and fogAwareness count known skills', () => {
    const fog = normalizeYouthFog({
      skills: { pace: { known: 1 }, strength: { known: 0 } },
    });
    expect(revealedSkillKeys(fog, ['pace', 'strength', 'passing'])).toEqual(['pace']);
    expect(fogAwareness(fog, ['pace', 'strength', 'passing'])).toBe(1);
  });
});
