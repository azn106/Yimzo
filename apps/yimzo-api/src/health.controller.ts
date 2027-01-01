import { Controller, Get } from '@nestjs/common';
import { Public } from './auth/public.decorator.js';

@Public()
@Controller('health')
export class HealthController {
  @Get()
  health(): { ok: true; application: 'yimzo'; runtime: 'downtify-native' } {
    return { ok: true, application: 'yimzo', runtime: 'downtify-native' };
  }
}
