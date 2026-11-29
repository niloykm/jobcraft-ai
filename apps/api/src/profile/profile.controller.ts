import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Headers,
  Post,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import type { CandidateProfile, IngestProfileResponse } from '@jobcraft/shared';
import { readSessionFromHeaders } from '../auth/auth.service';
import { assertApiEntitlement } from '../common/entitlements';
import { IngestProfileDto } from './dto/ingest-profile.dto';
import { ProfileService } from './profile.service';

@Controller('profile')
export class ProfileController {
  constructor(private readonly profileService: ProfileService) {}

  @Get()
  getProfile(
    @Headers() headers: Record<string, string | string[] | undefined>
  ): { profile: CandidateProfile | null } {
    const { workspaceKey } = readSessionFromHeaders(headers);
    return { profile: this.profileService.getProfile(workspaceKey) };
  }

  @Delete()
  clearProfile(
    @Headers() headers: Record<string, string | string[] | undefined>
  ): { cleared: boolean } {
    const { workspaceKey } = readSessionFromHeaders(headers);
    this.profileService.clearProfile(workspaceKey);
    return { cleared: true };
  }

  @Post('ingest')
  async ingest(
    @Headers() headers: Record<string, string | string[] | undefined>,
    @Body() dto: IngestProfileDto
  ): Promise<IngestProfileResponse> {
    await assertApiEntitlement(headers, 'profile_ingest');
    const { workspaceKey } = readSessionFromHeaders(headers);
    return this.profileService.ingest(dto, workspaceKey);
  }

  @Post('parse-file')
  @UseInterceptors(
    FileInterceptor('file', {
      limits: { fileSize: 5 * 1024 * 1024 },
    })
  )
  async parseFile(
    @UploadedFile()
    file?: { originalname: string; mimetype: string; buffer: Buffer }
  ) {
    if (!file) {
      throw new BadRequestException(
        'Attach a resume file (.pdf, .txt, .md, or .tex) to parse.'
      );
    }
    return this.profileService.parseUploadedFile(file);
  }
}
