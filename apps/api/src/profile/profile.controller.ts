import { Body, Controller, Get, Post } from '@nestjs/common';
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
}
