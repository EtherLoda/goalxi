import { ValidationException } from '@/exceptions/validation.exception';
import { MatchEntity, PlayerEntity } from '@goalxi/database';
import { Repository } from 'typeorm';
import { MailReferenceService } from './mail-reference.service';

const MATCH_ID = '67633dcd-2e1c-4642-9c1c-2a57c55624ed';

function createService() {
  const playerRepository = {
    findOne: jest.fn(),
  } as unknown as Repository<PlayerEntity>;
  const matchRepository = {
    findOne: jest.fn(),
  } as unknown as Repository<MatchEntity>;

  return {
    service: new MailReferenceService(playerRepository, matchRepository),
    playerRepository,
    matchRepository,
  };
}

describe('MailReferenceService', () => {
  it('resolves player and match tokens in first-seen order', async () => {
    const { service, playerRepository, matchRepository } = createService();
    (playerRepository.findOne as jest.Mock).mockResolvedValue({
      id: 100000001,
      name: 'Qiang Ma',
    });
    (matchRepository.findOne as jest.Mock).mockResolvedValue({
      id: MATCH_ID,
      homeTeam: { name: 'Home FC' },
      awayTeam: { name: 'Away FC' },
    });

    const result = await service.resolve(
      `Check @100000001 and #${MATCH_ID.toUpperCase()}`,
    );

    expect(result.references).toEqual([
      {
        type: 'PLAYER',
        id: '100000001',
        label: 'Qiang Ma',
        ordinal: 0,
        raw: '@100000001',
        index: 6,
      },
      {
        type: 'MATCH',
        id: MATCH_ID,
        label: 'Home FC vs Away FC',
        ordinal: 1,
        raw: `#${MATCH_ID.toUpperCase()}`,
        index: 21,
      },
    ]);
    expect(result.preview).toBe('Check @Qiang Ma and #Home FC vs Away FC');
  });

  it('deduplicates repeated tokens by type and id', async () => {
    const { service, playerRepository } = createService();
    (playerRepository.findOne as jest.Mock).mockResolvedValue({
      id: 42,
      name: 'Duplicate Player',
    });

    const result = await service.resolve('@42 @42');

    expect(result.references).toHaveLength(1);
    expect(playerRepository.findOne).toHaveBeenCalledTimes(1);
  });

  it('leaves malformed tokens untouched', async () => {
    const { service, playerRepository, matchRepository } = createService();

    const result = await service.resolve('@abc #123 #not-a-uuid');

    expect(result.references).toEqual([]);
    expect(result.preview).toBe('@abc #123 #not-a-uuid');
    expect(playerRepository.findOne).not.toHaveBeenCalled();
    expect(matchRepository.findOne).not.toHaveBeenCalled();
  });

  it('rejects a well-shaped token whose target does not exist', async () => {
    const { service, playerRepository } = createService();
    (playerRepository.findOne as jest.Mock).mockResolvedValue(null);

    await expect(service.resolve('@999999999')).rejects.toBeInstanceOf(
      ValidationException,
    );
  });

  it('rejects more than ten unique references', async () => {
    const { service, playerRepository } = createService();
    (playerRepository.findOne as jest.Mock).mockResolvedValue({
      id: 1,
      name: 'Player',
    });

    const body = Array.from({ length: 11 }, (_, i) => `@${i + 1}`).join(' ');

    await expect(service.resolve(body)).rejects.toBeInstanceOf(
      ValidationException,
    );
  });
});
