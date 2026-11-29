import { Body, Controller, Delete, Get, Headers, Param, Patch, Post, Res } from '@nestjs/common';
import type {
  ApplicationPacket,
  CreateGmailDraftResponse,
} from '@jobcraft/shared';
import type { Response } from 'express';
import { AuthService, readSessionFromHeaders } from '../auth/auth.service';
import { assertApiEntitlement, assertCanGeneratePacket } from '../common/entitlements';
import { ApplicationsService } from './applications.service';
import { CreateGmailDraftDto } from './dto/create-gmail-draft.dto';
import { GenerateApplicationDto } from './dto/generate-application.dto';
import { UpdateApplicationDto } from './dto/update-application.dto';

@Controller('applications')
export class ApplicationsController {
  constructor(
    private readonly applicationsService: ApplicationsService,
    private readonly authService: AuthService
  ) {}

  @Post('generate')
  async generate(
    @Headers() headers: Record<string, string | string[] | undefined>,
    @Body() dto: GenerateApplicationDto
  ): Promise<ApplicationPacket> {
    const { workspaceKey } = readSessionFromHeaders(headers);
    const currentPacketCount = this.applicationsService.getAll(workspaceKey).length;
    await assertCanGeneratePacket(headers, {
      currentPacketCount,
      jobId: dto.jobId ?? dto.job?.id,
    });
    return this.applicationsService.generate(dto, workspaceKey);
  }

  @Post('gmail-draft')
  async createGmailDraft(
    @Headers() headers: Record<string, string | string[] | undefined>,
    @Body() dto: CreateGmailDraftDto,
    @Res({ passthrough: true }) res: Response
  ): Promise<CreateGmailDraftResponse> {
    await assertApiEntitlement(headers, 'gmail_draft');
    const result = await this.applicationsService.createGmailDraft(dto, headers);
    this.authService.applyCookies(res, result.cookies);
    return {
      draftId: result.draftId,
      messageId: result.messageId,
      gmailDraftUrl: result.gmailDraftUrl,
    };
  }

  @Get()
  getAll(
    @Headers() headers: Record<string, string | string[] | undefined>
  ): { applications: ApplicationPacket[] } {
    const { workspaceKey } = readSessionFromHeaders(headers);
    return { applications: this.applicationsService.getAll(workspaceKey) };
  }

  @Patch(':id')
  update(
    @Headers() headers: Record<string, string | string[] | undefined>,
    @Param('id') id: string,
    @Body() dto: UpdateApplicationDto
  ): ApplicationPacket {
    const { workspaceKey } = readSessionFromHeaders(headers);
    return this.applicationsService.update(id, dto, workspaceKey);
  }

  @Delete(':id')
  delete(
    @Headers() headers: Record<string, string | string[] | undefined>,
    @Param('id') id: string
  ): { deleted: boolean; id: string } {
    const { workspaceKey } = readSessionFromHeaders(headers);
    return this.applicationsService.delete(id, workspaceKey);
  }
}
