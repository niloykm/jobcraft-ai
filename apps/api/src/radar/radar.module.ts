import { Module } from '@nestjs/common';
import { ApplicationsModule } from '../applications/applications.module';
import { GmailModule } from '../gmail/gmail.module';
import { JobsModule } from '../jobs/jobs.module';
import { RadarController } from './radar.controller';
import { RadarProvidersService } from './radar-providers.service';
import { RadarService } from './radar.service';

@Module({
  imports: [GmailModule, JobsModule, ApplicationsModule],
  controllers: [RadarController],
  providers: [RadarProvidersService, RadarService],
})
export class RadarModule {}
