import fs from 'node:fs';
import path from 'node:path';
import { NextResponse } from 'next/server';
import { serverError } from '@/lib/api-helpers';
import { supabaseAdmin } from '@/lib/supabase/admin';
import type { UserRole } from '@/lib/types';

export interface DirectoryEntry {
  role: UserRole;
  login_id: string;
  email: string;
  label: string;
  subtitle: string;
}

const ROLE_ORDER: Record<UserRole, number> = {
  rider: 1,
  dispatcher: 2,
  paramedic: 3,
  hospital: 4,
};

/**
 * Public non-sensitive directory of seeded demo stations/facilities.
 * Exposes ONLY role, Login ID (badge_id), demo email, and non-medical facility/unit labels.
 * Never returns passwords or patient medical fields (blood group, allergies, ICE).
 */
export async function GET() {
  try {
    const [accountsRes, hospitalsRes, ambulancesRes, profilesRes] =
      await Promise.all([
        supabaseAdmin
          .from('user_accounts')
          .select(
            'role, badge_id, email, full_name, hospital_id, ambulance_id, profile_id'
          )
          .ilike('email', '%@pulse.app')
          .not('badge_id', 'is', null),
        supabaseAdmin
          .from('hospitals')
          .select('id, name, district, category, facility_tier'),
        supabaseAdmin.from('ambulances').select('id, code, driver_name'),
        supabaseAdmin.from('profiles').select('id, nfc_uid'),
      ]);

    if (
      !accountsRes.error &&
      accountsRes.data &&
      accountsRes.data.length > 0
    ) {
      const hospMap = new Map(
        (hospitalsRes.data ?? []).map((h) => [h.id, h])
      );
      const ambMap = new Map(
        (ambulancesRes.data ?? []).map((a) => [a.id, a])
      );
      const profMap = new Map(
        (profilesRes.data ?? []).map((p) => [p.id, p])
      );

      const entries: DirectoryEntry[] = accountsRes.data
        .filter((row) => Boolean(row.badge_id))
        .map((row) => {
          const role = row.role as UserRole;
          const loginId = row.badge_id as string;

          if (role === 'hospital' && row.hospital_id) {
            const hosp = hospMap.get(row.hospital_id);
            const tier = (hosp?.facility_tier ?? 'hospital')
              .replace(/_/g, ' ')
              .toUpperCase();
            return {
              role,
              login_id: loginId,
              email: row.email,
              label: hosp?.name ?? row.full_name,
              subtitle: [hosp?.district ?? 'NH45', hosp?.category ?? 'Hospital', tier]
                .filter(Boolean)
                .join(' · '),
            };
          }

          if (role === 'paramedic' && row.ambulance_id) {
            const amb = ambMap.get(row.ambulance_id);
            return {
              role,
              login_id: loginId,
              email: row.email,
              label: amb?.code ?? row.full_name,
              subtitle: amb ? `Unit Crew: ${amb.driver_name}` : '108 Paramedic Unit',
            };
          }

          if (role === 'rider' && row.profile_id) {
            const prof = profMap.get(row.profile_id);
            return {
              role,
              login_id: loginId,
              email: row.email,
              label: row.full_name,
              subtitle: prof?.nfc_uid ? `${prof.nfc_uid} · Demo Rider` : 'Demo Rider',
            };
          }

          return {
            role,
            login_id: loginId,
            email: row.email,
            label: row.full_name,
            subtitle: '108 CAD Dispatch Station',
          };
        })
        .sort((a, b) => {
          const rDiff = (ROLE_ORDER[a.role] ?? 9) - (ROLE_ORDER[b.role] ?? 9);
          if (rDiff !== 0) return rDiff;
          return a.login_id.localeCompare(b.login_id);
        });

      return NextResponse.json({ entries });
    }

    // Fallback to static public/demo-directory.json if database isn't seeded yet
    const staticPath = path.resolve(process.cwd(), 'public', 'demo-directory.json');
    if (fs.existsSync(staticPath)) {
      const parsed = JSON.parse(fs.readFileSync(staticPath, 'utf8')) as {
        entries?: DirectoryEntry[];
      };
      return NextResponse.json({ entries: parsed.entries ?? [] });
    }

    return NextResponse.json({ entries: [] });
  } catch (err) {
    return serverError('auth:directory', err);
  }
}
