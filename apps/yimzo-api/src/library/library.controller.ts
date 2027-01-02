import { Controller, Get } from '@nestjs/common';
import { LibraryService } from './library.service.js';

@Controller('library')
export class LibraryController {
  constructor(private readonly library: LibraryService) {}

  @Get('summary')
  summary() {
    return this.library.summary();
  }
}
