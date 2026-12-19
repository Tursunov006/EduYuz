import { IsNotEmpty, IsString, MaxLength } from 'class-validator';

export class PortalSessionDto {
  /** Telegram Mini App'dagi `window.Telegram.WebApp.initData` qatori, o'zgartirilmagan holda. */
  @IsNotEmpty({ message: 'initData kiritilishi shart' })
  @IsString()
  @MaxLength(4096)
  initData: string;
}
