import { Body, Controller, Delete, Get, Param, Patch, Post } from '@nestjs/common';
import type { ApplicationPacket } from '@jobcraft/shared';
import { ApplicationsService } from './applications.service';
import { GenerateApplicationDto } from './dto/generate-application.dto';
import { UpdateApplicationDto } from './dto/update-application.dto';

@Controller('applications')
export class ApplicationsController {
  constructor(private readonly applicationsService: ApplicationsService) {}

  @Post('generate')
  async generate(@Body() dto: GenerateApplicationDto): Promise<ApplicationPacket> {
    return this.applicationsService.generate(dto);
  }

  @Get()
  getAll(): { applications: ApplicationPacket[] } {
    return { applications: this.applicationsService.getAll() };
  }

  @Patch(':id')
  update(
    @Param('id') id: string,
    @Body() dto: UpdateApplicationDto
  ): ApplicationPacket {
    return this.applicationsService.update(id, dto);
  }

  @Delete(':id')
  delete(@Param('id') id: string): { deleted: boolean; id: string } {
    return this.applicationsService.delete(id);
  }
}
