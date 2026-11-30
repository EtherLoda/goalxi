import { Injectable, Inject } from '@nestjs/common';
import { LOGGER_SERVICE, PinoLoggerService } from '@goalxi/logger';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import {
  DEFAULT_COUNTRY_CODE,
  LeagueEntity,
  formatLeagueCode,
} from '@goalxi/database';

interface LeagueConfig {
  country: string;
  tier: number;
  tierDivision: number;
  parentLeagueId?: string;
}

/**
 * Options bag for `generatePyramid`. `small: true` builds
 * a 2-league pyramid (1 L1 + 1 L2) for local dev — every
 * other shape is the production 1+4+16+64=85-league pyramid.
 * `country` reserves multi-country support (defaults to `'CN'`).
 */
export interface GeneratePyramidOptions {
  small?: boolean;
  country?: string;
}

@Injectable()
export class LeagueGenerator {
  constructor(
    @Inject(LOGGER_SERVICE)
    private readonly logger: PinoLoggerService,
    @InjectRepository(LeagueEntity)
    private readonly leagueRepo: Repository<LeagueEntity>,
  ) {}

  async isAlreadyInitialized(country = DEFAULT_COUNTRY_CODE): Promise<boolean> {
    const count = await this.leagueRepo.count({ where: { country } });
    return count > 0;
  }

  async generatePyramid(options: GeneratePyramidOptions = {}): Promise<void> {
    const country = (options.country ?? DEFAULT_COUNTRY_CODE).toUpperCase();
    if (await this.isAlreadyInitialized(country)) {
      this.logger.info(
        `[LeagueGenerator] Leagues for ${country} already exist, skipping`,
      );
      return;
    }

    if (options.small) {
      // Local-dev pyramid: I + II.1 = 2 leagues (32 teams).
      const l1 = await this.createLeague({
        country,
        tier: 1,
        tierDivision: 1,
      });
      await this.createLeague({
        country,
        tier: 2,
        tierDivision: 1,
        parentLeagueId: l1.id,
      });
      this.logger.info(
        `[LeagueGenerator] Small pyramid complete for ${country}: 2 leagues (I + II.1)`,
      );
      return;
    }

    // L1: 1 league (I)
    const l1 = await this.createLeague({
      country,
      tier: 1,
      tierDivision: 1,
    });
    this.logger.info(`[LeagueGenerator] Created ${country} L1: ${l1.name}`);

    // L2: 4 leagues (II.1 .. II.4), each parent is I
    const l2Ids: string[] = [];
    for (let d = 1; d <= 4; d++) {
      const league = await this.createLeague({
        country,
        tier: 2,
        tierDivision: d,
        parentLeagueId: l1.id,
      });
      l2Ids.push(league.id);
    }
    this.logger.info(`[LeagueGenerator] Created ${country} L2: II.1..II.4`);

    // L3: 16 leagues (III.1 .. III.16), grouped under L2 divisions
    const l3Ids: string[] = [];
    for (let d = 1; d <= 16; d++) {
      const l2Division = Math.ceil(d / 4);
      const league = await this.createLeague({
        country,
        tier: 3,
        tierDivision: d,
        parentLeagueId: l2Ids[l2Division - 1],
      });
      l3Ids.push(league.id);
    }
    this.logger.info(`[LeagueGenerator] Created ${country} L3: III.1..III.16`);

    // L4: 64 leagues (IV.1 .. IV.64), grouped under L3 divisions
    for (let d = 1; d <= 64; d++) {
      const l3Division = Math.ceil(d / 4);
      await this.createLeague({
        country,
        tier: 4,
        tierDivision: d,
        parentLeagueId: l3Ids[l3Division - 1],
      });
    }
    this.logger.info(`[LeagueGenerator] Created ${country} L4: IV.1..IV.64`);

    this.logger.info(
      `[LeagueGenerator] Pyramid complete for ${country}: 85 leagues total`,
    );
  }

  private async createLeague(config: LeagueConfig): Promise<LeagueEntity> {
    const league = this.leagueRepo.create({
      name: formatLeagueCode(config.tier, config.tierDivision),
      country: config.country,
      tier: config.tier,
      tierDivision: config.tierDivision,
      maxTeams: 16,
      promotionSlots: 1,
      playoffSlots: 4,
      relegationSlots: 4,
      status: 'active',
      parentLeagueId: config.parentLeagueId as any,
    });

    return this.leagueRepo.save(league);
  }
}
