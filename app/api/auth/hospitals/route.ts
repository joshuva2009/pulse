import { NextResponse } from 'next/server';
import { serverError } from '@/lib/api-helpers';
import { supabaseAdmin } from '@/lib/supabase/admin';

/**
 * Public read-only endpoint returning ONLY basic hospital directory info
 * (id, name, district, category) for the Hospital ER signup selector.
 */
export async function GET() {
  const { data, error } = await supabaseAdmin
    .from('hospitals')
    .select('id, name, district, category')
    .order('name');

  if (error) {
    return serverError('auth:hospitals', error);
  }

  return NextResponse.json({ hospitals: data ?? [] });
}
