import { Injectable } from '@nestjs/common';
import {
  deduplicateRadarCandidates,
  deduplicateRadarJobRecords,
  listJobSearchProviderStatus,
  resolveBrandConfig,
  runJobSearchProviders,
  type JobSearchProviderInfo,
  type RadarCandidateJob,
  type RadarFeedId,
  type RadarJobRecord,
  type RadarPreferences,
  type RadarScanSourceStat,
} from '@jobcraft/shared';

@Injectable()
export class RadarProvidersService {
  getProviderStatus(
    env: Record<string, string | undefined> = process.env
  ): JobSearchProviderInfo[] {
    return listJobSearchProviderStatus(env);
  }

  deduplicate(candidates: RadarCandidateJob[]): RadarCandidateJob[] {
    return deduplicateRadarCandidates(candidates);
  }

  deduplicateRecords(records: RadarJobRecord[]): RadarJobRecord[] {
    return deduplicateRadarJobRecords(records);
  }

  async search(
    preferences: RadarPreferences,
    enabledSourcesOverride?: RadarFeedId[]
  ): Promise<{
    candidates: RadarCandidateJob[];
    sourceStats: RadarScanSourceStat[];
    warnings: string[];
    providers: JobSearchProviderInfo[];
  }> {
    const brand = resolveBrandConfig(process.env);
    const userAgent =
      brand.productName
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '') || 'jobcraft-ats';

    return runJobSearchProviders(preferences, {
      env: process.env,
      userAgent,
      enabledSourcesOverride,
    });
  }
}
