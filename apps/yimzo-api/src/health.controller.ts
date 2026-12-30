import { Controller, Get } from '@nestjs/common';

@Controller('health')
export class HealthController {
  @Get()
  health(): { ok: true; application: 'yimzo'; runtime: 'downtify-native' } {
    return { ok: true, application: 'yimzo', runtime: 'downtify-native' };
  }
}
