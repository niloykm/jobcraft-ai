import { Module } from '@nestjs/common';
import { ApplicationsModule } from './applications/applications.module';
import { AuthModule } from './auth/auth.module';
import { GmailModule } from './gmail/gmail.module';
import { HealthController } from './health/health.controller';
import { JobsModule } from './jobs/jobs.module';
import { ProfileModule } from './profile/profile.module';
import { RadarModule } from './radar/radar.module';
import { StorageModule } from './storage/storage.module';

@Module({
  imports: [
    StorageModule,
    AuthModule,
    GmailModule,
    ProfileModule,
    JobsModule,
    ApplicationsModule,
    RadarModule,
  ],
  controllers: [HealthController],
})
export class AppModule {}
