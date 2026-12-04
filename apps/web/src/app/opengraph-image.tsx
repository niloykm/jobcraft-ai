import { ImageResponse } from 'next/og';
import { brandConfig, brandPalette } from '@/lib/brand';

export const dynamic = 'force-static';
export const alt = `${brandConfig.productName} — Grounded ATS Alignment & Application Packets`;
export const size = {
  width: 1200,
  height: 630,
};
export const contentType = 'image/png';

export default function OpenGraphImage() {
  const accent = brandPalette?.primary ?? '#1D4ED8';
  const accentSoft = brandPalette?.soft ?? '#EFF6FF';

  return new ImageResponse(
    (
      <div
        style={{
          width: '100%',
          height: '100%',
          display: 'flex',
          flexDirection: 'column',
          justifyContent: 'space-between',
          backgroundColor: '#F8F9FA',
          padding: '56px',
          fontFamily: 'ui-sans-serif, system-ui, -apple-system, sans-serif',
        }}
      >
        <div
          style={{
            display: 'flex',
            flexDirection: 'column',
            justifyContent: 'space-between',
            width: '100%',
            height: '100%',
            backgroundColor: '#FFFFFF',
            border: '2px solid #DCE1E7',
            borderRadius: '28px',
            padding: '52px',
          }}
        >
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '18px' }}>
              <div
                style={{
                  width: '60px',
                  height: '60px',
                  borderRadius: '16px',
                  backgroundColor: accent,
                  color: '#FFFFFF',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  fontSize: '26px',
                  fontWeight: 800,
                  letterSpacing: '-0.03em',
                }}
              >
                {brandConfig.logoMonogram}
              </div>
              <div style={{ display: 'flex', flexDirection: 'column' }}>
                <div
                  style={{
                    fontSize: '28px',
                    fontWeight: 700,
                    color: '#111827',
                    letterSpacing: '-0.02em',
                  }}
                >
                  {brandConfig.productName}
                </div>
                <div
                  style={{
                    fontSize: '18px',
                    color: '#4B5563',
                  }}
                >
                  {brandConfig.tagline}
                </div>
              </div>
            </div>

            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '10px',
                padding: '10px 18px',
                borderRadius: '999px',
                backgroundColor: accentSoft,
                color: accent,
                fontSize: '17px',
                fontWeight: 600,
              }}
            >
              Verified Candidate Grounding
            </div>
          </div>

          <div
            style={{
              display: 'flex',
              flexDirection: 'column',
              gap: '20px',
              maxWidth: '940px',
            }}
          >
            <div
              style={{
                fontSize: '54px',
                fontWeight: 800,
                lineHeight: 1.12,
                color: '#111827',
                letterSpacing: '-0.03em',
              }}
            >
              Turn job posts into grounded ATS alignment and tailored application packets.
            </div>
            <div
              style={{
                fontSize: '24px',
                lineHeight: 1.4,
                color: '#374151',
              }}
            >
              Verify skills against real resume and GitHub evidence, scan Job Radar feeds, and export single-column ATS PDFs or Gmail drafts.
            </div>
          </div>

          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              borderTop: '1px solid #DCE1E7',
              paddingTop: '28px',
            }}
          >
            <div style={{ display: 'flex', gap: '14px' }}>
              {[
                'Grounded ATS Audit',
                'Job Radar Feed',
                'Single-Column PDF Packets',
              ].map((label) => (
                <div
                  key={label}
                  style={{
                    padding: '10px 18px',
                    borderRadius: '12px',
                    backgroundColor: '#EEF1F4',
                    color: '#111827',
                    fontSize: '18px',
                    fontWeight: 600,
                  }}
                >
                  {label}
                </div>
              ))}
            </div>
            <div
              style={{
                fontSize: '18px',
                fontWeight: 600,
                color: '#4B5563',
              }}
            >
              jobcraft-ats.vercel.app
            </div>
          </div>
        </div>
      </div>
    ),
    {
      ...size,
    }
  );
}
