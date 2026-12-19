import { NextResponse } from 'next/server';
import { getAuthenticatedAccount } from '@/lib/auth';
import { supabaseAdmin } from '@/lib/supabase/admin';

export async function GET(request: Request) {
  const auth = await getAuthenticatedAccount(request);
  if (!auth) {
    return NextResponse.json({ authenticated: false });
  }

  let riderProfile = null;
  if (auth.account.role === 'rider' && auth.account.profile_id) {
    const { data } = await supabaseAdmin
      .from('profiles')
      .select('*')
      .eq('id', auth.account.profile_id)
      .single();
    riderProfile = data ?? null;
  }

  return NextResponse.json({
    authenticated: true,
    account: auth.account,
    rider_profile: riderProfile,
  });
}
