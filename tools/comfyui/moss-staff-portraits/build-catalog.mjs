#!/usr/bin/env node
/**
 * Authoring source for roles.json. Run after editing:
 *   node tools/comfyui/moss-staff-portraits/build-catalog.mjs
 */
import { writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));

const common = {
  width: 720,
  height: 912,
  steps: 28,
  cfg: 4,
  sampler: 'euler',
  scheduler: 'simple',
  style:
    'Photorealistic cinematic editorial portrait, chest-up, three-quarter view, centered composition, dark charcoal studio background with a subtle gradient, one dramatic rim light from the side, muted cinematic color grade, serious confident expression, looking at the camera, 85mm lens, shallow depth of field, ultra-detailed skin texture with natural pores and facial asymmetry, realistic fabric, plain unbranded clothing with no badges and no decoration, high-end professional football club staff photography, no text, no logo, no watermark.',
  negative:
    'cartoon, anime, illustration, painting, 3d render, CGI, plastic skin, low quality, blurry, jpeg artifacts, deformed face, asymmetrical eyes, extra limbs, extra fingers, text, watermark, logo, brand logo, sports brand logo, club crest, badge, sponsor logo, emblem, insignia, patch, bright background, white background, smiling, laughing, teenager, overexposed',
};

const roles = [
  {
    id: 'fitness_coach',
    role: 'FITNESS_COACH',
    label: '体能教练',
    title: 'fitness coach',
    context: 'calm intense gaze',
    variants: [
      { key: 'fitness_coach-m1', gender: 'male', nationality: 'GB', name: 'Andre Cole', age: 44, subject: 'Black British', features: 'short cropped hair, a neatly trimmed beard and an athletic build', outfit: 'a plain black performance polo with subtle orange trim and a whistle on a lanyard, holding a silver stopwatch', seed: 42001 },
      { key: 'fitness_coach-m2', gender: 'male', nationality: 'US', name: 'Darius Reed', age: 38, subject: 'Black American', features: 'a clean-shaven head and a powerful athletic build', outfit: 'a plain charcoal quarter-zip training top with no logos, a whistle on a lanyard, holding a stopwatch', seed: 42002 },
      { key: 'fitness_coach-m3', gender: 'male', nationality: 'NG', name: 'Emeka Obi', age: 47, subject: 'Nigerian', features: 'short black hair, a full beard and a lean muscular build', outfit: 'a plain dark green training jacket with no badges, a whistle on a lanyard', seed: 42003 },
      { key: 'fitness_coach-f1', gender: 'female', nationality: 'BR', name: 'Camila Rocha', age: 34, subject: 'Brazilian', features: 'dark curly hair tied back and an athletic build', outfit: 'a plain black long-sleeve training top with no logos, a whistle on a lanyard, holding a stopwatch', seed: 42004 },
      { key: 'fitness_coach-f2', gender: 'female', nationality: 'JP', name: 'Yui Nakamura', age: 41, subject: 'Japanese', features: 'straight black hair in a low ponytail and a slim athletic build', outfit: 'a plain navy training jacket with no badges, a whistle on a lanyard', seed: 42005 },
    ],
  },
  {
    id: 'strength_coach',
    role: 'STRENGTH_COACH',
    label: '力量教练',
    title: 'strength and conditioning coach',
    context: 'stern composed expression, arms crossed',
    variants: [
      { key: 'strength_coach-m1', gender: 'male', nationality: 'US', name: 'Marcus Vale', age: 52, subject: 'Black American', features: 'a shaved head, a short gray-flecked beard and a powerful build', outfit: 'a plain dark forest-green zip training jacket with a high collar and no logos', seed: 42006 },
      { key: 'strength_coach-m2', gender: 'male', nationality: 'GB', name: 'Callum Reid', age: 45, subject: 'White British', features: 'short dark hair, light stubble and a broad muscular build', outfit: 'a plain black crew-neck training top with no logos', seed: 42007 },
      { key: 'strength_coach-m3', gender: 'male', nationality: 'DE', name: 'Klaus Berger', age: 49, subject: 'German', features: 'short blond hair, a clean-shaven face and a heavy-set build', outfit: 'a plain charcoal zip jacket with no logos', seed: 42008 },
      { key: 'strength_coach-f1', gender: 'female', nationality: 'NG', name: 'Adaeze Okafor', age: 37, subject: 'Nigerian', features: 'braided hair tied back and a strong athletic build', outfit: 'a plain black long-sleeve training top with no logos', seed: 42009 },
      { key: 'strength_coach-f2', gender: 'female', nationality: 'BR', name: 'Renata Alves', age: 42, subject: 'Brazilian', features: 'dark wavy hair in a low bun and a muscular build', outfit: 'a plain dark green training jacket with no logos', seed: 42010 },
    ],
  },
  {
    id: 'psychology_coach',
    role: 'PSYCHOLOGY_COACH',
    label: '心理教练',
    title: 'sports psychologist',
    context: 'calm empathetic expression',
    variants: [
      { key: 'psychology_coach-m1', gender: 'male', nationality: 'CN', name: 'Wei Chen', age: 47, subject: 'East Asian', features: 'short black hair, black rectangular glasses and a slim build', outfit: 'a plain navy knit polo under a charcoal blazer with no badges, holding a closed notebook', seed: 42011 },
      { key: 'psychology_coach-m2', gender: 'male', nationality: 'GB', name: 'Oliver Grant', age: 39, subject: 'White British', features: 'short brown hair, a clean-shaven face and a lean build', outfit: 'a plain charcoal sweater over a white shirt with no logos, holding a notebook', seed: 42012 },
      { key: 'psychology_coach-m3', gender: 'male', nationality: 'FR', name: 'Julien Moreau', age: 50, subject: 'French', features: 'salt-and-pepper hair, a short beard and a slim build', outfit: 'a plain dark navy blazer with no badges, holding a leather notebook', seed: 42013 },
      { key: 'psychology_coach-f1', gender: 'female', nationality: 'US', name: 'Maya Brooks', age: 43, subject: 'Black American', features: 'natural curls tied back and a calm presence', outfit: 'a plain camel blazer over a black top with no logos, holding a notebook', seed: 42014 },
      { key: 'psychology_coach-f2', gender: 'female', nationality: 'IN', name: 'Priya Nair', age: 36, subject: 'Indian', features: 'long dark hair in a low bun and a warm expression', outfit: 'a plain deep-green blouse with no patterns, holding a notebook', seed: 42015 },
    ],
  },
  {
    id: 'technical_coach',
    role: 'TECHNICAL_COACH',
    label: '技术教练',
    title: 'technical football coach',
    context: 'sharp intelligent gaze, holding a tactical clipboard',
    variants: [
      { key: 'technical_coach-f1', gender: 'female', nationality: 'IT', name: 'Elena Rossi', age: 55, subject: 'Italian', features: 'silver-streaked auburn hair tied back and minimal makeup', outfit: 'a plain navy blue unbranded tracksuit with no crest', seed: 42016 },
      { key: 'technical_coach-m1', gender: 'male', nationality: 'ES', name: 'Sergio Navarro', age: 48, subject: 'Spanish', features: 'short dark hair, a trimmed beard and a lean build', outfit: 'a plain black tracksuit jacket with no logos, holding a clipboard', seed: 42017 },
      { key: 'technical_coach-m2', gender: 'male', nationality: 'DE', name: 'Lukas Weber', age: 51, subject: 'German', features: 'short gray hair, a clean-shaven face and a sturdy build', outfit: 'a plain dark blue training jacket with no badges', seed: 42018 },
      { key: 'technical_coach-f2', gender: 'female', nationality: 'BR', name: 'Beatriz Lima', age: 39, subject: 'Brazilian', features: 'dark curly hair tied back and an athletic build', outfit: 'a plain white training top with no logos, holding a clipboard', seed: 42019 },
      { key: 'technical_coach-m3', gender: 'male', nationality: 'FR', name: 'Thierry Dubois', age: 44, subject: 'French', features: 'short black hair, a light beard and a slim build', outfit: 'a plain navy quarter-zip with no logos, holding a tactics board', seed: 42020 },
    ],
  },
  {
    id: 'set_piece_coach',
    role: 'SET_PIECE_COACH',
    label: '定位球教练',
    title: 'set-piece coach',
    context: 'meticulous expression',
    variants: [
      { key: 'set_piece_coach-m1', gender: 'male', nationality: 'DE', name: 'Tomas Keller', age: 58, subject: 'German', features: 'short gray hair, round thin-framed glasses and a clean-shaven face', outfit: 'a plain black wool coat over a black turtleneck with no logos, holding a folded tactics sheet', seed: 42021 },
      { key: 'set_piece_coach-m2', gender: 'male', nationality: 'GB', name: 'Graham Price', age: 46, subject: 'White British', features: 'short dark hair, a clean-shaven face and a lean build', outfit: 'a plain charcoal coat with no badges, holding a tactics folder', seed: 42022 },
      { key: 'set_piece_coach-m3', gender: 'male', nationality: 'IT', name: 'Matteo Ricci', age: 53, subject: 'Italian', features: 'gray hair, a trimmed beard and a compact build', outfit: 'a plain navy jacket with no logos, holding a set-piece diagram', seed: 42023 },
      { key: 'set_piece_coach-f1', gender: 'female', nationality: 'ES', name: 'Lucia Ferrer', age: 40, subject: 'Spanish', features: 'dark hair in a ponytail and a focused expression', outfit: 'a plain black training jacket with no logos, holding a tactics clipboard', seed: 42024 },
      { key: 'set_piece_coach-f2', gender: 'female', nationality: 'JP', name: 'Aiko Tanaka', age: 45, subject: 'Japanese', features: 'shoulder-length black hair and a calm expression', outfit: 'a plain dark green jacket with no badges, holding a folded tactics sheet', seed: 42025 },
    ],
  },
  {
    id: 'goalkeeper_coach',
    role: 'GOALKEEPER_COACH',
    label: '门将教练',
    title: 'goalkeeper coach',
    context: 'confident direct gaze',
    variants: [
      { key: 'goalkeeper_coach-f1', gender: 'female', nationality: 'NG', name: 'Amara Okafar', age: 41, subject: 'Nigerian', features: 'braided hair tied back and an athletic build', outfit: 'a plain black long-sleeve training top with no logos, holding goalkeeper gloves', seed: 42026 },
      { key: 'goalkeeper_coach-m1', gender: 'male', nationality: 'US', name: 'Jordan Hayes', age: 36, subject: 'Black American', features: 'short hair, a trimmed beard and a tall athletic build', outfit: 'a plain dark navy training top with no logos, holding goalkeeper gloves', seed: 42027 },
      { key: 'goalkeeper_coach-f2', gender: 'female', nationality: 'BR', name: 'Luiza Santos', age: 33, subject: 'Brazilian', features: 'dark hair in a high ponytail and a lean athletic build', outfit: 'a plain black training top with no logos, holding goalkeeper gloves', seed: 42028 },
      { key: 'goalkeeper_coach-m2', gender: 'male', nationality: 'DE', name: 'Felix Braun', age: 50, subject: 'German', features: 'short blond hair, a clean-shaven face and a broad build', outfit: 'a plain charcoal training jacket with no logos, holding goalkeeper gloves', seed: 42029 },
      { key: 'goalkeeper_coach-m3', gender: 'male', nationality: 'GB', name: 'Aaron Walsh', age: 44, subject: 'White British', features: 'short brown hair, light stubble and a sturdy build', outfit: 'a plain green training top with no logos, holding goalkeeper gloves', seed: 42030 },
    ],
  },
  {
    id: 'team_doctor',
    role: 'TEAM_DOCTOR',
    label: '队医',
    title: 'team doctor',
    context: 'warm professional expression',
    variants: [
      { key: 'team_doctor-f1', gender: 'female', nationality: 'ES', name: 'Sofia Marin', age: 43, subject: 'Spanish', features: 'dark hair in a low bun and subtle freckles', outfit: 'a plain white medical coat over a navy shirt with no logos, a stethoscope around her neck', seed: 42031 },
      { key: 'team_doctor-f2', gender: 'female', nationality: 'JP', name: 'Hana Sato', age: 38, subject: 'Japanese', features: 'straight black hair in a low ponytail and a calm expression', outfit: 'a plain white medical coat over a gray blouse with no logos, a stethoscope around her neck', seed: 42032 },
      { key: 'team_doctor-m1', gender: 'male', nationality: 'GB', name: 'James Whitfield', age: 52, subject: 'White British', features: 'short gray hair, a clean-shaven face and a lean build', outfit: 'a plain white medical coat over a blue shirt with no logos, a stethoscope around his neck', seed: 42033 },
      { key: 'team_doctor-m2', gender: 'male', nationality: 'NG', name: 'Chinedu Eze', age: 45, subject: 'Nigerian', features: 'short black hair, a trimmed beard and a sturdy build', outfit: 'a plain white medical coat over a dark green shirt with no logos, a stethoscope around his neck', seed: 42034 },
      { key: 'team_doctor-f3', gender: 'female', nationality: 'IN', name: 'Anika Rao', age: 35, subject: 'Indian', features: 'long dark hair tied back and a warm expression', outfit: 'a plain white medical coat over a burgundy top with no logos, a stethoscope around her neck', seed: 42035 },
    ],
  },
  {
    id: 'tactical_assistant',
    role: 'TACTICAL_ASSISTANT',
    label: '战术助理',
    title: 'tactical assistant',
    context: 'sharp analytical expression',
    variants: [
      { key: 'tactical_assistant-m1', gender: 'male', nationality: 'BR', name: 'Mateo Silva', age: 34, subject: 'Brazilian', features: 'short curly black hair and light stubble', outfit: 'a plain dark tailored suit with no tie and no badges, a thin headset microphone, holding a tablet', seed: 42036 },
      { key: 'tactical_assistant-m2', gender: 'male', nationality: 'PT', name: 'Tiago Ferreira', age: 31, subject: 'Portuguese', features: 'short dark hair, a trimmed beard and a slim build', outfit: 'a plain black suit with no logos, holding a tablet', seed: 42037 },
      { key: 'tactical_assistant-f1', gender: 'female', nationality: 'IT', name: 'Giulia Conti', age: 37, subject: 'Italian', features: 'dark hair in a sleek ponytail and a focused expression', outfit: 'a plain navy blazer over a black top with no badges, a headset microphone, holding a tablet', seed: 42038 },
      { key: 'tactical_assistant-m3', gender: 'male', nationality: 'GB', name: 'Ethan Clarke', age: 42, subject: 'White British', features: 'short brown hair, a clean-shaven face and a lean build', outfit: 'a plain charcoal suit with no logos, holding a tablet', seed: 42039 },
      { key: 'tactical_assistant-f2', gender: 'female', nationality: 'JP', name: 'Rin Kato', age: 29, subject: 'Japanese', features: 'shoulder-length black hair and a calm analytical expression', outfit: 'a plain black blazer over a gray top with no badges, holding a tablet', seed: 42040 },
    ],
  },
  {
    id: 'finance_director',
    role: 'FINANCE_DIRECTOR',
    label: '财务总监',
    title: 'finance director',
    context: 'reserved authoritative expression',
    variants: [
      { key: 'finance_director-m1', gender: 'male', nationality: 'GB', name: 'Charles Whitmore', age: 60, subject: 'White British', features: 'silver hair, thin metal glasses and a clean-shaven face', outfit: 'a plain charcoal three-piece suit with a dark red tie and no logos, holding a leather document folder', seed: 42041 },
      { key: 'finance_director-m2', gender: 'male', nationality: 'US', name: 'Walter Hayes', age: 55, subject: 'White American', features: 'short gray hair, a clean-shaven face and a heavy-set build', outfit: 'a plain navy suit with a blue tie and no logos, holding a document folder', seed: 42042 },
      { key: 'finance_director-m3', gender: 'male', nationality: 'DE', name: 'Dieter Lang', age: 58, subject: 'German', features: 'short gray hair, round glasses and a clean-shaven face', outfit: 'a plain black suit with a silver tie and no logos, holding a leather folder', seed: 42043 },
      { key: 'finance_director-f1', gender: 'female', nationality: 'FR', name: 'Camille Laurent', age: 46, subject: 'French', features: 'shoulder-length dark hair and a composed expression', outfit: 'a plain navy blazer over a white blouse with no logos, holding a document folder', seed: 42044 },
      { key: 'finance_director-f2', gender: 'female', nationality: 'CN', name: 'Lin Zhang', age: 41, subject: 'Chinese', features: 'straight black hair in a low bun and a sharp expression', outfit: 'a plain charcoal suit with no badges, holding a leather folder', seed: 42045 },
    ],
  },
  {
    id: 'psychology_expert',
    role: 'PSYCHOLOGY_EXPERT',
    label: '心理专家',
    title: 'performance psychology expert',
    context: 'calm insightful expression',
    variants: [
      { key: 'psychology_expert-f1', gender: 'female', nationality: 'JP', name: 'Mei Kobayashi', age: 48, subject: 'Japanese', features: 'shoulder-length black hair and a calm expression', outfit: 'a plain brown blazer over a cream blouse with no logos, holding a notebook', seed: 42046 },
      { key: 'psychology_expert-f2', gender: 'female', nationality: 'CN', name: 'Xin Li', age: 39, subject: 'Chinese', features: 'straight black hair in a low ponytail and a thoughtful expression', outfit: 'a plain deep-green blouse with no patterns, holding a notebook', seed: 42047 },
      { key: 'psychology_expert-m1', gender: 'male', nationality: 'GB', name: 'Simon Ashworth', age: 50, subject: 'White British', features: 'short gray hair, a trimmed beard and a lean build', outfit: 'a plain navy sweater over a white shirt with no logos, holding a notebook', seed: 42048 },
      { key: 'psychology_expert-f3', gender: 'female', nationality: 'US', name: 'Grace Miller', age: 45, subject: 'Black American', features: 'natural curls and a warm, confident expression', outfit: 'a plain camel blazer over a black top with no logos, holding a notebook', seed: 42049 },
      { key: 'psychology_expert-m2', gender: 'male', nationality: 'IN', name: 'Arjun Mehta', age: 43, subject: 'Indian', features: 'short black hair, a trimmed beard and a slim build', outfit: 'a plain charcoal blazer over a light blue shirt with no logos, holding a notebook', seed: 42050 },
    ],
  },
  {
    id: 'youth_coach',
    role: 'YOUTH_COACH',
    label: '青训教练',
    title: 'youth academy coach',
    context: 'warm encouraging expression, holding a training cone',
    variants: [
      { key: 'youth_coach-m1', gender: 'male', nationality: 'GB', name: 'Owen Pritchard', age: 41, subject: 'White British', features: 'short sandy hair, light stubble and a sturdy build', outfit: 'a plain navy academy training jacket with no logos, holding a training cone', seed: 42051 },
      { key: 'youth_coach-f1', gender: 'female', nationality: 'ES', name: 'Paula Rivas', age: 36, subject: 'Spanish', features: 'dark hair tied back and a warm expression', outfit: 'a plain black academy polo with no logos, holding a training cone', seed: 42052 },
      { key: 'youth_coach-m2', gender: 'male', nationality: 'JP', name: 'Daichi Mori', age: 45, subject: 'Japanese', features: 'short black hair and a calm expression', outfit: 'a plain navy academy tracksuit with no badges', seed: 42053 },
      { key: 'youth_coach-f2', gender: 'female', nationality: 'BR', name: 'Renata Alves', age: 33, subject: 'Brazilian', features: 'dark curly hair in a ponytail and an athletic build', outfit: 'a plain dark green academy training top with no logos', seed: 42054 },
      { key: 'youth_coach-m3', gender: 'male', nationality: 'DE', name: 'Jonas Keller', age: 48, subject: 'German', features: 'short blond hair, a trimmed beard and a lean build', outfit: 'a plain charcoal academy jacket with no logos, holding a training cone', seed: 42055 },
    ],
  },
  {
    id: 'youth_scout',
    role: 'YOUTH_SCOUT',
    label: '青训球探',
    title: 'youth academy scout',
    context: 'sharp observant expression, holding a scouting notebook',
    variants: [
      { key: 'youth_scout-m1', gender: 'male', nationality: 'GB', name: 'Callum Reid', age: 39, subject: 'White British', features: 'short dark hair, a light beard and a lean build', outfit: 'a plain navy field jacket with no logos, holding a notebook', seed: 42056 },
      { key: 'youth_scout-f1', gender: 'female', nationality: 'FR', name: 'Camille Girard', age: 42, subject: 'French', features: 'shoulder-length brown hair and a composed expression', outfit: 'a plain charcoal coat with no badges, holding a scouting notebook', seed: 42057 },
      { key: 'youth_scout-m2', gender: 'male', nationality: 'AR', name: 'Tomas Ibarra', age: 51, subject: 'Argentine', features: 'short gray hair, a mustache and a sturdy build', outfit: 'a plain dark green jacket with no logos, holding a notebook', seed: 42058 },
      { key: 'youth_scout-f2', gender: 'female', nationality: 'NG', name: 'Adaeze Obi', age: 35, subject: 'Nigerian', features: 'braided hair tied back and a focused expression', outfit: 'a plain black jacket with no logos, holding a scouting notebook', seed: 42059 },
      { key: 'youth_scout-m3', gender: 'male', nationality: 'NL', name: 'Bram de Vries', age: 46, subject: 'Dutch', features: 'short blond hair and a clean-shaven face', outfit: 'a plain navy jacket with no logos, holding a notebook', seed: 42060 },
    ],
  },
  {
    id: 'youth_analyst',
    role: 'YOUTH_ANALYST',
    label: '青训分析师',
    title: 'youth academy performance analyst',
    context: 'precise analytical expression, holding a tablet',
    variants: [
      { key: 'youth_analyst-f1', gender: 'female', nationality: 'SE', name: 'Linnea Berg', age: 31, subject: 'Swedish', features: 'blonde hair in a low bun, thin glasses and a focused expression', outfit: 'a plain black blazer over a light gray top with no logos, holding a tablet', seed: 42061 },
      { key: 'youth_analyst-f2', gender: 'female', nationality: 'NG', name: 'Amara Nwosu', age: 34, subject: 'Nigerian', features: 'braided hair tied back and a sharp expression', outfit: 'a plain navy blazer over a white top with no badges, holding a tablet', seed: 42062 },
      { key: 'youth_analyst-m1', gender: 'male', nationality: 'GB', name: 'Rory McAllister', age: 29, subject: 'White British', features: 'short brown hair, a clean-shaven face and a slim build', outfit: 'a plain charcoal sweater over a white shirt with no logos, holding a tablet', seed: 42063 },
      { key: 'youth_analyst-m2', gender: 'male', nationality: 'PT', name: 'Rui Carvalho', age: 37, subject: 'Portuguese', features: 'short dark hair, a trimmed beard and a lean build', outfit: 'a plain black quarter-zip with no logos, holding a tablet', seed: 42064 },
      { key: 'youth_analyst-m3', gender: 'male', nationality: 'KR', name: 'Min-jun Seo', age: 40, subject: 'Korean', features: 'short black hair, thin glasses and a calm expression', outfit: 'a plain navy jacket with no logos, holding a tablet', seed: 42065 },
    ],
  },
];

const payload = { common, roles };
await writeFile(join(HERE, 'roles.json'), JSON.stringify(payload, null, 2) + '\n', 'utf8');
console.log(`Wrote ${roles.length} roles / ${roles.reduce((n, r) => n + r.variants.length, 0)} variants to roles.json`);
