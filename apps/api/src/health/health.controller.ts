import { Controller, Get } from '@nestjs/common';
import type { HealthResponse } from '@jobcraft/shared';

@Controller('health')
export class HealthController {
  @Get()
  getHealth(): HealthResponse {
    return {
      status: 'ok',
      geminiConfigured: Boolean(process.env.GEMINI_API_KEY?.trim()),
      extractionModel:
        process.env.GEMINI_EXTRACTION_MODEL?.trim() || 'gemini-2.5-flash',
      generationModel:
        process.env.GEMINI_GENERATION_MODEL?.trim() || 'gemini-2.5-pro',
      githubTokenConfigured: Boolean(process.env.GITHUB_TOKEN?.trim()),
      gmailConfigured: Boolean(
        process.env.GMAIL_CLIENT_ID?.trim() &&
          process.env.GMAIL_CLIENT_SECRET?.trim() &&
          process.env.GMAIL_REFRESH_TOKEN?.trim()
      ),
      timestamp: new Date().toISOString(),
    };
  }
}
