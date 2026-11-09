import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { BankruptcyService } from './bankruptcy.service';

/**
 * Retries bankruptcy system mail that failed after the conversion
 * transaction committed. Mail is out-of-transaction by design, so this is
 * the only delivery guarantee.
 */
@Injectable()
export class BankruptcyMailRetryService {
  private readonly logger = new Logger(BankruptcyMailRetryService.name);

  constructor(private readonly bankruptcyService: BankruptcyService) {}

  @Cron('*/10 * * * *')
  async retry(): Promise<void> {
    try {
      const count = await this.bankruptcyService.retryPendingMails();
      if (count > 0) {
        this.logger.log(`Retried ${count} bankruptcy mail event(s)`);
      }
    } catch (error) {
      this.logger.error(
        `Bankruptcy mail retry failed: ${
          error instanceof Error ? error.message : String(error)
        }`,
        error instanceof Error ? error.stack : undefined,
      );
    }
  }
}
