import type { TriageSeverity } from './types';

export interface QuickSymptomOption {
  id: string;
  label: string;
  severity: TriageSeverity;
  capabilities: string[];
  heavy_bleeding?: boolean;
  head_injury?: boolean;
}

export const QUICK_SYMPTOM_OPTIONS: QuickSymptomOption[] = [
  {
    id: 'severe_bleeding',
    label: 'Severe / Arterial Bleeding',
    severity: 'CRITICAL',
    capabilities: ['basic_er', 'oxygen', 'blood_bank', 'trauma_surgeon', 'icu'],
    heavy_bleeding: true,
  },
  {
    id: 'head_trauma',
    label: 'Head Injury / Unconscious',
    severity: 'CRITICAL',
    capabilities: [
      'basic_er',
      'oxygen',
      'neurosurgery',
      'ct_scan',
      'icu',
      'trauma_surgeon',
    ],
    head_injury: true,
  },
  {
    id: 'breathing_distress',
    label: 'Breathing Difficulty / Low O₂',
    severity: 'CRITICAL',
    capabilities: ['basic_er', 'oxygen', 'icu'],
  },
  {
    id: 'chest_cardiac',
    label: 'Chest Pain / Cardiac Event',
    severity: 'CRITICAL',
    capabilities: ['basic_er', 'oxygen', 'icu'],
  },
  {
    id: 'spinal_injury',
    label: 'Neck / Spinal Injury',
    severity: 'CRITICAL',
    capabilities: [
      'basic_er',
      'neurosurgery',
      'ct_scan',
      'trauma_surgeon',
      'icu',
    ],
  },
  {
    id: 'open_fracture',
    label: 'Open Fracture / Crush Injury',
    severity: 'MODERATE',
    capabilities: ['basic_er', 'trauma_surgeon', 'ct_scan', 'blood_bank'],
  },
  {
    id: 'abdominal_trauma',
    label: 'Blunt Abdominal / Chest Trauma',
    severity: 'CRITICAL',
    capabilities: [
      'basic_er',
      'trauma_surgeon',
      'ct_scan',
      'blood_bank',
      'icu',
    ],
  },
  {
    id: 'major_burns',
    label: 'Major Burns',
    severity: 'CRITICAL',
    capabilities: ['basic_er', 'oxygen', 'icu', 'trauma_surgeon'],
  },
  {
    id: 'minor_injury',
    label: 'Minor Cut / Sprain / Alert',
    severity: 'STABLE',
    capabilities: ['basic_er'],
  },
];

export interface DetectedCue {
  label: string;
  capabilities: string[];
  severity: TriageSeverity;
}

export interface SymptomAnalysisResult {
  detected_severity: TriageSeverity | null;
  required_capabilities: string[];
  detected_cues: DetectedCue[];
  inferred_flags: {
    heavy_bleeding: boolean;
    head_injury: boolean;
  };
  summary: string;
}

interface KeywordRule {
  label: string;
  patterns: string[];
  capabilities: string[];
  severity: TriageSeverity;
  heavy_bleeding?: boolean;
  head_injury?: boolean;
  minor_only?: boolean;
}

const KEYWORD_RULES: KeywordRule[] = [
  {
    label: 'Neuro / Head Trauma',
    patterns: [
      'unconscious',
      'unresponsive',
      'passed out',
      'head injury',
      'head bleed',
      'skull',
      'concussion',
      'seizure',
      'fits',
      'slurred speech',
      'stroke',
      'dilated pupil',
      'coma',
    ],
    capabilities: ['basic_er', 'neurosurgery', 'ct_scan', 'icu', 'trauma_surgeon'],
    severity: 'CRITICAL',
    head_injury: true,
  },
  {
    label: 'Neck / Spinal Injury',
    patterns: [
      'spine',
      'spinal',
      'neck pain',
      'paralysis',
      'paralyzed',
      'cant move legs',
      "can't move legs",
      'numbness',
    ],
    capabilities: ['basic_er', 'neurosurgery', 'ct_scan', 'trauma_surgeon', 'icu'],
    severity: 'CRITICAL',
  },
  {
    label: 'Severe Bleeding / Hemorrhage',
    patterns: [
      'arterial',
      'gushing',
      'heavy bleeding',
      'severe bleeding',
      'hemorrhage',
      'haemorrhage',
      'blood loss',
      'amputation',
      'severed',
      'stab',
    ],
    capabilities: ['basic_er', 'blood_bank', 'trauma_surgeon', 'icu', 'oxygen'],
    severity: 'CRITICAL',
    heavy_bleeding: true,
  },
  {
    label: 'Active Bleeding',
    patterns: ['bleeding', 'deep cut'],
    capabilities: ['basic_er', 'blood_bank', 'trauma_surgeon', 'oxygen'],
    severity: 'MODERATE',
  },
  {
    label: 'Airway / Breathing Distress',
    patterns: [
      'cant breathe',
      "can't breathe",
      'short of breath',
      'sob',
      'gasping',
      'choking',
      'asthma',
      'cyanosis',
      'blue lips',
      'wheezing',
      'hypoxia',
      'suffocating',
      'breathing',
    ],
    capabilities: ['basic_er', 'oxygen', 'icu'],
    severity: 'CRITICAL',
  },
  {
    label: 'Cardiac / Shock Event',
    patterns: [
      'chest pain',
      'heart attack',
      'cardiac',
      'palpitations',
      'pulseless',
      'fainting',
      'cold sweat',
      'shock',
      'collapsed',
    ],
    capabilities: ['basic_er', 'icu', 'oxygen'],
    severity: 'CRITICAL',
  },
  {
    label: 'Severe Crush / Internal Trauma',
    patterns: ['crush', 'crushed', 'internal injury', 'pelvis'],
    capabilities: ['basic_er', 'trauma_surgeon', 'ct_scan', 'blood_bank', 'icu'],
    severity: 'CRITICAL',
  },
  {
    label: 'Fracture / Orthopedic Trauma',
    patterns: [
      'fracture',
      'broken bone',
      'abdomen',
      'stomach impact',
      'rib',
      'dislocation',
      'bike crash',
      'high speed',
    ],
    capabilities: ['basic_er', 'trauma_surgeon', 'ct_scan'],
    severity: 'MODERATE',
  },
  {
    label: 'Major Burns',
    patterns: ['charred', 'major burn', 'severe burn', 'face burn', 'chest burn'],
    capabilities: ['basic_er', 'oxygen', 'icu', 'trauma_surgeon'],
    severity: 'CRITICAL',
  },
  {
    label: 'Burns',
    patterns: ['burn', 'burns', 'scalded', 'fire'],
    capabilities: ['basic_er', 'oxygen', 'trauma_surgeon'],
    severity: 'MODERATE',
  },
  {
    label: 'Minor / Stable Presentation',
    patterns: [
      'minor',
      'scrape',
      'abrasion',
      'bruise',
      'sprain',
      'mild pain',
      'small cut',
      'alert',
      'talking',
    ],
    capabilities: ['basic_er'],
    severity: 'STABLE',
    minor_only: true,
  },
];

const SEVERITY_RANK: Record<TriageSeverity, number> = {
  STABLE: 1,
  MODERATE: 2,
  CRITICAL: 3,
};

const NEGATION_PREFIXES = [
  'no ',
  'not ',
  'without ',
  'denies ',
  'negative for ',
];

function maxSeverity(
  a: TriageSeverity | null,
  b: TriageSeverity
): TriageSeverity {
  if (!a) return b;
  return SEVERITY_RANK[b] > SEVERITY_RANK[a] ? b : a;
}

function hasUnnegatedMatch(lowerText: string, pattern: string): boolean {
  let searchStart = 0;
  while (searchStart < lowerText.length) {
    const idx = lowerText.indexOf(pattern, searchStart);
    if (idx === -1) return false;

    const beforeChar = idx > 0 ? lowerText[idx - 1] : ' ';
    const afterChar =
      idx + pattern.length < lowerText.length
        ? lowerText[idx + pattern.length]
        : ' ';
    const isWordBoundary =
      !/[a-z0-9]/.test(beforeChar) && !/[a-z0-9]/.test(afterChar);

    if (isWordBoundary) {
      const lookback = lowerText.slice(Math.max(0, idx - 20), idx);
      const isNegated = NEGATION_PREFIXES.some((neg) => lookback.endsWith(neg));
      if (!isNegated) return true;
    }

    searchStart = idx + pattern.length;
  }
  return false;
}

/**
 * Fast, deterministic, offline-capable clinical symptom & capability detector.
 */
export function analyzeSymptoms(
  symptomsText: string,
  selectedSymptomIds: string[] = []
): SymptomAnalysisResult {
  const cues: DetectedCue[] = [];
  const capSet = new Set<string>();
  let detectedSeverity: TriageSeverity | null = null;
  let heavyBleeding = false;
  let headInjury = false;

  for (const id of selectedSymptomIds) {
    const opt = QUICK_SYMPTOM_OPTIONS.find((o) => o.id === id);
    if (!opt) continue;
    cues.push({
      label: opt.label,
      capabilities: opt.capabilities,
      severity: opt.severity,
    });
    for (const c of opt.capabilities) capSet.add(c);
    detectedSeverity = maxSeverity(detectedSeverity, opt.severity);
    if (opt.heavy_bleeding) heavyBleeding = true;
    if (opt.head_injury) headInjury = true;
  }

  const lowerText = (symptomsText ?? '').toLowerCase();
  const pendingMinorCues: DetectedCue[] = [];

  if (lowerText.trim().length > 0) {
    for (const rule of KEYWORD_RULES) {
      const matched = rule.patterns.some((p) =>
        hasUnnegatedMatch(lowerText, p)
      );
      if (!matched) continue;

      if (rule.minor_only) {
        pendingMinorCues.push({
          label: rule.label,
          capabilities: rule.capabilities,
          severity: rule.severity,
        });
        continue;
      }

      if (!cues.some((c) => c.label === rule.label)) {
        cues.push({
          label: rule.label,
          capabilities: rule.capabilities,
          severity: rule.severity,
        });
      }
      for (const c of rule.capabilities) capSet.add(c);
      detectedSeverity = maxSeverity(detectedSeverity, rule.severity);
      if (rule.heavy_bleeding) heavyBleeding = true;
      if (rule.head_injury) headInjury = true;
    }
  }

  if (cues.length === 0 && pendingMinorCues.length > 0) {
    for (const mc of pendingMinorCues) {
      cues.push(mc);
      for (const c of mc.capabilities) capSet.add(c);
      detectedSeverity = maxSeverity(detectedSeverity, mc.severity);
    }
  }

  const requiredCapabilities = Array.from(capSet);
  const summary =
    cues.length > 0
      ? `Detected ${cues.map((c) => c.label).join(' & ')} → requires ${requiredCapabilities.join(', ')}`
      : 'No acute symptom cues detected; using vitals evaluation.';

  return {
    detected_severity: detectedSeverity,
    required_capabilities: requiredCapabilities,
    detected_cues: cues,
    inferred_flags: {
      heavy_bleeding: heavyBleeding,
      head_injury: headInjury,
    },
    summary,
  };
}

