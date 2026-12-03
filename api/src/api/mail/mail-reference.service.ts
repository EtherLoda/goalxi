import { ErrorCode } from '@/constants/error-code.constant';
import { ValidationException } from '@/exceptions/validation.exception';
import {
  MailMessageReferenceEntity,
  MailReferenceType,
  MatchEntity,
  PlayerEntity,
} from '@goalxi/database';
import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { EntityManager, Repository } from 'typeorm';
import {
  MAIL_MAX_REFERENCES,
  MAIL_PREVIEW_MAX_LENGTH,
  MATCH_REF_SOURCE,
  PLAYER_REF_SOURCE,
} from './mail.constants';

export interface ResolvedMailReference {
  type: MailReferenceType;
  /** Player id or match id as decimal string. */
  id: string;
  label: string;
  ordinal: number;
  /** Exact token text, used to replace it in the preview. */
  raw: string;
  index: number;
}

export interface ResolvedMailReferences {
  references: ResolvedMailReference[];
  preview: string;
}

interface TokenMatch {
  type: MailReferenceType;
  id: string;
  raw: string;
  index: number;
}

@Injectable()
export class MailReferenceService {
  constructor(
    @InjectRepository(PlayerEntity)
    private readonly playerRepository: Repository<PlayerEntity>,
    @InjectRepository(MatchEntity)
    private readonly matchRepository: Repository<MatchEntity>,
  ) {}

  /**
   * Finds `@<playerId>` and `#<matchUuid>` tokens, validates the targets
   * and returns a preview with each token replaced by `@name` / `#label`.
   *
   * Tokens whose shape does not match are left untouched. A well-shaped
   * token that points at a missing entity is a hard error (M007) — silently
   * dropping it would leave a visible token with no link.
   */
  async resolve(body: string): Promise<ResolvedMailReferences> {
    const tokens = this.collectTokens(body);

    if (tokens.length === 0) {
      return { references: [], preview: this.toPreview(body) };
    }

    const unique = this.dedupe(tokens);
    if (unique.length > MAIL_MAX_REFERENCES) {
      throw new ValidationException(ErrorCode.M010);
    }

    const references: ResolvedMailReference[] = [];
    for (const token of unique) {
      const label =
        token.type === 'PLAYER'
          ? await this.resolvePlayerLabel(token.id)
          : await this.resolveMatchLabel(token.id);

      references.push({
        type: token.type,
        id: token.id,
        label,
        ordinal: references.length,
        raw: token.raw,
        index: token.index,
      });
    }

    return { references, preview: this.buildPreview(body, references) };
  }

  /**
   * Writes the immutable references for one message. Call inside the same
   * transaction as the message insert.
   */
  async persist(
    manager: EntityManager,
    messageId: string,
    references: ResolvedMailReference[],
  ): Promise<void> {
    if (references.length === 0) {
      return;
    }

    await manager.insert(
      MailMessageReferenceEntity,
      references.map((reference) => ({
        messageId,
        refType: reference.type,
        refId: reference.id,
        label: reference.label,
        ordinal: reference.ordinal,
      })),
    );
  }

  private collectTokens(body: string): TokenMatch[] {
    const tokens: TokenMatch[] = [];

    for (const match of body.matchAll(new RegExp(PLAYER_REF_SOURCE, 'g'))) {
      tokens.push({
        type: 'PLAYER',
        id: match[1],
        raw: match[0],
        index: match.index ?? 0,
      });
    }

    for (const match of body.matchAll(new RegExp(MATCH_REF_SOURCE, 'g'))) {
      tokens.push({
        type: 'MATCH',
        id: match[1].toLowerCase(),
        raw: match[0],
        index: match.index ?? 0,
      });
    }

    return tokens.sort((a, b) => a.index - b.index);
  }

  private dedupe(tokens: TokenMatch[]): TokenMatch[] {
    const seen = new Set<string>();
    const unique: TokenMatch[] = [];

    for (const token of tokens) {
      const key = `${token.type}:${token.id}`;
      if (seen.has(key)) {
        continue;
      }
      seen.add(key);
      unique.push(token);
    }

    return unique;
  }

  private async resolvePlayerLabel(id: string): Promise<string> {
    const player = await this.playerRepository.findOne({
      where: { id: Number(id) },
      select: ['id', 'name'],
    });

    if (!player) {
      throw new ValidationException(ErrorCode.M007);
    }

    return this.truncateLabel(player.name || `Player #${id}`);
  }

  private async resolveMatchLabel(id: string): Promise<string> {
    const match = await this.matchRepository.findOne({
      where: { id: Number(id) },
    });

    if (!match) {
      throw new ValidationException(ErrorCode.M007);
    }

    const home = match.homeTeam?.name ?? 'Home';
    const away = match.awayTeam?.name ?? 'Away';
    return this.truncateLabel(`${home} vs ${away}`);
  }

  private buildPreview(
    body: string,
    references: ResolvedMailReference[],
  ): string {
    let preview = body;
    for (const reference of references) {
      const symbol = reference.type === 'PLAYER' ? '@' : '#';
      preview = preview.replaceAll(
        reference.raw,
        () => `${symbol}${reference.label}`,
      );
    }
    return this.toPreview(preview);
  }

  private toPreview(value: string): string {
    const collapsed = value.replace(/\s+/g, ' ').trim();
    return collapsed.slice(0, MAIL_PREVIEW_MAX_LENGTH);
  }

  private truncateLabel(value: string): string {
    return value.trim().slice(0, 160);
  }
}
