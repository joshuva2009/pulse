export type IncidentStatus =
  | 'PRE_ALERT'
  | 'CANCELLED'
  | 'DISPATCHED'
  | 'ASSIGNED'
  | 'IDENTIFIED'
  | 'ROUTING'
  | 'REROUTED'
  | 'LOCKED'
  | 'FALLBACK_TRAUMA'
  | 'CLOSED';

export type IntakeMode = 'nfc' | 'code' | 'manual';

export type TriageSeverity = 'CRITICAL' | 'MODERATE' | 'STABLE';

export interface VitalsInput {
  hr: number;
  sbp: number;
  spo2: number;
  gcs: number;
  heavy_bleeding?: boolean;
  head_injury?: boolean;
  symptoms_text?: string;
  selected_symptoms?: string[];
  detected_cues?: string[];
  detected_reasons?: string[];
}

export interface ManualPatientInput {
  full_name?: string;
  blood_group?: string;
  allergies?: string[];
  estimated_age?: number;
  sex?: string;
  apparent_injuries?: string;
  notes?: string;
}

export interface PatientSummary {
  full_name: string;
  blood_group: string;
  allergies: string[];
  contraindicated_meds: string[];
  emergency_contact: string;
}

export interface Profile {
  id: string;
  full_name: string;
  dob: string;
  blood_group: string;
  allergies: string[];
  contraindicated_meds: string[];
  emergency_contact: string;
  nfc_uid: string | null;
  consent_granted_at: string;
}

export type HospitalDataSource = 'verified_partner' | 'godl_static';
export type HospitalFacilityTier =
  | 'govt_trauma'
  | 'tertiary_trauma'
  | 'multi_specialty'
  | 'clinic';

export interface Hospital {
  id: string;
  nin_id?: string | null;
  name: string;
  category?: 'Public' | 'Private' | string;
  facility_tier?: HospitalFacilityTier;
  address?: string | null;
  district?: string | null;
  phone?: string | null;
  lat: number;
  lng: number;
  is_govt_trauma: boolean;
  capabilities: string[];
  data_source?: HospitalDataSource;
  accepting_trauma: boolean;
  icu_available: boolean;
  oxygen_available: boolean;
  blood_bank_available: boolean;
}

export interface Ambulance {
  id: string;
  code: string;
  driver_name: string;
  lat: number;
  lng: number;
  status: 'available' | 'busy';
}

export type UserRole = 'rider' | 'paramedic' | 'dispatcher' | 'hospital';

export interface UserAccount {
  user_id: string;
  email: string;
  full_name: string;
  role: UserRole;
  badge_id: string | null;
  profile_id: string | null;
  ambulance_id: string | null;
  hospital_id: string | null;
  created_at: string;
}

export interface Incident {
  id: string;
  profile_id: string | null;
  created_by_user_id?: string | null;
  ambulance_id: string | null;
  incident_code: string | null;
  code_expires_at: string | null;
  status: IncidentStatus;
  intake_mode: IntakeMode | null;
  crash_lat: number;
  crash_lng: number;
  crash_address?: string | null;
  vitals: (VitalsInput & { shock_index: number | null; severity: TriageSeverity }) | null;
  manual_patient: ManualPatientInput | null;
  required_capabilities: string[];
  hospital_candidates: string[];
  candidate_index: number;
  active_hospital_id: string | null;
  reject_reason: string | null;
  created_at: string;
  updated_at: string;
  patient_summary?: PatientSummary | null;
}
