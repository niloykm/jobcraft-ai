import { Body, Controller, Delete, Get, Headers, Param, Post } from '@nestjs/common';
import type { ParsedJobPost } from '@jobcraft/shared';
import { readSessionFromHeaders } from '../auth/auth.service';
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
    const { workspaceKey } = readSessionFromHeaders(headers);
    return this.jobsService.intake(dto, workspaceKey);
  }

  @Get()
  getJobs(
    @Headers() headers: Record<string, string | string[] | undefined>
  ): { jobs: ParsedJobPost[] } {
    const { workspaceKey } = readSessionFromHeaders(headers);
    return { jobs: this.jobsService.getJobs(workspaceKey) };
  }

  @Delete(':id')
  deleteJob(
    @Headers() headers: Record<string, string | string[] | undefined>,
    @Param('id') id: string
  ): { deleted: boolean; id: string } {
    const { workspaceKey } = readSessionFromHeaders(headers);
    return this.jobsService.deleteJob(id, workspaceKey);
  }
}
