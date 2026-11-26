import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Post,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import type { CandidateProfile, IngestProfileResponse } from '@jobcraft/shared';
import { IngestProfileDto } from './dto/ingest-profile.dto';
import { ProfileService } from './profile.service';

@Controller('profile')
export class ProfileController {
  constructor(private readonly profileService: ProfileService) {}

  @Get()
  getProfile(): { profile: CandidateProfile | null } {
    return { profile: this.profileService.getProfile() };
  }

  @Post('ingest')
  async ingest(@Body() dto: IngestProfileDto): Promise<IngestProfileResponse> {
    return this.profileService.ingest(dto);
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
