import { StaffRole } from '@goalxi/database';

/**
 * Generated from tools/comfyui/moss-staff-portraits/roles.json.
 * Keep this list in sync when the portrait catalog changes.
 *
 * Each portrait is a complete package: the face, gender and nationality all
 * belong to the same generated person. The hiring flow picks one portrait and
 * then draws a name from the matching gender/nationality pool, so the name and
 * face never contradict each other.
 */
export interface StaffPortrait {
  key: string;
  role: StaffRole;
  gender: 'male' | 'female';
  nationality: string;
  name: string;
}

export const STAFF_PORTRAITS: StaffPortrait[] = [
  {
    key: 'fitness_coach-m1',
    role: StaffRole.FITNESS_COACH,
    gender: 'male',
    nationality: 'GB',
    name: 'Andre Cole',
  },
  {
    key: 'fitness_coach-m2',
    role: StaffRole.FITNESS_COACH,
    gender: 'male',
    nationality: 'US',
    name: 'Darius Reed',
  },
  {
    key: 'fitness_coach-m3',
    role: StaffRole.FITNESS_COACH,
    gender: 'male',
    nationality: 'NG',
    name: 'Emeka Obi',
  },
  {
    key: 'fitness_coach-f1',
    role: StaffRole.FITNESS_COACH,
    gender: 'female',
    nationality: 'BR',
    name: 'Camila Rocha',
  },
  {
    key: 'fitness_coach-f2',
    role: StaffRole.FITNESS_COACH,
    gender: 'female',
    nationality: 'JP',
    name: 'Yui Nakamura',
  },
  {
    key: 'strength_coach-m1',
    role: StaffRole.STRENGTH_COACH,
    gender: 'male',
    nationality: 'US',
    name: 'Marcus Vale',
  },
  {
    key: 'strength_coach-m2',
    role: StaffRole.STRENGTH_COACH,
    gender: 'male',
    nationality: 'GB',
    name: 'Callum Reid',
  },
  {
    key: 'strength_coach-m3',
    role: StaffRole.STRENGTH_COACH,
    gender: 'male',
    nationality: 'DE',
    name: 'Klaus Berger',
  },
  {
    key: 'strength_coach-f1',
    role: StaffRole.STRENGTH_COACH,
    gender: 'female',
    nationality: 'NG',
    name: 'Adaeze Okafor',
  },
  {
    key: 'strength_coach-f2',
    role: StaffRole.STRENGTH_COACH,
    gender: 'female',
    nationality: 'BR',
    name: 'Renata Alves',
  },
  {
    key: 'psychology_coach-m1',
    role: StaffRole.PSYCHOLOGY_COACH,
    gender: 'male',
    nationality: 'CN',
    name: 'Wei Chen',
  },
  {
    key: 'psychology_coach-m2',
    role: StaffRole.PSYCHOLOGY_COACH,
    gender: 'male',
    nationality: 'GB',
    name: 'Oliver Grant',
  },
  {
    key: 'psychology_coach-m3',
    role: StaffRole.PSYCHOLOGY_COACH,
    gender: 'male',
    nationality: 'FR',
    name: 'Julien Moreau',
  },
  {
    key: 'psychology_coach-f1',
    role: StaffRole.PSYCHOLOGY_COACH,
    gender: 'female',
    nationality: 'US',
    name: 'Maya Brooks',
  },
  {
    key: 'psychology_coach-f2',
    role: StaffRole.PSYCHOLOGY_COACH,
    gender: 'female',
    nationality: 'IN',
    name: 'Priya Nair',
  },
  {
    key: 'technical_coach-f1',
    role: StaffRole.TECHNICAL_COACH,
    gender: 'female',
    nationality: 'IT',
    name: 'Elena Rossi',
  },
  {
    key: 'technical_coach-m1',
    role: StaffRole.TECHNICAL_COACH,
    gender: 'male',
    nationality: 'ES',
    name: 'Sergio Navarro',
  },
  {
    key: 'technical_coach-m2',
    role: StaffRole.TECHNICAL_COACH,
    gender: 'male',
    nationality: 'DE',
    name: 'Lukas Weber',
  },
  {
    key: 'technical_coach-f2',
    role: StaffRole.TECHNICAL_COACH,
    gender: 'female',
    nationality: 'BR',
    name: 'Beatriz Lima',
  },
  {
    key: 'technical_coach-m3',
    role: StaffRole.TECHNICAL_COACH,
    gender: 'male',
    nationality: 'FR',
    name: 'Thierry Dubois',
  },
  {
    key: 'set_piece_coach-m1',
    role: StaffRole.SET_PIECE_COACH,
    gender: 'male',
    nationality: 'DE',
    name: 'Tomas Keller',
  },
  {
    key: 'set_piece_coach-m2',
    role: StaffRole.SET_PIECE_COACH,
    gender: 'male',
    nationality: 'GB',
    name: 'Graham Price',
  },
  {
    key: 'set_piece_coach-m3',
    role: StaffRole.SET_PIECE_COACH,
    gender: 'male',
    nationality: 'IT',
    name: 'Matteo Ricci',
  },
  {
    key: 'set_piece_coach-f1',
    role: StaffRole.SET_PIECE_COACH,
    gender: 'female',
    nationality: 'ES',
    name: 'Lucia Ferrer',
  },
  {
    key: 'set_piece_coach-f2',
    role: StaffRole.SET_PIECE_COACH,
    gender: 'female',
    nationality: 'JP',
    name: 'Aiko Tanaka',
  },
  {
    key: 'goalkeeper_coach-f1',
    role: StaffRole.GOALKEEPER_COACH,
    gender: 'female',
    nationality: 'NG',
    name: 'Amara Okafar',
  },
  {
    key: 'goalkeeper_coach-m1',
    role: StaffRole.GOALKEEPER_COACH,
    gender: 'male',
    nationality: 'US',
    name: 'Jordan Hayes',
  },
  {
    key: 'goalkeeper_coach-f2',
    role: StaffRole.GOALKEEPER_COACH,
    gender: 'female',
    nationality: 'BR',
    name: 'Luiza Santos',
  },
  {
    key: 'goalkeeper_coach-m2',
    role: StaffRole.GOALKEEPER_COACH,
    gender: 'male',
    nationality: 'DE',
    name: 'Felix Braun',
  },
  {
    key: 'goalkeeper_coach-m3',
    role: StaffRole.GOALKEEPER_COACH,
    gender: 'male',
    nationality: 'GB',
    name: 'Aaron Walsh',
  },
  {
    key: 'team_doctor-f1',
    role: StaffRole.TEAM_DOCTOR,
    gender: 'female',
    nationality: 'ES',
    name: 'Sofia Marin',
  },
  {
    key: 'team_doctor-f2',
    role: StaffRole.TEAM_DOCTOR,
    gender: 'female',
    nationality: 'JP',
    name: 'Hana Sato',
  },
  {
    key: 'team_doctor-m1',
    role: StaffRole.TEAM_DOCTOR,
    gender: 'male',
    nationality: 'GB',
    name: 'James Whitfield',
  },
  {
    key: 'team_doctor-m2',
    role: StaffRole.TEAM_DOCTOR,
    gender: 'male',
    nationality: 'NG',
    name: 'Chinedu Eze',
  },
  {
    key: 'team_doctor-f3',
    role: StaffRole.TEAM_DOCTOR,
    gender: 'female',
    nationality: 'IN',
    name: 'Anika Rao',
  },
  {
    key: 'tactical_assistant-m1',
    role: StaffRole.TACTICAL_ASSISTANT,
    gender: 'male',
    nationality: 'BR',
    name: 'Mateo Silva',
  },
  {
    key: 'tactical_assistant-m2',
    role: StaffRole.TACTICAL_ASSISTANT,
    gender: 'male',
    nationality: 'PT',
    name: 'Tiago Ferreira',
  },
  {
    key: 'tactical_assistant-f1',
    role: StaffRole.TACTICAL_ASSISTANT,
    gender: 'female',
    nationality: 'IT',
    name: 'Giulia Conti',
  },
  {
    key: 'tactical_assistant-m3',
    role: StaffRole.TACTICAL_ASSISTANT,
    gender: 'male',
    nationality: 'GB',
    name: 'Ethan Clarke',
  },
  {
    key: 'tactical_assistant-f2',
    role: StaffRole.TACTICAL_ASSISTANT,
    gender: 'female',
    nationality: 'JP',
    name: 'Rin Kato',
  },
  {
    key: 'finance_director-m1',
    role: StaffRole.FINANCE_DIRECTOR,
    gender: 'male',
    nationality: 'GB',
    name: 'Charles Whitmore',
  },
  {
    key: 'finance_director-m2',
    role: StaffRole.FINANCE_DIRECTOR,
    gender: 'male',
    nationality: 'US',
    name: 'Walter Hayes',
  },
  {
    key: 'finance_director-m3',
    role: StaffRole.FINANCE_DIRECTOR,
    gender: 'male',
    nationality: 'DE',
    name: 'Dieter Lang',
  },
  {
    key: 'finance_director-f1',
    role: StaffRole.FINANCE_DIRECTOR,
    gender: 'female',
    nationality: 'FR',
    name: 'Camille Laurent',
  },
  {
    key: 'finance_director-f2',
    role: StaffRole.FINANCE_DIRECTOR,
    gender: 'female',
    nationality: 'CN',
    name: 'Lin Zhang',
  },
  {
    key: 'psychology_expert-f1',
    role: StaffRole.PSYCHOLOGY_EXPERT,
    gender: 'female',
    nationality: 'JP',
    name: 'Mei Kobayashi',
  },
  {
    key: 'psychology_expert-f2',
    role: StaffRole.PSYCHOLOGY_EXPERT,
    gender: 'female',
    nationality: 'CN',
    name: 'Xin Li',
  },
  {
    key: 'psychology_expert-m1',
    role: StaffRole.PSYCHOLOGY_EXPERT,
    gender: 'male',
    nationality: 'GB',
    name: 'Simon Ashworth',
  },
  {
    key: 'psychology_expert-f3',
    role: StaffRole.PSYCHOLOGY_EXPERT,
    gender: 'female',
    nationality: 'US',
    name: 'Grace Miller',
  },
  {
    key: 'psychology_expert-m2',
    role: StaffRole.PSYCHOLOGY_EXPERT,
    gender: 'male',
    nationality: 'IN',
    name: 'Arjun Mehta',
  },
  // RFC 0002 (D5): the youth coach role is back. Five variants so the
  // catalog spec's "at least five per role" rule keeps holding and the hire
  // screen does not repeat the same face every academy.
  {
    key: 'youth_coach-m1',
    role: StaffRole.YOUTH_COACH,
    gender: 'male',
    nationality: 'GB',
    name: 'Owen Pritchard',
  },
  {
    key: 'youth_coach-f1',
    role: StaffRole.YOUTH_COACH,
    gender: 'female',
    nationality: 'ES',
    name: 'Paula Rivas',
  },
  {
    key: 'youth_coach-m2',
    role: StaffRole.YOUTH_COACH,
    gender: 'male',
    nationality: 'JP',
    name: 'Daichi Mori',
  },
  {
    key: 'youth_coach-f2',
    role: StaffRole.YOUTH_COACH,
    gender: 'female',
    nationality: 'BR',
    name: 'Renata Alves',
  },
  {
    key: 'youth_coach-m3',
    role: StaffRole.YOUTH_COACH,
    gender: 'male',
    nationality: 'DE',
    name: 'Jonas Keller',
  },
  // 2026-11-18: the academy scout (Lv1-3) replaces the auto-intake.
  {
    key: 'youth_scout-m1',
    role: StaffRole.YOUTH_SCOUT,
    gender: 'male',
    nationality: 'GB',
    name: 'Callum Reid',
  },
  {
    key: 'youth_scout-f1',
    role: StaffRole.YOUTH_SCOUT,
    gender: 'female',
    nationality: 'FR',
    name: 'Camille Girard',
  },
  {
    key: 'youth_scout-m2',
    role: StaffRole.YOUTH_SCOUT,
    gender: 'male',
    nationality: 'AR',
    name: 'Tomas Ibarra',
  },
  {
    key: 'youth_scout-f2',
    role: StaffRole.YOUTH_SCOUT,
    gender: 'female',
    nationality: 'NG',
    name: 'Adaeze Obi',
  },
  {
    key: 'youth_scout-m3',
    role: StaffRole.YOUTH_SCOUT,
    gender: 'male',
    nationality: 'NL',
    name: 'Bram de Vries',
  },
  // 2026-11-23: the academy analyst (Lv1-3) sets the observation budget.
  // No dedicated analyst art yet, so all five variants borrow scout files:
  // the hire pool still shows a different face per analyst, and the catalog
  // spec allows exactly this documented cross-role reuse. Swap the keys for
  // `youth_analyst-*` once the art is uploaded.
  {
    key: 'youth_scout-f1',
    role: StaffRole.YOUTH_ANALYST,
    gender: 'female',
    nationality: 'SE',
    name: 'Linnea Berg',
  },
  {
    key: 'youth_scout-f2',
    role: StaffRole.YOUTH_ANALYST,
    gender: 'female',
    nationality: 'NG',
    name: 'Adaeze Obi',
  },
  {
    key: 'youth_scout-m1',
    role: StaffRole.YOUTH_ANALYST,
    gender: 'male',
    nationality: 'GB',
    name: 'Callum Reid',
  },
  {
    key: 'youth_scout-m2',
    role: StaffRole.YOUTH_ANALYST,
    gender: 'male',
    nationality: 'PT',
    name: 'Rui Carvalho',
  },
  {
    key: 'youth_scout-m3',
    role: StaffRole.YOUTH_ANALYST,
    gender: 'male',
    nationality: 'KR',
    name: 'Min-jun Seo',
  },
];

const byRole = new Map<StaffRole, StaffPortrait[]>();
for (const portrait of STAFF_PORTRAITS) {
  const list = byRole.get(portrait.role) ?? [];
  list.push(portrait);
  byRole.set(portrait.role, list);
}

export function pickStaffPortrait(role: StaffRole): StaffPortrait {
  const pool = byRole.get(role);
  if (!pool || pool.length === 0) {
    throw new Error(`No staff portrait catalog entry for role ${role}`);
  }
  return pool[Math.floor(Math.random() * pool.length)];
}
