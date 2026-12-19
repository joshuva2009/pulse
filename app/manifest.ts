import type { MetadataRoute } from 'next';

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'Pulse Emergency Triage',
    short_name: 'Pulse',
    description:
      'Automated Emergency Triage & Zero-Delay Routing for NH45 Corridor.',
    start_url: '/',
    display: 'standalone',
    background_color: '#FAFAFA',
    theme_color: '#0B0B0C',
  };
}
