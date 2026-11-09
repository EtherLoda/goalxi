import { PageOptionsDto } from '@/common/dto/offset-pagination/page-options.dto';
import { IsEnum, IsOptional } from 'class-validator';
import { MailThreadFilter } from '../mail.constants';

export class ListThreadsReqDto extends PageOptionsDto {
  @IsOptional()
  @IsEnum(MailThreadFilter)
  filter?: MailThreadFilter = MailThreadFilter.ALL;
}
