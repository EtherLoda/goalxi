import {
  TacticalPlayer,
  Lane,
  Phase,
  TeamSnapshot,
} from '../types/simulation.types';
import {
  AttributeCalculator,
  normalizePositionKey,
} from '../utils/attribute-calculator';
import { NEUTRAL_STYLE, StyleModifiers } from '../style';
import {
  gkSetPieceRating,
  MoraleModifiers,
  NEUTRAL_MORALE_MODIFIERS,
} from '@goalxi/database';
import { ConditionSystem } from '../systems/condition.system';
import { Player } from '../../types/player.types';
import { PitchWidth } from '../types/tactics-config';
import { WIDTH_MODIFIERS } from '../tactics/tactics-presets';
import { getPhysicalBeastLateDecayMultiplier } from '../systems/specialty-v3.config';

export class Team {
  private snapshot: TeamSnapshot | null = null;
  public playerFitness: Float32Array;
  private playerToIdx: Map<number, number> = new Map();
  /**
   * Players who have already been injured during the current
   * match. The injury system uses this to skip a player that
   * was already picked for an injury event earlier in the
   * match — without it, a second `checkAndGenerateInjury`
   * call could re-injure the same player, stacking injury rows
   * and confusing the post-match notification flow (P2-#10).
   *
   * Per-instance, so a fresh `Team` per match starts with an
   * empty set.
   */
  public injuredThisMatch: Set<number> = new Set();

  /**
   * Number of *voluntary* substitutions this team has made so far in the
   * current match.
   *
   * Only manager-queued `swap` instructions count. An injury-forced
   * replacement also goes through `substitutePlayer`, but must NOT
   * increment this — the cap (`GAME_SETTINGS.MATCH_MAX_SUBSTITUTIONS`)
   * limits the manager's own decisions, not medical luck. Enforced in
   * `MatchEngine.applyInstructionsForTeam`.
   *
   * Per-instance, so a fresh `Team` per match starts at 0.
   */
  public activeSubstitutions: number = 0;

  /**
   * The real `team.id` from the database.
   *
   * Used as the key for per-team match aggregates
   * (`MatchEngine.setPieceStats`) so that two teams sharing a display name
   * cannot collide. Falls back to `name` for specs and for any caller that
   * builds a `Team` without a persisted row.
   */
  public readonly teamId: string;

  /**
   * 本队的打法风格修正系数。默认全中性，等价于「没有风格」。
   *
   * 由调用方（processor / spec）在构造 `MatchEngine` 之前赋值；引擎只读。
   * 每个实例持有自己的一份拷贝，避免两队共享同一个对象而互相污染。
   */
  public style: StyleModifiers = { ...NEUTRAL_STYLE };

  /**
   * 本队的士气与比赛态度修正系数（含主队临场主场氛围）。默认全中性，
   * 不影响既有逻辑。由调用方（SimulationProcessor / spec）在模拟前写入；
   * 引擎只读。
   */
  public morale: MoraleModifiers = { ...NEUTRAL_MORALE_MODIFIERS };

  /**
   * Optional manually designated free-kick / corner taker (`player.id`).
   * `null` falls back to the best eligible on-pitch outfield player.
   */
  public freeKickTakerId: number | null = null;

  /**
   * Optional manually designated penalty taker (`player.id`).
   * `null` falls back to the best eligible on-pitch outfield player.
   */
  public penaltyTakerId: number | null = null;

  constructor(
    public name: string,
    public players: TacticalPlayer[],
    public doctorLevel: number = 0,
    teamId: number | string = '',
    public fitnessCoachLevel: number = 0,
  ) {
    this.teamId = teamId ? String(teamId) : name;
    this.playerFitness = new Float32Array(players.length);
    // Initialize Fitness to starting Stamina
    for (let i = 0; i < players.length; i++) {
      const p = players[i];
      const player = p.player as Player;
      this.playerToIdx.set(player.id, i);
      this.playerFitness[i] = player.currentStamina ?? 4.5;
      p.entryMinute = 0;
      p.teamName = this.name;
    }
  }

  /**
   * Get player energy by player ID
   */
  getPlayerEnergy(playerId: number): number | undefined {
    const idx = this.playerToIdx.get(playerId);
    return idx !== undefined ? this.playerFitness[idx] : undefined;
  }

  /**
   * Updates player fitness levels based on minutes played.
   *
   * `recovery` accepts either a legacy boolean (`true` = 1.0 full half-time
   * break, `false` = 0) or a numeric scale factor (`0.4` for the 5-minute
   * pre-ET break, `0.15` for the 1-minute ET swap-ends break).
   */
  updateCondition(
    minutesDelta: number,
    recovery: boolean | number = false,
    currentMinute: number = 0,
  ) {
    const recoveryScale =
      typeof recovery === 'number' ? recovery : recovery ? 1.0 : 0;

    for (let i = 0; i < this.players.length; i++) {
      const p = this.players[i];
      if (p.isSentOff) continue;

      const player = p.player as Player;
      let current = this.playerFitness[i];

      // Decay (v3: PHYSICAL_BEAST slows fitness decay from minute 60+;
      // goalkeepers expend significantly less stamina than outfield players)
      if (minutesDelta > 0) {
        const lateDecayMult = getPhysicalBeastLateDecayMultiplier(
          player,
          currentMinute,
        );
        const positionDecayMult = p.positionKey === 'GK' ? 0.4 : 1.0;
        current -=
          ConditionSystem.calculateFitnessDecay(minutesDelta) *
          this.style.fitnessDecay *
          this.morale.fitnessDecay *
          lateDecayMult *
          positionDecayMult;
      }

      // Break recovery (half-time / pre-ET / ET swap-ends)
      if (recoveryScale > 0) {
        current +=
          ConditionSystem.calculateRecovery(player.currentStamina ?? 0) *
          recoveryScale;
      }

      // In-match cap is 9.0 — the DB-side `STAMINA_MAX` is 8.99
      // (see libs/database/src/services/stamina-calculator.ts), so a
      // player at full 8.99 can recover up to 9.0 in one half-time
      // break. The 0.0 floor matches `STAMINA_MIN` and preserves
      // monotonicity of `ConditionSystem`'s fitness factor.
      if (current > 9.0) current = 9.0;
      if (current < 0.0) current = 0.0;

      this.playerFitness[i] = current;
    }
  }

  /**
   * Generates a new snapshot of effective team strengths.
   * 使用缓存的贡献值，只需应用multiplier
   * @param minute 当前比赛分钟，用于计算clutch_player加成
   */
  updateSnapshot(minute: number = 0, pitchWidth?: PitchWidth) {
    const lanes: Lane[] = ['left', 'center', 'right'];
    const laneStrengths: TeamSnapshot['laneStrengths'] = {
      left: { attack: 0, defense: 0, possession: 0 },
      center: { attack: 0, defense: 0, possession: 0 },
      right: { attack: 0, defense: 0, possession: 0 },
    };

    for (let i = 0; i < this.players.length; i++) {
      const p = this.players[i];
      if (p.isSentOff) continue;

      const player = p.player as Player;
      const currentFit = this.playerFitness[i];

      // Calculate Performance Multiplier
      const multiplier = ConditionSystem.calculateMultiplier(
        currentFit,
        player.currentStamina,
        player.form,
        player.experience,
      );

      // 打法风格按位置族给本球员的贡献倍率（默认 1.0）。
      const familyMult =
        this.style.positionFamilyMultipliers?.[
          normalizePositionKey(p.positionKey)
        ] ?? 1;
      const playerMult = multiplier * familyMult;

      // 一次取出该球员全部 9 个贡献值
      const block = AttributeCalculator.getContributionBlock(
        player,
        p.positionKey,
      );

      for (let li = 0; li < 3; li++) {
        const lane = lanes[li];
        const base = li * 3;
        laneStrengths[lane].attack += block[base] * playerMult;
        laneStrengths[lane].defense += block[base + 1] * playerMult;
        laneStrengths[lane].possession += block[base + 2] * playerMult;
      }
    }

    // Apply pitch width modifiers to attack, defense, and possession
    // NARROW: concentrate through center; WIDE: spread to flanks
    const widthMults = WIDTH_MODIFIERS[pitchWidth ?? PitchWidth.BALANCED];
    for (const lane of lanes) {
      laneStrengths[lane].attack *= widthMults[lane];
      laneStrengths[lane].defense *= widthMults[lane];
      laneStrengths[lane].possession *= widthMults[lane];
    }

    // 球队战术：分路 × 分阶段的贡献倍率（缺省不改 ⇒ 逐位不变）。
    // 放在宽度修正之后：宽度描述「球场被拉宽还是收窄」，战术描述「这套
    // 打法在哪条路更强」，两者都是球队级乘数，直接相乘即可。加权平均
    // 必须等于 1.00（见 style.ts 的 §LanePhaseMultipliers），所以这里
    // 不需要再做归一化 —— 归一化是战术表自己保证的。
    const lanePhase = this.style.lanePhaseMultipliers;
    if (lanePhase) {
      for (const lane of lanes) {
        const m = lanePhase[lane];
        if (!m) continue;
        if (m.attack !== undefined) laneStrengths[lane].attack *= m.attack;
        if (m.defense !== undefined) laneStrengths[lane].defense *= m.defense;
        if (m.possession !== undefined) {
          laneStrengths[lane].possession *= m.possession;
        }
      }
    }

    // 球队士气 + 比赛态度 + 主场临场氛围修正（团队级后乘，绝不写入
    // AttributeCalculator 缓存；中性时 laneMult === 1，逐位无变化）。
    if (this.morale.laneMult !== 1) {
      for (const lane of lanes) {
        laneStrengths[lane].attack *= this.morale.laneMult;
        laneStrengths[lane].defense *= this.morale.laneMult;
        laneStrengths[lane].possession *= this.morale.laneMult;
      }
    }

    // Quantize each lane's accumulator down to 0.2 display-scale steps
    // (24 raw units = 0.2 on the /120 display scale) so live duel math,
    // snapshots, and post-match reports share the exact same 5-sub-tier grid.
    // The +1e-6 epsilon prevents IEEE-754 boundary drift (e.g. 863.9999999 -> 864).
    const quantizeLaneRaw = (raw: number): number => {
      if (!Number.isFinite(raw) || raw <= 0) return 0;
      return Math.floor((raw + 1e-6) / 24) * 24;
    };

    const roundedLaneStrengths: TeamSnapshot['laneStrengths'] = {
      left: {
        attack: quantizeLaneRaw(laneStrengths.left.attack),
        defense: quantizeLaneRaw(laneStrengths.left.defense),
        possession: quantizeLaneRaw(laneStrengths.left.possession),
      },
      center: {
        attack: quantizeLaneRaw(laneStrengths.center.attack),
        defense: quantizeLaneRaw(laneStrengths.center.defense),
        possession: quantizeLaneRaw(laneStrengths.center.possession),
      },
      right: {
        attack: quantizeLaneRaw(laneStrengths.right.attack),
        defense: quantizeLaneRaw(laneStrengths.right.defense),
        possession: quantizeLaneRaw(laneStrengths.right.possession),
      },
    };

    // GK Rating - 使用缓存
    const gk = this.getGoalkeeper();
    let gkRating = 100;
    if (gk && !gk.isSentOff) {
      const player = gk.player as Player;
      const idx = this.playerToIdx.get(player.id);
      const currentFit = this.playerFitness[idx];
      const multiplier = ConditionSystem.calculateMultiplier(
        currentFit,
        player.currentStamina,
        player.form,
        player.experience,
      );

      const rawRating =
        AttributeCalculator.calculateAndCacheGKSaveRating(player);
      gkRating = parseFloat(
        (rawRating * multiplier * this.morale.conversionMult).toFixed(2),
      );
    }

    this.snapshot = {
      laneStrengths: roundedLaneStrengths,
      gkRating,
    };
  }

  /**
   * Marks a player as sent off.
   */
  sendOffPlayer(playerId: number) {
    const idx = this.playerToIdx.get(playerId);
    if (idx !== undefined) {
      const p = this.players[idx];
      p.isSentOff = true;
      this.playerFitness[idx] = 0.0; // Minimal fitness
    }
  }

  /**
   * Performs a substitution.
   */
  substitutePlayer(outId: number, inTacticalPlayer: TacticalPlayer) {
    const index = this.players.findIndex(
      (p) => (p.player as Player).id === outId,
    );
    if (index !== -1) {
      const outPlayer = this.players[index];
      if (outPlayer.isSentOff) return; // Cannot sub out a sent off player

      // Add new player
      const newPlayer = inTacticalPlayer.player as Player;

      // Map index to new player
      this.playerToIdx.delete(outId);
      this.playerToIdx.set(newPlayer.id, index);

      this.playerFitness[index] = newPlayer.currentStamina ?? 4.5;
      inTacticalPlayer.entryMinute = 0;
      inTacticalPlayer.isSentOff = false;
      inTacticalPlayer.yellowCards = 0;
      inTacticalPlayer.teamName = this.name;
      // Inherit the position key from the player being substituted out — 'SUB'
      // in subMap is a placeholder; the real position is determined by the
      // swap instruction's newPosition (which is the out-player's position).
      inTacticalPlayer.positionKey = outPlayer.positionKey;
      this.players[index] = inTacticalPlayer;

      // 预缓存新球员的贡献值
      AttributeCalculator.preCachePlayerContributions(
        newPlayer,
        inTacticalPlayer.positionKey,
      );
    }
  }

  /**
   * Moves a player to a new position.
   */
  movePlayer(playerId: number, newPosition: string) {
    const p = this.players.find((p) => (p.player as Player).id === playerId);
    if (p && !p.isSentOff) {
      p.positionKey = newPosition;
      // 重新缓存新位置的所有贡献值
      AttributeCalculator.preCachePlayerContributions(
        p.player as Player,
        newPosition,
      );
    }
  }

  /**
   * Checks if a position is currently occupied.
   */
  isPositionOccupied(positionKey: string): boolean {
    return this.players.some(
      (p) => p.positionKey === positionKey && !p.isSentOff,
    );
  }

  calculateLaneStrength(lane: Lane, phase: Phase): number {
    if (this.snapshot) {
      return parseFloat(this.snapshot.laneStrengths[lane][phase].toFixed(2));
    }
    return 0;
  }

  getGoalkeeper(): TacticalPlayer | undefined {
    return this.players.find((p) => p.positionKey === 'GK');
  }

  getSnapshot(): TeamSnapshot | null {
    return this.snapshot;
  }

  /**
   * Effective per-player condition + injury multiplier for in-match actions
   * (open-play shots, direct free kicks, etc.), matching the snapshot/GK path.
   */
  getPlayerConditionMultiplier(player: Player): number {
    const currentFit =
      this.getPlayerEnergy(player.id) ?? player.currentStamina ?? 4.5;
    const cond = ConditionSystem.calculateMultiplier(
      currentFit,
      player.currentStamina,
      player.form,
      player.experience,
    );
    const injuryPenalty = (player as any).injuryPenalty ?? 1.0;
    return cond * injuryPenalty;
  }

  /**
   * Average condition + injury multiplier across active outfield players.
   */
  getTeamConditionAvg(): number {
    let total = 0;
    let count = 0;
    for (const p of this.players) {
      if (p.isSentOff || p.positionKey.includes('GK')) continue;
      total += this.getPlayerConditionMultiplier(p.player as Player);
      count++;
    }
    return count > 0 ? total / count : 1.0;
  }

  /**
   * Average outfield aerial/box attacking ability for corners and indirect FKs (0-20 scale).
   */
  getAvgSetPieceAttack(): number {
    let total = 0;
    let count = 0;
    for (const p of this.players) {
      if (p.isSentOff || p.positionKey.includes('GK')) continue;
      const attrs = (p.player as Player).attributes;
      total +=
        (attrs.strength ?? 10) * 0.4 +
        (attrs.positioning ?? 10) * 0.35 +
        (attrs.finishing ?? 10) * 0.25;
      count++;
    }
    return count > 0 ? total / count : 10;
  }

  /**
   * Average outfield set-piece defending ability for corners and indirect FKs (0-20 scale).
   */
  getAvgSetPieceDefense(): number {
    let total = 0;
    let count = 0;
    for (const p of this.players) {
      if (p.isSentOff || p.positionKey.includes('GK')) continue;
      const attrs = (p.player as Player).attributes;
      total +=
        (attrs.defending ?? 10) * 0.5 +
        (attrs.positioning ?? 10) * 0.3 +
        (attrs.strength ?? 10) * 0.2;
      count++;
    }
    return count > 0 ? total / count : 10;
  }

  /**
   * Get average freeKicks skill of the team (excluding sent off players)
   */
  getAvgFreeKicks(): number {
    const players = this.players.filter(
      (p) => !p.isSentOff && !p.positionKey.includes('GK'),
    );
    if (players.length === 0) return 10;

    let total = 0;
    let count = 0;
    for (const p of players) {
      const player = p.player as Player;
      const freeKicks = player.attributes.freeKicks ?? 10;
      total += freeKicks;
      count++;
    }
    return count > 0 ? total / count : 10;
  }

  /**
   * Get average penalties skill of the team (excluding sent off players)
   */
  getAvgPenalties(): number {
    const players = this.players.filter(
      (p) => !p.isSentOff && !p.positionKey.includes('GK'),
    );
    if (players.length === 0) return 10;

    let total = 0;
    let count = 0;
    for (const p of players) {
      const player = p.player as Player;
      const penalties = player.attributes.penalties ?? 10;
      total += penalties;
      count++;
    }
    return count > 0 ? total / count : 10;
  }

  /**
   * Get the designated set-piece taker if still on the pitch and eligible;
   * otherwise fall back to the strongest eligible on-pitch outfield player
   * using the actual resolution weights (no position bias).
   */
  getBestSetPieceTaker(
    type: 'corner' | 'free_kick' | 'penalty',
  ): TacticalPlayer | undefined {
    const candidates = this.players.filter(
      (p) => !p.isSentOff && !p.positionKey.includes('GK'),
    );
    if (candidates.length === 0) return undefined;

    const designatedId =
      type === 'penalty' ? this.penaltyTakerId : this.freeKickTakerId;
    if (designatedId != null) {
      const designated = candidates.find(
        (p) => (p.player as Player).id === designatedId,
      );
      if (designated) return designated;
    }

    let bestPlayer = candidates[0];
    let bestScore = -Infinity;

    for (const p of candidates) {
      const player = p.player as Player;
      const attrs = player.attributes;
      const composure = attrs.composure ?? 10;
      const finishing = attrs.finishing ?? 10;
      const passing = attrs.passing ?? 10;
      const score =
        type === 'penalty'
          ? (attrs.penalties ?? 10) * 0.55 + finishing * 0.25 + composure * 0.2
          : (attrs.freeKicks ?? 10) * 0.6 +
            finishing * 0.15 +
            passing * 0.15 +
            composure * 0.1;

      if (score > bestScore) {
        bestScore = score;
        bestPlayer = p;
      }
    }

    return bestPlayer;
  }

  /**
   * Order eligible on-pitch players for a penalty shootout:
   *   1. Designated penalty taker first (if on pitch, not sent off, non-GK)
   *   2. Remaining outfielders descending by `penalties * 0.7 + composure * 0.3`
   *   3. Goalkeeper last
   */
  getOrderedPenaltyShootoutKickers(): TacticalPlayer[] {
    const eligible = this.players.filter((p) => !p.isSentOff);
    const outfield: TacticalPlayer[] = [];
    const keepers: TacticalPlayer[] = [];
    for (const p of eligible) {
      if (p.positionKey.includes('GK')) {
        keepers.push(p);
      } else {
        outfield.push(p);
      }
    }

    const score = (p: TacticalPlayer): number => {
      const attrs = (p.player as Player).attributes;
      return (
        (attrs.penalties ?? 10) * 0.55 +
        (attrs.finishing ?? 10) * 0.25 +
        (attrs.composure ?? 10) * 0.2
      );
    };

    outfield.sort((a, b) => {
      const aDesignated =
        this.penaltyTakerId != null &&
        (a.player as Player).id === this.penaltyTakerId;
      const bDesignated =
        this.penaltyTakerId != null &&
        (b.player as Player).id === this.penaltyTakerId;
      if (aDesignated !== bDesignated) return aDesignated ? -1 : 1;
      return score(b) - score(a);
    });

    return [...outfield, ...keepers];
  }

  /**
   * Goalkeeper's set-piece defense rating.
   *
   * Returns 0-20 (the same magnitude as the `freeKicks`
   * attribute). This is the rating the corner / indirect
   * FK / direct FK / penalty formulas multiply by 0.2 to
   * build the defender sum — see `match.engine.ts:resolveCorner`
   * and the set-piece callsites for the formula.
   *
   * The historical implementation used `(... ) / 9`, which
   * put the rating in the 1-22 range and made the GK look
   * arbitrarily weaker on set pieces than the engine-side
   * `getSnapshot().gkRating` would suggest. The /10 divisor
   * here gives a clean 0-20 range — the design intent of
   * 'GK is a 20% factor on set pieces' is now visible in
   * the math (max-skill GK contributes `20 × 0.2 = 4`
   * against the attacker's free-kick sum which lands at
   * ~12 at max skill).
   */
  getGoalkeeperSetPieceRating(): number {
    const gk = this.getGoalkeeper();
    if (!gk) return 10;

    const player = gk.player as Player;
    const injuryPenalty = (player as any).injuryPenalty ?? 1.0;
    return gkSetPieceRating(player.attributes) * injuryPenalty;
  }

  /**
   * Goalkeeper's aerial / box-command rating for corners and indirect free
   * kicks (0-20 scale, all 5 core GK attributes, weights sum to 1.0).
   */
  getGoalkeeperAerialSetPieceRating(): number {
    const gk = this.getGoalkeeper();
    if (!gk) return 10;

    const player = gk.player as Player;
    const attrs = player.attributes;
    const injuryPenalty = (player as any).injuryPenalty ?? 1.0;
    const raw =
      (attrs.gk_aerial ?? 10) * 0.4 +
      (attrs.gk_handling ?? 10) * 0.2 +
      (attrs.gk_reflexes ?? 10) * 0.15 +
      (attrs.positioning ?? 10) * 0.15 +
      (attrs.composure ?? 10) * 0.1;
    return raw * injuryPenalty;
  }
}
