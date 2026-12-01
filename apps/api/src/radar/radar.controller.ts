import {
  Body,
  Controller,
  Delete,
  Get,
  Headers,
  Param,
  Patch,
  Post,
  Put,
  Res,
} from '@nestjs/common';
import type {
  ApplicationPacket,
  JobSearchProviderInfo,
  RadarDigestResponse,
  RadarJobRecord,
  RadarNotification,
  RadarPreferences,
  RadarQueueItem,
  RadarScanResponse,
  RadarStateResponse,
} from '@jobcraft/shared';
import type { Response } from 'express';
import { AuthService, readSessionFromHeaders } from '../auth/auth.service';
import {
  assertApiEntitlement,
  assertCanGeneratePacket,
  recordApiEntitlementUsage,
} from '../common/entitlements';
import { StorageService } from '../storage/storage.service';
import {
  CreateRadarDigestDto,
  EnqueueRadarItemDto,
  GenerateRadarJobKitDto,
  MarkRadarNotificationsDto,
  RadarScanDto,
  UpdateRadarJobDto,
  UpdateRadarPreferencesDto,
} from './dto/radar.dto';
import { RadarProvidersService } from './radar-providers.service';
import { RadarService } from './radar.service';

@Controller('radar')
export class RadarController {
  constructor(
    private readonly radarService: RadarService,
    private readonly radarProviders: RadarProvidersService,
    private readonly authService: AuthService,
    private readonly storage: StorageService
  ) {}

  @Get('providers')
  getProviders(
    @Res({ passthrough: true }) res: Response
  ): { providers: JobSearchProviderInfo[] } {
    res.setHeader('Cache-Control', 'no-store');
    return { providers: this.radarProviders.getProviderStatus() };
  }

  @Get('state')
  getState(
    @Headers() headers: Record<string, string | string[] | undefined>
  ): RadarStateResponse {
    const { workspaceKey } = readSessionFromHeaders(headers);
    return this.radarService.getState(workspaceKey);
  }

  @Put('preferences')
  updatePreferences(
    @Headers() headers: Record<string, string | string[] | undefined>,
    @Body() dto: UpdateRadarPreferencesDto
  ): { preferences: RadarPreferences } {
    const { workspaceKey } = readSessionFromHeaders(headers);
    return {
      preferences: this.radarService.updatePreferences(dto, workspaceKey),
    };
  }

  @Post('queue')
  enqueue(
    @Headers() headers: Record<string, string | string[] | undefined>,
    @Body() dto: EnqueueRadarItemDto
  ): { queue: RadarQueueItem[] } {
    const { workspaceKey } = readSessionFromHeaders(headers);
    return { queue: this.radarService.enqueueItem(dto, workspaceKey) };
  }

  @Delete('queue/:id')
  removeQueue(
    @Headers() headers: Record<string, string | string[] | undefined>,
    @Param('id') id: string
  ): { deleted: boolean; queue: RadarQueueItem[] } {
    const { workspaceKey } = readSessionFromHeaders(headers);
    return this.radarService.removeQueueItem(id, workspaceKey);
  }

  @Post('scan')
  async scan(
    @Headers() headers: Record<string, string | string[] | undefined>,
    @Body() dto: RadarScanDto,
    @Res({ passthrough: true }) res: Response
  ): Promise<RadarScanResponse> {
    res.setHeader('Cache-Control', 'no-store');
    await assertApiEntitlement(headers, 'radar_scan');
    const result = await this.radarService.scan(headers, dto);
    this.authService.applyCookies(res, result.cookies, headers);
    await recordApiEntitlementUsage(
      headers,
      'radar_scan',
      (ev) => this.storage.recordUsage(ev.workspaceKey, ev),
      { evaluated: result.response.summary.totalEvaluated }
    );
    return result.response;
  }

  @Patch('jobs/:id')
  updateJob(
    @Headers() headers: Record<string, string | string[] | undefined>,
    @Param('id') id: string,
    @Body() dto: UpdateRadarJobDto
  ): RadarJobRecord {
    const { workspaceKey } = readSessionFromHeaders(headers);
    return this.radarService.updateJob(id, dto, workspaceKey);
  }

  @Post('jobs/:id/kit')
  async generateKit(
    @Headers() headers: Record<string, string | string[] | undefined>,
    @Param('id') id: string,
    @Body() dto: GenerateRadarJobKitDto,
    @Res({ passthrough: true }) res: Response
  ): Promise<{ job: RadarJobRecord; packet: ApplicationPacket }> {
    res.setHeader('Cache-Control', 'no-store');
    const { workspaceKey } = readSessionFromHeaders(headers);
    await assertCanGeneratePacket(headers, {
      currentPacketCount: this.storage.getApplications(workspaceKey).length,
      jobId: id,
    });
    const result = await this.radarService.generateKitForJob(headers, id, dto);
    this.authService.applyCookies(res, result.cookies, headers);
    await recordApiEntitlementUsage(
      headers,
      'packet_generate',
      (ev) => this.storage.recordUsage(ev.workspaceKey, ev),
      { packetId: result.packet.id, radarJobId: id }
    );
    return { job: result.job, packet: result.packet };
  }

  @Patch('notifications')
  markRead(
    @Headers() headers: Record<string, string | string[] | undefined>,
    @Body() dto: MarkRadarNotificationsDto
  ): { notifications: RadarNotification[] } {
    const { workspaceKey } = readSessionFromHeaders(headers);
    return {
      notifications: this.radarService.markNotificationsRead(
        dto.ids,
        workspaceKey
      ),
    };
  }

  @Post('notifications/digest')
  async createDigest(
    @Headers() headers: Record<string, string | string[] | undefined>,
    @Body() dto: CreateRadarDigestDto,
    @Res({ passthrough: true }) res: Response
  ): Promise<RadarDigestResponse> {
    const result = await this.radarService.createDigest(headers, dto);
    this.authService.applyCookies(res, result.cookies);
    return result.digest;
  }
}
