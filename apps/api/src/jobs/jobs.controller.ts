import { Body, Controller, Delete, Get, Headers, Param, Post } from '@nestjs/common';
import type { ParsedJobPost } from '@jobcraft/shared';
import { assertApiEntitlement } from '../common/entitlements';
import { JobIntakeDto } from './dto/job-intake.dto';
import { JobsService } from './jobs.service';

@Controller('jobs')
export class JobsController {
  constructor(private readonly jobsService: JobsService) {}

  @Post('intake')
  async intake(
    @Headers() headers: Record<string, string | string[] | undefined>,
    @Body() dto: JobIntakeDto
  ): Promise<ParsedJobPost> {
    await assertApiEntitlement(headers, 'job_intake');
    return this.jobsService.intake(dto);
  }

  @Get()
  getJobs(): { jobs: ParsedJobPost[] } {
    return { jobs: this.jobsService.getJobs() };
  }

  @Delete(':id')
  deleteJob(@Param('id') id: string): { deleted: boolean; id: string } {
    return this.jobsService.deleteJob(id);
  }
}
