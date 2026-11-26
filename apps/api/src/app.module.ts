import { Module } from '@nestjs/common';
import { ApplicationsModule } from './applications/applications.module';
import { HealthController } from './health/health.controller';
import { JobsModule } from './jobs/jobs.module';
import { ProfileModule } from './profile/profile.module';
import { StorageModule } from './storage/storage.module';

@Module({
  imports: [StorageModule, ProfileModule, JobsModule, ApplicationsModule],
  controllers: [HealthController],
})
export class AppModule {}
